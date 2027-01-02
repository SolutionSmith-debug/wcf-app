// Staff tools (worker/staff-tools.ts): the quick search key, "since you were last here", one timeline per person,
// service dog stage moves from the board, and the USPS check for binder addresses. Salesforce (WCF_AppTools) decides
// what each person may see and change; these tests check what the Worker passes on, refuses, sends and logs.
import { movesFrom } from "../worker/tools-types";
import { movesFrom as movesFromHere } from "../src/lib/tools-types";
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { forgetUspsTokens, verdictFrom } from "../worker/usps";
import { eastern } from "../worker/staff-tools";
import { resetMock } from "../worker/mock";

const BASE = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000TOOL1AA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com";
const SF = `${SFHOST}/services/apexrest/wcfapp/v1`;
const PERSON = "003WK000001TOOLAAA";
const OTHER = "003WK000002TOOLAAA";
const SELF = "003WK000003TOOLAAA";
const PROGRAM = "a0ZWK000001TOOLAAA";
const ENROLL = "a0XWK000001TOOLAAA";
const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const withUsps = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, USPS_CLIENT_ID: "usps-test-id", USPS_CLIENT_SECRET: "usps-test-secret" });

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

interface Seen { url: string; method: string; body: string | null }
type Answer = (url: URL, init?: RequestInit) => Response | Promise<Response> | null;

/** Salesforce sign-in plus whatever the test answers for WCF_AppTools and USPS. Every call is recorded. */
function fake(answer: Answer): Seen[] {
  const seen: Seen[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    seen.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : null });
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Tools", active: true });
    const r = await answer(new URL(url), init);
    if (r) return r;
    throw new Error("unexpected fetch " + url);
  });
  return seen;
}

async function signIn(en = e): Promise<string> {
  const start = await call(en, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(en, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}

type LogRow = { action: string; record_id: string | null; outcome: string; detail: string | null };
const logFor = async (action: string) =>
  (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action = ? AND sf_user_id = ? ORDER BY id").bind(action, USER).all<LogRow>()).results;
const wholeLog = async () => JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results);

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM staff_visits").run();
  await env.DB.prepare("DELETE FROM audit_log").run();
  forgetUspsTokens();
});
afterEach(() => vi.restoreAllMocks());

