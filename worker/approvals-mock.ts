// Made-up staff approvals for local development with DEV_MOCK=1 (localhost only). Every name here is invented.
// The rules behave like Salesforce's (WCF_Approvals), closely enough to try every screen.

import { SalesforceError } from "./salesforce";
import { REQUIRED, type ApprovalAsk, type ApprovalType } from "./approvals-types";

interface Rule { key: ApprovalType; label: string; approver: string | null; alternate: string | null; anyAdmin?: boolean; second: "Never" | "Always" | "If clinical data"; secondApprover: string | null; max: number | null; days: number; status: "Recommended" | "Ratified"; basis: string | null; requirements: string | null }
interface Req {
  id: string; ref: string; type: ApprovalType; status: string; title: string; reason: string; ask: ApprovalAsk; by: string; on: number;
  first: { by: string; on: number } | null; second: { by: string; on: number } | null; decidedBy: string | null; decidedOn: number | null; note: string | null;
  expires: string | null; done: { by: string; on: number; evidence: string } | null; boardItemId: string | null; mergeId?: string;
}

const DAY = 86_400_000;
const ME = "Sample Staff";
/** Who counts as an admin in the sample data (Salesforce: WCF_Admins). */
const ADMINS = [ME, "Sample Program Lead"];
let rules: Rule[] = [];
let reqs: Req[] = [];
let seq = 1010;
let made = false;

const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Name the approver and second person of one kind of request, for a test. */
export function setMockApprovers(key: ApprovalType, names: Partial<Pick<Rule, "approver" | "alternate" | "anyAdmin" | "second" | "secondApprover">>): void {
  ready();
  Object.assign(rules.find((r) => r.key === key)!, names);
}

