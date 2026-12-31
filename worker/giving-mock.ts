// Sample gifts, donors and thank-yous for localhost (DEV_MOCK=1). Everyone here is made up. Changes last while the dev
// server runs. The answers have the shapes WCF_AppGiving and WCF_MemberGiving send, before the Worker cleans them.

import { fullDay } from "../src/lib/format";
import { exact } from "../src/lib/giving";
import { addDays } from "../src/lib/time";
import { todayEt } from "./member-data";
import { sampleOnce } from "./save-key";

/** A refusal the way Salesforce would give it. */
export class MockNo extends Error {
  constructor(public status: 400 | 404 | 409 | 502, public code: string) { super(code); }
}

type Row = Record<string, unknown>;
const thisYear = () => Number(todayEt().slice(0, 4));
/** cant: why they can't be emailed. first: how an email would greet them. */
const donors: Record<string, { name: string; org: boolean; address: string[]; first: string | null; cant: string | null }> = {
  "003SAMPLE0000001": { name: "Sample Member", org: false, address: ["100 Sample Ln", "Jupiter, FL 33458"], first: "Sample", cant: null },
  "003SAMPLE0000011": { name: "Jesse Example", org: false, address: ["12 Placeholder Ave", "Apt 4", "Tampa, FL 33602"], first: "Jesse", cant: null },
  "003SAMPLE0000012": { name: "Robin Placeholder", org: false, address: [], first: "Robin", cant: "no_email" },
  "001SAMPLE0000013": { name: "Example Family Foundation", org: true, address: ["500 Sample Blvd", "Orlando, FL 32801"], first: null, cant: "no_contact" },
};

function start() {
  const y = thisYear(), today = todayEt();
  let n = 0;
  const gift = (donorId: string, on: string, amount: number, extra: Row = {}): Row => ({
    id: `006SAMPLE${String(++n).padStart(7, "0")}`, record: `${donors[donorId].name} Donation`, donorId, on, kind: "Gift", amount, refunded: 0, value: 0,
    goods: false, description: null, campaign: null, what: "Gift", answered: false, asks: false, problem: null, ...extra,
  });
  const gifts = [
    gift("003SAMPLE0000001", `${y - 1}-06-11`, 75),
    gift("003SAMPLE0000011", `${y - 1}-11-08`, 350, { record: "Jesse Example Dinner Table", campaign: "Sample Gala", what: "check", asks: true }),
    gift("003SAMPLE0000001", `${y}-01-01`, 250),
    gift("003SAMPLE0000001", addDays(today, -40) < `${y}-01-01` ? `${y}-01-01` : addDays(today, -40), 50, { kind: "Recurring gift" }),
    gift("003SAMPLE0000001", `${y}-01-02`, 0, { kind: "In-Kind Gift", goods: true, description: "Two dog crates and a case of training treats" }),
    gift("003SAMPLE0000011", `${y}-01-03`, 500, { record: "Jesse Example Gala Dinner", campaign: "Sample Gala", what: "Part gift", answered: true, value: 120.5 }),
    gift("003SAMPLE0000011", `${y}-01-01`, 900, { record: "Jesse Example Golf Foursome", campaign: "Sample Golf Outing", what: "check", asks: true }),
    gift("003SAMPLE0000011", `${y}-01-02`, 100, { refunded: 40, amount: 60 }),
    gift("003SAMPLE0000012", `${y}-01-02`, 1500, { record: "Robin Placeholder", what: "check", asks: true }),
    gift("003SAMPLE0000012", `${y}-01-01`, 25, { problem: "refunded", amount: 0, refunded: 25 }),
    gift("001SAMPLE0000013", `${y}-01-02`, 2500, { kind: "Grant" }),
    gift("001SAMPLE0000013", `${y}-01-03`, 0, { record: "Example Family Foundation Donation", problem: "no_amount", asks: true }),
  ];
  const thank = (k: number, donorId: string, extra: Row): Row => ({
    id: `a0XSAMPLE${String(k).padStart(7, "0")}`, kind: "Gift to mail", status: "To do", donorId, attention: null, item: "Sample challenge coin", reason: "One gift of $250.00",
    byHand: false, problem: null, on: addDays(today, -3), giftOn: `${y}-01-01`, giftId: null, warning: false, doneOn: null, doneBy: null, tracking: null, skipReason: null, subject: null, ...extra,
  });
  const about = (donorId: string, amount: number) => gifts.find((g) => g.donorId === donorId && g.amount === amount)!.id;
  const thanks = [
    thank(301, "003SAMPLE0000001", { giftId: about("003SAMPLE0000001", 250) }),
    thank(302, "001SAMPLE0000013", { kind: "Personal thank-you", item: null, giftId: about("001SAMPLE0000013", 2500), giftOn: `${y}-01-02`, attention: "Riley Sample", reason: "One gift of $2,500.00", problem: "An organization gave this, so it is yours to thank in person." }),
    thank(306, "003SAMPLE0000011", { kind: "Personal thank-you", item: null, reason: "One gift of $500.00", giftId: about("003SAMPLE0000011", 500), giftOn: `${y}-01-03` }),
    thank(303, "003SAMPLE0000012", { warning: true, reason: "One gift of $1,500.00", giftId: about("003SAMPLE0000012", 1500), giftOn: `${y}-01-02` }),
    thank(304, "003SAMPLE0000011", { kind: "Email", item: null, status: "Done", reason: "First gift, $60.00", doneOn: addDays(today, -2) }),
    thank(305, "003SAMPLE0000011", { status: "Skipped", reason: "$500.00 in 2026", doneOn: addDays(today, -5), doneBy: "Sample Staff", skipReason: "Already thanked" }),
  ];
  const rules: Row[] = [
    { id: "a0YSAMPLE0000401", name: "Coin for $250", kind: "Gift to mail", when: "One gift", minimum: 250, item: "Sample challenge coin", itemCost: 9.5, subject: null, message: null, active: true, since: `${addDays(today, -10)}T15:00:00Z`, checkedAt: `${today}T10:00:00Z` },
    { id: "a0YSAMPLE0000402", name: "First gift email", kind: "Email", when: "First gift", minimum: 0, item: null, itemCost: null, subject: "Your first gift", message: "Thank you for your first gift.\n\nIt helps a warrior take the next step.", active: false, since: null, checkedAt: null },
  ];
  const saved: Row[] = [
    { id: "a0ZSAMPLE0000601", name: "Gear for the dogs", subject: "Your gift is already at work", message: "The gear you sent went straight to the kennel.\n\nThank you for looking after our dogs.", removed: false },
    { id: "a0ZSAMPLE0000602", name: "After an event", subject: "It was good to have you with us", message: "Thank you for coming, and for giving.\n\nWe hope to see you at the next one.", removed: false },
  ];
  return { gifts, thanks, rules, saved, next: 500 };
}
let s = start();
export function resetGivingMock(): void { s = start(); }

