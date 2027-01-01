// Staff approvals and board review: input checks, reshaping, the frozen packet PDF, sample data, and the calls made
// to Salesforce as the signed-in user (refusal codes passed through, director sign-in kept closed until it is opened).
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { readAsk, shapeQueue } from "../worker/approvals";
import { mockAsk, mockDecide, mockQueue, resetApprovalsMock, setMockApprovers } from "../worker/approvals-mock";
import { OPS, readOp, sha256Bytes, shapeCycle, shapeRoles } from "../worker/board";
import { resetBoardMock } from "../worker/board-mock";
import { etTime, packetPdf } from "../worker/board-pdf";
import { wrapText } from "../worker/pdf-pages";
import { STANDARD_REGISTER } from "../worker/board-register";
import { askProblem, cutShort, newestFirst, waitingForMe } from "../src/lib/approvals";
import { OUTCOME_KEYS, followThroughOpen, outcomeStart, recipientBody, signing } from "../src/lib/board";
import type { ApprovalQueue, ApprovalRequest } from "../worker/approvals-types";
import type { BoardCycle, BoardOverview, Register, Roster } from "../worker/board-types";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const REQ = "a2AWK0000000AAAAAA";
const CYCLE = "a2BWK0000000AAAAAA";
const ITEM = "a2CWK0000000AAAAAA";

describe("approval requests: what the app accepts", () => {
  it("takes only the fields of a request, checked against their sizes and the type's needs", () => {
    const msg = { type: "message", title: "Reminder", reason: "Class soon", after: "Your class starts Monday.", audience: "January class", touches: 18 };
    expect(readAsk(msg)).toEqual({ ...msg, before: null, purpose: null, scope: null, delivery: null, evidence: null, recovery: null, clinical: false });
    expect(readAsk({ ...msg, type: "payment" })).toBe("bad_request");
    expect(readAsk({ ...msg, id: REQ })).toBe("bad_request");
    expect(readAsk({ ...msg, requestedBy: STAFF })).toBe("bad_request");
    expect(readAsk({ ...msg, title: "x".repeat(121) })).toBe("bad_request");
    expect(readAsk({ ...msg, touches: 1.5 })).toBe("bad_request");
    expect(readAsk({ ...msg, clinical: "yes" })).toBe("bad_request");
    expect(readAsk({ ...msg, after: "" })).toBe("missing_fields");
    expect(readAsk({ type: "k9cost", title: "Vet", reason: "Care", amount: 0 })).toBe("bad_request");
    expect(readAsk({ type: "k9cost", title: "Vet", reason: "Care", amount: 12.345 })).toBe("bad_request");
    expect(readAsk({ type: "k9cost", title: "Vet", reason: "Care", amount: 1200.5 })).toMatchObject({ amount: 1200.5 });
    expect(readAsk(null)).toBe("bad_request");
  });

  it("takes every amount in dollars and cents, and nothing finer than a cent", () => {
    // A computer holds 19.99 x 100 as 1998.9999999999998, so checking the cents by multiplying refused about one real amount in eleven.
    const cost = { type: "k9cost", title: "Vet", reason: "Care" };
    for (const amount of [19.99, 64.1, 0.07, 1100.1, 2500.55]) expect(readAsk({ ...cost, amount })).toMatchObject({ amount });
    const refused: number[] = [];
    for (let c = 1; c <= 100_000; c++) if (readAsk({ ...cost, amount: c / 100 }) === "bad_request") refused.push(c / 100);
    expect([refused.length, refused.slice(0, 5)]).toEqual([0, []]);
    for (const amount of [0.001, 19.999, 64.105]) expect(readAsk({ ...cost, amount })).toBe("bad_request");
  });

  it("says what is wrong with an amount or a count whenever the Worker would refuse it", () => {
    const cost = { type: "k9cost", title: "Vet", reason: "Care", amount: 5 };
    for (const n of [0.5, 19.99, 10_000_000, 10_000_001, 19.999, 0.001, 0, -4]) expect(askProblem({ amount: n }) === null, `amount ${n}`).toBe(readAsk({ ...cost, amount: n }) !== "bad_request");
    for (const n of [0, 18, 1_000_000, 1_000_001, 1.5, -1]) expect(askProblem({ touches: n }) === null, `count ${n}`).toBe(readAsk({ ...cost, touches: n }) !== "bad_request");
    expect([askProblem({ amount: 19.999 }), askProblem({ touches: 2_000_000 })]).toEqual([expect.stringContaining("whole cents"), expect.stringContaining("1,000,000 at most")]);
  });

  it("reshapes Salesforce's answer field by field", () => {
    const q = shapeQueue({
      asOf: "2026-12-21T15:00:00.000+0000", me: STAFF,
      types: [{ key: "message", label: "Group message", open: true, approver: "Pat", maxAmount: null, days: 14, status: "Recommended", extra: "x" }, { key: "merge", label: "Record merge", open: true, approver: null, anyAdmin: true }, { key: "payment", label: "Payment" }],
      requests: [{ id: REQ, type: "message", status: "Waiting", title: "T", mine: true, part: "approver", canDecide: true, secret: "leak",
        approvals: [{ part: "approver", by: "Pat", on: "2026-12-21T15:00:00.000Z" }, { part: "nobody" }] }, { id: "bad", type: "message", status: "Waiting", title: "T" }],
    });
    expect(q.asOf).toBe("2026-12-21T15:00:00.000Z");
    expect(q.rules.map((r) => [r.key, r.anyAdmin])).toEqual([["message", false], ["merge", true]]);
    expect(q.requests).toHaveLength(1);
    expect(q.requests[0].approvals).toEqual([{ part: "approver", by: "Pat", on: "2026-12-21T15:00:00.000Z" }]);
    expect(JSON.stringify(q)).not.toMatch(/leak|extra|005WK/);
  });
});