export function resetApprovalsMock(): void {
  made = true;
  const now = Date.now();
  rules = [
    { key: "message", label: "Group message", approver: null, alternate: null, anyAdmin: true, second: "Never", secondApprover: null, max: null, days: 14, status: "Recommended",
      basis: "leadership review, Dec 21 2026 (sample)", requirements: "Exact wording, who gets it and how many people." },
    { key: "claim", label: "Program or marketing claim", approver: null, alternate: null, anyAdmin: true, second: "Never", secondApprover: null, max: null, days: 30, status: "Recommended",
      basis: "leadership review, Dec 21 2026 (sample)", requirements: "The claim exactly as it will appear, and the evidence for it." },
    { key: "k9cost", label: "K9 operating cost", approver: null, alternate: null, anyAdmin: true, second: "Never", secondApprover: null, max: 500, days: 14, status: "Recommended",
      basis: "leadership review, Dec 21 2026 (sample)", requirements: "Amount and what it pays for. Payments themselves stay with Finance." },
    { key: "export", label: "Personal-data export", approver: null, alternate: null, second: "If clinical data", secondApprover: null, max: null, days: 7, status: "Recommended",
      basis: "leadership review, Dec 21 2026 (sample)", requirements: "Purpose, the least data needed, who receives it and how it is sent securely." },
    { key: "merge", label: "Record merge", approver: null, alternate: null, anyAdmin: true, second: "Never", secondApprover: null, max: null, days: 7, status: "Recommended",
      basis: "leadership review, Dec 21 2026 (sample)", requirements: "Matching evidence and how to undo it." },
  ];
  const mk = (n: number, type: ApprovalType, by: string, daysAgo: number, ask: Partial<ApprovalAsk> & { title: string; reason: string }): Req => ({
    id: `a0XSAMPLE${String(1000000 + n).slice(-7)}`, ref: `APR-${String(n).padStart(5, "0")}`, type, status: "Waiting", title: ask.title, reason: ask.reason,
    ask: { type, ...ask }, by, on: now - daysAgo * DAY, first: null, second: null, decidedBy: null, decidedOn: null, note: null, expires: null, done: null, boardItemId: null,
  });
  const r1 = mk(1001, "message", "Sample Trainer", 1, { title: "January class reminder (sample)", reason: "Reminds the January class of their first session.",
    after: "Sample wording. Your class starts Monday at 7 PM ET. Your Zoom link is in your member page.", audience: "January class (sample)", touches: 18 });
  const r2 = mk(1002, "export", ME, 2, { title: "Outcome counts for a partner report (sample)", reason: "Quarterly partner report.",
    purpose: "Program evaluation", scope: "Counts only, no names or contact details", audience: "Partner clinic (sample)", delivery: "Encrypted share link, 7 days", touches: 40 });
  const r3 = mk(1003, "k9cost", "Sample Trainer", 4, { title: "Vet surgery for a program dog (sample)", reason: "Urgent care recommended by the vet.", amount: 1200 });
  r3.status = "Awaiting board"; r3.decidedBy = "Sample Program Lead"; r3.decidedOn = now - 3 * DAY; r3.note = "Above the staff limit."; r3.boardItemId = "a0XSAMPLE0002004";
  const r4 = mk(1004, "claim", ME, 6, { title: "Website line about graduates (sample)", reason: "Homepage refresh.",
    after: "Sample claim. Most graduates say they would recommend the program to another veteran.", evidence: "Sample survey summary", audience: "Website" });
  r4.status = "Approved"; r4.first = { by: "Sample Program Lead", on: now - 5 * DAY }; r4.decidedBy = "Sample Program Lead"; r4.decidedOn = now - 5 * DAY; r4.expires = ymd(now + 25 * DAY);
  const r5 = mk(1005, "merge", "Sample Coordinator", 20, { title: "Two records for one person (sample)", reason: "Same person entered twice.",
    before: "Two Contacts", after: "One Contact", evidence: "Same email and phone", recovery: "Recycle bin for 15 days", touches: 2 });
  r5.status = "Done"; r5.first = { by: ME, on: now - 19 * DAY }; r5.decidedBy = ME; r5.decidedOn = now - 19 * DAY; r5.expires = ymd(now - 12 * DAY);
  r5.done = { by: "Sample Coordinator", on: now - 18 * DAY, evidence: "Merged in Salesforce" };
  // Two merges the app carries out itself (worker/merge-mock.ts).
  const merge = { reason: "Same mobile number, confirmed on a call (sample).", before: "Two records for one person, added at different times.", evidence: "What matches: same phone, same name.",
    recovery: "A copy of both records is saved before the merge." };
  const r6 = mk(1006, "merge", ME, 2, { ...merge, title: "Merge two records for Jordan Reyes (sample)", after: "One record: the older one stays.", touches: 6 });
  r6.status = "Approved"; r6.first = { by: "Sample Program Lead", on: now - DAY }; r6.decidedBy = "Sample Program Lead"; r6.decidedOn = now - DAY; r6.expires = ymd(now + 6 * DAY);
  r6.mergeId = "a0XSAMPLE0009001";
  const r7 = mk(1007, "merge", "Sample Coordinator", 1, { ...merge, title: "Merge two records for Marcus Bell (sample)", after: "One record: the older one stays.", touches: 3 });
  r7.mergeId = "a0XSAMPLE0009002";
  reqs = [r1, r2, r3, r4, r5, r6, r7];
  seq = 1010;
}
/** The sample requests are dated from today, so they are made on the first request: a Worker has no clock while its files load, and made then they were all dated 1969 and read Expired. */
const ready = () => { if (!made) resetApprovalsMock(); };

const ruleOf = (t: ApprovalType) => rules.find((r) => r.key === t) ?? null;
/** With staff profiles on, the person signed in has their own name, so anyone but the two who aren't admins counts as one. */
const admin = (who: string) => !["Sample Coordinator", "Sample Trainer"].includes(who);
/** An admin's own request needs nobody else, unless it already has its first yes and waits for the second. */
const needsSecond = (a: Rule, r: Req) => (a.second === "Always" || (a.second === "If clinical data" && r.ask.clinical === true)) && ((r.status === "Waiting" && r.first !== null) || !admin(r.by));
const decider = (a: Rule, r: Req) => (a.approver !== null && a.approver === r.by ? a.alternate : a.approver);
const decides = (a: Rule | null, r: Req, me: string) => !!a && (me === r.by ? admin(me) : decider(a, r) === me || (a.anyAdmin === true && admin(me)));
function blocked(a: Rule | null, r: Req): string | null {
  if (!a) return "type_not_open";
  if (!decider(a, r) && !admin(r.by)) {
    if (!a.anyAdmin) return a.approver ? "alternate_not_named" : "approver_not_named";
    if (ADMINS.every((x) => x === r.by)) return "no_other_admin";
  }
  if (needsSecond(a, r) && !a.secondApprover) return "second_not_named";
  if (needsSecond(a, r) && a.secondApprover === r.by) return "second_is_requester";
  return null;
}
function partFor(a: Rule | null, r: Req, me: string): "approver" | "second" | null {
  if (!a) return null;
  if (needsSecond(a, r) && a.secondApprover === me && me !== r.by && !r.second && r.first?.by !== me) return "second";
  if (decides(a, r, me)) return "approver";
  return null;
}
const needsYes = (part: "approver" | "second" | null, r: Req, me: string) => part !== null && r.first?.by !== me && r.second?.by !== me && (part === "second" || !r.first);
const overLimit = (a: Rule | null, r: Req) => !!a && a.max !== null && (r.ask.amount ?? 0) > a.max;
const iso = (t: number | null | undefined) => (t ? new Date(t).toISOString() : null);

