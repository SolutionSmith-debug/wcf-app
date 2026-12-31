// Made-up merges for local development with DEV_MOCK=1 (localhost only). Every person here is invented. Answers have the
// same shape as WCF_AppMerge's, so they go through the same checks as the real thing.

import { mockMergeApproved, mockMergeDone, mockMergeRequest, mockMergeWithdrawn } from "./approvals-mock";
import { mockPerson } from "./mock";
import type { MergeAsk, MergeState, PickKey, Side, Why } from "./merge-types";
import { SalesforceError } from "./salesforce";

const DAY = 86_400_000;
const ME = "Sample Staff", LEAD = "Sample Program Lead";
const day = (ago: number) => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);
const at = (ago: number) => new Date(Date.now() - ago * DAY).toISOString();
const refuse = (code: string): never => { throw new SalesforceError("bad_request", "rejected", code); };
const missing = (): never => { throw new SalesforceError("not_found", "not found"); };

interface P {
  added: number; source: string | null; status: string | null; rank: number; volunteer?: string; consent?: string; noContact?: string[];
  facts: Partial<Record<PickKey, string>>; counts: Record<string, number>;
}
const PEOPLE: Record<string, P> = {
  "003SAMPLE0000001": { added: 40, source: "Resiliency interest form", status: "Awaiting Cohort", rank: 5, consent: "Consented",
    facts: { name: "Jordan Reyes", email: "jordan.reyes@example.com", mobile: "(555) 010-2231", birthdate: "1988-04-12", address: "14 Sample Rd, Clarksville, TN 37040" }, counts: { checkins: 1, activity: 5 } },
  "003SAMPLE0000032": { added: 12, source: "Event sign-up", status: null, rank: 0, volunteer: "Active",
    facts: { name: "Jordan Reyes", email: "j.reyes@example.com", mobile: "555-010-2231" }, counts: { events: 2, hours: 1, activity: 1 } },
  "003SAMPLE0000002": { added: 130, source: "Resiliency interest form", status: "Enrolled", rank: 6, consent: "Consented",
    facts: { name: "Dana Whitfield", email: "dana.w@example.com", mobile: "(555) 010-8812", address: "9 Example Ave, Fayetteville, NC 28301" }, counts: { classes: 1, checkins: 4, files: 1, activity: 9 } },
  "003SAMPLE0000033": { added: 60, source: "Volunteer form", status: null, rank: 0, facts: { name: "Dana Whitfeild", mobile: "(555) 010-8812" }, counts: { events: 1 } },
  "003SAMPLE0000003": { added: 9, source: "Service dog application", status: null, rank: 0, facts: { name: "Marcus Bell", email: "mbell@example.com", mobile: "(555) 010-4410" }, counts: { applications: 1, files: 3 } },
  "003SAMPLE0000034": { added: 3, source: "Website form", status: null, rank: 0, facts: { name: "Marc Bell", email: "mbell@example.com" }, counts: { activity: 1 } },
  "003SAMPLE0000005": { added: 25, source: "Service dog application", status: "Intake Invited", rank: 2, consent: "Consented",
    facts: { name: "Tom Okafor", email: "tokafor@example.com", mobile: "(555) 010-5567", birthdate: "1979-11-02", address: "220 Sample Ln, Nashville, TN 37203" }, counts: { applications: 1, files: 4, activity: 3 } },
  "003SAMPLE0000031": { added: 210, source: "Donation form", status: null, rank: 0, volunteer: "Prospective", noContact: ["DoNotCall"],
    facts: { name: "Thomas Okafor", email: "thomas.okafor@example.com", mobile: "555 010 5567", home: "(555) 010-9921", address: "220 Sample Lane, Nashville, TN 37203" }, counts: { gifts: 2, events: 1, activity: 2 } },
};
const TWINS: [string, string, Why[]][] = [
  ["003SAMPLE0000001", "003SAMPLE0000032", ["same_phone", "same_name"]], ["003SAMPLE0000003", "003SAMPLE0000034", ["same_email"]],
  ["003SAMPLE0000005", "003SAMPLE0000031", ["same_phone"]], ["003SAMPLE0000002", "003SAMPLE0000033", ["same_phone"]],
];
const LOOKALIKES: Record<string, number> = { "003SAMPLE0000005": 2, "003SAMPLE0000003": 1 };
const KEYS: PickKey[] = ["name", "email", "mobile", "home", "work", "birthdate", "address"];