describe("the Approvals page", () => {
  it("lists what waits for a decision oldest first, as it says it does", () => {
    const at = (day: number) => `2026-12-${day}T15:00:00.000Z`;
    // The answer comes in whatever order Salesforce has it: the page puts it in its own.
    const q = shapeQueue({ asOf: at(21), me: STAFF, types: [], requests: [20, 18, 12].map((day, k) => (
      { id: `a2AWK0000000AAAAA${k}`, type: "message", status: "Waiting", title: `Asked on the ${day}th`, requestedOn: at(day), part: day === 18 ? null : "approver", canDecide: day !== 18, needsYes: day !== 18 })) });
    expect(q.requests.map((r) => r.title)).toEqual(["Asked on the 20th", "Asked on the 18th", "Asked on the 12th"]);
    expect(waitingForMe(q.requests).map((r) => r.title)).toEqual(["Asked on the 12th", "Asked on the 20th"]);
  });
});

describe("a list of requests that didn't all fit", () => {
  const row = (k: number, status: string, day: number) => ({ id: `a2AWK0000000AAAAA${k}`, type: "message", status, title: `T${k}`, requestedOn: `2026-12-${day}T15:00:00.000Z`, mine: true });
  it("says how many are missing, and lists the newest first", () => {
    const q = shapeQueue({ requests: [row(0, "Waiting", 12), row(1, "Done", 20)], missing: 4 });
    expect(newestFirst(q.requests).map((r) => r.title)).toEqual(["T1", "T0"]);
    expect([cutShort(q, "mine"), cutShort(q, "all"), cutShort(q, "waiting")]).toEqual(["4 older requests aren't in this list.", "4 older requests aren't in this list.", null]);
    expect(cutShort(shapeQueue({ requests: [row(0, "Waiting", 12)], missing: 1 }), "waiting")).toMatch(/^1 more request didn't fit here\./);
    expect(cutShort(shapeQueue({ requests: [row(0, "Waiting", 12)] }), "all")).toBeNull();
  });
});

describe("board operations: what the app accepts", () => {
  it("has no approve, vote or sign operation", () => {
    expect(Object.keys(OPS).filter((k) => /approve|vote|sign|consent/.test(k))).toEqual([]);
  });

  it("checks every field and refuses anything else", () => {
    expect(readOp("cycle", { packetId: "2027-Q1-BR01", kind: "Board", opensAt: "2027-01-11T14:00:00.000Z" })).toEqual({ packetId: "2027-Q1-BR01", kind: "Board", opensAt: "2027-01-11T14:00:00.000Z" });
    expect(readOp("cycle", { packetId: "January" })).toBe("bad_packet_id");
    expect(readOp("cycle", { status: "Issued" })).toBe("bad_request");
    expect(readOp("cycle", { opensAt: "2027-01-11 09:00" })).toBe("bad_time");
    expect(readOp("note", { itemId: ITEM, type: "Vote", body: "Yes" })).toBe("bad_request");
    expect(readOp("note", { itemId: ITEM, type: "Question" })).toBe("missing_fields");
    expect(readOp("note", { itemId: ITEM, type: "Question", body: "Why?", seatId: "nope" })).toBe("bad_id");
    expect(readOp("closeout", { itemId: ITEM, recordUrl: "http://example.org/minutes" })).toBe("bad_url");
    expect(readOp("closeout", { itemId: ITEM, verifiedOn: "2026-02-30" })).toBe("bad_date");
    expect(readOp("closeout", { itemId: ITEM, disposition: "Approved", revision: 2, dueOn: null })).toEqual({ itemId: ITEM, disposition: "Approved", revision: 2, dueOn: null });
    expect(readOp("doc", { code: "X1" })).toBe("bad_code");
    expect(readOp("doc-issue", { docId: ITEM, seatIds: [ITEM, ITEM] })).toBe("bad_id");
    expect(readOp("seat", { name: "A", email: "not an email" })).toBe("bad_email");
    expect(readOp("nothing", {})).toBe("bad_request");
  });

  it("takes a pledge in dollars and cents, and nothing finer than a cent", () => {
    // The same arithmetic as an approval's amount: 2500.55 x 100 is held as 250055.00000000003, so multiplying refused it as out of range.
    for (const pledge of [2500.55, 131072.02, 150000, 0]) expect(readOp("execution", { id: ITEM, pledge })).toEqual({ id: ITEM, pledge });
    expect(readOp("execution", { id: ITEM, pledge: 2500.555 })).toBe("bad_number");
  });

  it("keeps directors out until director sign-in is opened", () => {
    expect(shapeRoles({ director: true, seatId: ITEM, seatName: "Seat" }, false)).toMatchObject({ director: false, seatId: null, directorsOpen: false });
    expect(shapeRoles({ director: true, seatId: ITEM, seatName: "Seat" }, true)).toMatchObject({ director: true, seatId: ITEM, directorsOpen: true });
  });

  it("never shows conflict disclosures to anyone but the Secretary and Chair", () => {
    const raw = { id: CYCLE, packetId: "2027-Q1-BR01", kind: "Board", status: "Issued", version: 1, roles: { director: true },
      recipients: [{ id: ITEM, seatId: ITEM, name: "Seat", accessIssue: "secret" }],
      items: [{ id: ITEM, topic: "T", lane: "Decision", revision: 1, disclosures: [{ id: ITEM, disposition: "Pending", from: "Seat" }] }] };
    const asDirector = shapeCycle(raw, true);
    expect(asDirector.items[0].disclosures).toBeNull();
    expect(asDirector.recipients[0].accessIssue).toBeNull();
    const asSecretary = shapeCycle({ ...raw, roles: { secretary: true } }, true);
    expect(asSecretary.items[0].disclosures).toHaveLength(1);
  });

  it("lists the standard register: D01-D15 and S01-S05", () => {
    expect(STANDARD_REGISTER.map((d) => d.code)).toEqual([...Array.from({ length: 15 }, (_, k) => `D${String(k + 1).padStart(2, "0")}`), "S01", "S02", "S03", "S04", "S05"]);
    expect(STANDARD_REGISTER.every((d) => d.title.length <= 80)).toBe(true);
  });
});

describe("the attendee packet PDF", () => {
  const text = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
  const hex = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  const cycle = (n: number): BoardCycle => shapeCycle({
    id: CYCLE, packetId: "2027-Q1-BR01", kind: "Board", status: "Draft", version: 1, opensAt: "2027-01-11T14:00:00.000Z", closesAt: "2027-01-18T22:00:00.000Z",
    chairSummary: "Three items.", roles: { secretary: true },
    items: Array.from({ length: n }, (_, k) => ({ id: `a2CWK00000000${String(k).padStart(5, "0")}`, code: `BR-${String(k + 1).padStart(2, "0")}`, topic: `Item ${k + 1}`,
      lane: "Decision", revision: 2, recommendation: "Adopt. ".repeat(80),
      revisions: [{ version: 2, text: `RESOLVED, current wording ${k + 1}.` }, { version: 1, text: `RESOLVED, old wording ${k + 1}.` }] })),
  }, false);

  it("holds the current wording only, on as many Letter pages as it needs, with every time in Eastern", () => {
    const pdf = text(packetPdf(cycle(6), 1));
    expect(pdf.startsWith("%PDF-1.4\n%")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("/MediaBox [0 0 612 792]");
    expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
    expect(pdf).toContain(hex("RESOLVED, current wording 3."));
    expect(pdf).not.toContain(hex("old wording"));
    expect(pdf).toContain(hex("Review is not authorization."));
    expect(etTime("2027-01-11T14:00:00.000Z")).toBe("Mon, Jan 11, 2027, 9:00 AM ET");
    const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(start, start + 4)).toBe("xref");
    for (const m of pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)) expect(pdf.slice(Number(m[1])).match(/^\d+ 0 obj/)).not.toBeNull();
  });

  it("wraps long words such as links instead of running off the page", () => {
    const lines = wrapText(`see https://example.org/${"x".repeat(300)}`, "F1", 10, 200);
    expect(lines.length).toBeGreaterThan(2);
  });
});