describe("quick search key", () => {
  it("sends the text in the body, and passes on only the fields it knows", async () => {
    const seen = fake((u) => u.toString() === `${SF}/tools/find` ? json({
      asOf: "x", query: "rex",
      people: [{ id: PERSON, name: "Ann Example", email: "ann@example.org", place: "Jupiter, FL", status: null, Phone: "555" }],
      cohorts: [{ id: "a0YWK000001TOOLAAA", name: "Cohort 9", status: "Active", start: "2026-12-01", Facilitator__c: "Kim" }, { id: "nope", name: "Bad" }],
      dogs: [
        { id: "a0TWK000001TOOLAAA", name: "Rex", handlerId: PERSON, handlerName: "Ann Example", Microchip__c: "123" },
        { id: "a0TWK000002TOOLAAA", name: "Scout", handlerId: null },
      ],
      events: [{ id: "701WK000001TOOLAAA", name: "Pantry day", start: "2027-02-06", App_Place__c: "1 Main St" }, { id: "nope", name: "Bad" }],
      hidden: ["handlers", "made-up"],
    }) : null);
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/find`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ q: "  rex " }) });
    expect(r.status).toBe(200);
    const d = await r.json<Record<string, unknown>>();
    expect(d).toEqual({
      query: "rex",
      people: [{ id: PERSON, name: "Ann Example", email: "ann@example.org", place: "Jupiter, FL", status: null, by: "name", phone: null }],
      cohorts: [{ id: "a0YWK000001TOOLAAA", name: "Cohort 9", status: "Active", start: "2026-12-01" }],
      dogs: [
        { id: "a0TWK000001TOOLAAA", name: "Rex", handlerId: PERSON, handlerName: "Ann Example", salesforceUrl: null },
        { id: "a0TWK000002TOOLAAA", name: "Scout", handlerId: null, handlerName: null, salesforceUrl: `${SFHOST}/lightning/r/Dog__c/a0TWK000002TOOLAAA/view` },
      ],
      events: [{ id: "701WK000001TOOLAAA", name: "Pantry day", start: "2027-02-06" }],
      hidden: ["handlers"],
    });
    const sent = seen.find((s) => s.url.startsWith(`${SF}/tools/find`))!;
    expect(sent.method).toBe("POST");
    expect(sent.url).not.toContain("rex");
    expect(JSON.parse(sent.body!)).toEqual({ q: "rex" });
  });

  it("refuses empty, long or extra input, and a request without the app's header", async () => {
    fake(() => null);
    const ck = await signIn();
    for (const body of [{ q: "" }, { q: " - " }, { q: "x".repeat(81) }, { q: "ok", id: PERSON }, { q: 12 }]) {
      const r = await call(e, `${BASE}/api/tools/find`, { cookie: ck, write: true, method: "POST", body: JSON.stringify(body) });
      expect(r.status).toBe(400);
    }
    expect((await call(e, `${BASE}/api/tools/find`, { cookie: ck, method: "POST", body: JSON.stringify({ q: "rex" }) })).status).toBe(403);
    expect((await call(e, `${BASE}/api/tools/find`, { method: "POST", write: true, body: JSON.stringify({ q: "rex" }) })).status).toBe(401);
  });
});

describe("since you were last here", () => {
  const answer = (): Answer => (u) => u.pathname.endsWith("/tools/since") ? json({
    asOf: "x", since: "y",
    items: [
      { key: "work", label: "<b>Salesforce's own label</b>", count: 2, href: "https://evil.example", rows: [{ personId: PERSON, name: "Ann Example", note: "New Interest", Log__c: "note" }] },
      { key: "made_up", count: 9 },
      { key: "apps", count: 1.5 },
      { key: "work", count: 99 },
    ],
    hidden: ["formErrors", "x"],
  }) : null;

  it("looks back a day on the first visit, then from the last visit before this sign-in", async () => {
    const seen = fake(answer());
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/since`, { cookie: ck });
    expect(r.status).toBe(200);
    const d = await r.json<{ first: boolean; capped: boolean; since: string; items: { key: string; label: string; href: string; count: number; rows: unknown[] }[]; hidden: string[] }>();
    expect(d.first).toBe(true);
    expect(d.items.map((i) => i.key)).toEqual(["work", "apps"]);
    expect(d.items[0]).toEqual({ key: "work", label: "New follow-ups", href: "/work?filter=all", count: 2, rows: [{ personId: PERSON, name: "Ann Example", note: "New Interest" }] });
    expect(d.items[1].count).toBe(0);
    expect(d.hidden).toEqual(["formErrors"]);
    const at = new URL(seen.find((s) => s.url.includes("/tools/since"))!.url).searchParams.get("at")!;
    expect(at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(Math.abs(Date.parse(at) - (Date.now() - 86_400_000))).toBeLessThan(120_000);

    // A later sign-in starts from when this person was last active.
    const last = Math.floor(Date.now() / 1000) - 3 * 3600;
    await env.DB.prepare("UPDATE staff_visits SET last_seen_at = ? WHERE sf_user_id = ?").bind(last, USER).run();
    const ck2 = await signIn();
    const d2 = await (await call(e, `${BASE}/api/tools/since`, { cookie: ck2 })).json<{ first: boolean; since: string }>();
    expect(d2.first).toBe(false);
    expect(Date.parse(d2.since)).toBe(last * 1000);
    // The visit time moved to this sign-in.
    const v = await env.DB.prepare("SELECT last_seen_at FROM staff_visits WHERE sf_user_id = ?").bind(USER).first<{ last_seen_at: number }>();
    expect(v!.last_seen_at).toBeGreaterThan(last);

    // "Mark as seen" starts it from now (a minute back, for Salesforce's clock).
    expect((await call(e, `${BASE}/api/tools/since/seen`, { cookie: ck2, method: "POST" })).status).toBe(403);
    expect((await call(e, `${BASE}/api/tools/since/seen`, { cookie: ck2, write: true, method: "POST" })).status).toBe(200);
    const d3 = await (await call(e, `${BASE}/api/tools/since`, { cookie: ck2 })).json<{ since: string }>();
    expect(Math.abs(Date.parse(d3.since) - (Date.now() - 60_000))).toBeLessThan(5_000);
  });

  it("looks back no more than 30 days", async () => {
    fake(answer());
    await env.DB.prepare("INSERT INTO staff_visits (sf_user_id, last_seen_at) VALUES (?, ?)").bind(USER, Math.floor(Date.now() / 1000) - 90 * 86_400).run();
    const ck = await signIn();
    const d = await (await call(e, `${BASE}/api/tools/since`, { cookie: ck })).json<{ capped: boolean; since: string }>();
    expect(d.capped).toBe(true);
    expect(Math.abs(Date.parse(d.since) - (Date.now() - 30 * 86_400_000))).toBeLessThan(5_000);
  });
});