interface M {
  id: string; ref: string; state: MergeState; keep: string; gone: string; picks: Partial<Record<PickKey, Side>>; reason: string; by: string; asked: number;
  approved?: number; approvedBy?: string; merged?: number; mergedBy?: string; undone?: number; undoneBy?: string; undoReason?: string;
}
let seq = 9003;
const seed = (): M[] => [
  { id: "a0XSAMPLE0009001", ref: "MRG-0012", state: "approved", keep: "003SAMPLE0000001", gone: "003SAMPLE0000032", picks: {}, reason: "Same mobile number, confirmed on a call (sample).", by: ME, asked: 2, approved: 1 },
  { id: "a0XSAMPLE0009002", ref: "MRG-0013", state: "waiting", keep: "003SAMPLE0000003", gone: "003SAMPLE0000034", picks: {}, reason: "Same email, and they told us about both forms (sample).", by: "Sample Coordinator", asked: 1 },
  { id: "a0XSAMPLE0009003", ref: "MRG-0009", state: "merged", keep: "003SAMPLE0000002", gone: "003SAMPLE0000033", picks: {}, reason: "Same number, name typed wrong on the volunteer form (sample).", by: ME, asked: 8, approved: 7, merged: 6, mergedBy: ME },
];
let rows: M[] = seed();
export function resetMergeMock(): void { rows = seed(); seq = 9003; }

/** Every sample merge, after what was decided in Approvals: a yes opens it, a request withdrawn closes it. */
const all = (): M[] => {
  for (const m of rows) if ((m.state === "waiting" || m.state === "approved") && mockMergeWithdrawn(m.id)) m.state = "withdrawn";
  for (const m of rows) {
    const by = m.state === "waiting" ? mockMergeApproved(m.id) : null;
    if (by) Object.assign(m, { state: "approved", approved: 0, approvedBy: by });
  }
  return rows;
};
const nameOf = (id: string) => PEOPLE[id]?.facts.name ?? "Unknown person";
/** A record that was merged into another one is gone until the merge is undone. */
const isGone = (id: string) => rows.some((m) => m.state === "merged" && m.gone === id);
const twin = (a: string, b: string) => TWINS.find((t) => (t[0] === a && t[1] === b) || (t[0] === b && t[1] === a));
const openOne = (a: string, b: string, except?: string) => all().find((m) => m.id !== except && ["waiting", "approved"].includes(m.state) && [m.keep, m.gone].some((x) => x === a || x === b));
const digits = (s: string | undefined) => (s ?? "").replace(/\D/g, "");

function compared(keep: string, gone: string, picks: M["picks"]) {
  const a = PEOPLE[keep].facts, b = PEOPLE[gone].facts;
  return KEYS.flatMap((key) => {
    const x = a[key] ?? null, y = b[key] ?? null;
    if (!x && !y) return [];
    const same = !!x && !!y && (["mobile", "home", "work"].includes(key) ? digits(x) === digits(y) : x.toLowerCase() === y.toLowerCase());
    return [{ key, keep: x, gone: y, same, pick: !y ? "keep" : !x ? "gone" : picks[key] ?? "keep" }];
  });
}
function side(id: string) {
  const p = PEOPLE[id];
  return { id, name: nameOf(id), added: day(p.added), source: p.source, imported: false, status: p.status, participation: null, consent: p.consent ?? null, volunteer: p.volunteer ?? null,
    noContact: p.noContact ?? [], counts: p.counts };
}
function compare(keep: string, gone: string, picks: M["picks"], except?: string) {
  const a = PEOPLE[keep], b = PEOPLE[gone], t = twin(keep, gone);
  const further = a.rank > b.rank ? "keep" : b.rank > a.rank ? "gone" : null;
  return {
    keep: side(keep), gone: side(gone), rows: compared(keep, gone, picks), why: t?.[2] ?? [],
    refusal: openOne(keep, gone, except) ? "already_asked" : !t ? "no_match" : further === "gone" ? "keep_other" : null, openId: openOne(keep, gone, except)?.id ?? null,
    keepReasons: further === "keep" ? ["further_along"] : [], goneReasons: further === "gone" ? ["further_along"] : [],
    warnings: [...(b.noContact?.length ? ["no_contact"] : []), ...(b.volunteer ? ["household"] : [])],
    carries: [...(b.volunteer && !a.volunteer ? ["Volunteer Status"] : []), ...(b.noContact?.length ? ["Do Not Call"] : []), ...(b.facts.email && a.facts.email && b.facts.email !== a.facts.email ? ["Alternate Email"] : [])],
    seen: "a".repeat(64),
  };
}

