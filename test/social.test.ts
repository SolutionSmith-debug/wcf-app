// Social messages, the staff side (worker/social.ts). Salesforce (WCF_AppSocial) decides who sees which chat; these tests check what the
// Worker refuses, passes on, sends and logs. Everyone here is made up, and Meta and Salesforce are stood in for.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SOCIAL_MAX, SOCIAL_OUTCOMES, SOCIAL_PLATFORMS, SOCIAL_STEPS, SOCIAL_TOPICS, answerBy, topicGoesTo, type SocialChat, type SocialList, type SocialNumbers } from "../src/lib/social";
import { TODO_AREAS, firstRows, needsNow, restByTrack, todoSections, type TodoData } from "../src/lib/todo";
import { TOOLS } from "../worker/agent-tools";
import { setState } from "../worker/app-state";
import { now } from "../worker/session";
import { META_REFUSED } from "../worker/social-meta";
import { cleanTodo } from "../worker/todo";
import type { Env } from "../worker/types";
import appClass from "../salesforce/classes/WCF_AppSocial.cls?raw";
import socialClass from "../salesforce/classes/WCF_Social.cls?raw";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TSOCIAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/social/`;
const CHAT = "a0XWK0000000AAAAAA", OTHER = "a0XWK0000000BBBBBB", MSG = "a0YWK0000000AAAAAA", MSG2 = "a0YWK0000000BBBBBB", ANN = "003WK00000SOCANNAA", KEY = "press-0000000000000001", KEY2 = "press-0000000000000002";
const PAT = "900000000000001", WORDS = "Is the pantry day open to families?", ANSWER = "Yes, families are welcome.";
const HOUR = 3_600_000, ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString(), etDay = (d = 0) => new Date(Date.now() + d * 24 * HOUR).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, SOCIAL_INBOX: "1", META_APP_SECRET: "app-secret-for-tests", META_PAGE_TOKEN: "page-token-for-tests", META_PAGE_ID: "100000000000001", META_IG_ID: "200000000000001", META_HUMAN_AGENT: "0" });

type Raw = Record<string, unknown>;
const row = (over: Raw = {}): Raw => ({ id: CHAT, platform: "facebook", name: "Pat Example", topic: "event", urgent: false, since: ago(30), due: etDay(-1), lastIn: ago(2), closedOn: null, outcome: null, person: null, personId: null, sender: PAT, words: WORDS, ...over });
const chat = (over: Raw = {}): Raw => ({
  ...row(), messages: [{ id: MSG, way: "in", text: WORDS, files: 0, at: ago(2), state: "sent", by: null, key: "leak-me" }, { id: "nope", way: "in" }], older: false, step: "done", stopped: false, source: "Ad: Spring", reachBy: "pat@example.org",
  reachOkOn: ago(2), closedBy: null, clearedOn: null, clearedBy: null, safety: false, same: [{ id: ANN, name: "Ann Example", email: "leak-me" }, { id: "x", name: "y" }], ...over,
});

let asked: { path: string; body: Raw | null }[], sent: Raw[], now1: Raw, refuse: Record<string, [number, string]>, lose: Record<string, number>, meta: () => Response, started: Map<string, { id: string; state: string }>;
beforeEach(async () => {
  for (const t of ["audit_log", "app_state"]) await env.DB.exec(`DELETE FROM ${t}`);
  asked = []; sent = []; now1 = chat(); refuse = {}; lose = {}; started = new Map();
  meta = () => json({ message_id: "m_out_1" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (url === "https://graph.facebook.com/v27.0/me/messages") { const r = meta(); sent.push(JSON.parse(String(init?.body)) as Raw); return r; }
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length), step = path.split("?")[0], b = init?.body ? (JSON.parse(String(init.body)) as Raw) : null;
    asked.push({ path, body: b });
    if (refuse[step]) return json({ error: refuse[step][1] }, refuse[step][0]);
    let out: Raw = { id: CHAT, chat: now1 };
    if (step === "list") out = { show: "waiting", items: [row(), row({ id: OTHER, platform: "tiktok" }), row({ id: "bad" }), row({ id: OTHER, urgent: true, topic: "made-up", outcome: "x", due: etDay(), personId: ANN, person: null })], more: false, leads: true, held: 2, today: etDay() };
    if (step === "chat") out = now1;
    if (step === "numbers") out = { today: etDay(), topics: { event: 3, none: 1, "made-up": 9 }, weeks: [{ week: "2026-12-28", facebook: 4, instagram: 2, linkedin: 1, auto: 6, fast: 6, needed: 3, onTime: 2, late: 0, waiting: 1, overdue: 0, failed: -4, who: "leak-me" }, { week: "soon" }] };
    if (step === "start") {
      const had = started.get(String(b!.key)) ?? { id: started.size ? MSG2 : MSG, state: "sending" }, fresh = !started.has(String(b!.key));
      if (had.state === "failed") had.state = "sending";
      started.set(String(b!.key), had);
      out = { message: had.id, state: had.state, fresh, platform: now1.platform, sender: PAT, lastIn: now1.lastIn };
    }
    if (step === "done") for (const m of started.values()) if (m.state === "sending") m.state = String(b!.result);
    // The answer is lost on the way back, after Salesforce saved.
    if (lose[step]) { lose[step]--; return new Response("gateway", { status: 502 }); }
    return json(out);
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(en: Env = live): Promise<string> {
  const state = new URL((await call(en, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(en, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function get(path: string, en: Env = live) {
  const r = await call(en, `${BASE}/api/social${path}`, { cookie: await signIn(en) }), text = await r.text();
  return { status: r.status, text, body: JSON.parse(text) as Raw };
}
async function post(path: string, body: unknown, opts: { key?: string | null; write?: boolean; env?: Env } = {}) {
  const key = opts.key === undefined ? KEY : opts.key, en = opts.env ?? live;
  const r = await call(en, `${BASE}/api/social${path}`, { method: "POST", cookie: await signIn(en), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<{ chat?: SocialChat | null; error?: string }>() };
}
const say = (text = ANSWER, opts: { key?: string | null; env?: Env } = {}) => post(`/${CHAT}/answer`, { text }, opts);
const paths = () => asked.map((a) => a.path.split("?")[0]);
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'social.%' ORDER BY id").all<{ action: string; record_id: string | null; outcome: string; detail: string | null }>()).results;

describe("the list", () => {
  it("gives only what a row shows: never what was written, the person's number, or anything it doesn't know", async () => {
    const { status, text, body } = await get("/list/waiting");
    expect(status).toBe(200);
    expect(text).not.toMatch(/pantry|900000000000001|tiktok|made-up|leak-me/);
    const d = body as unknown as SocialList;
    expect(d).toMatchObject({ show: "waiting", more: false, leads: true, held: 2, refusedSince: null, on: true });
    expect(d.items.map((i) => [i.id, i.late, i.topic, i.urgent, i.person])).toEqual([[CHAT, true, "event", false, null], [OTHER, false, null, true, "Someone in Salesforce"]]);
    expect(asked.at(-1)!.path).toBe("list?show=waiting");
    expect(await log()).toEqual([]);
  });
  it("says since when Meta refuses the app's key, and when messages don't come in", async () => {
    await setState(live, META_REFUSED, "1", 1_798_700_000);
    expect((await get("/list/open")).body).toMatchObject({ refusedSince: new Date(1_798_700_000_000).toISOString() });
    expect((await get("/list/open", makeEnv({ ...live, SOCIAL_INBOX: "0" }))).body).toMatchObject({ on: false });
  });
  it("needs a sign-in, one of three lists, and nothing in the address", async () => {
    expect((await call(live, `${BASE}/api/social/list/waiting`)).status).toBe(401);
    expect((await get("/list/everything")).status).toBe(400);
    expect((await get("/list/waiting?name=pat")).status).toBe(400);
    expect(asked).toEqual([]);
  });
});

describe("one chat", () => {
  it("is shaped field by field, and each look is logged without a word of it", async () => {
    const { text, body } = await get(`/chat/${CHAT}`), d = body as unknown as SocialChat;
    expect(text).not.toContain("leak-me");
    expect(text).not.toContain(PAT);
    expect(d.messages).toEqual([{ id: MSG, way: "in", text: WORDS, files: 0, at: expect.any(String), state: "sent", by: null }]);
    expect(d).toMatchObject({ source: "Ad: Spring", reachBy: "pat@example.org", same: [{ id: ANN, name: "Ann Example" }], answer: "open", step: "done" });
    expect(await log()).toEqual([{ action: "social.view", record_id: CHAT, outcome: "ok", detail: null }]);
  });
  it("one this person may not see is not found, and the log says who tried", async () => {
    refuse = { chat: [404, "not_found"] };
    expect((await get(`/chat/${CHAT}`)).status).toBe(404);
    refuse = { chat: [403, "forbidden"] };
    expect((await get(`/chat/${CHAT}`)).status).toBe(403);
    expect((await log()).map((r) => r.outcome)).toEqual(["error", "denied"]);
    expect((await get("/chat/nope")).status).toBe(400);
  });
  it("how long an answer can go: a day, a week for a person once Meta allows it, never on LinkedIn", () => {
    const t = Date.parse("2026-12-31T12:00:00Z"), before = (h: number) => new Date(t - h * HOUR).toISOString();
    expect(answerBy("facebook", before(23.9), t, false)).toBe("open");
    expect(answerBy("facebook", before(24.1), t, false)).toBe("over");
    expect(answerBy("instagram", before(24.1), t, true)).toBe("person");
    expect(answerBy("instagram", before(7 * 24 + 1), t, true)).toBe("over");
    expect(answerBy("facebook", null, t, true)).toBe("over");
    expect(answerBy("linkedin", before(1), t, true)).toBe("hand");
  });
});

describe("the numbers", () => {
  it("are counts only", async () => {
    const { text, body } = await get("/numbers"), d = body as unknown as SocialNumbers;
    expect(text).not.toMatch(/leak-me|made-up/);
    expect(d.weeks).toHaveLength(1);
    expect(d.weeks[0]).toMatchObject({ week: "2026-12-28", facebook: 4, needed: 3, failed: 0 });
    expect(d.topics).toEqual({ event: 3, none: 1 });
    refuse = { numbers: [403, "forbidden"] };
    expect((await get("/numbers")).status).toBe(403);
  });
});

describe("answering", () => {
  it("is kept in Salesforce, sent, then noted there", async () => {
    const r = await say();
    expect(r.status).toBe(200);
    expect(r.body.chat!.id).toBe(CHAT);
    expect(paths()).toEqual(["chat", "start", "done"]);
    expect(asked[1].body).toEqual({ id: CHAT, text: ANSWER, key: KEY });
    expect(sent).toEqual([{ recipient: { id: PAT }, messaging_type: "RESPONSE", message: { text: ANSWER, metadata: "wcf-app" } }]);
    expect(asked[2].body).toEqual({ message: MSG, result: "sent", key: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const rows = await log();
    expect(rows).toEqual([{ action: "social.answer", record_id: CHAT, outcome: "ok", detail: null }]);
    expect(JSON.stringify(rows)).not.toContain("families");
  });
  it("the same press never sends twice, whichever answer was lost", async () => {
    lose = { start: 1 };
    expect((await say()).status).toBe(200);
    expect((await say()).status).toBe(200);
    expect(sent).toHaveLength(1);
    // Noting it failed twice: it went, so only that part is done again.
    lose = { done: 2 };
    expect(await say("Another answer.", { key: KEY2 })).toMatchObject({ status: 502, body: { error: "not_noted" } });
    expect((await log()).at(-1)).toMatchObject({ outcome: "ok", detail: "not noted yet" });
    expect((await say("Another answer.", { key: KEY2 })).status).toBe(200);
    expect(sent).toHaveLength(2);
  });
  it("one Meta never answered about is not sent again by itself", async () => {
    meta = () => { throw new Error("timed out"); };
    expect(await say()).toMatchObject({ status: 409, body: { error: "unsure" } });
    meta = () => json({ message_id: "m_2" });
    expect(await say()).toMatchObject({ status: 409, body: { error: "unsure" } });
    expect(paths()).not.toContain("done");
    expect(sent).toEqual([]);
  });
  it("one that plainly failed is marked so, and pressing Send again sends it", async () => {
    meta = () => new Response("oops", { status: 503 });
    expect(await say()).toMatchObject({ status: 502, body: { error: "not_sent" } });
    expect(asked.at(-1)!.body).toEqual({ message: MSG, result: "failed", key: null });
    meta = () => json({ message_id: "m_3" });
    expect((await say()).status).toBe(200);
    expect(sent).toHaveLength(2);
  });
  it("says why Meta won't take it", async () => {
    for (const [error, code] of [[{ code: 10, error_subcode: 2018278 }, "over"], [{ code: 551 }, "away"], [{ code: 190 }, "meta_refused"]] as const) {
      meta = () => json({ error }, 400);
      expect((await say()).body.error).toBe(code);
    }
    expect((await log()).map((r) => r.detail)).toEqual(["over", "away", "meta_refused"]);
  });
  it("too late, by hand, switched off or too long is refused before anything is kept", async () => {
    now1 = chat({ lastIn: ago(25) });
    expect(await say()).toMatchObject({ status: 409, body: { error: "over" } });
    now1 = chat({ platform: "linkedin" });
    expect(await say()).toMatchObject({ status: 409, body: { error: "by_hand" } });
    now1 = chat({ platform: "instagram" });
    expect(await say("é".repeat(501))).toMatchObject({ status: 400, body: { error: "message_too_long" } });
    now1 = chat();
    expect(await say("x".repeat(SOCIAL_MAX.answer + 1))).toMatchObject({ status: 400, body: { error: "message_too_long" } });
    expect(await say("  \n ")).toMatchObject({ status: 400, body: { error: "empty" } });
    expect(await say(ANSWER, { env: makeEnv({ ...live, SOCIAL_INBOX: "0" }) })).toMatchObject({ status: 409, body: { error: "switched_off" } });
    expect((await say(ANSWER, { key: null })).status).toBe(400);
    expect(new Set(paths())).toEqual(new Set(["chat"]));
    expect(sent).toEqual([]);
  });
  it("after a day it goes as a person's own answer, once Meta allows that", async () => {
    now1 = chat({ lastIn: ago(30) });
    expect((await say(ANSWER, { env: makeEnv({ ...live, META_HUMAN_AGENT: "1" }) })).status).toBe(200);
    expect(sent[0]).toMatchObject({ messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" });
  });
  it("Salesforce's own refusal is passed on", async () => {
    refuse = { start: [409, "closed"] };
    expect(await say()).toMatchObject({ status: 409, body: { error: "closed" } });
    expect(sent).toEqual([]);
  });
});

describe("sorting, linking and closing", () => {
  it("passes on each step's own fields and logs the step only", async () => {
    await post(`/${CHAT}/topic`, { was: "event", topic: "donate" });
    await post(`/${CHAT}/link`, { person: ANN });
    await post(`/${CHAT}/link`, { person: null });
    await post(`/${CHAT}/close`, { outcome: "answered" });
    await post(`/${CHAT}/again`, {});
    await post(`/${CHAT}/clear`, {});
    await post(`/${CHAT}/log`, { way: "staff", text: "I sent an email.", on: etDay() });
    await post("/add", { name: "Taylor Madeup", topic: "grants", text: "Who handles grants?", on: etDay() });
    expect(asked.map((a) => [a.path, a.body])).toEqual([
      ["topic", { id: CHAT, was: "event", topic: "donate" }], ["link", { id: CHAT, person: ANN }], ["link", { id: CHAT, person: null }], ["close", { id: CHAT, outcome: "answered" }], ["again", { id: CHAT }], ["clear", { id: CHAT }],
      ["log", { id: CHAT, way: "staff", text: "I sent an email.", on: etDay(), key: KEY }], ["add", { name: "Taylor Madeup", topic: "grants", text: "Who handles grants?", on: etDay(), key: KEY }],
    ]);
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.detail])).toEqual(["topic", "link", "link", "close", "again", "clear", "log", "add"].map((s) => [`social.${s}`, CHAT, null]));
    expect(JSON.stringify(rows)).not.toMatch(/Taylor|grants|email|donate/);
  });
  it("a chat that became someone else's comes back empty", async () => {
    now1 = null as unknown as Raw;
    expect(await post(`/${CHAT}/topic`, { was: "event", topic: "dog" })).toEqual({ status: 200, body: { chat: null } });
  });
  it("passes on why Salesforce said no", async () => {
    for (const code of ["urgent_first", "changed"]) { refuse = { close: [409, code] }; expect(await post(`/${CHAT}/close`, { outcome: "spam" })).toMatchObject({ status: 409, body: { error: code } }); }
    refuse = { clear: [403, "forbidden"] };
    expect((await post(`/${CHAT}/clear`, {})).status).toBe(403);
    expect((await log()).at(-1)!.outcome).toBe("denied");
  });
  it("refuses anything else before Salesforce is asked", async () => {
    const bad: [string, unknown][] = [
      ["topic", { was: "event", topic: "event" }], ["topic", { was: "event", topic: "made-up" }], ["topic", { topic: "dog" }], ["topic", { was: "event", topic: "dog", by: USER }], ["link", { person: "Ann" }], ["link", {}], ["link", { person: ANN, name: "x" }],
      ["close", { outcome: "won" }], ["close", {}], ["again", { id: OTHER }], ["clear", { note: "x" }], ["log", { way: "auto", text: "x", on: etDay() }], ["log", { way: "in", text: " ", on: etDay() }], ["log", { way: "in", text: "x", on: "yesterday" }],
      ["log", { way: "in", text: "x".repeat(SOCIAL_MAX.body + 1), on: etDay() }], ["answer", { text: "x", to: PAT }], ["answer", null], ["again", []],
    ];
    for (const [step, b] of bad) expect((await post(`/${CHAT}/${step}`, b)).status, `${step} ${JSON.stringify(b).slice(0, 60)}`).toBe(400);
    for (const b of [{ name: "", topic: "grants", text: "x", on: etDay() }, { name: "x".repeat(SOCIAL_MAX.name + 1), topic: "grants", text: "x", on: etDay() }, { name: "T", topic: "grants", text: "x", on: etDay(), platform: "facebook" }]) expect((await post("/add", b)).status).toBe(400);
    expect((await post("/add", { name: "T", topic: "grants", text: "x", on: etDay() }, { key: null })).status).toBe(400);
    expect((await post("/nope/close", { outcome: "spam" })).status).toBe(400);
    expect((await post(`/${CHAT}/delete`, {})).status).toBe(404);
    expect((await post(`/${CHAT}/close`, { outcome: "spam" }, { write: false })).status).toBe(403);
    expect(asked).toEqual([]);
  });
});

describe("with sample data", () => {
  const sample = (track?: string) => makeEnv({ DEV_MOCK: "1", DEV_MOCK_TRACK: track });
  async function at(en: Env, path: string, body?: unknown, key = KEY) {
    const cookie = cookieFrom(await call(en, `${LOCAL}/auth/login`));
    const r = await call(en, `${LOCAL}/api/social${path}`, { cookie, ...(body === undefined ? {} : { method: "POST", write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json<Raw>() };
  }
  it("each track sees its own topics, leadership all, and a class facilitator none", async () => {
    const topicsOf = async (track?: string) => [...new Set(((await at(sample(track), "/list/open")).body as unknown as SocialList).items.map((i) => i.topic))];
    for (const track of ["resiliency", "k9", "community"]) {
      const mine = SOCIAL_TOPICS.filter((t) => t.track === track).map((t) => t.key as string), got = await topicsOf(track);
      expect(got.length, track).toBeGreaterThan(0);
      expect(got.every((t) => mine.includes(String(t))), track).toBe(true);
      expect((await at(sample(track), "/numbers")).status).toBe(403);
    }
    expect(await topicsOf()).toContain(null);
    expect((await at(sample("facilitator"), "/list/open")).status).toBe(403);
  });
  it("works through one: answer, close, open again, and hand it to another track", async () => {
    const en = sample("community"), id = "a0XSAMPLE0009702", state = async () => (await at(en, `/chat/${id}`)).body as unknown as SocialChat;
    expect((await state()).since).not.toBeNull();
    for (let i = 0; i < 2; i++) expect((await at(en, `/${id}/answer`, { text: "Yes, weekends are when we need drivers." }, "sample-press-000000001")).status).toBe(200);
    const after = await state();
    expect(after).toMatchObject({ since: null, step: "person" });
    expect(after.messages.filter((m) => m.way === "staff")).toHaveLength(1);
    expect((await at(en, `/${id}/close`, { outcome: "answered" })).body).toMatchObject({ chat: { outcome: "answered" } });
    expect((await at(en, `/${id}/close`, { outcome: "answered" })).body).toEqual({ error: "changed" });
    expect((await at(en, `/${id}/again`, {})).body).toMatchObject({ chat: { closedOn: null } });
    expect((await at(en, `/${id}/topic`, { was: "volunteer", topic: "dog" })).body).toEqual({ chat: null });
    expect((await at(en, `/chat/${id}`)).status).toBe(404);
    expect((await at(sample("k9"), `/chat/${id}`)).status).toBe(200);
  });
  it("one that may need help now can't be closed before someone has looked after it", async () => {
    const id = "a0XSAMPLE0009707";
    expect((await at(sample("community"), `/chat/${id}`)).status).toBe(404);
    expect((await at(sample(), `/${id}/close`, { outcome: "answered" })).body).toEqual({ error: "urgent_first" });
    expect((await at(sample(), `/${id}/clear`, {})).body).toMatchObject({ chat: { urgent: false, clearedBy: expect.any(String) } });
    expect((await at(sample(), `/${id}/close`, { outcome: "answered" })).status).toBe(200);
  });
});

describe("the lists, in the app and in Salesforce", () => {
  it("are the same", () => {
    const set = (name: string) => [...new RegExp(`Set<String> ${name} = new Set<String>\\{([^}]*)\\}`).exec(socialClass)![1].matchAll(/'([a-z]+)'|\b(PERSON)\b/g)].map((m) => m[1] ?? "person").sort();
    expect(set("PLATFORMS")).toEqual(SOCIAL_PLATFORMS.map((p) => p.key as string).sort());
    expect(set("OUTCOMES")).toEqual(SOCIAL_OUTCOMES.map((o) => o.key as string).sort());
    expect(set("STEPS")).toEqual([...SOCIAL_STEPS].sort());
    const tracks: Record<string, string | null> = { RESILIENCY: "resiliency", K9: "k9", COMMUNITY: "community", OTHER: null };
    const topics = [.../TOPICS = new Map<String, String>\{([^}]*)\}/.exec(socialClass)![1].matchAll(/'([a-z]+)' => WCF_AppTracks\.([A-Z0-9]+)/g)].map((m) => [m[1], tracks[m[2]]]);
    expect(Object.fromEntries(topics)).toEqual(Object.fromEntries(SOCIAL_TOPICS.map((t) => [t.key, t.track])));
    const n = (cls: string, name: string) => Number(new RegExp(`\\b${name} = (\\d+)`).exec(cls)![1]);
    expect({ answer: n(appClass, "ANSWER_MAX"), body: n(socialClass, "BODY_MAX"), name: n(socialClass, "NAME_MAX"), reach: n(socialClass, "REACH_MAX"), source: n(socialClass, "SOURCE_MAX") }).toEqual(SOCIAL_MAX);
  });
  it("say whose work a topic is", () => {
    expect(topicGoesTo("donate")).toBe("leadership");
    expect(topicGoesTo("dog")).toBe("Service dog");
  });
});

describe("where it waits", () => {
  const rows = [{ id: CHAT, platform: "facebook", topic: "event", urgent: false, since: etDay(-2), due: etDay(-1), name: "Pat Example", text: WORDS }, { id: OTHER, platform: "instagram", topic: null, urgent: true, since: etDay(), due: etDay(), name: "Sam" }, { id: "bad", platform: "facebook" }];
  it("Everything waiting says where it came from and what about, never who or what they wrote", () => {
    const items = cleanTodo({ areas: { social: rows } }).items;
    expect(JSON.stringify(items)).not.toMatch(/Pat|Sam|pantry/);
    expect(items.map((i) => [i.area, i.id, i.href, i.late, i.now === true])).toEqual([["social", CHAT, `/social/${CHAT}`, true, false], ["social", OTHER, `/social/${OTHER}`, false, true]]);
    expect(TODO_AREAS.social.track).toBe("community");
  });
  it("one that may need help now comes first, is never folded away, and stands by itself on Home", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...rows[0], id: `a0XWK000000${String(i).padStart(4, "0")}AAA` }));
    const d: TodoData = { asOf: "x", tracks: [], areas: ["social"], work: [], withOthers: {}, more: 0, failed: [], listFailed: false, shop: false, items: cleanTodo({ areas: { social: [...many, rows[1]] } }).items } as unknown as TodoData;
    expect(needsNow(d).map((i) => i.id)).toEqual([OTHER]);
    const group = todoSections(d, null, "yours").flatMap((s) => s.groups).find((g) => g.area === "social")!;
    expect(group.urgent).toBe(true);
    expect(group.items[0].id).toBe(OTHER);
    expect(firstRows({ work: [], items: [...group.items].reverse() }, 5).items.map((i) => i.id)).toContain(OTHER);
    expect(JSON.stringify(restByTrack(d, null))).not.toContain(OTHER);
  });
  it("no agent tool names it", () => {
    expect(JSON.stringify(TOOLS)).not.toMatch(/social|instagram|facebook/i);
    expect(now()).toBeGreaterThan(0);
  });
});
