// Messaging someone, or logging a call, from a follow-up (worker/reach.ts). Salesforce (WCF_AppReach) decides who may; these tests
// check what the Worker refuses, sends, logs and tells it, and that nothing goes out twice.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { privateWords, REACH_STARTER } from "../src/lib/reach";
import { statusWords } from "../src/lib/followups";
import { resetSampleMessages } from "../worker/member-from-wcf";
import { seal } from "../worker/crypto";
import { forgetMailKey } from "../worker/google-mail";
import { resetMock } from "../worker/mock";
import type { Env } from "../worker/types";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, mails } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", ORG = "00DWK000000TEST1AA", USER = "005WK000000REACHAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfappreach/v1`;
const ITEM = "a0XWK000001REACHAA", PERSON = "003WK000001REACHAA", MESSAGE = "a7AWK000001REACHAA", PRESS = "press-0000000000000001";
const WORDS = "Hi, this is about your visit.\nWhat day works for a call?";

type Sent = { to: string; subject: string; text: string; html: string; replyTo?: string };
let sent: Sent[], posts: { path: string; body: Record<string, unknown> }[];
let ways: Record<string, unknown>, started: Record<string, unknown>, refuse: Record<string, [number, string]>, order: string[], mailBreaks: boolean, mailBusy: number, lose: Record<string, number>;
const item = { id: ITEM, ref: "OUT-1", personId: PERSON, personName: "Dana Example", reason: "New Interest", status: "Pending Outreach", openedOn: "2026-12-20T12:00:00Z", phone: "(555) 010-0100", email: "dana@example.org", secret: "LEAK" };

const EMAIL = { send: async (m: Sent) => { if (mailBreaks) throw new Error("down"); if (mailBusy-- > 0) throw Object.assign(new Error("busy"), { code: "E_RATE_LIMIT_EXCEEDED" }); order.push("email"); sent.push(m); } } as unknown as Env["EMAIL"];
const quiet = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, MAIL_MODE: "send", MAIL_FROM: "app@example.org", MAIL_ALLOW: "*", EMAIL });

function salesforce() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Reach", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = new URL(url).pathname.slice(new URL(SF).pathname.length + 1);
    if (refuse[path]) return json({ error: refuse[path][1] }, refuse[path][0]);
    if (path === "ways") return json(ways);
    posts.push({ path, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    order.push(path);
    if ((lose[path] ?? 0) > 0) { lose[path]--; if (path === "start") started = { ...started, fresh: false }; return json({}, 504); }
    return path === "start" ? json(started) : json({ ok: true, item });
  });
}
async function signIn(e: Env): Promise<string> {
  const start = await call(e, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(e: Env, body: unknown, opts: { write?: boolean; path?: string } = {}) {
  const cookie = await signIn(e);
  const r = await call(e, `${BASE}/api/outreach/${ITEM}/${opts.path ?? "message"}`, { method: "POST", cookie, write: opts.write ?? true, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const account = () => env.DB.prepare("INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at) VALUES ('reach-1', ?, 'h', 'p', 1, 'v', 1, 1)").bind(PERSON).run();
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'outreach.%' ORDER BY id").all<{ action: string; record_id: string; outcome: string; detail: string }>()).results;

beforeEach(async () => {
  for (const t of ["audit_log", "members", "outbox", "app_state"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  sent = []; posts = []; order = []; refuse = {}; mailBreaks = false; mailBusy = 0; lose = {};
  ways = { id: ITEM, personId: PERSON, firstName: "Dana", phone: "(555) 010-0100", email: "dana@example.org", stop: null, emailStop: null, doNotCall: false, sensitive: true, notes: "LEAK" };
  started = { message: MESSAGE, state: "Sending", fresh: true, email: "dana@example.org", firstName: "Dana" };
  salesforce();
});
afterEach(() => vi.restoreAllMocks());

describe("a save sent again after its answer was lost", () => {
  it("carries the key of the press to Salesforce, for a call and for what happened, and drops an odd one", async () => {
    const cookie = await signIn(quiet);
    for (const key of [PRESS, "odd key!"])
      await call(quiet, `${BASE}/api/outreach/${ITEM}/call`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify({ result: "voicemail", note: "" }) });
    expect(posts.map((p) => p.body.key)).toEqual([PRESS, null]);
  });
  it("with sample data, is there once", async () => {
    const e = makeEnv({ DEV_MOCK: "1" }), L = "http://localhost:5173", cookie = cookieFrom(await call(e, `${L}/auth/login`));
    const { items } = await (await call(e, `${L}/api/work?filter=all`, { cookie })).json<{ items: { id: string; personId: string }[] }>();
    const go = async () => (await call(e, `${L}/api/outreach/${items[0].id}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": PRESS }, body: JSON.stringify({ status: "Contacted", note: "Once only" }) })).status;
    expect([await go(), await go()]).toEqual([200, 200]);
    expect((await (await call(e, `${L}/api/person/${items[0].personId}`, { cookie })).text()).split("Once only")).toHaveLength(2);
    resetMock();
  });
});