export function mockMergePerson(id: string): unknown {
  const { person } = mockPerson(id);
  if (isGone(id)) missing();
  const matches = TWINS.filter((t) => t[0] === id || t[1] === id).map((t) => (t[0] === id ? t[1] : t[0])).filter((x) => !isGone(x)).map((x) => {
    const p = PEOPLE[x];
    return { id: x, name: nameOf(x), added: day(p.added), source: p.source, imported: false, why: twin(id, x)![2], email: p.facts.email ?? null, phone: p.facts.mobile ?? null,
      city: p.facts.address ? "Nashville, TN" : null, status: p.status };
  });
  return {
    asOf: new Date().toISOString(), person: { id, name: person.name }, matches, more: 0, lookalikes: LOOKALIKES[id] ?? 0,
    merges: all().filter((m) => m.keep === id || m.gone === id).map((m) => ({
      id: m.id, ref: m.ref, state: m.state, kept: m.keep === id, otherName: nameOf(m.keep === id ? m.gone : m.keep), on: at(m.undone ?? m.merged ?? m.asked),
    })),
  };
}

export function mockPair(keep: string, gone: string): unknown {
  if (!PEOPLE[keep] || !PEOPLE[gone] || isGone(keep) || isGone(gone)) missing();
  return { asOf: new Date().toISOString(), state: "new", open: true, decider: null, anyAdmin: true, own: true, blocked: null, compare: compare(keep, gone, {}) };
}

/** Asked under this person's own name, or under the login they share, as Salesforce sees it. */
const mine = (m: M, me: string) => m.by === me || m.by === ME;

function find(id: string): M {
  return all().find((m) => m.id === id) ?? missing();
}
export function mockOneMerge(me: string, id: string): unknown {
  const m = find(id);
  const before = m.state === "waiting" || m.state === "approved";
  const n = Object.values(PEOPLE[m.gone].counts).reduce((a, b) => a + b, 0);
  return {
    asOf: new Date().toISOString(), id: m.id, ref: m.ref, state: m.state, open: true, decider: null, anyAdmin: true, own: mine(m, me), blocked: null, keepId: m.keep, keepName: nameOf(m.keep), goneId: m.state === "merged" ? null : m.gone, goneName: nameOf(m.gone),
    askedBy: m.by, askedOn: at(m.asked), canMerge: m.state === "approved" && mine(m, me), canUndo: m.state === "merged",
    request: { id: "a0XSAMPLE0001006", ref: "APR-01006", reason: m.reason, note: null, decidedBy: m.approved === undefined ? null : m.approvedBy ?? LEAD, decidedOn: m.approved === undefined ? null : at(m.approved), expiresOn: m.approved === undefined ? null : day(m.approved - 7) },
    ...(before ? { compare: compare(m.keep, m.gone, m.picks, m.id), changed: false }
      : { rows: compared(m.keep, m.gone, m.picks), moved: n, notesFull: false, mergedOn: m.merged === undefined ? null : at(m.merged), mergedBy: m.mergedBy }),
    ...(m.state === "undone" ? { undo: { on: at(m.undone!), by: m.undoneBy, reason: m.undoReason, moved: n, remade: false, left: [], kept: [], notFilled: [] } } : {}),
  };
}

export function mockAskMerge(me: string, ask: MergeAsk): unknown {
  if (!PEOPLE[ask.keep] || !PEOPLE[ask.gone]) missing();
  const no = compare(ask.keep, ask.gone, ask.picks).refusal;
  if (no) refuse(no);
  const m: M = { id: `a0XSAMPLE000${++seq}`, ref: `MRG-00${seq - 8990}`, state: "waiting", keep: ask.keep, gone: ask.gone, picks: ask.picks, reason: ask.reason, by: me, asked: 0 };
  rows.push(m);
  mockMergeRequest(me, m.id, { type: "merge", title: `Merge two records for ${nameOf(ask.keep)} (sample)`, reason: ask.reason, before: "Two records for one person.", after: "One record.",
    evidence: "Both records are side by side on the merge page.", recovery: "A copy of both records is saved before the merge.", touches: 3 });
  return mockOneMerge(me, m.id);
}
export function mockRunMerge(me: string, id: string): unknown {
  const m = find(id);
  if (m.state === "merged" || m.state === "undone") refuse("already_done");
  if (m.state !== "approved") refuse("not_approved");
  Object.assign(m, { state: "merged", merged: 0, mergedBy: me });
  mockMergeDone(m.id, me);
  return mockOneMerge(me, id);
}
export function mockUndoMerge(me: string, id: string, reason: string): unknown {
  const m = find(id);
  if (m.state !== "merged") refuse("not_merged");
  Object.assign(m, { state: "undone", undone: 0, undoneBy: me, undoReason: reason });
  return mockOneMerge(me, id);
}
