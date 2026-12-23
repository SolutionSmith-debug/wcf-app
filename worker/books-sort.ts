// Stripe to QuickBooks, part 1: what kind of money each line in WCF's Stripe account is, and the bookkeeping entry for one
// day. Pure: nothing here talks to Stripe or QuickBooks (worker/books-stripe.ts reads, worker/books-post.ts writes).
//
// QuickBooks gets a holding account that stands for the money sitting in Stripe. Each finished day becomes one entry in it:
// income by kind, less refunds, less Stripe's fees. A payout is then only a transfer from the holding account to the bank,
// so it doesn't matter that WCF sends its payouts by hand and Stripe can't list what is in one.
//
// Never guess: a payment nobody can place goes to "unsorted" with a reason, for a person to look at, and a kind of Stripe
// line this file doesn't know holds the whole day back. Entries carry counts and order numbers, never a name or an address.

export const KINDS = ["gift", "puppy", "dogFee", "store", "event", "training", "unsorted"] as const;
export type Kind = (typeof KINDS)[number];
const LABEL: Record<Kind, string> = {
  gift: "Donations", puppy: "Puppy program donations", dogFee: "Service dog application fees", store: "Store sales",
  event: "Event payments", training: "Training portal payments", unsorted: "Not sorted yet",
};

/** FormAssembly stamps "Form 9 / Conn. 10 / Resp. 48" on everything its forms charge. A new paid form is added here. */
const FORMS: Record<string, Kind> = { "9": "puppy", "10": "gift", "12": "dogFee", "17": "dogFee", "24": "dogFee", "35": "dogFee", "25": "event" };

/** What Stripe says about a payment: the marks WCF's own forms, shop and app leave on it, and its descriptions. */
export interface Marks { createdBy: string[]; appDraft: boolean; texts: string[] }
export type Sorted = { kind: Kind; order?: string; why?: string };

/** The surest mark first: the form it came from, then the app, then what the description says. */
export function sortPayment(m: Marks): Sorted {
  const forms = [...new Set(m.createdBy.filter((x) => /^FormAssembly\b/i.test(x)).map((x) => /\bForm (\d{1,6})\b/.exec(x)?.[1]).filter((x) => x !== undefined))];
  if (forms.length > 1) return { kind: "unsorted", why: "It names more than one form" };
  if (forms.length) return Object.hasOwn(FORMS, forms[0]) ? { kind: FORMS[forms[0]] } : { kind: "unsorted", why: `Form ${forms[0]} isn't on the list of paid forms` };
  if (m.appDraft) return { kind: "dogFee" };
  const said = new Map<Kind, Sorted>();
  for (const t of m.texts) {
    const order = /^Warriors Choice Foundation - Order #?(\d{1,9})\b/i.exec(t)?.[1];
    // Sold as a ticket and a gift in one: only WCF can say how much of it is which.
    if (/\bDog of Honor\b/i.test(t)) return { kind: "unsorted", why: "A ticket and a gift in one payment" };
    if (order) said.set("store", { kind: "store", order });
    else if (/^WCF Service Dog Application Fee\b/i.test(t)) said.set("dogFee", { kind: "dogFee" });
    else if (/\b(Fairways|Gala)\b/i.test(t)) said.set("event", { kind: "event" });
    else if (/\bTraining Portal\b/i.test(t)) said.set("training", { kind: "training" });
    else if (/^Charitable donation\b/i.test(t)) said.set("gift", { kind: "gift" });
  }
  if (said.size === 1) return [...said.values()][0];
  return { kind: "unsorted", why: said.size ? "Its descriptions don't agree" : m.texts.length ? "Its description isn't one the app knows" : "It has no description" };
}

/** One line of Stripe's balance, in cents. `payment` is the charge behind it, for payments, refunds and disputes. */
export interface Line { id: string; type: string; created: number; amount: number; fee: number; net: number; currency: string; payment: { id: string; sorted: Sorted } | null }