const who = (id: unknown): Row => {
  const d = donors[String(id)];
  return { donor: d?.name ?? "Unknown donor", org: d?.org ?? false };
};
const full = (g: Row): Row => ({ ...g, ...who(g.donorId) });
const counts = (g: Row): boolean => !g.problem && !g.goods && (g.amount as number) > 0 && (g.what === "Gift" || g.what === "Part gift");
const shown = (id: string): Row[] => s.gifts.filter((g) => g.donorId === id && (counts(g) || (g.goods && g.what === "Gift")))
  .sort((a, b) => String(a.on).localeCompare(String(b.on)))
  .map((g) => ({ on: g.on, kind: g.kind, amount: g.amount, refunded: g.refunded, part: g.what === "Part gift", value: g.value, goods: g.goods, description: g.description }));

/** The gifts an email can name, newest first, with the sentence for each (WCF_Thanks.says). */
const thankable = (id: string): Row[] => s.gifts.filter((g) => g.donorId === id && (counts(g) || (g.goods && g.what === "Gift")))
  .sort((a, b) => String(b.on).localeCompare(String(a.on)))
  .map((g) => {
    const amount = g.amount as number, value = g.value as number, onDay = ` on ${fullDay(String(g.on))}.`;
    return {
      id: g.id, on: g.on, amount: amount - value, goods: g.goods, thankedOn: g.thankedOn ?? null,
      says: g.goods ? `Thank you for the goods you donated${onDay}`
        : value > 0 ? `Thank you for your payment of ${exact(amount)}, which included a gift of ${exact(amount - value)},${onDay}` : `Thank you for your gift of ${exact(amount)}${onDay}`,
    };
  });