describe("one timeline per person", () => {
  const answer = (): Answer => (u) => {
    if (!u.pathname.endsWith("/tools/timeline")) return null;
    const id = u.searchParams.get("id");
    if (id === SELF) return json({ error: "own_record" }, 403);
    return json({
      asOf: "x", today: "2026-12-22", person: { id: id === OTHER ? PERSON : id, name: "Ann Example", Email: "ann@example.org" },
      current: [{ label: "Service dog", value: "Interview" }, { label: "", value: "x" }],
      events: [
        { at: "2026-12-20T09:05", kind: "outreach", title: "Contacted: left a message", detail: "Service Dog Application", by: "Kim Other", upcoming: false },
        { at: "2027-01-10", kind: "checkin", title: "3-Month check-in due", detail: "Scheduled", upcoming: true, cohortId: null },
        { at: "2026-12-01", kind: "class", title: "Placed in Cohort 9", cohortId: "a0YWK000001TOOLAAA", PCL5_Total__c: 61 },
        { at: "yesterday", kind: "form", title: "Bad time" },
        { at: "2026-12-02", kind: "scores", title: "Not a kind" },
        { at: "2026-12-04", kind: "gift", title: "Gave $50" },
        { at: "2026-12-05", kind: "volunteer", title: "Volunteered 2 hours", detail: "Pantry day" },
        { at: "2026-11-30", kind: "dog", title: "Matched with Rex", page: "dog", pageId: "a0TWK000001TOOLAAA" },
        { at: "2026-11-29", kind: "dog", title: "Session", page: "notes", pageId: "a0TWK000001TOOLAAA" },
        { at: "2026-12-03", kind: "form", title: "" },
      ],
      hidden: ["emails", "nope", "hours"],
    });
  };

  it("passes on known events, newest first, with the app account added", async () => {
    fake(answer());
    const t = Math.floor(Date.parse("2026-12-21T20:30:00Z") / 1000);
    await env.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at, last_signin_at) VALUES ('m-tl', ?, 'mac-tl', 'x', 0, 'v', ?, ?, ?)")
      .bind(PERSON, t, t, t + 3600).run();
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/timeline/${PERSON}`, { cookie: ck });
    expect(r.status).toBe(200);
    const d = await r.json<{ person: unknown; current: unknown[]; events: { at: string; title: string; kind: string; opens: unknown }[]; hidden: string[] }>();
    expect(d.person).toEqual({ id: PERSON, name: "Ann Example" });
    expect(d.current).toEqual([{ label: "Service dog", value: "Interview" }]);
    expect(d.events.map((x) => x.title)).toEqual([
      "3-Month check-in due", "Last signed in to the WCF app", "Made an account in the WCF app", "Contacted: left a message",
      "Volunteered 2 hours", "Gave $50", "Placed in Cohort 9", "Matched with Rex", "Session",
    ]);
    // A line opens one of the app's own pages, and only the kinds the app knows.
    expect(d.events.slice(-2).map((x) => x.opens)).toEqual([{ page: "dog", id: "a0TWK000001TOOLAAA" }, null]);
    expect(d.events[2].at).toBe("2026-12-21T15:30");
    expect(JSON.stringify(d)).not.toMatch(/PCL5|61|ann@example/);
    expect(d.hidden).toEqual(["emails", "hours"]);
    await env.DB.prepare("DELETE FROM members WHERE id = 'm-tl'").run();
  });

  it("takes the short id that Salesforce reports print, as the rest of the person's page does", async () => {
    const SHORT = PERSON.slice(0, 15);
    // Salesforce answers with the long id whichever form it was asked with.
    fake((u) => (u.pathname.endsWith("/tools/timeline") && u.searchParams.get("id") === SHORT
      ? json({ asOf: "x", today: "2026-12-22", person: { id: PERSON, name: "Ann Example" }, current: [{ label: "Resiliency", value: "Waitlist" }], events: [{ at: "2026-12-01", kind: "class", title: "Placed in Cohort 9" }], hidden: [] })
      : null));
    const t = Math.floor(Date.parse("2026-12-21T20:30:00Z") / 1000);
    await env.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at, last_signin_at) VALUES ('m-tl15', ?, 'mac-tl15', 'x', 0, 'v', ?, ?, ?)")
      .bind(PERSON, t, t, t + 3600).run();
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/timeline/${SHORT}`, { cookie: ck });
    expect(r.status).toBe(200);
    const d = await r.json<{ person: unknown; current: unknown[]; events: { title: string }[] }>();
    expect(d.person).toEqual({ id: PERSON, name: "Ann Example" });
    expect(d.current).toEqual([{ label: "Resiliency", value: "Waitlist" }]);
    // The app account is kept under the long id, so it is looked up by the one Salesforce answered with.
    expect(d.events.map((x) => x.title)).toEqual(["Last signed in to the WCF app", "Made an account in the WCF app", "Placed in Cohort 9"]);
    await env.DB.prepare("DELETE FROM members WHERE id = 'm-tl15'").run();
  });

  it("refuses an answer about someone else, and logs a look at one's own record", async () => {
    fake(answer());
    const ck = await signIn();
    expect((await call(e, `${BASE}/api/tools/timeline/${OTHER}`, { cookie: ck })).status).toBe(502);
    const own = await call(e, `${BASE}/api/tools/timeline/${SELF}`, { cookie: ck });
    expect(own.status).toBe(403);
    expect((await own.json<{ error: string }>()).error).toBe("own_record");
    expect(await logFor("timeline.view")).toEqual([{ action: "timeline.view", record_id: SELF, outcome: "denied", detail: "own_record" }]);
    expect((await call(e, `${BASE}/api/tools/timeline/${PERSON}?format=csv`, { cookie: ck })).status).toBe(400);
    expect((await call(e, `${BASE}/api/tools/timeline/not-an-id`, { cookie: ck })).status).toBe(400);
  });

  it("writes Eastern time", () => {
    expect(eastern("2026-07-04T16:00:00.000Z")).toBe("2026-07-04T12:00");
    expect(eastern("2026-12-22T04:59:00Z")).toBe("2026-12-21T23:59");
    expect(eastern(null)).toBe(null);
  });
});

