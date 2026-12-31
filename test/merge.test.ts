// One person, one record (worker/merge.ts): what the app sends Salesforce, how the answer is reshaped, the app-account
// rule only the app can check, the activity log, and the sample data's whole path from asking to undoing.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { changedText, MERGE_ERRORS, REFUSAL_TEXT } from "../src/lib/merge";
import * as clientTypes from "../src/lib/merge-types";
import { resetApprovalsMock } from "../worker/approvals-mock";
import { resetMergeMock } from "../worker/merge-mock";
import * as workerTypes from "../worker/merge-types";
import type { MergeOne, MergePair, MergePerson } from "../worker/merge-types";
import type { ApprovalQueue } from "../worker/approvals-types";
import { withAccounts } from "../worker/merge";
import apex from "../salesforce/classes/WCF_PersonMerge.cls?raw";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const KEEP = "003WK000001KEEPAAA", GONE = "003WK000001GONEAAA", SELF = "003WK000001SELFAAA";
const MERGE = "a3MWK000001MERGAAA", REQ = "a2AWK0000000AAAAAA";
const SEEN = "ab".repeat(32);
const BASE = "/services/apexrest/wcfmerge/v1/";

const side = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: "Ann Example", added: "2026-05-01", source: "Website form", imported: false, status: "Interested", participation: null, consent: "Consented", volunteer: null,
  noContact: ["DoNotCall", "PCL5"], counts: { checkins: 2, followups: 9, gifts: 0 }, PCL5_Total__c: 61, ...over,
});
const compare = (over: Record<string, unknown> = {}) => ({
  keep: side(KEEP), gone: side(GONE, { name: "Anne Example" }),
  rows: [{ key: "email", keep: "a@example.org", gone: "b@example.org", same: false, pick: "keep" }, { key: "ssn", keep: "1", gone: "2" }],
  why: ["same_phone", "same_horoscope"], refusal: null, keepReasons: [], goneReasons: [], warnings: ["no_contact", "odd"], carries: ["Alternate Email"], seen: SEEN, ...over,
});
const one = (state: string, over: Record<string, unknown> = {}) => ({
  asOf: "2026-12-23T15:00:00.000Z", id: MERGE, ref: "MRG-0001", state, open: true, decider: "Pat Lead", keepId: KEEP, keepName: "Ann Example", goneId: state === "merged" ? null : GONE, goneName: "Anne Example",
  askedBy: "Kim Staff", askedOn: "2026-12-22T15:00:00.000Z", canMerge: true, canUndo: true,
  request: { id: REQ, ref: "APR-00001", reason: "Private reason", note: null, decidedBy: "Pat Lead", decidedOn: "2026-12-22T16:00:00.000Z", expiresOn: "2026-12-29" },
  ...(["waiting", "approved"].includes(state) ? { compare: compare(), changed: false } : { rows: [], moved: 4, notesFull: false, mergedOn: "2026-12-23T15:00:00.000Z", mergedBy: "Kim Staff" }), ...over,
});

