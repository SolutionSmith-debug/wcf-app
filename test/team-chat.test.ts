// Team chat (worker/team-chat.ts). Salesforce (WCF_AppTeamChat) decides who sees a message; these tests check what the Worker
// refuses, passes on, emails and logs, and what the page and Home make of it.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardActivity, chatHistory, chatLate, chatView, newestAt, seenBy, toWords, waitsOn, type ChatData, type ChatSaved } from "../src/lib/team-chat";
import { restByTrack, type TodoData } from "../src/lib/todo";
import { cleanTodo } from "../worker/todo";
import type { Env } from "../worker/types";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TEAMCAA", OTHER = "005WK000000TEAMDAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/team-chat`;
const POST_ID = "a2TWK000001TEAMCAA", REPLY_ID = "a2TWK000001TEAMDAA", TASK_ID = "a2TWK000001TEAMEAA", KEY = "press-0000000000000001", AT = "2026-12-28T14:00:00.123Z";
const WORDS = "Please order the banner for the spring event.";

const thread = (over: Record<string, unknown> = {}) => ({
  id: POST_ID, who: "Sam Team", mine: true, text: WORDS, at: AT, to: "person", personId: OTHER, person: "Alex Team", removed: false, lastOn: AT,
  tasks: [
    { id: POST_ID, who: "Sam Team", mine: true, text: WORDS, at: AT, due: "2027-01-04", doneOn: null, doneBy: null, steps: [], email: "leak@example.org" },
    { id: TASK_ID, who: "Alex Team", mine: false, text: "Pick a size", at: "2026-12-28T14:30:00.000Z", due: null, doneOn: null, doneBy: null, steps: [{ who: "Sam Team", at: "2026-12-28T14:40:00.000Z", done: true, email: "leak@example.org" }, { who: "Alex Team", at: "2026-12-28T14:50:00.000Z", done: false }, { who: "x", at: "soon" }] },
  ],
  answers: [{ id: REPLY_ID, who: "Alex Team", mine: false, text: "On it.", at: "2026-12-28T15:00:00.000Z", email: "leak@example.org" }], answered: 1, email: "leak@example.org", ...over,
});

type Sent = { to: string; subject: string; text: string; html: string };
let sent: Sent[], asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, tell: unknown, mailDown: boolean, lists: unknown[];
const EMAIL = { send: async (m: Sent) => { if (mailDown) throw new Error("down"); sent.push(m); } } as unknown as Env["EMAIL"];
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, MAIL_MODE: "send", MAIL_FROM: "app@example.org", MAIL_ALLOW: "*", APP_ORIGIN: BASE, EMAIL });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  sent = []; asked = []; refuse = null; tell = ["alex@example.org"]; mailDown = false; lists = [thread(), { id: "odd" }];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Team", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length + 1);
    asked.push({ method: init?.method ?? "GET", path, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path.startsWith("list")) return json({ threads: lists, tasks: [TASK_ID, POST_ID, REPLY_ID, 7], total: 9, waiting: 2, news: 4, board: { total: 3, news: 1, who: "Alex Team", mine: false, at: AT, text: WORDS, email: "leak@example.org" }, track: "k9", people: [{ id: OTHER, name: "Alex Team", track: "resiliency", email: "leak@example.org" }] });
    if (path === "news") return json({ news: 3 });
    if (path === "read") return json({ news: 0 });
    if (path === "remove") return json({ ok: true });
    return json({ thread: thread(), ...(path === "post" || path === "task" ? { tell } : {}) });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(e: Env = live): Promise<string> {
  const state = new URL((await call(e, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function send(path: string, body: unknown, opts: { key?: string | null; write?: boolean } = {}) {
  const key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, `${BASE}/api/team-chat${path}`, { method: "POST", cookie: await signIn(), write: opts.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'team_chat.%' ORDER BY id").all<{ action: string; record_id: string; outcome: string; detail: string | null }>()).results;
const ASK = { to: "person", person: OTHER, text: WORDS, todo: true, due: "2027-01-04" };

describe("reading", () => {
  it("gives the messages as this person, without an address", async () => {
    const r = await call(live, `${BASE}/api/team-chat?show=me&n=100`, { cookie: await signIn() }), text = await r.text(), d = JSON.parse(text) as ChatData;
    expect(asked[0]).toMatchObject({ method: "GET", path: "list?show=me&n=100" });
    expect(text).not.toContain("@");
    // Salesforce says 4 are new and 1 of them is on the board. Of the rest, this talk between two people has two by somebody else.
    expect(d.fresh).toEqual({ board: 1, people: 2, groups: 0 });
    expect(asked.map((a) => a.path)).toEqual(["list?show=me&n=100", "list?show=all&n=300"]);
    expect(d).toMatchObject({ total: 9, waiting: 2, track: "k9", people: [{ id: OTHER, name: "Alex Team", track: "resiliency" }] });
    expect(d.threads).toHaveLength(1);
    expect(d.threads[0]).toMatchObject({ id: POST_ID, at: AT, text: WORDS, answers: [{ id: REPLY_ID, text: "On it." }], tasks: [{ id: POST_ID, due: "2027-01-04" }, { id: TASK_ID, steps: [{ who: "Sam Team", done: true }, { who: "Alex Team", done: false }] }] });
    expect(d.tasks, "only what came with its talk").toEqual([TASK_ID, POST_ID]);
    expect(newestAt(d.threads)).toBe("2026-12-28T15:00:00.000Z");
  });
  it("splits what Salesforce has as one list: messages to one person, and to a group", async () => {
    const cookie = await signIn();
    lists = [thread(), thread({ id: "a2TWK000001TEAMFAA", to: "k9", personId: null, person: null, tasks: [], answers: [] })];
    const get = async (q: string) => (await call(live, `${BASE}/api/team-chat${q}`, { cookie })).json<ChatData>();
    const people = await get("?show=people"), groups = await get("?show=groups&n=50");
    expect(asked.map((a) => a.path), "all of it, in one call").toEqual(["list?show=all&n=300", "list?show=all&n=300"]);
    expect([people.threads.map((t) => t.to), groups.threads.map((t) => t.to)]).toEqual([["person"], ["k9"]]);
    expect([people.total, groups.total, people.older]).toEqual([1, 1, true]);
    await get("");
    expect(asked[2].path, "All staff is the first tab").toBe("list?show=board&n=50");
  });
  it("refuses an odd list before Salesforce is asked, and anyone not signed in", async () => {
    const cookie = await signIn();
    for (const q of ["?show=theirs", "?show=all", "?n=0", "?n=301", "?n=5x", "?userId=005"]) expect((await call(live, `${BASE}/api/team-chat${q}`, { cookie })).status, q).toBe(400);
    expect((await call(live, `${BASE}/api/team-chat/news?x=1`, { cookie })).status).toBe(400);
    for (const p of ["", "/news"]) expect((await call(live, `${BASE}/api/team-chat${p}`)).status).toBe(401);
    expect(asked).toEqual([]);
  });
  it("counts what is new", async () => {
    expect(await (await call(live, `${BASE}/api/team-chat/news`, { cookie: await signIn() })).json()).toEqual({ news: 3 });
    expect((await send("/read", { at: AT, list: "board" })).body).toEqual({ news: 0 });
    expect(asked.at(-1)!.body).toEqual({ at: AT, board: true });
    for (const b of [{ at: "yesterday", list: "board" }, { at: AT }, { at: AT, list: "me" }, { at: AT, board: true }]) expect((await send("/read", b)).status).toBe(400);
  });
  it("never counts a new message on the other tab as read", async () => {
    const LATE = "2026-12-28T16:00:00.000Z";
    // Nothing new in groups: read up to the newest one here.
    await send("/read", { at: LATE, list: "people" });
    expect(asked.at(-1)!.body).toEqual({ at: LATE, board: false });
    // The three new ones are the two between two people and this one in a group, which came first.
    lists = [thread(), thread({ id: "a2TWK000001TEAMFAA", mine: false, at: "2026-12-28T14:10:00.000Z", to: "k9", personId: null, person: null, tasks: [], answers: [] })];
    await send("/read", { at: LATE, list: "people" });
    expect(asked.at(-1)!.body).toEqual({ at: "2026-12-28T14:09:59.999Z", board: false });
  });
});

describe("writing", () => {
  it("sends an ask, and an email that never says what was asked or by whom", async () => {
    const { status, body } = await send("", ASK);
    expect([status, (body as unknown as ChatSaved).told]).toEqual([200, "sent"]);
    expect(asked[0]).toEqual({ method: "POST", path: "post", body: { ...ASK, key: KEY } });
    expect(JSON.stringify(body)).not.toContain("@");
    expect(sent.map((m) => m.to)).toEqual(["alex@example.org"]);
    const all = sent[0].subject + sent[0].text + sent[0].html;
    expect(all).toContain(`${BASE}/team-chat?show=me`);
    for (const secret of ["banner", "Sam", "Alex", POST_ID]) expect(all).not.toContain(secret);
  });
  it("emails nobody for an ordinary message, or when the same press comes in again", async () => {
    tell = undefined;
    expect((await send("", { to: "everyone", person: null, text: "Hello all", todo: false, due: null })).body.told).toBeNull();
    expect(sent).toEqual([]);
  });
  it("says so when the email didn't go out: the ask is still saved", async () => {
    mailDown = true;
    const r = await send("", ASK);
    expect([r.status, r.body.told]).toEqual([200, "failed"]);
  });
  it("refuses what doesn't fit, and any field it doesn't know", async () => {
    const bad: [unknown, string][] = [
      [{ ...ASK, to: "someone" }, "bad_request"], [{ ...ASK, person: null }, "bad_request"], [{ ...ASK, to: "k9" }, "bad_request"], [{ ...ASK, by: USER }, "bad_request"],
      [{ ...ASK, to: "everyone", person: null }, "bad_request"], [{ ...ASK, text: "   " }, "empty"], [{ ...ASK, text: "x".repeat(2001) }, "empty"], [{ ...ASK, todo: false }, "bad_date"], [{ ...ASK, due: "soon" }, "bad_date"],
    ];
    for (const [b, error] of bad) expect(await send("", b), JSON.stringify(b).slice(0, 90)).toEqual({ status: 400, body: { error } });
    expect((await send("", ASK, { key: null })).status).toBe(400);
    expect((await send("", ASK, { write: false })).status).toBe(403);
    expect((await send("/nope/done", { done: true })).status).toBe(400);
    expect((await send(`/${POST_ID}/done`, { done: "yes" })).status).toBe(400);
    expect((await send(`/${POST_ID}/remove`, { by: USER })).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("answers, marks done, opens again and takes back, and logs the record and the step only", async () => {
    await send("", ASK);
    await send(`/${POST_ID}/reply`, { text: "Which size?" });
    await send(`/${POST_ID}/task`, { text: "Pick a size", due: null });
    await send(`/${POST_ID}/done`, { done: true });
    await send(`/${POST_ID}/done`, { done: false });
    await send(`/${POST_ID}/remove`, {});
    expect(asked.map((a) => [a.path, a.body])).toEqual([
      ["post", { ...ASK, key: KEY }], ["reply", { id: POST_ID, text: "Which size?", key: KEY }], ["task", { id: POST_ID, text: "Pick a size", due: null, key: KEY }], ["done", { id: POST_ID, done: true }], ["done", { id: POST_ID, done: false }], ["remove", { id: POST_ID }],
    ]);
    const rows = await log();
    expect(rows.map((r) => [r.action, r.record_id, r.outcome])).toEqual(["ask", "reply", "task", "done", "reopen", "remove"].map((x) => [`team_chat.${x}`, POST_ID, "ok"]));
    for (const secret of ["banner", "Which size", "Pick a size", OTHER, "Alex"]) expect(JSON.stringify(rows)).not.toContain(secret);
  });
  it("adds a task with the same neutral email, and refuses what doesn't fit", async () => {
    expect((await send(`/${POST_ID}/task`, { text: "Pick a size", due: "2027-01-04" })).body.told).toBe("sent");
    expect(sent[0].subject + sent[0].text + sent[0].html).not.toContain("Pick a size");
    asked = [];
    for (const [b, error] of [[{ text: "x" }, "bad_request"], [{ text: "x", due: null, to: OTHER }, "bad_request"], [{ text: " ", due: null }, "empty"], [{ text: "x", due: "soon" }, "bad_date"], [{ text: "x", due: 5 }, "bad_date"]] as const)
      expect(await send(`/${POST_ID}/task`, b), JSON.stringify(b)).toEqual({ status: 400, body: { error } });
    expect((await send(`/${POST_ID}/task`, { text: "x", due: null }, { key: null })).status).toBe(400);
    expect((await send("/nope/task", { text: "x", due: null })).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("passes on why Salesforce refused", async () => {
    for (const [code, says] of [["bad_person", "chat_person"], ["gone", "chat_gone"], ["full", "chat_full"]] as const) {
      refuse = [409, code];
      expect(await send(`/${POST_ID}/reply`, { text: "Hi" })).toEqual({ status: 409, body: { error: says } });
    }
    refuse = [404, "not_found"];
    expect((await send(`/${POST_ID}/reply`, { text: "Hi" })).status).toBe(404);
  });
});

describe("with sample data", () => {
  const as = async (track?: string) => {
    const e = makeEnv({ DEV_MOCK: "1", ...(track ? { DEV_MOCK_TRACK: track } : {}) }), cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`));
    return {
      get: async (q = "") => (await call(e, `${LOCAL}/api/team-chat${q}`, { cookie })).json<ChatData>(),
      post: async (path: string, body: unknown, key = KEY) => (await call(e, `${LOCAL}/api/team-chat${path}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": key }, body: JSON.stringify(body) })).json<ChatSaved>(),
    };
  };
  it("a press sent twice is there once, and an ask leaves the list when it is done", async () => {
    const me = await as(), before = (await me.get("?show=groups")).total, note = { to: "leadership", person: null, text: "Book the van", todo: true, due: null };
    const [a, b] = [await me.post("", note), await me.post("", note)];
    expect(b.thread.id).toBe(a.thread.id);
    expect((await me.get("?show=groups")).total).toBe(before + 1);
    const mine = async () => (await me.get("?show=me")).tasks;
    expect(await mine()).toContain(a.thread.id);
    await me.post(`/${a.thread.id}/done`, { done: true });
    expect(await mine()).not.toContain(a.thread.id);
    await me.post(`/${a.thread.id}/remove`, {});
    expect((await me.get("?show=groups")).total).toBe(before);
  });
  it("a talk holds several tasks, each checked off by itself, and keeps what happened", async () => {
    const me = await as(), { thread: t } = await me.post("", { to: "leadership", person: null, text: "About Saturday", todo: false, due: null }, "press-0000000000000011");
    expect(t.tasks).toEqual([]);
    await me.post(`/${t.id}/task`, { text: "Order coffee", due: null }, "press-0000000000000012");
    await me.post(`/${t.id}/task`, { text: "Order coffee", due: null }, "press-0000000000000012");
    const { thread: two } = await me.post(`/${t.id}/task`, { text: "Bring tables", due: null }, "press-0000000000000013"), [coffee, tables] = two.tasks;
    expect(two.tasks.map((k) => k.text)).toEqual(["Order coffee", "Bring tables"]);
    await me.post(`/${coffee.id}/done`, { done: true });
    const { thread: now } = await me.post(`/${coffee.id}/done`, { done: false });
    expect(now.id).toBe(t.id);
    expect(chatHistory(now.tasks).filter((e) => e.task.id === coffee.id).map((e) => e.did)).toEqual(["added", "done", "opened"]);
    await me.post(`/${tables.id}/done`, { done: true });
    const open = (await me.get("?show=me")).tasks;
    expect([open.includes(coffee.id), open.includes(tables.id)]).toEqual([true, false]);
    expect((await me.get("?show=done")).tasks[0]).toBe(tables.id);
    for (const x of [coffee, tables, t]) await me.post(`/${x.id}/remove`, {});
  });
  it("gives each tab its own messages, and counts what is new on each", async () => {
    const me = await as(), [board, people, groups] = [await me.get(), await me.get("?show=people"), await me.get("?show=groups")];
    expect(board.threads.every((t) => t.to === "everyone")).toBe(true);
    expect(people.threads.every((t) => t.to === "person")).toBe(true);
    expect(groups.threads.some((t) => t.to === "everyone" || t.to === "person")).toBe(false);
    for (const d of [board, people, groups]) expect([d.total, d.older]).toEqual([d.threads.length, false]);
    expect(Math.min(board.threads.length, people.threads.length, groups.threads.length)).toBeGreaterThan(0);
    expect(board.fresh, "the same on every tab").toEqual(people.fresh);
    expect(board.fresh.board).toBeGreaterThan(0);
    const now = new Date().toISOString(), read = (list: string) => me.post("/read", { at: now, list });
    await read("people");
    expect((await me.get()).fresh.groups, "not opened yet").toBe(board.fresh.groups);
    await read("groups");
    await read("people");
    expect((await me.get()).fresh).toEqual({ board: board.fresh.board, people: 0, groups: 0 });
    expect(await read("board")).toEqual({ news: 0 });
  });
  it("someone on a track doesn't see what was asked of leadership", async () => {
    const seen = (await (await as("k9")).get("?show=groups")).threads.filter((t) => t.to === "leadership");
    expect(seen.every((t) => t.mine), "only what they asked themselves").toBe(true);
    expect((await (await as()).get("?show=groups")).threads.map((t) => t.to)).toContain("leadership");
  });
});

describe("the All staff board", () => {
  const w = (id: string, who: string, at: string) => ({ id, who, mine: false, text: id, at });
  it("lists every message and reply, newest first, and of a message taken back only its replies", () => {
    const threads = [
      { ...w("one", "Sam Team", "2026-12-28T10:00:00.000Z"), removed: false, answers: [w("late", "Alex Team", "2026-12-28T13:00:00.000Z")] },
      { ...w("two", "Alex Team", "2026-12-28T11:00:00.000Z"), removed: true, answers: [w("mid", "Sam Team", "2026-12-28T12:00:00.000Z")] },
    ] as unknown as ChatData["threads"];
    expect(boardActivity(threads).map((e) => [e.key, e.to?.id ?? null])).toEqual([["late", "one"], ["mid", "two"], ["one", null]]);
  });
});

describe("the words around it", () => {
  it("says who will read a message, and what is late", () => {
    expect(seenBy("everyone", null, null)).not.toBe(seenBy("k9", null, null));
    expect(seenBy("person", "Alex Team", null)).toContain("Alex Team");
    const t = { ...thread(), to: "k9" as const, who: "Sam Team" } as unknown as Parameters<typeof toWords>[0];
    expect(toWords(t)).toBe("Canine operations");
    expect(chatLate({ doneOn: null, due: "2026-12-27" }, "2026-12-28")).toBe(true);
    expect(chatLate({ doneOn: AT, due: "2026-12-27" }, "2026-12-28")).toBe(false);
    expect([waitsOn({ to: "person", mine: true, person: "Alex Team", who: "Sam Team" }), waitsOn({ to: "person", mine: false, person: "Sam Team", who: "Alex Team" })]).toEqual(["Alex Team", "Alex Team"]);
    expect(["me", "people", "odd", null].map(chatView)).toEqual(["me", "people", "board", "board"]);
  });
  it("still says who did something checked off before each step was kept", () => {
    const k = { id: POST_ID, who: "Sam Team", mine: true, text: WORDS, at: AT, due: null, doneOn: "2026-12-28T16:00:00.000Z", doneBy: "Alex Team", steps: [] };
    expect(chatHistory([k]).map((e) => [e.who, e.did])).toEqual([["Sam Team", "added"], ["Alex Team", "done"]]);
  });
  it("puts asks first on Home, without the words, and says how many are late", () => {
    const { items } = cleanTodo({ areas: { asks: [
      { id: POST_ID, who: "Alex Team", to: "person", since: "2026-12-20", due: null, text: WORDS },
      { id: REPLY_ID, who: "Alex Team", to: "k9", since: "2026-12-20", due: "2026-12-21", text: WORDS },
    ] } });
    expect(items.map((i) => [i.title, i.detail, i.href])).toEqual([["Alex Team asked", "Asked you", "/team-chat?show=me"], ["Alex Team asked", "Asked Canine operations", "/team-chat?show=me"]]);
    expect(JSON.stringify(items)).not.toContain("banner");
    const d = { asOf: "x", tracks: ["k9"], areas: ["asks"], work: [], withOthers: {}, more: 0, failed: [], listFailed: false, shop: false, items } as TodoData;
    expect(restByTrack(d, null)[0]).toMatchObject({ track: "team", lines: [{ area: "asks", count: 2, late: 1, text: "2 asks in Team chat" }] });
  });
});