describe("sample data (localhost only)", () => {
  const m = makeEnv({ DEV_MOCK: "1" });
  let cookie = "";
  beforeEach(async () => {
    resetApprovalsMock();
    resetBoardMock();
    cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
  });
  const post = (path: string, body: unknown, write = true) => call(m, `${LOCAL}${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });

  it("approvals: an admin approves their own export alone, someone else's needs the approver, a refusal needs a reason, and the result is recorded", async () => {
    const q = await (await call(m, `${LOCAL}/api/approvals`, { cookie })).json<ApprovalQueue>();
    expect(q.rules.find((r) => r.key === "export")?.approver).toBeNull();
    expect(q.rules.find((r) => r.key === "system")?.open).toBe(false);
    const theirs = q.requests.find((r) => r.canDecide && r.type === "message")!;
    const mine = q.requests.find((r) => r.mine && r.status === "Waiting")!;
    expect([mine.type, mine.blocked, mine.canDecide, mine.needsYes]).toEqual(["export", null, true, true]);
    expect((await post(`/api/approvals/${theirs.id}/decide`, { decision: "decline" })).status).toBe(400);
    expect((await post(`/api/approvals/${theirs.id}/decide`, { decision: "approve" }, false)).status).toBe(403);
    const ok = await (await post(`/api/approvals/${theirs.id}/decide`, { decision: "approve" })).json<ApprovalRequest>();
    expect([ok.status, ok.expiresOn !== null]).toEqual(["Approved", true]);
    expect((await (await post(`/api/approvals/${mine.id}/withdraw`, {})).json<ApprovalRequest>()).status).toBe("Withdrawn");
    const own = await (await post("/api/approvals/request", { type: "export", title: "T", reason: "R", purpose: "P", scope: "S", audience: "A", delivery: "D", touches: 3, clinical: true })).json<ApprovalRequest>();
    expect([own.blocked, own.needsSecond]).toEqual([null, false]);
    expect(await (await post(`/api/approvals/${own.id}/decide`, { decision: "approve" })).json()).toMatchObject({ status: "Approved", mine: true, needsSecond: false });
    const approved = q.requests.find((r) => r.canMarkDone)!;
    expect(await (await post(`/api/approvals/${approved.id}/done`, {})).json()).toEqual({ error: "evidence_required" });
    expect((await (await post(`/api/approvals/${approved.id}/done`, { evidence: "Published on the website" })).json<ApprovalRequest>()).status).toBe("Done");
    const asked = await (await post("/api/approvals/request", { type: "message", title: "T", reason: "R", after: "Words", audience: "All", touches: 3 })).json<ApprovalRequest>();
    expect([asked.status, asked.mine, asked.canWithdraw]).toEqual(["Waiting", true, true]);
  });

  it("approvals: any admin decides the everyday kinds, their own too, and someone else's data export waits for the person named", async () => {
    const q = await (await call(m, `${LOCAL}/api/approvals`, { cookie })).json<ApprovalQueue>();
    expect(q.rules.filter((r) => r.anyAdmin).map((r) => [r.key, r.approver])).toEqual([["message", null], ["claim", null], ["k9cost", null], ["merge", null]]);
    expect(q.rules.find((r) => r.key === "export")?.anyAdmin).toBe(false);
    const theirs = q.requests.find((r) => r.type === "merge" && r.status === "Waiting")!;
    expect([theirs.mine, theirs.canDecide, theirs.blocked]).toEqual([false, true, null]);
    expect((await (await post(`/api/approvals/${theirs.id}/decide`, { decision: "approve" })).json<ApprovalRequest>()).status).toBe("Approved");
    const asked = await (await post("/api/approvals/request", { type: "merge", title: "T", reason: "R", before: "Two", after: "One", evidence: "Same phone", recovery: "Undo", touches: 2 })).json<ApprovalRequest>();
    expect([asked.canDecide, asked.blocked]).toEqual([true, null]);
    expect((await (await post(`/api/approvals/${asked.id}/decide`, { decision: "approve" })).json<ApprovalRequest>()).status).toBe("Approved");
    // Someone who isn't an admin waits for an admin, and their export for whoever is named.
    const trainer = "Sample Trainer", merge = mockAsk(trainer, { type: "merge", title: "T", reason: "R", before: "Two", after: "One", evidence: "E", recovery: "U", touches: 2 }) as ApprovalRequest;
    expect([merge.canDecide, merge.blocked]).toEqual([false, null]);
    expect(() => mockDecide(trainer, merge.id, "approve", null)).toThrow(expect.objectContaining({ apexCode: "own_request" }));
    const theirExport = mockAsk(trainer, { type: "export", title: "T", reason: "R", purpose: "P", scope: "S", audience: "A", delivery: "D", touches: 3 }) as ApprovalRequest;
    expect(theirExport.blocked).toBe("approver_not_named");
    expect(await (await post(`/api/approvals/${theirExport.id}/decide`, { decision: "approve" })).json()).toEqual({ error: "not_approver" });
  });

  it("approvals: the named second person's yes is the second part, and nobody is asked again for a yes they gave", () => {
    const me = "Sample Staff", lead = "Sample Program Lead", trainer = "Sample Trainer";
    setMockApprovers("message", { second: "Always", secondApprover: me });
    const ask = () => mockAsk(trainer, { type: "message", title: "T", reason: "R", after: "Words", audience: "All", touches: 3 }) as ApprovalRequest;
    const waits = (who: string, id: string) => waitingForMe(shapeQueue(mockQueue(who)).requests).some((r) => r.id === id);
    const a = ask();
    const first = mockDecide(me, a.id, "approve", null) as ApprovalRequest;
    expect([first.status, first.approvals.map((x) => x.part), first.needsYes, first.canRefer]).toEqual(["Waiting", ["second"], false, true]);
    expect([waits(me, a.id), waits(lead, a.id)]).toEqual([false, true]);
    expect(() => mockDecide(me, a.id, "approve", null)).toThrow();
    expect((mockDecide(lead, a.id, "approve", null) as ApprovalRequest).status).toBe("Approved");
    // The other way round: the approver's part first, and it leaves that list while the second one is missing.
    const b = ask();
    mockDecide(lead, b.id, "approve", null);
    expect([waits(lead, b.id), waits(me, b.id)]).toEqual([false, true]);
  });

  it("board: a draft is issued only when ready, and the packet handed out is the frozen one", async () => {
    const o = await (await call(m, `${LOCAL}/api/board`, { cookie })).json<BoardOverview>();
    expect(o.roles).toMatchObject({ secretary: true, chair: true });
    expect(o.waiting.length).toBe(2);
    const draft = o.cycles.find((c) => c.status === "Draft")!;
    expect(await (await post("/api/board/issue", { id: draft.id })).json()).toEqual({ error: "release_check_incomplete" });
    for (const check of ["permissions", "links", "legible"]) expect((await post("/api/board/check", { id: draft.id, check, done: true })).status).toBe(200);
    await post("/api/board/confirm-dates", { id: draft.id });
    await post("/api/board/chair-ok", { id: draft.id });
    expect(await (await post("/api/board/issue", { id: draft.id })).json()).toEqual({ error: "items_not_ready" });
    const cy = (await (await call(m, `${LOCAL}/api/board/cycle/${draft.id}`, { cookie })).json<BoardCycle>());
    const after = await (await post("/api/board/revision", { itemId: cy.items[0].id, text: "RESOLVED, that the calendar is adopted." })).json<{ cycle: BoardCycle }>();
    expect(after.cycle.chairOk).toBe(false);
    await post("/api/board/chair-ok", { id: draft.id });
    const issued = await (await post("/api/board/issue", { id: draft.id })).json<{ cycle: BoardCycle }>();
    expect(issued.cycle.status).toBe("Issued");
    const pdf = await call(m, `${LOCAL}/api/board/cycle/${draft.id}/packet`, { cookie });
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("content-security-policy")).toContain("sandbox");
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    expect(await sha256Bytes(bytes)).toBe(issued.cycle.fingerprint);
    expect(new TextDecoder("latin1").decode(bytes)).toContain([..."RESOLVED, that the calendar is adopted."].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
    // Issued: the brief is locked.
    expect(await (await post("/api/board/item", { id: cy.items[0].id, topic: "Changed" })).json()).toEqual({ error: "issued_locked" });
  });

  it("board: recording one person's access problem keeps how the notice went out", async () => {
    const o = await (await call(m, `${LOCAL}/api/board`, { cookie })).json<BoardOverview>();
    const open = o.cycles.find((c) => c.status === "Issued")!;
    const cy = await (await call(m, `${LOCAL}/api/board/cycle/${open.id}`, { cookie })).json<BoardCycle>();
    expect(cy.noticeChannel).toBe("Email from the Secretary (sample)");
    const who = cy.recipients[0].id;
    const row = (c: BoardCycle) => [c.recipients.find((x) => x.id === who)!.accessIssue, c.noticeChannel];
    // What the Secretary's form sends with "How the notice went out" left empty: the form sends every empty field as null.
    const first = await (await post("/api/board/recipient", recipientBody({ id: who, channel: null, accessIssue: "Couldn't open the PDF" }))).json<{ cycle: BoardCycle }>();
    expect(row(first.cycle)).toEqual(["Couldn't open the PDF", "Email from the Secretary (sample)"]);
    // New words there still replace the old ones, and an empty access problem still clears that one.
    const second = await (await post("/api/board/recipient", recipientBody({ id: who, channel: "Email and a mailed copy", accessIssue: null }))).json<{ cycle: BoardCycle }>();
    expect(row(second.cycle)).toEqual([null, "Email and a mailed copy"]);
  });

  it("board: changing one thing about a recorded outcome keeps the recusals and who follows through", async () => {
    // The form has a box for everything the Worker takes, and sends every box: an empty one as null, which erases what was saved.
    expect([...OUTCOME_KEYS].sort()).toEqual(Object.keys(OPS.closeout.fields).filter((k) => k !== "itemId").sort());
    const sent = (itemId: string, start: Record<string, unknown>, typed: Record<string, unknown>) =>
      ({ itemId, ...Object.fromEntries(OUTCOME_KEYS.map((k) => { const v = typed[k] ?? start[k]; return [k, v === "" || v === undefined ? null : v]; })) });
    const o = await (await call(m, `${LOCAL}/api/board`, { cookie })).json<BoardOverview>();
    const past = o.cycles.find((c) => c.packetId === "2026-Q4-BR01")!;
    const item = (c: BoardCycle) => c.items.find((x) => x.code === "BR-02")!;
    const cy = await (await call(m, `${LOCAL}/api/board/cycle/${past.id}`, { cookie })).json<BoardCycle>();
    const before = item(cy);
    expect([before.disposition, before.carryForwardOn !== null]).toEqual(["Deferred", true]);
    // The Secretary adds who recused and who follows through to the deferred item.
    const first = await (await post("/api/board/closeout", sent(before.id, outcomeStart(before),
      { carryForwardOn: before.carryForwardOn, recusals: "Sample Director Two", ownerId: "005SAMPLE000000002", dueOn: "2027-03-01" }))).json<{ cycle: BoardCycle }>();
    expect([item(first.cycle).recusals, item(first.cycle).ownerId, item(first.cycle).dueOn]).toEqual(["Sample Director Two", "005SAMPLE000000002", "2027-03-01"]);
    // Another day they open the form again and only move the day it is carried forward to.
    const second = await (await post("/api/board/closeout", sent(before.id, outcomeStart(item(first.cycle)), { carryForwardOn: "2027-04-20" }))).json<{ cycle: BoardCycle }>();
    const after = item(second.cycle);
    expect([after.recusals, after.ownerId, after.dueOn, after.carryForwardOn], "moving one date erased the recusals, the owner and the due date")
      .toEqual(["Sample Director Two", "005SAMPLE000000002", "2027-03-01", "2027-04-20"]);
  });

  it("board: after a formal outcome the Secretary can still change who follows through and by when, and nothing else", async () => {
    const o = await (await call(m, `${LOCAL}/api/board`, { cookie })).json<BoardOverview>();
    const past = o.cycles.find((c) => c.packetId === "2026-Q4-BR01")!;
    const cy = await (await call(m, `${LOCAL}/api/board/cycle/${past.id}`, { cookie })).json<BoardCycle>();
    const done = cy.items.find((x) => x.disposition === "Approved")!;
    expect([followThroughOpen({ disposition: "Approved", completedOn: null }), followThroughOpen({ disposition: "Approved", completedOn: "2026-12-01" }), followThroughOpen({ disposition: "Not approved", completedOn: null })]).toEqual([true, false, false]);
    const saved = await (await post("/api/board/closeout", { itemId: done.id, ownerId: "005SAMPLE000000002", dueOn: "2027-05-01" })).json<{ cycle: BoardCycle }>();
    const now = saved.cycle.items.find((x) => x.id === done.id)!;
    expect(now).toEqual({ ...done, ownerId: "005SAMPLE000000002", owner: "Sample Coordinator", dueOn: "2027-05-01" });
    expect(await (await post("/api/board/closeout", { itemId: done.id, disposition: "Not approved" })).json()).toEqual({ error: "decision_is_final" });
    expect(await (await post("/api/board/closeout", { itemId: done.id, ownerId: null })).json()).toEqual({ error: "owner_and_due_required" });
  });

  it("board: a new revision of a signed document can be issued to the seats that signed the last one", async () => {
    const o = await (await call(m, `${LOCAL}/api/board`, { cookie })).json<BoardOverview>();
    const adopted = { adoptedByItemId: o.decisions.find((x) => x.disposition === "Approved")!.id, adoptedOn: "2026-11-01", effectiveOn: "2026-11-01" };
    const seats = (await (await call(m, `${LOCAL}/api/board/roster`, { cookie })).json<Roster>()).seats;
    const op = async (name: string, body: unknown) => (await (await post(`/api/board/${name}`, body)).json<{ register: Register }>()).register;
    let reg = await op("doc", { code: "P-1", title: "Records policy (sample)", kind: "Policy", appliesTo: "All seats", revision: "2026", status: "Approved", ...adopted });
    const doc = reg.docs.find((d) => d.code === "P-1")!;
    reg = await op("doc-issue", { docId: doc.id, seatIds: [seats[0].id] });
    reg = await op("execution", { id: reg.executions[0].id, signature: "Signed", signedOn: "2026-11-15" });
    const first = signing(doc.id, reg.executions, reg.seats);
    expect([first.signed, first.current, first.notYet.some((s) => s.id === seats[0].id)]).toEqual([1, 1, false]);
    // Next year's text: a new revision goes back to Draft and is adopted again. The signature above was for the old one.
    await op("doc", { id: doc.id, revision: "2027" });
    reg = await op("doc", { id: doc.id, status: "Approved", ...adopted });
    expect(reg.executions.map((e) => e.stale)).toEqual([true]);
    const next = signing(doc.id, reg.executions, reg.seats);
    expect([next.signed, next.current, next.rows.length, next.notYet.some((s) => s.id === seats[0].id)]).toEqual([0, 0, 1, true]);
    // And issuing the new revision to that seat is what the rules expect: one row a seat for each revision.
    reg = await op("doc-issue", { docId: doc.id, seatIds: [seats[0].id] });
    const again = signing(doc.id, reg.executions, reg.seats);
    expect([again.signed, again.current, again.rows.length, again.notYet.some((s) => s.id === seats[0].id)]).toEqual([0, 1, 2, false]);
  });

  it("board: roster, register, and the standard forms loaded as drafts", async () => {
    const r = await (await call(m, `${LOCAL}/api/board/roster`, { cookie })).json<Roster>();
    expect(r.seats.length).toBe(5);
    const seeded = await (await post("/api/board/doc-seed", {})).json<{ register: Register }>();
    expect(seeded.register.docs.map((d) => d.code)).toHaveLength(20);
    expect(seeded.register.docs.every((d) => d.status === "Draft")).toBe(true);
    const d01 = seeded.register.docs[0];
    expect(await (await post("/api/board/doc-issue", { docId: d01.id, seatIds: [r.seats[0].id] })).json()).toEqual({ error: "not_adopted" });
    expect((await call(m, `${LOCAL}/api/board/register?x=1`, { cookie })).status).toBe(400);
  });
});

describe("as the signed-in user in Salesforce", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let seen: ReturnType<typeof outside> = [];
  let me: Record<string, unknown> = {};
  const posted: { path: string; body: Record<string, unknown> }[] = [];
  function salesforce() {
    posted.length = 0;
    seen = outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (init?.method === "POST") posted.push({ path: u.pathname, body: JSON.parse(String(init.body)) });
      if (u.pathname === "/services/apexrest/wcfapprovals/v1/decide") return json({ error: "own_request" }, 400);
      if (u.pathname === "/services/apexrest/wcfapprovals/v1/request")
        return json({ id: REQ, type: "message", status: "Waiting", title: "T", mine: true, canWithdraw: true });
      if (u.pathname === "/services/apexrest/wcfboard/v1/me") return json(me);
      if (u.pathname === "/services/apexrest/wcfboard/v1/overview") return json({ asOf: "2026-12-21T15:00:00.000Z", roles: me, cycles: [], waiting: [], decisions: [] });
      if (u.pathname === "/services/apexrest/wcfboard/v1/cycle")
        return json({ id: CYCLE, packetId: "2027-Q1-BR01", kind: "Board", status: "Draft", version: 1, roles: me,
          items: [{ id: ITEM, code: "BR-01", topic: "Calendar", lane: "Decision", revision: 3, revisions: [{ version: 3, text: "RESOLVED, adopt." }] }] });
      if (u.pathname === "/services/apexrest/wcfboard/v1/issue")
        return json({ id: CYCLE, packetId: "2027-Q1-BR01", kind: "Board", status: "Issued", version: 1, roles: me, items: [] });
      return undefined;
    });
  }
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    me = { secretary: true, chair: false, responder: false, director: false };
  });
  afterEach(() => vi.restoreAllMocks());

  it("passes a rule's refusal back by its code, sends only the checked fields, and never logs the words", async () => {
    salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/approvals/${REQ}/decide`, { cookie, method: "POST", write: true, body: JSON.stringify({ decision: "decline", note: "Private reason" }) });
    expect([r.status, await r.json()]).toEqual([400, { error: "own_request" }]);
    const ask = await call(e, `${APP}/api/approvals/request`, { cookie, method: "POST", write: true, headers: { "X-WCF-Save": "press-0000000000000009" },
      body: JSON.stringify({ type: "message", title: "T", reason: "Secret reason", after: "Words", audience: "All", touches: 3 }) });
    expect(ask.status).toBe(200);
    expect(posted.find((p) => p.path.endsWith("/request"))!.body).toEqual({ type: "message", title: "T", reason: "Secret reason", after: "Words", audience: "All",
      touches: 3, before: null, purpose: null, scope: null, delivery: null, evidence: null, recovery: null, clinical: false, saveKey: "press-0000000000000009" });
    expect(seen.filter((s) => s.url.includes("/apexrest/")).every((s) => s.auth === "Bearer access-1")).toBe(true);
    const log = await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'approvals.%' ORDER BY id").all();
    expect(log.results).toEqual([
      { action: "approvals.decide", record_id: REQ, outcome: "error", detail: "decline: own_request" },
      { action: "approvals.request", record_id: REQ, outcome: "ok", detail: "message" },
    ]);
    expect(JSON.stringify(log.results)).not.toMatch(/Private|Secret/);
  });

  it("keeps a director out while director sign-in is closed, and lets them in once it is opened", async () => {
    salesforce();
    me = { secretary: false, chair: false, responder: false, director: true, seatId: ITEM, seatName: "Seat" };
    const cookie = await staff();
    expect(await (await call(e, `${APP}/api/board`, { cookie })).json()).toEqual({ error: "no_board_role" });
    expect(await (await call(e, `${APP}/api/board/me`, { cookie })).json()).toMatchObject({ director: false, directorsOpen: false });
    const opened = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, BOARD_DIRECTOR_SIGNIN: "1" });
    expect((await call(opened, `${APP}/api/board`, { cookie })).status).toBe(200);
  });

  it("sends the press's key with a note or a conflict only, and never logs the words", async () => {
    salesforce();
    const cookie = await staff(), key = "press-0000000000000009", headers = { "X-WCF-Save": key };
    const go = (op: string, body: unknown) => call(e, `${APP}/api/board/${op}`, { cookie, method: "POST", write: true, headers, body: JSON.stringify(body) });
    await go("note", { itemId: ITEM, type: "Question", body: "Private question" });
    await go("disclosure", { itemId: ITEM });
    await go("answer", { itemId: ITEM, text: "Yes" });
    expect(posted.filter((p) => p.path.includes("/wcfboard/")).map((p) => p.body)).toEqual([
      { itemId: ITEM, type: "Question", body: "Private question", saveKey: key }, { itemId: ITEM, saveKey: key }, { itemId: ITEM, text: "Yes" }]);
    const log = await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'board.%'").all();
    expect(log.results).toHaveLength(3);
    expect(JSON.stringify(log.results)).not.toMatch(/Private|press-/);
  });

  it("issues with a PDF it built itself, its fingerprint, and the revision of each item", async () => {
    salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/board/issue`, { cookie, method: "POST", write: true, body: JSON.stringify({ id: CYCLE, pdf: "forged", fingerprint: "0".repeat(64) }) });
    expect(r.status).toBe(400);
    const ok = await call(e, `${APP}/api/board/issue`, { cookie, method: "POST", write: true, body: JSON.stringify({ id: CYCLE }) });
    expect(ok.status).toBe(200);
    const sent = posted.find((p) => p.path.endsWith("/issue"))!.body;
    expect(sent.revisions).toEqual({ [ITEM]: 3 });
    const bytes = Uint8Array.from(atob(String(sent.pdf)), (ch) => ch.charCodeAt(0));
    expect(await sha256Bytes(bytes)).toBe(sent.fingerprint);
    const log = await env.DB.prepare("SELECT action, record_id, outcome FROM audit_log WHERE action LIKE 'board.%'").all();
    expect(log.results).toEqual([{ action: "board.issue", record_id: CYCLE, outcome: "ok" }]);
  });
});

describe("one press of Send request", () => {
  const body = { type: "message", title: "T", reason: "R", after: "Words", audience: "All", touches: 3 };
  const KEY = "press-0000000000000001";
  it("is one request, however often it is sent, and another press makes another one", async () => {
    resetApprovalsMock();
    const m = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const send = async (key: string | null) =>
      (await (await call(m, `${LOCAL}/api/approvals/request`, { cookie, method: "POST", write: true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) })).json<ApprovalRequest>()).id;
    const first = await send(KEY);
    expect(await send(KEY)).toBe(first);
    expect(new Set([first, await send("press-0000000000000002"), await send(null)]).size).toBe(3);
  });

  it("carries a key of its own from the page", async () => {
    // Loaded this way because the page's code is typechecked with the browser's types, not these.
    const { api } = (await Object.values(import.meta.glob("../src/lib/api.ts"))[0]()) as { api: { askApproval: (ask: unknown) => Promise<unknown> } };
    let page: { key: string | null; body: string } | null = null;
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => { page = { key: new Headers(init.headers).get("X-WCF-Save"), body: String(init.body) }; return json({ id: REQ }); });
    await api.askApproval({ type: "message", title: "T", reason: "R" });
    vi.unstubAllGlobals();
    expect(page!.key).toMatch(/^[A-Za-z0-9-]{16,40}$/);
    expect(page!.body).not.toContain(page!.key!);
  });
});

describe("one press of Send note, or of recording a conflict", () => {
  const KEY = "press-0000000000000001";
  it("is one record, however often it is sent", async () => {
    resetBoardMock();
    const m = makeEnv({ DEV_MOCK: "1" }), cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const read = async <T,>(path: string) => (await call(m, `${LOCAL}${path}`, { cookie })).json<T>();
    const open = (await read<BoardOverview>("/api/board")).cycles.find((c) => c.status === "Issued")!;
    const cycle = () => read<BoardCycle>(`/api/board/cycle/${open.id}`);
    const first = await cycle(), itemId = first.items[0].id, seatId = first.recipients[0].seatId;
    const count = async () => { const i = (await cycle()).items[0]; return [i.notes.length, i.disclosures!.length]; };
    const send = async (op: string, body: object, key: string | null) =>
      (await call(m, `${LOCAL}/api/board/${op}`, { cookie, method: "POST", write: true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify({ itemId, seatId, ...body }) })).status;
    const [notes, conflicts] = await count();
    const both = async (key: string | null) => [await send("note", { type: "Question", body: "Who keeps them?" }, key), await send("disclosure", {}, key)];
    expect([await both(KEY), await both(KEY)]).toEqual([[200, 200], [200, 200]]);
    expect(await count()).toEqual([notes + 1, conflicts + 1]);
    await both("press-0000000000000002");
    await both(null);
    expect(await count()).toEqual([notes + 3, conflicts + 3]);
  });

  it("carries the same key again from the page after a lost answer, and nothing in the body can name one", async () => {
    const { api } = (await Object.values(import.meta.glob("../src/lib/api.ts"))[0]()) as { api: { boardAdd: (op: string, body: unknown) => Promise<unknown> } };
    const keys: (string | null)[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      keys.push(new Headers(init.headers).get("X-WCF-Save"));
      return keys.length === 1 ? new Response(JSON.stringify({ error: "salesforce_unavailable" }), { status: 502 }) : json({ ok: true });
    });
    const add = () => api.boardAdd("note", { itemId: REQ, type: "Question", body: "Why?" }).catch(() => undefined);
    await add(); await add(); await add();
    vi.unstubAllGlobals();
    expect(keys[0]).toMatch(/^[A-Za-z0-9-]{16,40}$/);
    expect([keys[1] === keys[0], keys[2] === keys[0]]).toEqual([true, false]);
    expect(readOp("note", { itemId: REQ, type: "Question", body: "Why?", saveKey: KEY })).toBe("bad_request");
  });
});

describe("sample data when the Worker has just started", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("dates the sample requests and the sample review from today, though a Worker has no clock while its files load", async () => {
    // While a Worker's files load, the time reads zero. Load both sample files that way, then ask with the clock running.
    vi.resetModules();
    vi.spyOn(Date, "now").mockReturnValue(0);
    const approvals = await import("../worker/approvals-mock");
    const board = await import("../worker/board-mock");
    vi.restoreAllMocks();
    const near = (iso: string | null, days = 30) => Math.abs(Date.parse(iso ?? "") - Date.now()) < days * 86_400_000;

    const queue = approvals.mockQueue("Sample Staff") as ApprovalQueue;
    const merge = queue.requests.find((r) => r.ref === "APR-01006")!;
    expect([merge.status, near(merge.requestedOn)], "an approval from yesterday read Expired, asked for in 1969").toEqual(["Approved", true]);
    expect(queue.requests.every((r) => near(r.requestedOn))).toBe(true);

    // The review that is out now opened yesterday and closes within the week.
    const overview = board.mockBoardGet("overview", {}) as BoardOverview;
    const out = overview.cycles.find((c) => c.status === "Issued")!;
    expect([near(out.opensAt, 3), Date.parse(out.closesAt ?? "") > Date.now()], "the sample review opened in 1969 and had closed in 1970").toEqual([true, true]);
  });
});