/** The gift an email names, when the page still shows it as it is. */
const named = (b: Row): Row | null => {
  if (!b.gift) return null;
  const g = thankable(String(b.donor)).find((x) => x.id === b.gift && x.says === b.says);
  if (!g) throw new MockNo(409, "gift_changed");
  return g;
};
const cant = (id: string): string | null => (donors[id].org ? "no_contact" : shown(id).length === 0 ? "no_gift" : donors[id].cant);
/** Sample email addresses and phone numbers, only to find someone by. */
const reach: Record<string, { email: string; phone: string }> = {
  "003SAMPLE0000001": { email: "sample.member@example.org", phone: "5615550101" }, "003SAMPLE0000011": { email: "jesse@example.org", phone: "8135550111" },
};
function find(q: string): Row {
  const term = q.toLowerCase(), words = term.split(/\s+/), digits = /^[0-9 ()+./-]+$/.test(term) ? term.replace(/\D/g, "") : "";
  const people = Object.entries(donors).flatMap(([id, d]) => {
    const parts = d.name.toLowerCase().split(/[\s-]+/), at = reach[id];
    const by = words.every((w) => parts.some((p) => p.startsWith(w))) ? "name"
      : at && term.length > 1 && at.email.split(/[^a-z0-9]+/).some((p) => p.startsWith(term)) ? "email"
      : at && digits.length > 1 && [at.phone, at.phone.slice(-7), at.phone.slice(-4)].some((p) => p.startsWith(digits)) ? "phone" : null;
    const last = thankable(id)[0];
    return by ? [{
      id, name: d.name, org: d.org, place: d.address.at(-1)?.replace(/ \d{5}$/, "") ?? null, by, waiting: s.gifts.filter((g) => g.donorId === id && g.asks).length, cantEmail: cant(id),
      last: last ? { on: last.on, amount: last.amount, goods: last.goods } : null,
    }] : [];
  });
  return { people };
}

export function mockMemberGiving(contactId: string): Row {
  const d = donors[contactId];
  // The second sample member hasn't given.
  return { contactId, name: d?.name ?? "Dana Sample", address: d?.address ?? [], gifts: d ? shown(contactId) : [] };
}

const toSort = (): Row[] => s.gifts.filter((g) => g.asks).sort((a, b) => String(a.on).localeCompare(String(b.on)));
/** What the Development overview says is waiting: the same payments and thank-yous these pages list. */
export const sampleWaiting = () => ({
  unsorted: { count: toSort().length, amount: toSort().reduce((t, g) => t + (g.amount as number), 0) },
  thanksToDo: s.thanks.filter((t) => t.status === "To do" || t.status === "Could not send").length,
});

/** On an organization's gift it is the person named on it. */
const writeTo = (t: Row): Row => {
  const d = donors[String(t.donorId)], named = d?.org && t.attention;
  return { firstName: named ? String(t.attention).split(" ")[0] : d?.first ?? null, cantEmail: named ? null : d?.cant ?? null };
};
const savedData = (): Row => ({ saved: s.saved.filter((x) => !x.removed).sort((a, b) => String(a.name).localeCompare(String(b.name))) });
const thanksData = (): Row => ({
  asOf: new Date().toISOString(), settledDays: 30,
  toDo: s.thanks.filter((t) => t.status === "To do" || t.status === "Could not send").map((t) => ({ ...t, ...who(t.donorId), address: donors[String(t.donorId)]?.address ?? [], ...writeTo(t) })),
  settled: s.thanks.filter((t) => t.status === "Done" || t.status === "Skipped").map((t) => ({ ...t, ...who(t.donorId) })),
});
const rulesData = (): Row => ({ asOf: new Date().toISOString(), today: todayEt(), canChange: true, rules: s.rules });