describe("a merge through Salesforce", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let posted: { path: string; body: Record<string, unknown> }[] = [];
  let answers: Record<string, () => Response> = {};
  const contacts = [KEEP, GONE];

  function salesforce() {
    posted = [];
    return outside((u, init) => {
      if (u.pathname === "/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.pathname === `/id/${ORG}/${STAFF}`) return json({ user_id: STAFF, organization_id: ORG, display_name: "Kim Staff", active: true });
      if (!u.pathname.startsWith(BASE)) return undefined;
      const route = u.pathname.slice(BASE.length);
      if (init?.method === "POST") posted.push({ path: route, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (u.searchParams.get("id") === SELF) return json({ error: "own_record" }, 403);
      return answers[route]?.() ?? json({ error: "not_found" }, 404);
    });
  }
  const account = (contact: string) => env.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at) VALUES (?, ?, ?, 'x', 0, 'v', 1, 1)")
    .bind(`mg-${contact}`, contact, `mac-${contact}`).run();
  const noAccounts = () => env.DB.prepare("DELETE FROM members WHERE contact_id IN (?, ?)").bind(...contacts).run();
  const post = (cookie: string, path: string, body: unknown, write = true) => call(e, `${APP}/api/merge/${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
  const logged = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'merge.%' ORDER BY id").all()).results;
  const ask = { keep: KEEP, gone: GONE, picks: { email: "gone" }, reason: "  Same phone,\n confirmed on a call ", seen: SEEN };
  let ck = "";

  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    await noAccounts();
    answers = {
      person: () => json({ asOf: "x", person: { id: KEEP, name: "Ann Example" }, more: 0, lookalikes: 3,
        matches: [{ id: GONE, name: "Anne Example", added: "2026-06-01", why: ["same_phone"], email: "b@example.org", Birthdate: "1980-01-01" }, { id: KEEP, name: "Ann Example", why: ["same_name"] }, { id: SELF, name: "X", why: ["nothing"] }],
        merges: [{ id: MERGE, ref: "MRG-0001", state: "merged", kept: true, otherName: "Anne Example", on: "2026-12-23T15:00:00.000Z" }, { id: MERGE, state: "odd" }] }),
      pair: () => json({ asOf: "2026-12-23T15:00:00.000Z", state: "new", open: true, decider: null, anyAdmin: true, own: true, blocked: null, approverId: STAFF, compare: compare() }),
      one: () => json(one("approved")), ask: () => json(one("waiting")), run: () => json(one("merged")),
      undo: () => json(one("undone", { undo: { on: "2026-12-23T16:00:00.000Z", by: "Kim Staff", reason: "Two people", moved: 4, remade: false, left: [{ what: "Notes", count: 1 }], kept: ["Email"], notFilled: [], errors: ["raw words"] } })),
    };
    salesforce();
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    ck = cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  });
  afterEach(async () => { vi.restoreAllMocks(); await noAccounts(); });

  it("passes on only what the pages show", async () => {
    const p = await (await call(e, `${APP}/api/merge/person/${KEEP}`, { cookie: ck })).json<MergePerson>();
    expect(p.matches.map((m) => m.id)).toEqual([GONE]);
    expect(p.lookalikes).toBe(3);
    expect(p.merges).toHaveLength(1);
    const d = await (await call(e, `${APP}/api/merge/pair/${KEEP}/${GONE}`, { cookie: ck })).json<MergePair>();
    expect([d.open, d.decider, d.anyAdmin, d.own, d.stuck]).toEqual([true, null, true, true, false]);
    expect(d.compare.rows.map((r) => r.key)).toEqual(["email"]);
    expect(d.compare.why).toEqual(["same_phone"]);
    expect(d.compare.warnings).toEqual(["no_contact"]);
    expect(d.compare.keep.noContact).toEqual(["DoNotCall"]);
    expect(d.compare.keep.counts).toEqual({ checkins: 2 });
    expect(JSON.stringify([p, d])).not.toMatch(/PCL5|1980-01-01|followups|horoscope/);
  });

  it("refuses bad input, other people's answers and a call from another site", async () => {
    for (const path of [`person/nope`, `person/${KEEP}?all=1`, `pair/${KEEP}/nope`, `pair/${KEEP}/${KEEP}`, "nope"])
      expect((await call(e, `${APP}/api/merge/${path}`, { cookie: ck })).status, path).toBe(400);
    expect((await call(e, `${APP}/api/merge/person/${GONE}`, { cookie: ck })).status).toBe(502);
    expect((await call(e, `${APP}/api/merge/pair/${GONE}/${KEEP}`, { cookie: ck })).status).toBe(502);
    expect((await call(e, `${APP}/api/merge/person/${KEEP}`)).status).toBe(401);
    for (const bad of [{ ...ask, gone: KEEP }, { ...ask, gone: GONE.slice(0, 15) }, { ...ask, picks: { email: "both" } }, { ...ask, picks: { Birthdate: "gone" } }, { ...ask, seen: "x" }, { ...ask, status: "Approved" }, null])
      expect([(await post(ck, "ask", bad)).status, JSON.stringify(bad)]).toEqual([400, JSON.stringify(bad)]);
    expect(await (await post(ck, "ask", { ...ask, reason: "same" })).json()).toEqual({ error: "reason_required" });
    expect(await (await post(ck, `${MERGE}/undo`, { reason: "oops" })).json()).toEqual({ error: "reason_required" });
    expect((await post(ck, `${MERGE}/run`, { force: true })).status).toBe(400);
    for (const p of ["ask", `${MERGE}/run`, `${MERGE}/undo`]) expect((await post(ck, p, {}, false)).status).toBe(403);
    expect(posted).toEqual([]);
  });

  it("asks, merges and undoes, and logs the step and the record numbers only", async () => {
    expect((await (await post(ck, "ask", ask)).json<MergeOne>()).state).toBe("waiting");
    expect(posted[0]).toEqual({ path: "ask", body: { ...ask, reason: "Same phone, confirmed on a call" } });
    const m = await (await post(ck, `${MERGE}/run`, {})).json<MergeOne>();
    expect([m.state, m.goneId, m.moved]).toEqual(["merged", null, 4]);
    const u = await (await post(ck, `${MERGE}/undo`, { reason: "They are two people" })).json<MergeOne>();
    expect(u.undo).toMatchObject({ moved: 4, left: [{ what: "Notes", count: 1 }], kept: ["Email"] });
    expect(JSON.stringify(u)).not.toContain("raw words");
    expect(posted.map((p) => p.path)).toEqual(["ask", "run", "undo"]);
    const log = await logged();
    expect(log).toEqual([
      { action: "merge.ask", record_id: MERGE, outcome: "ok", detail: `${GONE} into ${KEEP}` },
      { action: "merge.run", record_id: MERGE, outcome: "ok", detail: `${GONE} into ${KEEP}` },
      { action: "merge.undo", record_id: MERGE, outcome: "ok", detail: GONE },
    ]);
    expect(JSON.stringify(log)).not.toMatch(/Example|confirmed|two people|example\.org/);
  });

  it("keeps the record a person's app account belongs to", async () => {
    await account(GONE);
    const d = await (await call(e, `${APP}/api/merge/pair/${KEEP}/${GONE}`, { cookie: ck })).json<MergePair>();
    expect([d.compare.refusal, d.compare.goneReasons, d.compare.gone.account]).toEqual(["keep_other", ["app_account"], "active"]);
    expect(await (await post(ck, "ask", ask)).json()).toEqual({ error: "keep_other" });
    // Opened after the approval: still stopped, before Salesforce is asked to merge.
    expect(await (await post(ck, `${MERGE}/run`, {})).json()).toEqual({ error: "keep_other" });
    await account(KEEP);
    expect(await (await post(ck, "ask", ask)).json()).toEqual({ error: "both_accounts" });
    expect(await (await post(ck, `${MERGE}/run`, {})).json()).toEqual({ error: "both_accounts" });
    expect(posted).toEqual([]);
  });

  it("says why Salesforce refused, and logs a look at one's own record", async () => {
    answers.run = () => json({ error: "changed_since" }, 400);
    expect(await (await post(ck, `${MERGE}/run`, {})).json()).toEqual({ error: "changed_since" });
    answers.undo = () => json({ error: "not_yours" }, 403);
    const no = await post(ck, `${MERGE}/undo`, { reason: "They are two people" });
    expect([no.status, await no.json()]).toEqual([403, { error: "not_yours" }]);
    answers.one = () => json(one("approved", { compare: undefined }));
    expect((await post(ck, `${MERGE}/run`, {})).status).toBe(502);
    const own = await call(e, `${APP}/api/merge/person/${SELF}`, { cookie: ck });
    expect([own.status, await own.json()]).toEqual([403, { error: "own_record" }]);
    expect(await logged()).toEqual([
      { action: "merge.run", record_id: MERGE, outcome: "error", detail: "changed_since" },
      { action: "merge.undo", record_id: MERGE, outcome: "denied", detail: "not_yours" },
      { action: "merge.run", record_id: MERGE, outcome: "error", detail: "upstream" },
      { action: "merge.view", record_id: SELF, outcome: "denied", detail: "own_record" },
    ]);
  });
});

describe("the app-account rule", () => {
  it("only ever adds a reason to stop, never takes one of Salesforce's away", () => {
    expect(withAccounts(null, [], [], "none", "none").refusal).toBeNull();
    expect(withAccounts(null, [], [], "active", "none")).toEqual({ refusal: null, keepReasons: ["app_account"], goneReasons: [] });
    expect(withAccounts(null, [], [], "none", "invited").refusal).toBe("keep_other");
    expect(withAccounts(null, ["further_along"], [], "none", "review").refusal).toBe("both_in_use");
    expect(withAccounts("keep_other", [], ["further_along"], "active", "none").refusal).toBe("both_in_use");
    expect(withAccounts("both_in_use", ["app_records"], ["further_along"], "none", "none").refusal).toBe("both_in_use");
    for (const r of ["name_only", "no_match", "already_asked", "two_staff"] as const) expect(withAccounts(r, [], [], "none", "none").refusal).toBe(r);
  });
});

describe("words and shapes", () => {
  it("has plain words for every refusal, and the same lists on both sides", () => {
    for (const r of workerTypes.REFUSALS) expect(MERGE_ERRORS[r], r).toBe(REFUSAL_TEXT[r]);
    expect(MERGE_ERRORS.changed_since).toMatch(/nothing was merged/);
    for (const k of ["WHY", "MERGE_STATES", "PICKS", "REFUSALS", "REASONS", "WARNINGS", "COUNTS", "NO_CONTACT", "REASON_MIN", "ASK_REASON_MAX", "UNDO_REASON_MAX"] as const)
      expect(clientTypes[k], k).toEqual(workerTypes[k]);
  });

  it("lets whoever asked withdraw a merge that was approved and can't run, and ask again", async () => {
    // When a record changed after the approval, the merge is refused and no new request can be made while this one is open.
    const e = makeEnv({ DEV_MOCK: "1" }), KEEP = "003SAMPLE0000001", GONE = "003SAMPLE0000032", MERGE = "a0XSAMPLE0009001";
    resetMergeMock();
    resetApprovalsMock();
    const ck = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const get = async <T>(p: string) => (await call(e, `${LOCAL}/api/${p}`, { cookie: ck })).json<T>();
    const withdraw = async (id: string) => (await call(e, `${LOCAL}/api/approvals/${id}/withdraw`, { cookie: ck, method: "POST", write: true, body: "{}" })).json<Record<string, unknown>>();
    const requests = (await get<ApprovalQueue>("approvals")).requests;
    const approved = requests.find((r) => r.mergeId === MERGE)!;
    expect([approved.status, approved.mine, approved.canWithdraw]).toEqual(["Approved", true, true]);
    expect((await get<MergePair>(`merge/pair/${KEEP}/${GONE}`)).compare.refusal).toBe("already_asked");
    expect((await withdraw(approved.id)).status).toBe("Withdrawn");
    expect((await get<MergeOne>(`merge/${MERGE}`)).state).toBe("withdrawn");
    expect((await get<MergePair>(`merge/pair/${KEEP}/${GONE}`)).compare.refusal).toBeNull();
    // Any other approved request stays as it was: only a merge that hasn't run can be taken back.
    const other = requests.find((r) => r.status === "Approved" && r.mine && !r.mergeId)!;
    expect(other.canWithdraw).toBe(false);
    expect(await withdraw(other.id)).toEqual({ error: "bad_change" });
    resetMergeMock();
    resetApprovalsMock();
    for (const state of ["waiting", "approved"] as const) expect(changedText(state), state).toMatch(/Whoever asked can withdraw this request in Approvals\./);
    expect(changedText("board")).toMatch(/can't be withdrawn\. Once the board's answer is recorded, look at the records again and ask again\./);
  });
});

describe("sample data", () => {
  const e = makeEnv({ DEV_MOCK: "1" });
  const TOM = "003SAMPLE0000005", THOMAS = "003SAMPLE0000031";
  afterEach(() => { resetMergeMock(); resetApprovalsMock(); });

  it("goes from two records to one and back, with the request in Approvals", async () => {
    resetMergeMock();
    resetApprovalsMock();
    const ck = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    const get = async <T>(p: string) => (await call(e, `${LOCAL}/api/${p}`, { cookie: ck })).json<T>();
    const post = (p: string, body: unknown) => call(e, `${LOCAL}/api/merge/${p}`, { cookie: ck, method: "POST", write: true, body: JSON.stringify(body) });
    expect((await get<MergePerson>(`merge/person/${TOM}`)).matches.map((m) => m.id)).toEqual([THOMAS]);
    expect((await get<MergePair>(`merge/pair/${THOMAS}/${TOM}`)).compare.refusal).toBe("keep_other");
    const pair = await get<MergePair>(`merge/pair/${TOM}/${THOMAS}`);
    const asked = await (await post("ask", { keep: TOM, gone: THOMAS, picks: { name: "gone" }, reason: "Same phone, same street", seen: pair.compare.seen })).json<MergeOne>();
    expect(asked.state).toBe("waiting");
    // Anyone who compares the two again is led to the request that is already open.
    const again = (await get<MergePair>(`merge/pair/${TOM}/${THOMAS}`)).compare;
    expect([again.refusal, again.openId, pair.compare.openId]).toEqual(["already_asked", asked.id, null]);
    expect(await (await post(`${asked.id}/run`, {})).json()).toEqual({ error: "not_approved" });
    expect((await get<ApprovalQueue>("approvals")).requests.find((r) => r.mergeId === asked.id)).toMatchObject({ status: "Waiting", type: "merge", canDecide: true });
    // The admin who asked says yes alone, and the merge opens (Seth, Dec 31 2026).
    const request = (await get<ApprovalQueue>("approvals")).requests.find((r) => r.mergeId === asked.id)!;
    expect((await call(e, `${LOCAL}/api/approvals/${request.id}/decide`, { cookie: ck, method: "POST", write: true, body: JSON.stringify({ decision: "approve" }) })).status).toBe(200);
    expect(await get<MergeOne>(`merge/${asked.id}`)).toMatchObject({ state: "approved", canMerge: true });
    expect((await (await post(`${asked.id}/run`, {})).json<MergeOne>()).state).toBe("merged");

    const approved = "a0XSAMPLE0009001";
    const row = async () => (await get<ApprovalQueue>("approvals")).requests.find((r) => r.mergeId === approved);
    expect(await row()).toMatchObject({ status: "Approved", canMarkDone: false });
    expect((await (await post(`${approved}/run`, {})).json<MergeOne>()).state).toBe("merged");
    expect(await row()).toMatchObject({ status: "Done" });
    expect(await (await post(`${approved}/run`, {})).json()).toEqual({ error: "already_done" });
    const back = await (await post(`${approved}/undo`, { reason: "They are two people" })).json<MergeOne>();
    expect([back.state, back.undo?.reason]).toEqual(["undone", "They are two people"]);
  });
});

describe("undoing a merge where Salesforce has duplicate rules", () => {
  // An Apex test can't switch a duplicate rule on, so this reads the class: the two saves on a person must pass one that warns.
  it("lets both saves on a person pass a duplicate rule that warns", () => {
    const part = (from: string, to: string) => apex.slice(apex.indexOf(from), apex.indexOf(to, apex.indexOf(from)));
    expect(part("static Database.DMLOptions pastDuplicates(", "return o;")).toContain("o.DuplicateRuleHeader.allowSave = true;");
    expect(part("static void restoreKept(", "\n    }\n")).toContain("Database.update(fix, pastDuplicates(true))");
    const back = part("static Id bringBack(", "\n    }\n");
    expect(back).toContain("Database.insert(c, pastDuplicates(false))");
    expect(back.match(/\binsert\b/g)).toHaveLength(1);
  });
});