describe("which ways are open", () => {
  const get = async () => (await call(quiet, `${BASE}/api/outreach/${ITEM}/ways`, { cookie: await signIn(quiet) })).json<Record<string, unknown>>();
  it("gives the number, the address and what stands in the way, and nothing else Salesforce sent", async () => {
    expect(await get()).toEqual({ firstName: "Dana", phone: "(555) 010-0100", email: "dana@example.org", stop: false, emailStop: null, appStop: "no_account", doNotCall: false, sensitive: true });
    await account();
    expect((await get()).appStop).toBeNull();
    ways = { ...ways, stop: "do_not_contact" };
    expect(await get()).toMatchObject({ stop: true, emailStop: "do_not_contact", appStop: "do_not_contact" });
  });
  it("treats a kind it isn't told about as private, and refuses an answer about another follow-up", async () => {
    delete ways.sensitive;
    expect((await get()).sensitive).toBe(true);
    ways.id = "a0XWK000009OTHERAA";
    expect(await get()).toEqual({ error: "salesforce_unavailable" });
  });
  it("needs a staff sign-in", async () => {
    expect((await call(quiet, `${BASE}/api/outreach/${ITEM}/ways`)).status).toBe(401);
  });
});

describe("an email from a follow-up", () => {
  it("is kept in Salesforce, sent, then logged, in that order", async () => {
    const r = await send(live, { way: "email", text: WORDS, key: PRESS });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ way: "email", state: "sent", logged: true, item: { id: ITEM, status: "Pending Outreach" } });
    expect(JSON.stringify(r.body)).not.toContain("LEAK");
    expect(order).toEqual(["start", "email", "done"]);
    expect(posts).toEqual([{ path: "start", body: { id: ITEM, way: "email", text: WORDS, key: PRESS } }, { path: "done", body: { message: MESSAGE, result: "sent" } }]);
    expect(sent[0]).toMatchObject({ to: "dana@example.org", subject: "A message from Warriors Choice Foundation", replyTo: "info@warriorschoice.org" });
    expect(sent[0].text).toContain("Hello Dana,");
    expect(sent[0].text).toContain(WORDS);
    expect(sent[0].html).toContain("about your visit.<br>What day");
    expect(sent[0].text).toContain("988 and press 1");
    expect(sent[0].text + sent[0].html).not.toMatch(/Sam Reach|New Interest|OUT-1/);
  });
  it("escapes what staff typed", async () => {
    await send(live, { way: "email", text: "<b>Hello</b> & welcome", key: PRESS });
    expect(sent[0].html).toContain("&lt;b&gt;Hello&lt;/b&gt; &amp; welcome");
  });
  it("is held, and logged as not delivered, where real email is off", async () => {
    expect((await send(quiet, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "held", logged: true });
    expect(posts.at(-1)).toEqual({ path: "done", body: { message: MESSAGE, result: "held" } });
    expect((await mails(quiet))).toHaveLength(1);
  });
  it("says so when it can't go out, and doesn't log a try", async () => {
    mailBreaks = true;
    expect(await send(live, { way: "email", text: WORDS, key: PRESS })).toEqual({ status: 502, body: { error: "email_failed" } });
    expect(posts.at(-1)).toEqual({ path: "done", body: { message: MESSAGE, result: "failed" } });
  });
  it("still answers sent when Salesforce couldn't log it, and says that too", async () => {
    refuse.done = [500, "server_error"];
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", logged: false, item: null });
    expect(sent).toHaveLength(1);
  });
  it("never goes out twice for one press", async () => {
    started = { ...started, fresh: false, state: "Sent" };
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", logged: true });
    expect(sent).toEqual([]);
    started = { ...started, fresh: true, state: "Sending" };
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent" });
    started = { ...started, fresh: false };   // Salesforce never heard how it ended: the press again only tells it
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", logged: true });
    expect(sent).toHaveLength(1);
    await env.DB.prepare("UPDATE app_state SET value = 'sending'").run();   // cut off while it was going out
    expect(await send(live, { way: "email", text: WORDS, key: PRESS })).toEqual({ status: 409, body: { error: "unsure" } });
    expect(sent).toHaveLength(1);
  });
  it("goes out, once, when Salesforce kept it but its answer was lost", async () => {
    lose.start = 1;
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", logged: true });
    lose.start = 2;
    started = { ...started, message: "a7AWK000002REACHAA" };
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).status).toBe(502);
    expect(sent).toHaveLength(1);
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", logged: true });
    expect(sent).toHaveLength(2);
  });
  it("one of several presses at the same moment sends it", async () => {
    started = { ...started, fresh: false };
    const cookie = await signIn(live);
    const rs = await Promise.all([1, 2, 3, 4].map(() => call(live, `${BASE}/api/outreach/${ITEM}/message`, { method: "POST", cookie, write: true, body: JSON.stringify({ way: "email", text: WORDS, key: PRESS }) })));
    expect(rs.filter((r) => r.status === 200).length).toBeGreaterThan(0);
    expect(sent).toHaveLength(1);
  });
  it("waits its turn when the mail service says too many are going out, and can be sent again after it failed", async () => {
    mailBusy = 2;
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent" });
    expect(sent).toHaveLength(1);
    started = { ...started, message: "a7AWK000003REACHAA" };
    mailBreaks = true;
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).status).toBe(502);
    mailBreaks = false;
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent" });
    expect(sent).toHaveLength(2);
  });
  it("is refused while it names something private, except on a public inquiry", async () => {
    const text = "Your assessment score needs a talk about the Resiliency class.";
    expect(await send(live, { way: "email", text, key: PRESS })).toEqual({ status: 400, body: { error: "private_words", words: ["score", "assessment", "Resiliency"] } });
    expect(posts).toEqual([]);
    ways.sensitive = false;
    expect((await send(live, { way: "email", text, key: PRESS })).status).toBe(200);
  });
  it("passes on why Salesforce said no, and sends nothing", async () => {
    for (const code of ["closed", "do_not_contact", "email_opt_out", "too_many"]) {
      refuse.start = [409, code];
      expect(await send(live, { way: "email", text: WORDS, key: PRESS }), code).toEqual({ status: 409, body: { error: code } });
    }
    refuse = { ways: [403, "forbidden"] };
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).status).toBe(403);
    refuse = {};
    ways.emailStop = "email_opt_out";
    expect((await send(live, { way: "email", text: WORDS, key: PRESS })).body).toEqual({ error: "email_opt_out" });
    expect(sent).toEqual([]);
  });
});

