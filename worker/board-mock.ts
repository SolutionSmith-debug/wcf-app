// Made-up board review for local development with DEV_MOCK=1 (localhost only). Every name here is invented; no real
// director, packet or decision appears. The sample sign-in holds every staff role (Secretary, Chair and staff
// responder) so each screen can be tried. The main rules behave like Salesforce's (WCF_Board), closely enough to try them.

import { SalesforceError } from "./salesforce";
import { FORMAL, type BoardRoles } from "./board-types";

const DAY = 86_400_000;
const ME = { id: "005SAMPLE000000001", name: "Sample Staff" };
type Raw = Record<string, unknown>;
interface Item extends Raw { id: string; cycleId: string | null; code: string | null; topic: string; lane: string; revision: number; revisions: Raw[]; notes: Raw[]; disclosures: Raw[] }
interface Cycle extends Raw { id: string; packetId: string; kind: string; status: string; version: number; checks: Record<string, boolean>; chairOk: boolean; pdf?: string }

let seats: Raw[] = [];
let cycles: Cycle[] = [];
let items: Item[] = [];
let recipients: Raw[] = [];
let docs: Raw[] = [];
let execs: Raw[] = [];
let seq = 5000;
let made = false;

const nextId = () => `a0XSAMPLE${String(1000000 + ++seq).slice(-7)}`;
const at = (days: number, hour = 14) => { const d = new Date(Date.now() + days * DAY); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
const ymd = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const refuse = (code: string): never => { throw new SalesforceError("bad_request", "rejected", code); };

function blankItem(cycleId: string | null, code: string | null, topic: string, lane: string, extra: Raw = {}): Item {
  return {
    id: nextId(), cycleId, code, order: null, section: lane === "Proposed consent" ? "Proposed consent" : lane === "Information" ? "Reports" : "New business",
    lane, topic, sponsor: null, neededBy: null, requestedOutcome: null, authority: "Board", committeeName: null, recommendation: null, alternatives: null,
    impact: null, evidenceUrl: null, revision: 0, reopenedUntil: null, pulled: false, answer: null, answeredOn: null, continuesId: null, continues: null,
    fromRequest: false, fromCommittee: false, actionPath: null, verifiedBy: null, verifiedOn: null, basis: null, recordUrl: null, meetingSummary: null,
    effectiveAt: null, disposition: null, dispositionRevision: null, dispositionBy: null, dispositionOn: null, recusals: null, owner: null, ownerId: null,
    dueOn: null, completionEvidence: null, completedOn: null, carryForwardOn: null, revisions: [], notes: [], disclosures: [], ...extra,
  };
}
function revise(i: Item, text: string, extra: Raw = {}) {
  i.revision += 1;
  i.revisions.unshift({ version: i.revision, text, whatChanged: null, material: false, notified: null, by: ME.name, at: new Date().toISOString(), ...extra });
}
function cycle(packetId: string, kind: string, status: string, days: number, extra: Raw = {}): Cycle {
  return {
    id: nextId(), packetId, kind, committee: null, authorityBasis: null, status, version: 1, opensAt: at(days, 14), questionsDue: at(days + 3, 22),
    answersDue: at(days + 4, 22), closesAt: at(days + 6, 22), issuedAt: status === "Draft" ? null : at(days, 14), closedAt: status === "Closed" ? at(days + 7) : null,
    chairSummary: null, responder: ME.name, responderId: ME.id, datesConfirmedBy: status === "Draft" ? null : ME.name,
    datesConfirmedOn: status === "Draft" ? null : at(days - 2), checks: { version: true, title: true, permissions: true, links: true, legible: true },
    chairOk: status !== "Draft", noticeChannel: status === "Draft" ? null : "Email from the Secretary (sample)", fingerprint: null, issuedBy: status === "Draft" ? null : ME.name,
    ...extra,
  };
}

export function resetBoardMock(): void {
  made = true;
  seq = 5000;
  const seat = (name: string, extra: Raw = {}): Raw => ({
    id: nextId(), name, seatType: "Director", voting: true, office: "None", committees: null, termStart: ymd(-400), termEnd: ymd(700), active: true,
    verifiedBy: ME.name, verifiedOn: ymd(-30), verifiedBasis: "Annual report and minutes (sample)", email: null, userId: null, userName: null, accessVerifiedOn: null, ...extra,
  });
  seats = [
    seat("Sample Director One", { office: "Chair" }),
    seat("Sample Director Two", { committees: "Finance Committee", userId: "005SAMPLE000000009", userName: "Sample Director Two", accessVerifiedOn: at(-10) }),
    seat("Sample Director Three", { office: "Treasurer", committees: "Finance Committee" }),
    seat("Sample Director Four", { verifiedBy: null, verifiedOn: null, verifiedBasis: null }),
    seat("Sample Trustee", { seatType: "Non-voting trustee", voting: false }),
  ];
  const [one, two, three, , trustee] = seats;

  // Last quarter: closed, with verified decisions.
  const past = cycle("2026-Q4-BR01", "Board", "Closed", -60);
  const pastA = blankItem(past.id, "BR-01", "Adopt the conflict of interest disclosure form (sample)", "Decision", {
    actionPath: "Formal meeting", verifiedBy: "Sample Secretary", verifiedOn: ymd(-50), basis: "Signed minutes of the regular meeting (sample)",
    recordUrl: "https://example.org/sample-minutes", meetingSummary: "Adopted at the regular meeting (sample).", disposition: "Approved", dispositionBy: ME.name,
    dispositionOn: at(-50), owner: "Sample Coordinator", ownerId: "005SAMPLE000000002", dueOn: ymd(20) });
  revise(pastA, "RESOLVED, that the board adopts the conflict of interest disclosure form (D03) as presented. (Sample text.)");
  pastA.dispositionRevision = 1;
  const pastB = blankItem(past.id, "BR-02", "Event sponsorship levels (sample)", "Decision", { disposition: "Deferred", carryForwardOn: ymd(10), dispositionBy: ME.name, dispositionOn: at(-50) });
  revise(pastB, "RESOLVED, that the sponsorship levels are set as shown. (Sample text.)");

  // A committee review that recommended something to the board.
  const fin = cycle("2026-Q4-FC01", "Committee", "Closed", -40, { committee: "Finance Committee", authorityBasis: "Bylaws, committee article; board resolution forming the committee (sample)" });
  const finA = blankItem(fin.id, "CR-01", "Annual budget for 2027 (sample)", "Decision", { authority: "Committee", committeeName: "Finance Committee",
    actionPath: "Verified written action", verifiedBy: "Sample Secretary", verifiedOn: ymd(-30), basis: "Written consent of every committee member, filed (sample)",
    recordUrl: "https://example.org/sample-consent", effectiveAt: at(-31), disposition: "Recommended to the board", dispositionBy: ME.name, dispositionOn: at(-30) });
  revise(finA, "RESOLVED, that the committee recommends the 2027 budget to the board as presented. (Sample text.)");
  finA.dispositionRevision = 1;

  // Waiting for the next cycle: the committee's recommendation, and a staff request above the staff limit.
  const fromCommittee = blankItem(null, null, "Annual budget for 2027 (sample)", "Decision", { fromCommittee: true, sponsor: "Finance Committee (committee)",
    recommendation: "Recommended by the Finance Committee (2026-Q4-FC01 CR-01). (Sample.)" });
  revise(fromCommittee, "RESOLVED, that the committee recommends the 2027 budget to the board as presented. (Sample text.)", { whatChanged: "Wording as recommended by the committee" });
  const fromRequest = blankItem(null, null, "Staff request: Vet surgery for a program dog (sample)", "Decision", { id: "a0XSAMPLE0002004", fromRequest: true,
    sponsor: "Staff approvals", requestedOutcome: "K9 operating cost: Vet surgery for a program dog (sample)", recommendation: "Sent to the board by the approver: Above the staff limit." });

  // This quarter: issued and open for review.
  const now = cycle("2027-Q1-BR01", "Board", "Issued", -1, { chairSummary: "Three items this quarter. Please read the director forms item closely. (Sample.)" });
  const nowA = blankItem(now.id, "BR-01", "Minutes of the last meeting (sample)", "Proposed consent", { order: 1 });
  revise(nowA, "RESOLVED, that the minutes of the last regular meeting are approved as presented. (Sample text.)");
  const nowB = blankItem(now.id, "BR-02", "Director forms D01 to D15 (sample)", "Decision", { order: 2, sponsor: "Secretary",
    requestedOutcome: "Adopt the director forms so they can be issued for signature.", recommendation: "Adopt as drafted, after counsel's review. (Sample.)",
    alternatives: "Adopt in two batches. (Sample.)", impact: "Every director signs the forms each year. (Sample.)", evidenceUrl: "https://example.org/sample-forms" });
  revise(nowB, "RESOLVED, that the board adopts director forms D01 to D15 as presented. (Sample text.)");
  nowB.notes.push({ id: nextId(), from: two.name, type: "Question", body: "Who keeps the signed forms? (Sample.)", revision: 1, enteredBySecretary: false, status: "Open", at: at(0, 15) });
  nowB.disclosures.push({ id: nextId(), from: three.name, on: at(0, 16), disposition: "Pending", enteredBySecretary: false });
  const nowC = blankItem(now.id, "BR-03", "Program report (sample)", "Information", { order: 3, section: "Reports", impact: "For information. (Sample.)" });

  // Next quarter: a draft the Secretary is putting together.
  const next = cycle("2027-Q2-BR01", "Board", "Draft", 80, { checks: { version: true, title: true, permissions: false, links: false, legible: false } });
  const nextA = blankItem(next.id, "BR-01", "Program calendar for 2027 (sample)", "Decision", { order: 1 });

  cycles = [next, now, fin, past];
  items = [pastA, pastB, finA, fromCommittee, fromRequest, nowA, nowB, nowC, nextA];
  recipients = [];
  for (const c of [past, now]) {
    for (const s of [one, two, three, trustee]) {
      recipients.push({ id: nextId(), cycleId: c.id, seatId: s.id, noticeSentAt: c.issuedAt, openedAt: s === two ? at(0, 13) : null, accessIssue: null });
    }
  }
  for (const s of [two, three]) recipients.push({ id: nextId(), cycleId: fin.id, seatId: s.id, noticeSentAt: fin.issuedAt, openedAt: at(-39), accessIssue: null });

  docs = [];
  execs = [];
}
/** The sample review is dated from today, so it is made on the first request: a Worker has no clock while its files load, and made then it opened in 1969. */
const ready = () => { if (!made) resetBoardMock(); };

// ── reading ─────────────────────────────────────────────────────────────────

const roles = (): BoardRoles & Raw => ({ secretary: true, chair: true, responder: true, director: false, seatId: null, seatName: null, directorsOpen: false });
const head = (c: Cycle): Raw => ({ id: c.id, packetId: c.packetId, kind: c.kind, committee: c.committee, authorityBasis: c.authorityBasis, status: c.status,
  version: c.version, opensAt: c.opensAt, questionsDue: c.questionsDue, answersDue: c.answersDue, closesAt: c.closesAt, issuedAt: c.issuedAt, closedAt: c.closedAt });
const seatOf = (sid: unknown) => seats.find((s) => s.id === sid);
const cycleOf = (cid: unknown) => cycles.find((c) => c.id === cid);
const itemOf = (iid: unknown) => items.find((i) => i.id === iid);

function cycleRaw(c: Cycle): Raw {
  const rows = items.filter((i) => i.cycleId === c.id).sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999) || String(a.code).localeCompare(String(b.code)));
  return {
    ...c, ...head(c), // Sample cycles issued before the app get their packet made on first open (see GET /cycle/:id/packet).
    hasPacket: !!c.fingerprint || c.status !== "Draft", roles: roles(),
    recipients: recipients.filter((r) => r.cycleId === c.id).map((r) => {
      const s = seatOf(r.seatId)!;
      return { ...r, name: s.name, office: s.office, seatType: s.seatType, voting: s.voting, mine: false };
    }),
    items: rows.map((i) => ({
      ...i, closesAt: i.reopenedUntil && (!c.closesAt || String(i.reopenedUntil) > String(c.closesAt)) ? i.reopenedUntil : c.closesAt,
    })),
  };
}

