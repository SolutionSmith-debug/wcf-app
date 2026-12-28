// Sample gifts, donors and thank-yous for localhost (DEV_MOCK=1). Everyone here is made up. Changes last while the dev
// server runs. The answers have the shapes WCF_AppGiving and WCF_MemberGiving send, before the Worker cleans them.

import { addDays } from "../src/lib/time";
import { todayEt } from "./member-data";

/** A refusal the way Salesforce would give it. */
export class MockNo extends Error {
  constructor(public status: 400 | 404 | 409 | 502, public code: string) { super(code); }
}

type Row = Record<string, unknown>;
const thisYear = () => Number(todayEt().slice(0, 4));
const donors: Record<string, { name: string; org: boolean; address: string[] }> = {
  "003SAMPLE0000001": { name: "Sample Member", org: false, address: ["100 Sample Ln", "Jupiter, FL 33458"] },
  "003SAMPLE0000011": { name: "Jesse Example", org: false, address: ["12 Placeholder Ave", "Apt 4", "Tampa, FL 33602"] },
  "003SAMPLE0000012": { name: "Robin Placeholder", org: false, address: [] },
  "001SAMPLE0000013": { name: "Example Family Foundation", org: true, address: ["500 Sample Blvd", "Orlando, FL 32801"] },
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
    byHand: false, problem: null, on: addDays(today, -3), giftOn: `${y}-01-01`, warning: false, doneOn: null, doneBy: null, tracking: null, skipReason: null, ...extra,
  });
  const thanks = [
    thank(301, "003SAMPLE0000001", {}),
    thank(302, "001SAMPLE0000013", { kind: "Personal thank-you", item: null, attention: "Riley Sample", reason: "One gift of $2,500.00", problem: "An organization gave this, so it is yours to thank in person." }),
    thank(303, "003SAMPLE0000012", { warning: true, reason: "One gift of $1,500.00" }),
    thank(304, "003SAMPLE0000011", { kind: "Email", item: null, status: "Done", reason: "First gift, $60.00", doneOn: addDays(today, -2) }),
    thank(305, "003SAMPLE0000011", { status: "Skipped", reason: "$500.00 in 2026", doneOn: addDays(today, -5), doneBy: "Sample Staff", skipReason: "Already thanked" }),
  ];
  const rules: Row[] = [
    { id: "a0YSAMPLE0000401", name: "Coin for $250", kind: "Gift to mail", when: "One gift", minimum: 250, item: "Sample challenge coin", itemCost: 9.5, message: null, active: true, since: `${addDays(today, -10)}T15:00:00Z`, checkedAt: `${today}T10:00:00Z` },
    { id: "a0YSAMPLE0000402", name: "First gift email", kind: "Email", when: "First gift", minimum: 0, item: null, itemCost: null, message: "Thank you for your first gift.\n\nIt helps a warrior take the next step.", active: false, since: null, checkedAt: null },
  ];
  return { gifts, thanks, rules, next: 500 };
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

const thanksData = (): Row => ({
  asOf: new Date().toISOString(), settledDays: 30,
  toDo: s.thanks.filter((t) => t.status === "To do" || t.status === "Could not send").map((t) => ({ ...t, ...who(t.donorId), address: donors[String(t.donorId)]?.address ?? [] })),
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
    return { asOf: now, today, id: q.id, name: d.name, org: d.org, address: d.address, gifts: shown(q.id), records: theirs.map(full), truncated: false };
  }
  if (method === "GET" && path === "thanks") return thanksData();
  if (method === "GET" && path === "rules") return rulesData();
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
      problem: null, on: today, giftOn: null, warning: false, doneOn: null, doneBy: null, tracking: null, skipReason: null,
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
  if (path === "sample") return { ok: true };
  throw new MockNo(404, "not_found");
}