describe("a message in the app", () => {
  it("needs an account", async () => {
    expect(await send(live, { way: "app", text: WORDS, key: PRESS })).toEqual({ status: 409, body: { error: "no_account" } });
    expect(posts).toEqual([]);
  });
  it("is in the app before its email goes, and the email says only that there is one", async () => {
    await account();
    const r = await send(live, { way: "app", text: `${WORDS} It's about your score.`, key: PRESS });
    expect(r.body).toMatchObject({ way: "app", state: "sent", notice: "sent", logged: true });
    expect(order).toEqual(["start", "done", "email"]);
    expect(sent[0].subject).toBe("You have a message from WCF");
    expect(sent[0].text + sent[0].html).not.toMatch(/visit|score|Dana|Sam Reach|New Interest/);
  });
  it("sends no email about it to someone who asked for none, and none if it never reached the app", async () => {
    await account();
    started.email = null;
    expect((await send(live, { way: "app", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", notice: "none" });
    started.email = "dana@example.org";
    refuse.done = [500, "server_error"];
    started.message = "a7AWK000004REACHAA";
    expect((await send(live, { way: "app", text: WORDS, key: PRESS })).body).toEqual({ error: "not_finished" });
    expect(sent).toEqual([]);
    refuse = {};
    started.fresh = false;   // the same press again finishes it
    started.state = "Sent";
    for (let i = 0; i < 2; i++) expect((await send(live, { way: "app", text: WORDS, key: PRESS })).body).toMatchObject({ state: "sent", notice: "sent" });
    expect(sent).toHaveLength(1);
  });
});

describe("a call that didn't get through", () => {
  it("is logged with its note", async () => {
    expect((await send(quiet, { result: "voicemail", note: " asked for a call back " }, { path: "call" })).body).toMatchObject({ item: { id: ITEM, status: "Pending Outreach" } });
    expect((await send(quiet, { result: "no_answer", note: "" }, { path: "call" })).status).toBe(200);
    expect(posts.map((p) => p.body)).toEqual([{ id: ITEM, result: "voicemail", note: "asked for a call back", key: null }, { id: ITEM, result: "no_answer", note: null, key: null }]);
  });
  it("can't say someone was reached: that has its own form", async () => {
    for (const bad of [{ result: "reached" }, { result: "Contacted" }, {}, { result: "voicemail", status: "Closed" }, { result: "voicemail", note: 4 }]) expect((await send(quiet, bad, { path: "call" })).status).toBe(400);
    expect((await send(quiet, { result: "voicemail", note: "x".repeat(501) }, { path: "call" })).body).toEqual({ error: "call_note_too_long" });
    expect(posts).toEqual([]);
  });
});

describe("what is refused and what is logged", () => {
  it("takes only its own fields, from this app", async () => {
    const ok = { way: "email", text: WORDS, key: PRESS };
    for (const bad of [{ ...ok, to: "x@example.org" }, { ...ok, way: "sms" }, { ...ok, key: "short" }, { ...ok, text: 3 }, { way: "email", text: WORDS }]) expect((await send(live, bad)).status).toBe(400);
    expect((await send(live, { ...ok, text: " \n " })).body).toEqual({ error: "empty" });
    expect((await send(live, { ...ok, text: "x".repeat(1001) })).body).toEqual({ error: "message_too_long" });
    expect((await send(live, ok, { write: false })).status).toBe(403);
    expect(sent).toEqual([]);
  });
  it("the activity log has the follow-up, the way and the result, never the words, the address or a note", async () => {
    await send(live, { way: "email", text: WORDS, key: PRESS });
    await send(live, { result: "voicemail", note: "asked for Friday" }, { path: "call" });
    refuse.start = [409, "too_many"];
    await send(live, { way: "email", text: WORDS, key: PRESS });
    expect((await log()).map((r) => [r.action, r.record_id, r.outcome, r.detail])).toEqual([
      ["outreach.message", ITEM, "ok", "email"], ["outreach.call", ITEM, "ok", "voicemail"], ["outreach.message", ITEM, "error", "email, too_many"],
    ]);
    expect(JSON.stringify(await log())).not.toMatch(/visit|Friday|dana@|010-0100/);
  });
});

describe("the words", () => {
  it("knows what would give someone away, and the starter has none of it", () => {
    expect(privateWords(REACH_STARTER)).toEqual([]);
    expect(privateWords("We'd like to set up a time to talk. Is Tuesday good?")).toEqual([]);
    for (const w of ["your PHQ-9", "high risk", "service dog", "Check-in", "PTSD", "our program", "your scores"]) expect(privateWords(w).length, w).toBeGreaterThan(0);
  });
  it("knows the same words written with a hyphen, two spaces, a line break or a pasted dash", () => {
    const hidden = ["you may be at-risk", "at  risk", "your\nrisk", "high\u2011risk", "a check\u2013in", "self\u2010harm", "our service\u2011dog team", "Resil\u00ADiency"];
    expect(hidden.filter((w) => privateWords(w).length === 0)).toEqual([]);
    expect(privateWords("Is there a risk in driving at night? Tuesday \u2013 or Wednesday \u2013 works.")).toEqual([]);
  });
  it("a follow-up with a try on it isn't called not contacted", () => {
    expect(statusWords("Pending Outreach", true)).toBe("not contacted yet");
    expect(statusWords("Pending Outreach", true, true)).toBe("not reached yet");
  });
});

describe("sample data", () => {
  it("a message to the made-up member shows up on their side, unread until they open it", async () => {
    resetMock(); resetSampleMessages();
    const e = makeEnv({ DEV_MOCK: "1" }), at = "http://localhost:5173";
    const cookie = cookieFrom(await call(e, `${at}/auth/login?return=/`));
    const work = await (await call(e, `${at}/api/work?filter=all`, { cookie })).json<{ items: { id: string; personId: string; status: string; phone: string | null }[] }>();
    const i = work.items.find((x) => x.personId === "003SAMPLE0000001")!;
    expect(i.phone).toBeTruthy();
    const r = await call(e, `${at}/api/outreach/${i.id}/message`, { method: "POST", cookie, write: true, body: JSON.stringify({ way: "app", text: "Is Tuesday good?", key: PRESS }) });
    expect(await r.json()).toMatchObject({ state: "sent", logged: true, item: { status: i.status } });
  });
});

describe("whose address it goes out from (Seth, Dec 24 2026)", () => {
  const google = makeEnv({
    DEV_MOCK: "0", SF_ORG_ID: ORG, MAIL_MODE: "send", MAIL_ALLOW: "*", GOOGLE_MAIL_CLIENT_ID: "client", GOOGLE_MAIL_CLIENT_SECRET: "secret",
    MAIL_SENDERS: JSON.stringify({ resiliency: "class-test@warriorschoice.org", k9: "dogs-test@warriorschoice.org", community: "events-test@warriorschoice.org" }),
  });
  let raw: string[], silent: boolean;
  beforeEach(async () => {
    raw = []; silent = false;
    forgetMailKey();
    await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES ('google-mail', ?, 1)").bind(JSON.stringify({ refresh: await seal(google.TOKEN_ENC_KEY, "lasting"), lapsed: 0 })).run();
    const before = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "key", expires_in: 3600 });
      if (!url.startsWith("https://gmail.googleapis.com/")) return before(input, init);
      raw.push(atob((JSON.parse(String(init?.body)) as { raw: string }).raw.replace(/-/g, "+").replace(/_/g, "/")));
      if (silent) throw new Error("cut off");
      return json({ id: "m" });
    });
  });
  const from = () => /From: Warriors Choice Foundation <(.*?)>/.exec(raw.at(-1)!)![1];

  it("follows the follow-up's track, and a flagged or unsorted one uses the info address", async () => {
    let n = 0;
    for (const [track, address] of [["resiliency", "class-test"], ["k9", "dogs-test"], ["community", "events-test"], ["safety", "info"], ["other", "info"], [undefined, "info"]]) {
      ways = { ...ways, track };
      started = { ...started, message: `a7AWK00000${n}REACHAA` };
      expect((await send(google, { way: "email", text: WORDS, key: `press-000000000000001${n++}` })).status).toBe(200);
      expect(from()).toBe(`${address}@warriorschoice.org`);
    }
  });
  it("is never sent twice when Google doesn't say whether it took it", async () => {
    silent = true;
    expect(await send(google, { way: "email", text: WORDS, key: PRESS })).toMatchObject({ status: 409, body: { error: "unsure" } });
    silent = false;
    started = { ...started, fresh: false };
    expect(await send(google, { way: "email", text: WORDS, key: PRESS })).toMatchObject({ status: 409, body: { error: "unsure" } });
    expect(raw).toHaveLength(1);
    expect(posts.some((p) => p.path === "done")).toBe(false);
  });
});