function shape(r: Req, me: string): Record<string, unknown> {
  const a = ruleOf(r.type);
  const status = r.status === "Approved" && r.expires && r.expires < ymd(Date.now()) ? "Expired" : r.status;
  const part = r.status === "Waiting" ? partFor(a, r, me) : null;
  const mine = r.by === me;
  return {
    id: r.id, ref: r.ref, type: r.type, status, title: r.title, reason: r.reason, before: r.ask.before ?? null, after: r.ask.after ?? null,
    touches: r.ask.touches ?? null, audience: r.ask.audience ?? null, purpose: r.ask.purpose ?? null, scope: r.ask.scope ?? null, delivery: r.ask.delivery ?? null,
    clinical: r.ask.clinical === true, evidence: r.ask.evidence ?? null, recovery: r.ask.recovery ?? null, amount: r.ask.amount ?? null,
    requestedBy: r.by, requestedOn: iso(r.on), mine,
    approvals: [r.first && { part: "approver", by: r.first.by, on: iso(r.first.on) }, r.second && { part: "second", by: r.second.by, on: iso(r.second.on) }].filter(Boolean),
    needsSecond: !!a && needsSecond(a, r), decidedBy: r.decidedBy, decidedOn: iso(r.decidedOn), note: r.note, expiresOn: r.expires,
    doneOn: iso(r.done?.on), doneBy: r.done?.by ?? null, doneEvidence: r.done?.evidence ?? null, boardItemId: r.boardItemId, mergeId: r.mergeId ?? null,
    blocked: r.status === "Waiting" ? blocked(a, r) : null, overLimit: overLimit(a, r), part, canDecide: part !== null, canRefer: part !== null && decides(a, r, me), needsYes: needsYes(part, r, me),
    canWithdraw: mine && (r.status === "Waiting" || (status === "Approved" && !!r.mergeId)), canMarkDone: !r.mergeId && (mine || decides(a, r, me)) && status === "Approved",
  };
}

export function mockQueue(me: string): unknown {
  ready();
  const labels: [ApprovalType, string][] = [["message", "Group message"], ["claim", "Program or marketing claim"], ["k9cost", "K9 operating cost"],
    ["export", "Personal-data export"], ["merge", "Record merge"], ["system", "System change"]];
  return {
    asOf: new Date().toISOString(),
    types: labels.map(([key, label]) => {
      const a = ruleOf(key);
      return a ? { key, label, open: true, approver: a.approver, alternate: a.alternate, anyAdmin: a.anyAdmin === true, secondReview: a.second, secondApprover: a.secondApprover,
        maxAmount: a.max, days: a.days, status: a.status, basis: a.basis, requirements: a.requirements } : { key, label, open: false };
    }),
    requests: [...reqs].sort((x, y) => y.on - x.on).map((r) => shape(r, me)),
    missing: 0,
  };
}

const refuse = (code: string): never => { throw new SalesforceError("bad_request", "rejected", code); };
function find(rid: string): Req {
  const r = reqs.find((x) => x.id === rid);
  if (!r) throw new SalesforceError("not_found", "not found");
  return r;
}