describe("service dog stage moves from the board", () => {
  const k9 = { asOf: "x", available: true, outreachAvailable: true, total: 1, stages: [{ stage: "Interview", count: 1, closed: false }], open: [{ id: PROGRAM, ref: "PROG-1", personId: PERSON, name: "Ann Example", stage: "Interview", Notes__c: "x" }] };
  const answer = (status = 200): Answer => (u, init) => {
    if (u.pathname.endsWith("/tools/stage") && (init?.method ?? "GET") === "GET") return json({ canMove: true, from: ["Fee Paid", "Interview", "Disqualified"], to: ["Application Submitted", "Interview", "Approved/Placed", "Declined", "Withdrawn"] });
    if (u.pathname.endsWith("/tools/stage")) return status === 200 ? json(k9) : json({ error: status === 403 ? "own_record" : "bad_state" }, status);
    return null;
  };

  it("passes on only the stages the app moves between", async () => {
    fake(answer());
    const ck = await signIn();
    const r = await (await call(e, `${BASE}/api/tools/k9-stage`, { cookie: ck })).json();
    expect(r).toEqual({ canMove: true, from: ["Fee Paid", "Interview"], to: ["Application Submitted", "Interview", "Approved/Placed", "Withdrawn"] });
  });

  it("moves with a reason, logs the stage but never the reason", async () => {
    const seen = fake(answer());
    const ck = await signIn();
    const reason = "Fee in;\nset the interview for Tuesday";
    const r = await call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Interview", reason }) });
    expect(r.status).toBe(200);
    const d = await r.json<{ open: Record<string, unknown>[] }>();
    expect(d.open[0].stage).toBe("Interview");
    expect(d.open[0]).not.toHaveProperty("Notes__c");
    const sent = seen.find((s) => s.url.endsWith("/tools/stage") && s.method === "POST")!;
    expect(JSON.parse(sent.body!)).toEqual({ id: PROGRAM, stage: "Interview", reason: "Fee in; set the interview for Tuesday" });
    expect(await logFor("k9.stage")).toEqual([{ action: "k9.stage", record_id: PROGRAM, outcome: "ok", detail: "Interview" }]);
    expect(await wholeLog()).not.toContain("Tuesday");
  });

  // Seth, Dec 31 2026, on a card: "Service dog staff and admins" may approve. Salesforce says who that is (canMove).
  it("approves with a reason, and logs the step only", async () => {
    const seen = fake(answer());
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Approved/Placed", reason: "The board said yes" }) });
    expect(r.status).toBe(200);
    expect(JSON.parse(seen.find((s) => s.url.endsWith("/tools/stage") && s.method === "POST")!.body!)).toEqual({ id: PROGRAM, stage: "Approved/Placed", reason: "The board said yes" });
    expect(await logFor("k9.stage")).toEqual([{ action: "k9.stage", record_id: PROGRAM, outcome: "ok", detail: "Approved/Placed" }]);
    expect(await wholeLog()).not.toContain("board said");
  });

  // Seth, Jan 2 2027: "forward or backwards in the stage and also mark as deleted or resolved. With notes if we cannot reach them."
  it("moves back, and closes with why and a note that stays out of the log", async () => {
    const seen = fake(answer());
    const ck = await signIn();
    const post = (b: unknown) => call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write: true, method: "POST", body: JSON.stringify(b) });
    expect((await post({ stage: "Application Submitted", reason: "Moved on too soon" })).status).toBe(200);
    expect((await post({ stage: "Withdrawn", why: "unreached", reason: "Called three times in May" })).status).toBe(200);
    const sent = seen.filter((s) => s.url.endsWith("/tools/stage") && s.method === "POST").map((s) => JSON.parse(s.body!));
    expect(sent).toEqual([{ id: PROGRAM, stage: "Application Submitted", reason: "Moved on too soon" },
      { id: PROGRAM, stage: "Withdrawn", reason: "Called three times in May", why: "unreached" }]);
    expect((await logFor("k9.stage")).map((x) => x.detail)).toEqual(["Application Submitted", "Withdrawn"]);
    expect(await wholeLog()).not.toMatch(/three times|unreached/);
  });

  it("says why Salesforce refused a step, when it isn't that someone else moved it", async () => {
    for (const code of ["removed", "would_email"]) {
      fake((u) => (u.pathname.endsWith("/tools/stage") ? json({ error: code }, 409) : null));
      const ck = await signIn();
      const r = await call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Application Submitted", reason: "Put back" }) });
      expect([r.status, (await r.json<{ error: string }>()).error]).toEqual([409, code]);
      vi.restoreAllMocks();
    }
  });

  it("knows which step fits where an application is, the same in Salesforce", () => {
    expect(movesFrom("Registration Started")).toEqual(["Withdrawn"]);   // never sent: moving it on would stop them finishing it
    expect(movesFrom("Interview")).toEqual(["Application Submitted", "Fee Paid", "Board Review", "Approved/Placed", "Withdrawn"]);
    expect(movesFrom("Approved/Placed")).toEqual(["Application Submitted", "Fee Paid", "Interview", "Board Review"]);
    expect(movesFrom("Withdrawn")).toEqual(["Registration Started", "Application Submitted", "Fee Paid", "Interview", "Board Review"]);
    expect(movesFrom("Disqualified")).toEqual([]);
    expect(movesFromHere("Withdrawn")).toEqual(movesFrom("Withdrawn"));
  });

  it("refuses other stages, a missing reason and extra fields", async () => {
    const seen = fake(answer());
    const ck = await signIn();
    const post = (b: unknown, write = true) => call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write, method: "POST", body: JSON.stringify(b) });
    expect((await post({ stage: "Declined", reason: "Declined" })).status).toBe(400);
    expect((await post({ stage: "Withdrawn", reason: "No reason picked" })).status).toBe(400);
    expect((await post({ stage: "Withdrawn", reason: "Made up", why: "erased" })).status).toBe(400);
    expect((await post({ stage: "Interview", reason: "Not a close", why: "resolved" })).status).toBe(400);
    const short = await post({ stage: "Interview", reason: " a " });
    expect(short.status).toBe(400);
    expect((await short.json<{ error: string }>()).error).toBe("bad_reason");
    expect((await post({ stage: "Interview", reason: "x".repeat(501) })).status).toBe(400);
    expect((await post({ stage: "Interview", reason: "Fine reason", contactId: PERSON })).status).toBe(400);
    expect((await post({ stage: "Interview", reason: "Fine reason" }, false)).status).toBe(403);
    expect(seen.some((s) => s.url.endsWith("/tools/stage") && s.method === "POST")).toBe(false);
  });

  it("says when someone else moved them first, and logs a refusal for one's own record", async () => {
    fake(answer(409));
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Board Review", reason: "Interview done" }) });
    expect(r.status).toBe(409);
    expect((await r.json<{ error: string }>()).error).toBe("bad_state");
    vi.restoreAllMocks();
    fake(answer(403));
    const own = await call(e, `${BASE}/api/tools/k9-stage/${PROGRAM}`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Board Review", reason: "Interview done" }) });
    expect(own.status).toBe(403);
    expect((await logFor("k9.stage")).map((x) => [x.outcome, x.detail])).toEqual([["error", "upstream"], ["denied", "own_record"]]);
  });
});