function overview(): Raw {
  return {
    asOf: new Date().toISOString(), roles: roles(), cycles: cycles.map(head),
    waiting: items.filter((i) => i.cycleId === null).map((i) => ({ id: i.id, topic: i.topic, lane: i.lane, authority: i.authority, fromRequest: i.fromRequest,
      fromCommittee: i.fromCommittee, createdAt: new Date().toISOString(), revision: i.revision })),
    decisions: items.filter((i) => (FORMAL as readonly unknown[]).includes(i.disposition)).map((i) => {
      const c = cycleOf(i.cycleId);
      return { id: i.id, cycleId: i.cycleId, packetId: c?.packetId ?? null, kind: c?.kind ?? null, code: i.code, topic: i.topic, disposition: i.disposition,
        actionPath: i.actionPath, verifiedOn: i.verifiedOn, effectiveAt: i.effectiveAt, recordUrl: i.recordUrl, revision: i.dispositionRevision, owner: i.owner,
        ownerIsMe: i.ownerId === ME.id, dueOn: i.dueOn, completedOn: i.completedOn, completionEvidence: i.completionEvidence };
    }),
  };
}

const roster = (): Raw => ({ asOf: new Date().toISOString(), seats: [...seats].sort((a, b) => Number(b.active) - Number(a.active) || String(a.name).localeCompare(String(b.name))) });