export function mockAsk(me: string, ask: ApprovalAsk): unknown {
  ready();
  const a = ruleOf(ask.type);
  if (!a) refuse("type_not_open");
  for (const k of REQUIRED[ask.type]) if (ask[k] === null || ask[k] === undefined) refuse("missing_fields");
  const n = ++seq;
  const r: Req = { id: `a0XSAMPLE${String(1000000 + n).slice(-7)}`, ref: `APR-${String(n).padStart(5, "0")}`, type: ask.type, status: "Waiting", title: ask.title,
    reason: ask.reason, ask, by: me, on: Date.now(), first: null, second: null, decidedBy: null, decidedOn: null, note: null, expires: null, done: null, boardItemId: null };
  reqs.push(r);
  return shape(r, me);
}

export function mockDecide(me: string, rid: string, decision: "approve" | "decline" | "board", note: string | null): unknown {
  ready();
  const r = find(rid), a = ruleOf(r.type);
  if (r.status !== "Waiting") refuse("bad_change");
  if (r.by === me && !decides(a, r, me)) refuse("own_request");
  const part = partFor(a, r, me);
  if (!a || !part) return refuse("not_approver");
  const now = Date.now();
  if (decision !== "approve") {
    if (!note) refuse("note_required");
    if (decision === "board" && !decides(a, r, me)) refuse("not_approver");
    r.status = decision === "board" ? "Awaiting board" : "Not approved";
    r.note = note; r.decidedBy = me; r.decidedOn = now;
    if (decision === "board") r.boardItemId = `a0XSAMPLE${String(2000000 + now % 1000).slice(-7)}`;
    return shape(r, me);
  }
  const why = blocked(a, r);
  if (why) refuse(why);
  if (overLimit(a, r)) refuse("over_limit");
  const both = needsSecond(a, r);
  if (part === "approver") {
    if (r.first) refuse("already_approved");
    if (r.second?.by === me) refuse("same_person");
    r.first = { by: me, on: now };
  } else {
    if (r.second) refuse("already_approved");
    r.second = { by: me, on: now };
  }
  if (r.first && (!both || r.second)) {
    r.status = "Approved"; r.decidedBy = me; r.decidedOn = now; r.expires = ymd(now + a.days * DAY);
  }
  return shape(r, me);
}

export function mockWithdraw(me: string, rid: string): unknown {
  ready();
  const r = find(rid);
  if (r.by !== me) refuse("not_yours");
  if (r.status !== "Waiting" && !(r.status === "Approved" && r.mergeId)) refuse("bad_change");
  r.status = "Withdrawn";
  return shape(r, me);
}

export function mockDone(me: string, rid: string, evidence: string): unknown {
  ready();
  const r = find(rid), a = ruleOf(r.type);
  if (r.status !== "Approved") refuse("bad_change");
  if (r.by !== me && !decides(a, r, me)) refuse("not_yours");
  if (r.expires && r.expires < ymd(Date.now())) refuse("expired");
  r.status = "Done";
  r.done = { by: me, on: Date.now(), evidence };
  return shape(r, me);
}

/** Whether the request behind a sample merge was withdrawn: the merge page reads it from here, as Salesforce does. */
/** Who said yes to a merge's request in Approvals, or null while nobody has. */
export const mockMergeApproved = (mergeId: string): string | null => { ready(); return reqs.find((x) => x.mergeId === mergeId && x.status === "Approved")?.decidedBy ?? null; };
export const mockMergeWithdrawn = (mergeId: string): boolean => { ready(); return reqs.some((x) => x.mergeId === mergeId && x.status === "Withdrawn"); };
/** A sample merge was carried out in the app: its request is used up. */
export function mockMergeDone(mergeId: string, by: string): void {
  ready();
  const r = reqs.find((x) => x.mergeId === mergeId);
  if (r) { r.status = "Done"; r.done = { by, on: Date.now(), evidence: "Merged in the app." }; }
}
/** A merge asked for in the sample data shows up in Approvals too. */
export function mockMergeRequest(me: string, mergeId: string, ask: ApprovalAsk): void {
  const made = obj(mockAsk(me, ask));
  const r = reqs.find((x) => x.id === made.id);
  if (r) r.mergeId = mergeId;
}
const obj = (x: unknown) => x as { id: string };