describe("USPS check for binder addresses", () => {
  let usps: { token: number; address: number; dpv: string; status: number; tokenStatus: number };
  const answer = (sfStatus = 200, enrollment = ENROLL): Answer => (u) => {
    if (u.pathname.endsWith("/tools/address")) {
      if (sfStatus !== 200) return json({ error: "bad_state" }, sfStatus);
      return json({ enrollmentId: enrollment, street: "100 Main St", street2: "Apt 4", city: "Jupiter", state: "fl", postal: "33458", name: "Ann Example" });
    }
    if (u.toString() === "https://apis.usps.com/oauth2/v3/token") {
      usps.token++;
      return usps.tokenStatus === 200 ? json({ access_token: "usps-token", token_type: "Bearer", expires_in: 28_799 }) : json({ error: "invalid_client" }, usps.tokenStatus);
    }
    if (u.origin + u.pathname === "https://apis.usps.com/addresses/v3/address") {
      usps.address++;
      if (usps.status !== 200) return json({ error: { message: "x" } }, usps.status);
      return json({
        firm: "", address: { streetAddress: "100 MAIN ST", secondaryAddress: "APT 4", city: "JUPITER", state: "FL", ZIPCode: "33458", ZIPPlus4: "1234" },
        additionalInfo: { DPVConfirmation: usps.dpv, vacant: "N", business: "N", DPVCMRA: "N" }, corrections: [], matches: [],
      });
    }
    return null;
  };
  beforeEach(() => { usps = { token: 0, address: 0, dpv: "Y", status: 200, tokenStatus: 200 }; });

  it("says not set up without the USPS key, and asks Salesforce nothing", async () => {
    const seen = fake(answer());
    const ck = await signIn();
    const r = await call(e, `${BASE}/api/tools/address-check/${ENROLL}`, { cookie: ck, write: true, method: "POST" });
    expect(r.status).toBe(503);
    expect((await r.json<{ error: string }>()).error).toBe("usps_not_set_up");
    expect(seen.some((s) => s.url.includes("/tools/address"))).toBe(false);
  });

  it("sends USPS the address only, reuses its token, and logs the verdict only", async () => {
    const seen = fake(answer());
    const ck = await signIn(withUsps);
    const r = await call(withUsps, `${BASE}/api/tools/address-check/${ENROLL}`, { cookie: ck, write: true, method: "POST" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ verdict: "match", onFile: ["100 Main St", "Apt 4", "Jupiter, FL 33458"], usps: ["100 MAIN ST APT 4", "JUPITER, FL 33458-1234"], notes: [] });
    const q = new URL(seen.find((s) => s.url.startsWith("https://apis.usps.com/addresses"))!.url).searchParams;
    expect(Object.fromEntries(q)).toEqual({ streetAddress: "100 Main St", secondaryAddress: "Apt 4", city: "Jupiter", state: "FL", ZIPCode: "33458" });
    expect(seen.map((s) => s.url + (s.body ?? "")).join(" ")).not.toContain("Ann");

    usps.dpv = "D";
    const r2 = await (await call(withUsps, `${BASE}/api/tools/address-check/${ENROLL}`, { cookie: ck, write: true, method: "POST" })).json<{ verdict: string }>();
    expect(r2.verdict).toBe("missing_unit");
    expect(usps.token).toBe(1);
    expect((await logFor("address.check")).map((x) => x.detail)).toEqual(["match", "missing_unit"]);
    expect(await wholeLog()).not.toMatch(/Main|Jupiter|33458/);
  });

  it("answers plainly when USPS can't match, is busy, or the key is wrong", async () => {
    fake(answer());
    const ck = await signIn(withUsps);
    const post = () => call(withUsps, `${BASE}/api/tools/address-check/${ENROLL}`, { cookie: ck, write: true, method: "POST" });
    usps.status = 404;
    expect((await (await post()).json<{ verdict: string }>()).verdict).toBe("not_found");
    usps.status = 429;
    const busy = await post();
    expect(busy.status).toBe(503);
    expect((await busy.json<{ error: string }>()).error).toBe("usps_busy");
    forgetUspsTokens();
    usps.tokenStatus = 401;
    expect((await (await post()).json<{ error: string }>()).error).toBe("usps_not_set_up");
  });

  it("checks only a binder that is ready to mail, and only the one asked about", async () => {
    fake(answer(409));
    const ck = await signIn(withUsps);
    const r = await call(withUsps, `${BASE}/api/tools/address-check/${ENROLL}`, { cookie: ck, write: true, method: "POST" });
    expect(r.status).toBe(409);
    vi.restoreAllMocks();
    fake(answer(200, "a0XWK000009TOOLAAA"));
    expect((await call(withUsps, `${BASE}/api/tools/address-check/${ENROLL}`, { cookie: ck, write: true, method: "POST" })).status).toBe(502);
    expect(usps.address).toBe(0);
  });

  it("tells a USPS spelling apart from a different address", () => {
    const a = { street: "100 Main Street", street2: "", city: "Jupiter", state: "FL", postal: "33458" };
    const ans = (dpv: string, street = "100 MAIN ST") => ({ address: { streetAddress: street, city: "JUPITER", state: "FL", ZIPCode: "33458", ZIPPlus4: "1234" }, additionalInfo: { DPVConfirmation: dpv, vacant: "Y" } });
    expect(verdictFrom(a, ans("Y")).verdict).toBe("corrected");
    expect(verdictFrom({ ...a, street: "100 main st." }, ans("Y")).verdict).toBe("match");
    expect(verdictFrom(a, ans("S")).verdict).toBe("bad_unit");
    expect(verdictFrom(a, ans("N")).verdict).toBe("not_found");
    expect(verdictFrom(a, ans("N")).usps).toBe(null);
    expect(verdictFrom(a, ans("Y")).notes).toEqual(["USPS lists this address as vacant."]);
    expect(verdictFrom(a, { address: { streetAddress: "<script>" } }).verdict).toBe("not_found");
  });
});

