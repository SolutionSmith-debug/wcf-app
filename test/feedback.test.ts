// Feedback, the staff side (worker/feedback.ts). Salesforce (WCF_AppFeedback) decides who is an admin; these tests check what the Worker
// refuses, passes on and logs. The member side is in member-isolation.test.ts, and shared logins in staff-profiles.test.ts.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEEDBACK_KINDS, FEEDBACK_MAX, feedbackProblems, type FeedbackList, type MemberFeedback, type StaffFeedback } from "../src/lib/feedback";
import { TODO_AREAS } from "../src/lib/todo";
import { TOOLS } from "../worker/agent-tools";
import { cleanTodo } from "../worker/todo";
import feedbackClass from "../salesforce/classes/WCF_Feedback.cls?raw";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TFBACKA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/feedback`;
const ONE = "a5FWK0000000001AAA", TWO = "a5FWK0000000002AAA", ANN = "003WK000000ANNFBAA", KEY = "press-0000000000000001", AT = "2026-12-28T15:00:00Z";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const GOOD = { kind: "bug", about: "Volunteers", text: "The list jumps.\n\nEvery time." };

const sent = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "bug", about: "Volunteers", text: "The list jumps.", state: "new", on: AT, secret: "leak-me", ...over });
const item = (id: string, over: Record<string, unknown> = {}) => ({ ...sent(id), device: "Chrome on Windows", member: false, personId: null, person: null, by: "Sam Staff", changedOn: null, changedBy: null, email: "leak-me", ...over });

let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length + 1);
    asked.push({ method: init?.method ?? "GET", path, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path === "mine") return json({ admin: false, mine: [sent(ONE), { id: "odd" }], more: 4 });
    if (path === "send") return json({ admin: true, mine: [sent(TWO), sent(ONE)], more: 0, id: TWO });
    if (path.startsWith("all")) return json({ show: "open", items: [item(ONE), item(TWO, { member: true, personId: ANN, person: "Ann Example", by: null, kind: "suggestion", device: null }), item("nope"), item(ONE, { state: "fixed" })], more: 2 });
    return json({ item: item(ONE, { state: "working", changedOn: AT, changedBy: "Sam Staff" }) });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/feedback${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: { "User-Agent": CHROME, ...(key ? { "X-WCF-Save": key } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'feedback.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("sending", () => {
  it("gives what this login sent, without an Id or a field it doesn't know", async () => {
    const text = await (await call(live, `${BASE}/api/feedback`, { cookie: await signIn() })).text();
    expect(JSON.parse(text) as StaffFeedback).toEqual({ admin: false, mine: [{ kind: "bug", about: "Volunteers", text: "The list jumps.", state: "new", on: "2026-12-28T15:00:00.000Z" }], more: 4 });
  });
  it("sends the three things, a rough name for the computer with a bug report only, and the key of the press", async () => {
    expect(await send("", GOOD)).toMatchObject({ status: 200, body: { admin: true, more: 0 } });
    expect(asked.at(-1)).toEqual({ method: "POST", path: "send", body: { ...GOOD, device: "Chrome on Windows", key: KEY } });
    await send("", { kind: "suggestion", about: null, text: "  Darker lines.  " });
    expect(asked.at(-1)!.body).toEqual({ kind: "suggestion", about: null, text: "Darker lines.", device: null, key: KEY });
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual([["feedback.send", TWO, "ok", null], ["feedback.send", TWO, "ok", null]]);
    expect(JSON.stringify(rows)).not.toMatch(/jumps|Darker|Volunteers/);
  });
  it("refuses anything else before Salesforce is asked", async () => {
    for (const bad of [{ ...GOOD, kind: "praise" }, { ...GOOD, text: " \n " }, { ...GOOD, text: "x".repeat(FEEDBACK_MAX.text + 1) }, { ...GOOD, about: "x".repeat(FEEDBACK_MAX.about + 1) }, { ...GOOD, device: "Mine" }, { ...GOOD, by: USER }, { kind: "bug", text: "x" }, [], null])
      expect((await send("", bad)).status).toBe(400);
    expect((await send("", GOOD, { key: null })).status).toBe(400);
    expect((await send("", GOOD, { write: false })).status).toBe(403);
    expect((await call(live, `${BASE}/api/feedback`)).status).toBe(401);
    expect((await call(live, `${BASE}/api/feedback?user=${USER}`, { cookie: await signIn() })).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("passes on the day's limit", async () => {
    refuse = [409, "enough"];
    expect(await send("", GOOD)).toEqual({ status: 409, body: { error: "enough" } });
    expect((await log()).map((r) => [r.outcome, r.record_id, r.detail])).toEqual([["error", null, "enough"]]);
  });
});

describe("what everyone sent", () => {
  it("shows members and staff, and drops a row it can't read", async () => {
    const text = await (await call(live, `${BASE}/api/feedback/all/open`, { cookie: await signIn() })).text(), d = JSON.parse(text) as FeedbackList;
    expect(asked.at(-1)!.path).toBe("all?show=open");
    expect(d.items.map((i) => [i.id, i.member, i.personId, i.person, i.by, i.device])).toEqual([[ONE, false, null, null, "Sam Staff", "Chrome on Windows"], [TWO, true, ANN, "Ann Example", null, null]]);
    expect(d.more).toBe(2);
    expect(text).not.toContain("leak-me");
  });
  it("is refused when Salesforce says this isn't an admin", async () => {
    refuse = [403, "forbidden"];
    expect((await call(live, `${BASE}/api/feedback/all/open`, { cookie: await signIn() })).status).toBe(403);
    expect((await send(`/${ONE}`, { was: "new", state: "closed" })).status).toBe(403);
    expect((await log()).map((r) => [r.action, r.record_id, r.outcome])).toEqual([["feedback.state", ONE, "denied"]]);
  });
  it("says where one stands, and never over someone else's change", async () => {
    expect(await send(`/${ONE}`, { was: "new", state: "working" })).toMatchObject({ status: 200, body: { id: ONE, state: "working", changedBy: "Sam Staff" } });
    expect(asked.at(-1)).toEqual({ method: "POST", path: "state", body: { id: ONE, was: "new", state: "working" } });
    expect((await log()).map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual([["feedback.state", ONE, "ok", "working"]]);
    refuse = [409, "changed"];
    expect(await send(`/${ONE}`, { was: "new", state: "closed" })).toEqual({ status: 409, body: { error: "changed" } });
    asked = [];
    for (const b of [{ was: "new", state: "new" }, { was: "new", state: "fixed" }, { state: "closed" }, { was: "new", state: "closed", note: "x" }]) expect((await send(`/${ONE}`, b)).status).toBe(400);
    expect((await send("/not-an-id", { was: "new", state: "closed" })).status).toBe(400);
    for (const p of ["/all/everything", "/all/open?kind=bug"]) expect((await call(live, `${BASE}/api/feedback${p}`, { cookie: await signIn() })).status).toBe(400);
    expect(asked).toEqual([]);
  });
});

describe("around it", () => {
  it("waits for an admin as a count: never a word of it, or who sent it", () => {
    const row = { n: 3, bugs: 2, since: "2026-12-27", text: "leak-me", person: "Ann Example" };
    const got = cleanTodo({ areas: { feedback: [row] } });
    expect(got.items).toEqual([expect.objectContaining({ area: "feedback", title: "3 things people sent", detail: "2 are bug reports", n: 3, since: "2026-12-27", href: "/feedback?tab=all" })]);
    expect(JSON.stringify(got)).not.toMatch(/leak-me|Ann/);
    const detail = (n: number, bugs: number) => cleanTodo({ areas: { feedback: [{ n, bugs }] } }).items[0]?.detail;
    expect([detail(1, 1), detail(1, 0), detail(2, 2), detail(4, 1)]).toEqual(["It’s a bug report", null, "All bug reports", "1 is a bug report"]);
    expect(cleanTodo({ areas: { feedback: [] } }).items).toEqual([]);
    expect(TODO_AREAS.feedback.track).toBe("leadership");
  });
  it("is in the menu for every member, and has its two staff tabs", async () => {
    // By glob: the test typecheck has no page to go by.
    const router = await import.meta.glob("../src/lib/router.ts")["../src/lib/router.ts"]() as { MEMBER_MENU: { page: string }[]; parse: (loc: URL) => unknown };
    const { MEMBER_MENU } = router, parse = (p: string) => router.parse(new URL(p, BASE));
    expect(MEMBER_MENU.find((x) => x.page === "feedback")).toEqual({ page: "feedback", href: "/member/feedback", label: "Feedback" });
    expect(parse("/member/feedback")).toMatchObject({ name: "member", page: "feedback" });
    expect([parse("/feedback"), parse("/feedback?tab=all"), parse("/feedback?tab=x")]).toEqual([{ name: "feedback", tab: "send" }, { name: "feedback", tab: "all" }, { name: "feedback", tab: "send" }]);
  });
  it("is no agent's to read", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/feedback/i);
  });
  it("has the same kinds and limits as Salesforce", () => {
    expect(/KINDS = new Set<String>\{ ([^}]+) \}/.exec(feedbackClass)![1].match(/\w+/g)).toEqual(FEEDBACK_KINDS.map((k) => k.key));
    expect(feedbackClass).toContain(`TEXT_MAX = ${FEEDBACK_MAX.text}, ABOUT_MAX = ${FEEDBACK_MAX.about}, DEVICE_MAX = ${FEEDBACK_MAX.device};`);
    expect(feedbackProblems({ kind: null, text: " " })).toEqual({ kind: expect.any(String), text: expect.any(String) });
  });
  it("shows sample data on localhost: what someone sends is there for an admin", async () => {
    const mock = makeEnv({ DEV_MOCK: "1" }), ck = cookieFrom(await call(mock, `${LOCAL}/auth/login`));
    const list = async (show: string) => (await call(mock, `${LOCAL}/api/feedback/all/${show}`, { cookie: ck })).json<FeedbackList>();
    const before = (await list("open")).items.length;
    const go = () => call(mock, `${LOCAL}/api/feedback`, { method: "POST", cookie: ck, write: true, headers: { "X-WCF-Save": KEY }, body: JSON.stringify(GOOD) });
    expect((await go()).status).toBe(200);
    expect((await go()).status).toBe(200);
    const after = await list("open"), mine = after.items[0];
    expect([after.items.length, mine.text, mine.state]).toEqual([before + 1, GOOD.text, "new"]);
    expect((await call(mock, `${LOCAL}/api/feedback/${mine.id}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ was: "new", state: "closed" }) })).status).toBe(200);
    expect((await list("closed")).items.map((i) => i.id)).toContain(mine.id);
  });
  it("shows a sample member theirs only, and the crisis lines after the sample watch phrase", async () => {
    const mock = makeEnv({ DEV_MOCK: "1" }), set = (await call(mock, `${LOCAL}/api/member/sample`)).headers as unknown as { getSetCookie(): string[] };
    const ck = set.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    const had = await call(mock, `${LOCAL}/api/member/feedback`, { cookie: ck });
    expect(had.status).toBe(200);
    expect((await had.json<MemberFeedback>()).mine.map((f) => f.kind)).toEqual(["suggestion", "suggestion"]);
    const sent = await call(mock, `${LOCAL}/api/member/feedback`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ kind: "feedback", about: null, text: "A sample watch phrase." }) });
    expect(await sent.json()).toMatchObject({ support: true, more: 0, mine: [{ kind: "feedback", state: "new" }, {}, {}] });
  });
});