const IN = ["charge", "payment"];
const BACK = ["refund", "payment_refund", "payment_failure_refund", "refund_failure", "payment_reversal", "adjustment"];
const FEES = ["stripe_fee", "stripe_fx_fee", "tax_fee"];
const PAYOUT = ["payout", "payout_failure", "payout_cancel"];
/** Stripe lending itself days for an instant payout: money out and back in, never WCF's income or cost. */
const ADVANCE = ["advance", "advance_funding"];

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export const etDay = (seconds: number): string => ET.format(new Date(seconds * 1000));
export const dayAfter = (day: string, n = 1): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** side: which column of the entry. account: a kind of income, Stripe's fees, or the holding account. */
export interface EntryLine { side: "Debit" | "Credit"; account: Kind | "fees" | "holding"; cents: number; says: string }
/** cents is always positive; toBank false = a payout that failed and came back. */
export interface Payout { id: string; toBank: boolean; cents: number }
export interface Unsorted { payment: string; cents: number; why: string }
export type Day =
  | { day: string; ok: true; entry: EntryLine[]; payouts: Payout[]; unsorted: Unsorted[] }
  | { day: string; ok: false; why: string };

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Everything Stripe did on one day (Eastern), as one balanced entry and its payouts. */
export function dayOf(day: string, lines: Line[]): Day {
  const held = (why: string): Day => ({ day, ok: false, why });
  const paid = new Map<Kind, { cents: number; n: number; orders: string[] }>(), back = new Map<Kind, { cents: number; n: number }>();
  const payouts: Payout[] = [], unsorted: Unsorted[] = [];
  let fees = 0, stays = 0;
  for (const l of lines) {
    if (l.currency !== "usd") return held(`A line in another currency (${l.id})`);
    if (![l.amount, l.fee, l.net].every(Number.isSafeInteger) || l.net !== l.amount - l.fee) return held(`A line that doesn't add up (${l.id})`);
    if (ADVANCE.includes(l.type)) { if (l.fee) return held(`An advance with a fee (${l.id})`); continue; }
    fees += l.fee;
    stays -= l.fee;
    if (PAYOUT.includes(l.type)) {
      if (l.amount) payouts.push({ id: l.id, toBank: l.amount < 0, cents: Math.abs(l.amount) });
      continue;
    }
    stays += l.amount;
    if (FEES.includes(l.type)) { fees -= l.amount; continue; }
    const isIn = IN.includes(l.type);
    if (!isIn && !BACK.includes(l.type)) return held(`A kind of Stripe line the app doesn't know: ${l.type.replace(/[^a-z_]/g, "").slice(0, 40)} (${l.id})`);
    if (!l.payment) return held(`A Stripe line with no payment behind it (${l.id})`);
    const { kind, order, why } = l.payment.sorted;
    if (isIn) {
      const p = paid.get(kind) ?? { cents: 0, n: 0, orders: [] };
      paid.set(kind, { cents: p.cents + l.amount, n: p.n + 1, orders: order ? [...p.orders, order] : p.orders });
    } else {
      const b = back.get(kind) ?? { cents: 0, n: 0 };
      back.set(kind, { cents: b.cents + l.amount, n: b.n + 1 });
    }
    if (kind === "unsorted") unsorted.push({ payment: l.payment.id, cents: l.amount, why: why ?? "" });
  }
  const entry: EntryLine[] = [];
  /** Money that adds to an account on the credit side when positive, on the debit side when negative. */
  const put = (account: EntryLine["account"], credit: number, says: string) => { if (credit) entry.push({ side: credit > 0 ? "Credit" : "Debit", account, cents: Math.abs(credit), says }); };
  put("holding", -stays, "Added to the Stripe balance");
  for (const k of KINDS) {
    const p = paid.get(k), b = back.get(k);
    if (p) put(k, p.cents, `${LABEL[k]}, ${many(p.n, "payment")}${p.orders.length ? ` (order${p.orders.length > 1 ? "s" : ""} ${p.orders.slice(0, 20).join(", ")}${p.orders.length > 20 ? " and more" : ""})` : ""}`);
    if (b) put(k, b.cents, `${LABEL[k]}, ${many(b.n, "refund")} or returned payment${b.n === 1 ? "" : "s"}`);
  }
  put("fees", -fees, "Stripe fees");
  if (entry.reduce((s, e) => s + (e.side === "Debit" ? e.cents : -e.cents), 0) !== 0) return held("The day's entry doesn't balance");
  return { day, ok: true, entry, payouts, unsorted };
}