describe("sample data (localhost only)", () => {
  const LOCAL = "http://localhost:5173";
  const mockEnv = makeEnv({ DEV_MOCK: "1" });
  beforeEach(() => resetMock());

  it("serves every tool without Salesforce or USPS", async () => {
    const ck = cookieFrom(await call(mockEnv, `${LOCAL}/auth/login`));
    const find = await (await call(mockEnv, `${LOCAL}/api/tools/find`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ q: "sample" }) })).json<{ dogs: unknown[]; cohorts: unknown[] }>();
    const one = await (await call(mockEnv, `${LOCAL}/api/tools/find`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ q: "m" }) })).json<{ people: { name: string }[] }>();
    expect(one.people.map((p) => p.name)).toEqual(["Marc Bell", "Marcus Bell", "Alicia Moreno"]);
    expect(find.dogs.length).toBe(3);
    const since = await (await call(mockEnv, `${LOCAL}/api/tools/since`, { cookie: ck })).json<{ first: boolean; items: unknown[] }>();
    expect(since.first).toBe(true);
    expect(since.items.length).toBe(10);
    const tl = await (await call(mockEnv, `${LOCAL}/api/tools/timeline/003SAMPLE0000002`, { cookie: ck })).json<{ events: { upcoming: boolean; title: string }[] }>();
    expect(tl.events[0].upcoming).toBe(true);
    // A follow-up opens once: its log's own "Opened: …" line isn't a second event.
    expect(tl.events.filter((x) => x.title.startsWith("Follow-up opened:")).length).toBeGreaterThan(0);
    expect(tl.events.filter((x) => x.title.startsWith("Opened:"))).toEqual([]);
    const moved = await call(mockEnv, `${LOCAL}/api/tools/k9-stage/a0ZSAMPLE000002`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Interview", reason: "Fee paid" }) });
    expect((await moved.json<{ open: { id: string; stage: string }[] }>()).open.find((a) => a.id === "a0ZSAMPLE000002")!.stage).toBe("Interview");
    const k9 = await (await call(mockEnv, `${LOCAL}/api/k9`, { cookie: ck })).json<{ stages: { stage: string; count: number }[] }>();
    expect(k9.stages.find((s) => s.stage === "Interview")!.count).toBe(1);
    expect((await call(mockEnv, `${LOCAL}/api/tools/k9-stage/a0ZSAMPLE000003`, { cookie: ck, write: true, method: "POST", body: JSON.stringify({ stage: "Interview", reason: "Too early" }) })).status).toBe(409);
    const move = (body: unknown) => call(mockEnv, `${LOCAL}/api/tools/k9-stage/a0ZSAMPLE000003`, { cookie: ck, write: true, method: "POST", body: JSON.stringify(body) });
    type Board = { open: { id: string }[]; closed: { id: string; why: string | null }[] };
    const shut = await (await move({ stage: "Withdrawn", why: "deleted", reason: "A test" })).json<Board>();
    expect(shut.open.some((a) => a.id === "a0ZSAMPLE000003")).toBe(false);
    expect(shut.closed.find((a) => a.id === "a0ZSAMPLE000003")!.why).toBe("deleted");
    const again = await (await move({ stage: "Registration Started", reason: "Not a test" })).json<Board>();
    expect(again.open.some((a) => a.id === "a0ZSAMPLE000003")).toBe(true);
    const usps = await (await call(mockEnv, `${LOCAL}/api/tools/address-check/a0XSAMPLE0000102`, { cookie: ck, write: true, method: "POST" })).json<{ verdict: string }>();
    expect(usps.verdict).toBe("match");
  });
});