function register(): Raw {
  const rev = new Map(docs.map((d) => [d.id, d.revision]));
  return {
    asOf: new Date().toISOString(),
    docs: [...docs].sort((a, b) => String(a.code).localeCompare(String(b.code))).map((d) => {
      const i = itemOf(d.adoptedByItemId), c = i ? cycleOf(i.cycleId) : null;
      return { ...d, adoptedBy: i ? `${c ? c.packetId + " " : ""}${i.code ?? ""}` : null };
    }),
    executions: execs.map((x) => ({ ...x, stale: rev.get(x.docId) !== x.revision })),
    seats: seats.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, seatType: s.seatType, office: s.office, voting: s.voting })),
  };
}

export function mockBoardGet(route: string, q: Record<string, string>): unknown {
  ready();
  if (route === "me") return roles();
  if (route === "overview") return overview();
  if (route === "cycle") {
    const c = cycleOf(q.id);
    if (!c) throw new SalesforceError("not_found", "not found");
    return cycleRaw(c);
  }
  if (route === "roster") return roster();
  if (route === "register") return register();
  if (route === "access") {
    const s = seatOf(q.seat);
    if (!s) throw new SalesforceError("not_found", "not found");
    if (!s.userId) return { ok: false, problems: ["No Salesforce sign-in user is set for this seat."], user: null, license: null, profile: null };
    if (s.accessVerifiedOn) return { ok: true, problems: [], user: s.userName, license: "Salesforce Platform (sample)", profile: "Board Member (sample)" };
    return { ok: false, problems: ["Also has the permission set \"WCF App User\".", "Can open Contacts."], user: s.userName, license: "Salesforce (sample)", profile: "Standard User (sample)" };
  }
  throw new SalesforceError("not_found", "not found");
}