export async function mockGiving(method: "GET" | "POST", path: string, q: Record<string, string>, b: Row): Promise<unknown> {
  const now = new Date().toISOString(), today = todayEt();
  if (method === "GET" && path === "donors") {
    const mine = s.gifts.filter((g) => String(g.on).startsWith(q.year));
    const rows = Object.keys(donors).map((id) => {
      const theirs = mine.filter((g) => g.donorId === id), ok = theirs.filter((g) => !g.asks && (counts(g) || g.goods));
      return { id, name: donors[id].name, org: donors[id].org, gifts: ok.length, waiting: theirs.filter((g) => g.asks).length, total: ok.reduce((t, g) => t + (g.amount as number) - (g.value as number), 0) };
    }).filter((d) => d.gifts || d.waiting).sort((x, y) => y.total - x.total);
    return { asOf: now, today, year: Number(q.year), donors: rows, toCheck: toSort().map(full), truncated: false };
  }
  if (method === "GET" && path === "donor") {
    const d = donors[q.id];
    if (!d) throw new MockNo(404, "not_found");
    const theirs = s.gifts.filter((g) => g.donorId === q.id).sort((x, y) => String(y.on).localeCompare(String(x.on)));
    return { asOf: now, today, id: q.id, name: d.name, org: d.org, address: d.address, firstName: d.first, cantEmail: cant(q.id), thankable: thankable(q.id), gifts: shown(q.id), records: theirs.map(full), truncated: false };
  }
  if (method === "GET" && path === "thanks") return thanksData();
  if (method === "GET" && path === "rules") return rulesData();
  if (method === "GET" && path === "saved") return savedData();
  if (path === "find") return find(String(b.q));
  if (path === "answer") {
    const g = s.gifts.find((x) => x.id === b.id);
    if (!g) throw new MockNo(404, "not_found");
    if (b.what === "Part gift" && (b.value as number) > (g.amount as number)) throw new MockNo(400, "value_too_big");
    g.what = b.what === "" ? "check" : b.what;
    g.answered = b.what !== "";
    g.value = b.value ?? 0;
    g.asks = g.what === "check" || (g.problem === "no_amount" && g.what !== "Not a gift");
    return { ok: true };
  }
  if (path === "thanks") {
    const t = s.thanks.find((x) => x.id === b.id);
    if (!t) throw new MockNo(404, "not_found");
    const open = t.status === "To do" || t.status === "Could not send";
    if (b.step === "undo" ? open || (t.status === "Done" && t.kind === "Email") : !open) throw new MockNo(409, "bad_state");
    const undo = b.step === "undo";
    Object.assign(t, {
      status: undo ? "To do" : b.step === "done" ? "Done" : "Skipped", doneOn: undo ? null : today, doneBy: undo ? null : "Sample Staff",
      tracking: b.tracking ?? null, skipReason: b.reason ?? null,
    });
    return thanksData();
  }
  if (path === "add") {
    if (!donors[String(b.donor)]) throw new MockNo(404, "not_found");
    s.thanks.unshift({
      id: `a0XSAMPLE${String(++s.next).padStart(7, "0")}`, kind: b.kind, status: "To do", donorId: b.donor, attention: null, item: b.item ?? null, reason: "Added by staff", byHand: true,
      problem: null, on: today, giftOn: null, giftId: null, warning: false, doneOn: null, doneBy: null, tracking: null, skipReason: null, subject: null,
    });
    return { ok: true };
  }
  if (path === "rule") {
    const old = s.rules.find((r) => r.id === b.id);
    if (b.id && !old) throw new MockNo(404, "not_found");
    const same = old?.active && old.kind === b.kind && old.when === b.when && old.minimum === b.minimum;
    const since = b.active ? (same ? old.since : now) : (old?.since ?? null);
    const r = { ...b, id: old?.id ?? `a0YSAMPLE${String(++s.next).padStart(7, "0")}`, since, checkedAt: same && b.active ? old.checkedAt : null };
    if (old) Object.assign(old, r); else s.rules.push(r);
    return rulesData();
  }
  if (path === "saved") {
    const old = s.saved.find((x) => x.id === b.id);
    if (b.id && !old) throw new MockNo(404, "not_found");
    const { key, ...rest } = b;
    if (old) Object.assign(old, rest);
    else sampleOnce("thanks", key as string | null, () => s.saved.push({ ...rest, id: `a0ZSAMPLE${String(++s.next).padStart(7, "0")}`, removed: false }));
    return savedData();
  }
  if (path === "note") {
    const d = donors[String(b.donor)], about = d ? named(b) : null;
    const t = b.thanks ? s.thanks.find((x) => x.id === b.thanks)
      : about && s.thanks.find((x) => x.donorId === b.donor && x.giftId === about.id && x.kind !== "Gift to mail" && (x.status === "To do" || x.status === "Could not send"));
    if (!d || (b.thanks && !t)) throw new MockNo(404, "not_found");
    sampleOnce("thanks", b.key as string | null, () => {
      if (t && t.status !== "To do" && t.status !== "Could not send") throw new MockNo(409, "bad_state");
      const no = t ? writeTo(t).cantEmail : d.cant;
      if (no) throw new MockNo(400, String(no));
      const sorted = about && s.gifts.find((g) => g.id === about.id);
      if (sorted) sorted.thankedOn = today;
      const sent = { kind: "Email", status: "Done", subject: b.subject, doneOn: today, doneBy: "Sample Staff" };
      if (t) Object.assign(t, sent);
      else s.thanks.unshift({
        id: `a0XSAMPLE${String(++s.next).padStart(7, "0")}`, donorId: b.donor, attention: null, item: null, byHand: true, problem: null, on: today,
        reason: !about ? "Written by staff" : `${about.goods ? "Donated goods" : `Gift of ${exact(about.amount as number)}`}, ${fullDay(String(about.on))}`,
        giftOn: about?.on ?? null, giftId: about?.id ?? null, warning: false, tracking: null, skipReason: null, ...sent,
      });
      return true;
    });
    return thanksData();
  }
  if (path === "sample") {
    named(b);
    return { ok: true };
  }
  throw new MockNo(404, "not_found");
}