/** The stored packet, or null when this sample cycle has none yet (the route then builds one). */
export function mockPacket(cid: string): Raw | null {
  ready();
  const c = cycleOf(cid);
  if (!c || c.status === "Draft") throw new SalesforceError("not_found", "not found");
  return c.pdf ? { packetId: c.packetId, version: c.version, fingerprint: c.fingerprint, pdf: c.pdf } : null;
}
export function mockStorePacket(cid: string, pdf: string, fingerprint: string): void {
  ready();
  const c = cycleOf(cid);
  if (c) { c.pdf = pdf; c.fingerprint = fingerprint; }
}

// ── writing ─────────────────────────────────────────────────────────────────

const pick = (b: Raw, keys: Record<string, string>, into: Raw) => { for (const [k, f] of Object.entries(keys)) if (k in b) into[f] = b[k]; };
const draftOnly = (c: Cycle | undefined | null) => { if (c && c.status !== "Draft") refuse("issued_locked"); };
function itemAnswer(i: Item): Raw {
  const c = cycleOf(i.cycleId);
  return c ? cycleRaw(c) : overview();
}

export function mockBoardPost(op: string, b: Raw): unknown {
  ready();
  const c = cycleOf(b.id);
  switch (op) {
    case "cycle": {
      const row = c ?? cycle(String(b.packetId ?? ""), String(b.kind ?? "Board"), "Draft", 30, { chairOk: false,
        checks: { version: false, title: false, permissions: false, links: false, legible: false }, datesConfirmedBy: null, datesConfirmedOn: null });
      if (c) draftOnly(c);
      pick(b, { packetId: "packetId", kind: "kind", committee: "committee", authorityBasis: "authorityBasis", opensAt: "opensAt", questionsDue: "questionsDue",
        answersDue: "answersDue", closesAt: "closesAt", chairSummary: "chairSummary", responderId: "responderId" }, row);
      if (!/^\d{4}-Q[1-4]-[A-Z]{2}\d{2}$/.test(String(row.packetId))) refuse("bad_packet_id");
      if (cycles.some((x) => x.id !== row.id && x.packetId === row.packetId)) refuse("packet_id_used");
      if (row.kind === "Committee" && (!row.committee || !row.authorityBasis)) refuse("committee_authority_required");
      if (c) { row.chairOk = false; row.datesConfirmedOn = null; row.datesConfirmedBy = null; } else cycles.unshift(row);
      return cycleRaw(row);
    }
    case "confirm-dates": if (!c) break; draftOnly(c); c.datesConfirmedOn = new Date().toISOString(); c.datesConfirmedBy = ME.name; return cycleRaw(c);
    case "check": if (!c) break; draftOnly(c); c.checks[String(b.check)] = b.done === true; return cycleRaw(c);
    case "chair-ok": if (!c) break; draftOnly(c); c.chairOk = true; return cycleRaw(c);
    case "issue": case "reissue": {
      if (!c) break;
      if (op === "issue") {
        if (Object.values(c.checks).some((v) => !v)) refuse("release_check_incomplete");
        if (!c.chairOk) refuse("chair_sign_off_needed");
        if (!c.datesConfirmedOn) refuse("dates_not_confirmed");
        if (items.some((i) => i.cycleId === c.id && (i.lane === "Decision" || i.lane === "Proposed consent") && i.revision < 1)) refuse("items_not_ready");
        // A board review goes to the whole verified roster; a committee review to the members the Secretary picks.
        const picked = c.kind === "Committee" ? new Set(((b.seatIds as string[] | undefined) ?? [])) : null;
        const to = seats.filter((x) => x.active && x.verifiedOn && (!picked || picked.has(String(x.id))));
        if (picked && to.length !== picked.size) refuse("seat_not_verified");
        for (const s of to) recipients.push({ id: nextId(), cycleId: c.id, seatId: s.id, noticeSentAt: null, openedAt: null, accessIssue: null });
        c.status = "Issued"; c.issuedAt = new Date().toISOString(); c.issuedBy = ME.name;
      } else c.version += 1;
      c.pdf = String(b.pdf); c.fingerprint = String(b.fingerprint);
      return cycleRaw(c);
    }
    case "close": if (!c) break; if (c.status !== "Issued") refuse("bad_change"); c.status = "Closed"; c.closedAt = new Date().toISOString(); return cycleRaw(c);
    case "extend": if (!c) break; if (String(b.closesAt) < String(c.closesAt)) refuse("close_only_later"); c.closesAt = b.closesAt; return cycleRaw(c);
    case "recipient": {
      const r = recipients.find((x) => x.id === b.id);
      if (!r) break;
      if (b.noticeSent === true) r.noticeSentAt = new Date().toISOString();
      if ("accessIssue" in b) r.accessIssue = b.accessIssue;
      const rc = cycleOf(r.cycleId)!;
      if ("channel" in b) rc.noticeChannel = b.channel;
      return cycleRaw(rc);
    }
    case "item": {
      const existing = itemOf(b.id);
      const target = existing ?? blankItem(typeof b.cycleId === "string" ? b.cycleId : null, null, "", "Decision", { authority: "Verify" });
      draftOnly(cycleOf(target.cycleId));
      pick(b, { section: "section", lane: "lane", topic: "topic", sponsor: "sponsor", neededBy: "neededBy", requestedOutcome: "requestedOutcome", authority: "authority",
        committeeName: "committeeName", recommendation: "recommendation", alternatives: "alternatives", impact: "impact", evidenceUrl: "evidenceUrl",
        continuesId: "continuesId", order: "order" }, target);
      if (!target.topic) refuse("topic_required");
      if (!existing) {
        const tc = cycleOf(target.cycleId);
        if (tc) target.code = `${tc.kind === "Committee" ? "CR" : "BR"}-${String(items.filter((i) => i.cycleId === tc.id).length + 1).padStart(2, "0")}`;
        items.push(target);
      }
      const tc = cycleOf(target.cycleId);
      if (tc) tc.chairOk = false;
      return itemAnswer(target);
    }
    case "item-cycle": {
      const i = itemOf(b.id);
      if (!i) break;
      draftOnly(cycleOf(i.cycleId));
      const to = b.cycleId ? cycleOf(b.cycleId) : null;
      draftOnly(to);
      i.cycleId = to ? to.id : null;
      i.code = to ? `${to.kind === "Committee" ? "CR" : "BR"}-${String(items.filter((x) => x.cycleId === to.id).length).padStart(2, "0")}` : null;
      if (to) to.chairOk = false;
      return to ? cycleRaw(to) : overview();
    }
    case "revision": {
      const i = itemOf(b.itemId);
      if (!i) break;
      if ((FORMAL as readonly unknown[]).includes(i.disposition)) refuse("decision_is_final");
      const ic = cycleOf(i.cycleId);
      const issued = !!ic && ic.status !== "Draft";
      if (issued && !b.whatChanged) refuse("what_changed_required");
      if (issued && b.material === true && !b.notified) refuse("notice_required");
      revise(i, String(b.text), { whatChanged: b.whatChanged ?? null, material: b.material === true, notified: b.notified ?? null });
      if (issued && b.material === true) i.reopenedUntil = new Date(Date.now() + 3 * DAY).toISOString();
      if (ic && !issued) ic.chairOk = false;
      return itemAnswer(i);
    }
    case "note": {
      const i = itemOf(b.itemId);
      if (!i) break;
      const ic = cycleOf(i.cycleId);
      if (!ic || ic.status === "Draft") refuse("not_issued");
      if (ic!.status === "Closed" && !(i.reopenedUntil && String(i.reopenedUntil) > new Date().toISOString())) refuse("review_closed");
      if (b.type === "Pull from consent" && i.lane !== "Proposed consent") refuse("not_consent");
      const s = seatOf(b.seatId);
      if (!s || !recipients.some((r) => r.cycleId === ic!.id && r.seatId === s.id)) refuse("not_on_roster");
      i.notes.push({ id: nextId(), from: s!.name, type: b.type, body: b.body, revision: i.revision, enteredBySecretary: true, status: "Open", at: new Date().toISOString() });
      if (b.type === "Pull from consent") { i.pulled = true; i.lane = "Decision"; }
      return itemAnswer(i);
    }
    case "note-status": {
      const i = items.find((x) => x.notes.some((n) => n.id === b.id));
      if (!i) break;
      i.notes.find((n) => n.id === b.id)!.status = b.status;
      return itemAnswer(i);
    }
    case "answer": {
      const i = itemOf(b.itemId);
      if (!i) break;
      const ic = cycleOf(i.cycleId);
      if (!ic || ic.status === "Draft") refuse("not_issued");
      i.answer = b.text ?? null; i.answeredOn = b.text ? new Date().toISOString() : null;
      return itemAnswer(i);
    }
    case "disclosure": {
      const i = itemOf(b.itemId), s = seatOf(b.seatId);
      if (!i || !s) refuse("not_on_roster");
      i!.disclosures.push({ id: nextId(), from: s!.name, on: new Date().toISOString(), disposition: "Pending", enteredBySecretary: true });
      return itemAnswer(i!);
    }
    case "disclosure-disposition": {
      const i = items.find((x) => x.disclosures.some((d) => d.id === b.id));
      if (!i) break;
      i.disclosures.find((d) => d.id === b.id)!.disposition = b.disposition;
      return itemAnswer(i);
    }
    case "closeout": {
      const i = itemOf(b.itemId);
      if (!i) break;
      const ic = cycleOf(i.cycleId);
      if (!ic || ic.status !== "Closed") refuse("cycle_not_closed");
      const next: Raw = { ...i };
      pick(b, { actionPath: "actionPath", verifiedBy: "verifiedBy", verifiedOn: "verifiedOn", basis: "basis", recordUrl: "recordUrl", meetingSummary: "meetingSummary",
        effectiveAt: "effectiveAt", disposition: "disposition", revision: "dispositionRevision", recusals: "recusals", ownerId: "ownerId", dueOn: "dueOn",
        carryForwardOn: "carryForwardOn" }, next);
      // A formal outcome is final: only who follows through, by when, and the day it is carried to can still change.
      if ((FORMAL as readonly unknown[]).includes(i.disposition) && ["actionPath", "verifiedBy", "verifiedOn", "basis", "recordUrl", "meetingSummary", "effectiveAt", "disposition",
        "dispositionRevision", "recusals"].some((k) => (next[k] ?? null) !== (i[k] ?? null))) refuse("decision_is_final");
      const d = next.disposition;
      const committee = ic!.kind === "Committee";
      const allowed = committee ? ["Pending formal action", "Information only", "Recommended to the board", "Not recommended", "Approved within committee authority", "Deferred", "Withdrawn"]
        : ["Pending formal action", "Information only", "Approved", "Not approved", "Deferred", "Withdrawn"];
      if (d && !allowed.includes(String(d))) refuse(committee ? "not_a_committee_disposition" : "not_a_board_disposition");
      if ((FORMAL as readonly unknown[]).includes(d)) {
        if ((i.lane === "Information" || i.lane === "Discussion")) refuse("lane_cannot_decide");
        if (next.actionPath !== "Formal meeting" && next.actionPath !== "Verified written action") refuse("action_path_required");
        if (!next.verifiedBy || !next.verifiedOn || !next.basis || !next.recordUrl) refuse("verification_required");
        if (next.actionPath === "Formal meeting" && !next.meetingSummary) refuse("meeting_summary_required");
        if (next.actionPath === "Verified written action" && !next.effectiveAt) refuse("effective_time_required");
        if (next.dispositionRevision !== i.revision || i.revision < 1) refuse("not_current_revision");
      }
      if ((d === "Approved" || d === "Approved within committee authority") && (!next.ownerId || !next.dueOn)) refuse("owner_and_due_required");
      if (d === "Deferred" && !next.carryForwardOn) refuse("carry_forward_required");
      if (next.ownerId) next.owner = next.ownerId === ME.id ? ME.name : next.ownerId === "005SAMPLE000000002" ? "Sample Coordinator" : "Sample Trainer";
      if (d !== i.disposition) { next.dispositionBy = ME.name; next.dispositionOn = new Date().toISOString(); }
      Object.assign(i, next);
      if (committee && d === "Recommended to the board") {
        const made = blankItem(null, null, i.topic, "Decision", { fromCommittee: true, sponsor: `${ic!.committee} (committee)` });
        const v = i.revisions[0];
        if (v) revise(made, String(v.text), { whatChanged: "Wording as recommended by the committee" });
        items.push(made);
      }
      return itemAnswer(i);
    }
    case "reopen": { const i = itemOf(b.itemId); if (!i) break; i.reopenedUntil = b.until; return itemAnswer(i); }
    case "complete": {
      const i = itemOf(b.itemId);
      if (!i) break;
      if (i.disposition !== "Approved" && i.disposition !== "Approved within committee authority") refuse("not_approved");
      if (b.completedOn && !b.evidence) refuse("evidence_required");
      i.completionEvidence = b.evidence ?? null; i.completedOn = b.completedOn ?? null;
      return itemAnswer(i);
    }
    case "opened": return { ok: true };
    case "seat": {
      const s = seatOf(b.id) ?? { id: nextId(), name: "", seatType: "Director", voting: true, office: "None", committees: null, termStart: null, termEnd: null,
        active: true, verifiedBy: null, verifiedOn: null, verifiedBasis: null, email: null, userId: null, userName: null, accessVerifiedOn: null };
      pick(b, { name: "name", seatType: "seatType", office: "office", committees: "committees", termStart: "termStart", termEnd: "termEnd", active: "active",
        verifiedBasis: "verifiedBasis", email: "email", userId: "userId" }, s);
      if (!s.name) refuse("name_required");
      s.voting = s.seatType === "Director";
      if ("verifiedBasis" in b) { s.verifiedBy = b.verifiedBasis ? ME.name : null; s.verifiedOn = b.verifiedBasis ? ymd(0) : null; }
      if ("userId" in b) { s.userName = b.userId ? "Sample Director (sign-in)" : null; s.accessVerifiedOn = null; }
      if (!seats.includes(s)) seats.push(s);
      return roster();
    }
    case "seat-access": {
      const check = mockBoardGet("access", { seat: String(b.id) }) as Raw;
      if (check.ok !== true) refuse("access_not_board_only");
      seatOf(b.id)!.accessVerifiedOn = new Date().toISOString();
      return roster();
    }
    case "seat-revoke": { const s = seatOf(b.id); if (!s) break; s.accessVerifiedOn = null; return roster(); }
    case "doc": {
      const d = docs.find((x) => x.id === b.id) ?? { id: nextId(), code: null, title: null, kind: null, area: null, frequency: null, appliesTo: null, revision: null,
        status: "Draft", approvingAuthority: null, adoptedByItemId: null, adoptedOn: null, effectiveOn: null, nextReviewOn: null, ownerRole: "Secretary", evidenceUrl: null };
      const oldRev = d.revision, oldStatus = d.status;
      pick(b, { code: "code", title: "title", kind: "kind", area: "area", frequency: "frequency", appliesTo: "appliesTo", revision: "revision", status: "status",
        approvingAuthority: "approvingAuthority", adoptedByItemId: "adoptedByItemId", adoptedOn: "adoptedOn", effectiveOn: "effectiveOn", nextReviewOn: "nextReviewOn",
        ownerRole: "ownerRole", evidenceUrl: "evidenceUrl" }, d);
      if (!/^(D\d{2}|S\d{2}|P-\d{1,3})$/.test(String(d.code))) refuse("bad_code");
      if (oldStatus === "Approved" && d.revision !== oldRev) { d.status = "Draft"; d.adoptedByItemId = null; d.adoptedOn = null; d.effectiveOn = null; }
      if (d.status === "Approved") {
        const i = itemOf(d.adoptedByItemId);
        if (!i || !i.verifiedOn || i.dispositionRevision !== i.revision || (i.disposition !== "Approved" && i.disposition !== "Approved within committee authority")) refuse("adoption_not_verified");
        if (!d.adoptedOn || !d.effectiveOn || !d.revision) refuse("adoption_dates_required");
      }
      if (!docs.includes(d)) docs.push(d);
      return register();
    }
    case "doc-seed": {
      for (const s of (b.docs as Raw[]) ?? []) {
        if (docs.some((d) => d.code === s.code)) continue;
        docs.push({ id: nextId(), code: s.code, title: s.title, kind: s.kind, area: null, frequency: s.frequency, appliesTo: s.appliesTo, revision: null, status: "Draft",
          approvingAuthority: null, adoptedByItemId: null, adoptedOn: null, effectiveOn: null, nextReviewOn: null, ownerRole: s.ownerRole, evidenceUrl: null });
      }
      return register();
    }
    case "doc-issue": {
      const d = docs.find((x) => x.id === b.docId);
      if (!d) break;
      if (d.status !== "Approved") refuse("not_adopted");
      for (const sid of b.seatIds as string[]) {
        if (execs.some((x) => x.docId === d.id && x.seatId === sid && x.revision === d.revision)) refuse("already_exists");
        execs.push({ id: nextId(), docId: d.id, seatId: sid, revision: d.revision, issuedOn: ymd(0), receivedOn: null, reviewed: false, acknowledgedOn: null,
          signature: "Not signed", signedOn: null, exception: null, pledge: null, followUpOn: null, evidenceLocation: null, verifiedBy: null, verifiedOn: null });
      }
      return register();
    }
    case "execution": {
      const x = execs.find((e) => e.id === b.id);
      if (!x) break;
      const d = docs.find((e) => e.id === x.docId)!;
      const next: Raw = { ...x };
      pick(b, { receivedOn: "receivedOn", reviewed: "reviewed", acknowledgedOn: "acknowledgedOn", signature: "signature", signedOn: "signedOn", exception: "exception",
        pledge: "pledge", followUpOn: "followUpOn", evidenceLocation: "evidenceLocation" }, next);
      if (next.signature === "Signed" && !next.signedOn) refuse("signed_date_required");
      if (d.code === "S01" && next.signature === "Signed" && !(Number(next.pledge) >= 100000)) refuse("pledge_minimum");
      if (next.pledge != null && d.code !== "S01") refuse("pledge_s01_only");
      if ("verified" in b) {
        if (b.verified === true) {
          if (next.signature !== "Signed" && !next.exception) refuse("nothing_to_verify");
          if (!next.evidenceLocation) refuse("evidence_required");
          next.verifiedOn = ymd(0); next.verifiedBy = ME.name;
        } else { next.verifiedOn = null; next.verifiedBy = null; }
      }
      Object.assign(x, next);
      return register();
    }
  }
  throw new SalesforceError("not_found", "not found");
}
