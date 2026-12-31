// Messages to WCF's Facebook Page and Instagram account as Meta sends them (worker/social-hook.ts). Everything here is made up: the
// account numbers, the keys and the people. Meta and Salesforce are both stood in for.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { getState, setState } from "../worker/app-state";
import { now } from "../worker/session";
import { eventOf, socialDaily, socialHeld } from "../worker/social-hook";
import { CRISIS } from "../worker/social-menu";
import { META_REFUSED, SKIPPED, accountOf, heldNow, markOf, sendTo, socialOn } from "../worker/social-meta";
import { readWatch, runWatch } from "../worker/watch";
import type { Env } from "../worker/types";
import { call, makeEnv } from "./helpers";
import { APP, SF_SERVICE, json, outside } from "./member-helpers";

const SF = SF_SERVICE.SF_MEMBER_URL, IN = "/services/apexrest/wcfsocial/v1";
const PAGE = "100000000000001", IG = "200000000000001", PAT = "900000000000001", ROBIN = "900000000000002", SECRET = "app-secret-for-tests", TOKEN = "page-token-for-tests", WORD = "check-word-for-tests";
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, ...SF_SERVICE, SOCIAL_INBOX: "1", META_APP_SECRET: SECRET, META_VERIFY_TOKEN: WORD, META_PAGE_TOKEN: TOKEN, META_PAGE_ID: PAGE, META_IG_ID: IG });
const T = Date.parse("2026-12-30T15:00:00Z");

type Raw = Record<string, unknown>;
interface Sent { to: string; text: string; picks: number; auth: string | null; type: string }
/** What the sample Salesforce keeps: one chat for each sender, enough to stand in for WCF_SocialService. */
interface Chat { step: string | null; topic: string | null; waits: string; before: string | null; closed: boolean; stopped: boolean; reachBy: string | null; name: string | null }
let asked: { path: string; body: Raw }[], sent: Sent[], order: string[], chats: Map<string, Chat>, kept: Map<string, { id: string; settled: boolean; sender: string }>, watchWord: RegExp;
let breaks: RegExp | null, sfDown: number | null, sfSlow: number, afterDown: number, meta: () => Response, nameStatus: number, subscribed: () => Response;

function salesforce(path: string, b: Raw): Response {
  asked.push({ path, body: b });
  order.push(`sf ${path}`);
  if (path === "after" && afterDown > 0) { afterDown--; return json({ error: "server_error" }, 500); }
  if (sfDown) return json({ error: sfDown === 400 ? "bad_details" : "server_error" }, sfDown);
  if (breaks?.test(String(b.text ?? ""))) return json({ error: "server_error" }, 500);
  if (path === "in") {
    const s = `${String(b.platform)}|${String(b.sender)}`, had = kept.get(String(b.key)), c = chats.get(s) ?? { step: null, topic: null, waits: "no", before: null, closed: false, stopped: false, reachBy: null, name: null };
    chats.set(s, c);
    const watch = watchWord.test(String(b.text ?? ""));
    const out = { chat: "a0XWK0000000AAAAAA", isNew: c.before === null, wasClosed: c.closed, wasWaiting: c.waits === "now", pending: c.waits !== "no", before: c.before, step: c.step, topic: c.topic, stopped: c.stopped, reachBy: c.reachBy, named: c.name !== null, watch };
    if (had) return json({ ...out, message: had.id, fresh: false, settled: had.settled });
    const id = `a0YWK00000${String(kept.size + 1).padStart(5, "0")}AAA`;
    kept.set(String(b.key), { id, settled: false, sender: s });
    c.before = new Date(Number(b.at)).toISOString();
    c.closed = false;
    if (watch) { c.step = "person"; c.waits = "now"; } else if (c.waits === "no") c.waits = "later";
    return json({ ...out, message: id, fresh: true, settled: false });
  }
  if (path === "after") {
    const m = [...kept.values()].find((x) => x.id === b.message)!, c = chats.get(m.sender)!;
    if (m.settled) return json({ saved: false });
    m.settled = true;
    c.step = String(b.step); c.topic = b.topic as string | null; c.waits = String(b.needs);
    if (b.stop) c.stopped = b.stop === "stop";
    if (b.reachBy) c.reachBy = String(b.reachBy);
    c.name = (b.name as string | null) ?? c.name;
    return json({ saved: true });
  }
  return json({ saved: true, more: false });
}

beforeEach(async () => {
  for (const t of ["app_state", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  asked = []; sent = []; order = []; chats = new Map(); kept = new Map(); watchWord = /purple kite/i; breaks = null; sfDown = null; sfSlow = 0; afterDown = 0; nameStatus = 200;
  subscribed = () => json({ data: [{ id: "1", subscribed_fields: ["messages", "messaging_postbacks"] }] });
  let n = 0;
  meta = () => json({ recipient_id: "x", message_id: `m_out_${++n}` });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  outside(async (u, init) => {
    if (u.href === `${SF}/services/oauth2/token`) return json({ access_token: "svc-1", instance_url: SF });
    if (u.origin === SF && u.pathname.startsWith(`${IN}/`)) if (sfSlow) await new Promise((ok) => setTimeout(ok, sfSlow));
    if (u.origin === SF && u.pathname.startsWith(`${IN}/`)) return salesforce(u.pathname.slice(IN.length + 1), JSON.parse(String(init?.body)) as Raw);
    if (u.href === "https://graph.facebook.com/v27.0/me/messages") {
      const b = JSON.parse(String(init?.body)) as { recipient: { id: string }; message: { text: string; metadata: string; quick_replies?: unknown[] }; messaging_type: string; tag?: string };
      expect(b.message.metadata).toBe("wcf-app");
      const r = meta();
      order.push(`meta ${r.status}`);
      if (r.ok) sent.push({ to: b.recipient.id, text: b.message.text, picks: b.message.quick_replies?.length ?? 0, auth: new Headers(init?.headers).get("Authorization"), type: [b.messaging_type, b.tag].filter(Boolean).join(" ") });
      return r;
    }
    if (u.href === "https://graph.facebook.com/v27.0/me/subscribed_apps") return subscribed();
    if (u.origin === "https://graph.facebook.com" && /^\/v27\.0\/9\d+$/.test(u.pathname)) return nameStatus === 200 ? json(u.searchParams.get("fields") === "name,username" ? { username: "sample_helper" } : { first_name: "Pat", last_name: "Example" }) : json({ error: { code: 100 } }, nameStatus);
    return undefined;
  });
});
afterEach(() => vi.restoreAllMocks());

async function sign(body: string, secret = SECRET): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `sha256=${[...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
/** A call from Meta. */
async function fromMeta(body: unknown, opts: { env?: Env; sign?: string | null; raw?: string } = {}): Promise<number> {
  const raw = opts.raw ?? JSON.stringify(body), header = opts.sign === undefined ? await sign(raw) : opts.sign;
  return (await call(opts.env ?? e, `${APP}/hooks/meta`, { method: "POST", body: raw, headers: header ? { "X-Hub-Signature-256": header } : {} })).status;
}
let mids = 0;
const wrote = (text: string, over: Raw = {}, from = PAT, at = T + mids * 60_000) => ({ sender: { id: from }, recipient: { id: PAGE }, timestamp: at, message: { mid: `m_in_${++mids}`, text, ...over } });
const page = (...messaging: unknown[]) => ({ object: "page", entry: [{ id: PAGE, time: T, messaging }] });
const insta = (...messaging: Raw[]) => ({ object: "instagram", entry: [{ id: IG, time: T, messaging: messaging.map((m) => ({ ...m, recipient: { id: IG } })) }] });
const paths = () => asked.map((a) => a.path);
const lastIn = () => asked.filter((a) => a.path === "in").at(-1)!.body;
const lastAfter = () => asked.filter((a) => a.path === "after").at(-1)!.body as Raw & { replies: { kind: string; ok: boolean; key: string | null }[] };

describe("the address", () => {
  const check = (q: string, w = e) => call(w, `${APP}/hooks/meta?${q}`);
  it("answers Meta's one-time check only with the right word", async () => {
    const r = await check(`hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=${WORD}`);
    expect([r.status, await r.text()]).toEqual([200, "1158201444"]);
    for (const q of [`hub.mode=subscribe&hub.challenge=1&hub.verify_token=wrong`, `hub.mode=other&hub.challenge=1&hub.verify_token=${WORD}`, `hub.mode=subscribe&hub.challenge=${encodeURIComponent("<b>")}&hub.verify_token=${WORD}`, "hub.mode=subscribe&hub.challenge=1", ""]) expect((await check(q)).status, q).toBe(403);
  });
  it("isn't there while it is switched off or not set up, or with sample data", async () => {
    for (const over of [{ SOCIAL_INBOX: "0" }, { META_APP_SECRET: undefined }, { META_PAGE_TOKEN: undefined }, { META_PAGE_ID: "not-a-number" }] as Partial<Env>[]) {
      const w = makeEnv({ ...e, ...over });
      expect(socialOn(w)).toBe(false);
      expect((await check(`hub.mode=subscribe&hub.challenge=1&hub.verify_token=${WORD}`, w)).status).toBe(404);
      expect(await fromMeta(page(wrote("Hello")), { env: w })).toBe(404);
    }
    expect(asked).toEqual([]);
  });
  it("takes only what Meta signed with WCF's app secret", async () => {
    const raw = JSON.stringify(page(wrote("Hello")));
    for (const bad of [null, "", "sha256=", `sha256=${"0".repeat(64)}`, await sign(raw, "another secret"), await sign(raw + " "), (await sign(raw)).toUpperCase(), (await sign(raw)).replace("sha256=", "sha1=")]) expect(await fromMeta(null, { raw, sign: bad }), String(bad)).toBe(403);
    expect(await fromMeta(null, { raw: "{not json" })).toBe(400);
    expect(await fromMeta(null, { raw: JSON.stringify({ object: "page", pad: "x".repeat(1_000_001) }) })).toBe(413);
    expect(asked).toEqual([]);
    expect(await fromMeta(null, { raw })).toBe(200);
  });
  it("ignores another account, another product and what isn't a message", async () => {
    const seen = { sender: { id: PAT }, recipient: { id: PAGE }, timestamp: T, read: { watermark: T } }, heart = { sender: { id: PAT }, recipient: { id: PAGE }, timestamp: T, reaction: { mid: "m_1", action: "react", emoji: "x" } };
    for (const b of [{ ...page(wrote("Hi")), object: "user" }, { object: "page", entry: [{ id: "300000000000001", messaging: [wrote("Hi")] }] }, page(seen, heart, null, "x"), { object: "page", entry: [{ id: PAGE, changes: [{ field: "feed" }] }] }, { object: "page" }, []]) expect(await fromMeta(b)).toBe(200);
    expect(asked).toEqual([]);
    // Without Instagram's number, only the Page's messages come in.
    const w = makeEnv({ ...e, META_IG_ID: "" });
    expect(accountOf(w, "instagram")).toBeNull();
    expect(await fromMeta(insta(wrote("Hi")), { env: w })).toBe(200);
    expect(asked).toEqual([]);
  });
});

describe("a message", () => {
  it("is saved in Salesforce first, then answered from the menu, then what was said is saved", async () => {
    expect(await fromMeta(page(wrote("Do you have a class near Ocala?", {}, PAT, T)))).toBe(200);
    expect(order).toEqual(["sf in", "meta 200", "sf after"]);
    expect(lastIn()).toEqual({ platform: "facebook", account: PAGE, sender: PAT, key: expect.stringMatching(/^[0-9a-f]{64}$/), at: T, text: "Do you have a class near Ocala?", files: 0, source: null });
    expect(sent).toEqual([{ to: PAT, text: expect.stringContaining("This is an automated assistant."), picks: 5, auth: `Bearer ${TOKEN}`, type: "RESPONSE" }]);
    expect(lastAfter()).toMatchObject({ step: "menu", needs: "later", name: "Pat Example", restart: true, reachOk: false, words: null, replies: [{ kind: "welcome", ok: true, key: expect.stringMatching(/^[0-9a-f]{64}$/) }] });
  });
  it("two at the same moment from two people are two chats", async () => {
    await Promise.all([fromMeta(page(wrote("Hello"))), fromMeta(page(wrote("Hello", {}, ROBIN)))]);
    expect(sent.map((x) => x.to).sort()).toEqual([PAT, ROBIN]);
  });
  it("sent again by Meta is not saved or answered twice", async () => {
    const m = page(wrote("Hello"));
    for (let i = 0; i < 3; i++) expect(await fromMeta(m)).toBe(200);
    expect(paths()).toEqual(["in", "after"]);
    expect(sent).toHaveLength(1);
  });
  it("goes on from where the chat stands: one chat a person, on each platform by itself", async () => {
    await fromMeta(page(wrote("Hello")));
    await fromMeta(page(wrote("Service dogs", { quick_reply: { payload: "dog" } })));
    expect(lastIn().text).toBe("Service dogs");
    expect(lastAfter()).toMatchObject({ step: "offer", topic: "dog", needs: "no", name: null });
    await fromMeta(page(wrote("Contact me", { quick_reply: { payload: "contact" } })));
    await fromMeta(page(wrote("pat@example.org")));
    expect(lastAfter()).toMatchObject({ step: "confirm", reachBy: "pat@example.org", reachOk: false });
    await fromMeta(page(wrote("Yes")));
    expect(lastAfter()).toMatchObject({ step: "done", topic: "dog", needs: "now", reachOk: true, words: expect.stringMatching(/^\d{4}-/) });
    await fromMeta(insta(wrote("Hi")));
    expect(lastIn()).toMatchObject({ platform: "instagram", account: IG });
    expect(lastAfter()).toMatchObject({ step: "menu", name: "@sample_helper" });
  });
  it("from an ad says which one", () => {
    const m = (referral: Raw) => eventOf("facebook", PAGE, { ...wrote("Hi"), referral })!.source;
    expect(m({ source: "ADS", ref: "x", ads_context_data: { ad_title: "January class" } })).toBe("Ad: January class");
    expect(m({ source: "ADS" })).toBe("An ad");
    expect(m({ source: "SHORTLINK", ref: "website-footer" })).toBe("website-footer");
    expect(eventOf("facebook", PAGE, wrote("Hi"))!.source).toBeNull();
  });
  it("with a file: only how many is kept, never the file or where it is", async () => {
    await fromMeta(page(wrote("", { attachments: [{ type: "image", payload: { url: "https://cdn.example.org/secret.jpg" } }, { type: "file", payload: { url: "https://cdn.example.org/dd214.pdf" } }] })));
    expect(lastIn()).toMatchObject({ text: null, files: 2 });
    expect(JSON.stringify(asked)).not.toContain("cdn.example.org");
    expect(sent[0].text).toContain("Please don't send photos, files or medical records here.");
    expect(lastAfter()).toMatchObject({ needs: "later" });
  });
  it("that is a sticker, a mention or a shared post isn't a question; one Meta can't pass on is", () => {
    const of = (over: Raw) => eventOf("instagram", IG, { ...wrote("", over), recipient: { id: IG } })!;
    expect(of({ attachments: [{ type: "image", payload: { sticker_id: 369239263222822, url: "x" } }] })).toMatchObject({ said: { kind: "note", files: 0 }, shown: "(Sent a sticker)" });
    expect(of({ attachments: [{ type: "story_mention", payload: { url: "x" } }] })).toMatchObject({ said: { kind: "note" }, shown: "(Mentioned WCF in their story)" });
    expect(of({ text: "Look", attachments: [{ type: "share", payload: { url: "x" } }] })).toMatchObject({ said: { kind: "words", files: 0 }, shown: "Look\n(Shared a post)" });
    expect(of({ text: "https://example.org", attachments: [{ type: "fallback", payload: null }] }).said.files).toBe(0);
    expect(of({ is_unsupported: true })).toMatchObject({ said: { kind: "words" }, shown: expect.stringContaining("Meta's own inbox") });
  });
  it("taken back by the person: its words go", async () => {
    const m = wrote("Never mind this");
    await fromMeta(insta(m));
    await fromMeta(insta({ ...m, message: { mid: m.message.mid, is_deleted: true } }));
    expect(asked.at(-1)).toEqual({ path: "gone", body: { platform: "instagram", key: await markOf(e, "instagram", m.message.mid) } });
  });
  it("where another tool holds the chat in Meta is saved and left to people", async () => {
    await fromMeta({ object: "page", entry: [{ id: PAGE, standby: [wrote("Hello")] }] });
    expect(paths()).toEqual(["in", "after"]);
    expect(sent).toEqual([]);
    expect(lastAfter()).toMatchObject({ needs: "now", replies: [] });
  });
  it("leaves nothing a person wrote, and no number of theirs, in D1 or the activity log", async () => {
    await fromMeta(page(wrote("A very particular sentence")));
    await fromMeta(page(wrote("I see a purple kite")));
    const rows = JSON.stringify([(await env.DB.prepare("SELECT * FROM app_state").all()).results, (await env.DB.prepare("SELECT * FROM audit_log").all()).results]);
    for (const no of ["particular", "kite", PAT, "Pat", "m_in_", "m_out_"]) expect(rows).not.toContain(no);
  });
});

describe("words on the watch list", () => {
  it("bring the crisis lines before Meta is even answered, and a person has to look", async () => {
    await fromMeta(page(wrote("Hello")));
    order = [];
    expect(await fromMeta(page(wrote("I see a purple kite")))).toBe(200);
    expect(order).toEqual(["sf in", "meta 200", "sf after"]);
    expect(sent.at(-1)).toMatchObject({ text: CRISIS.text, picks: 0 });
    expect(lastAfter()).toMatchObject({ step: "person", needs: "now", replies: [{ kind: "crisis", ok: true }] });
  });
  it("bring them once an hour at most, whoever else is writing", async () => {
    await fromMeta(page(wrote("purple kite")));
    await fromMeta(page(wrote("purple kite again")));
    expect(sent).toHaveLength(1);
    await fromMeta(page(wrote("purple kite", {}, ROBIN)));
    expect(sent.map((s) => s.to)).toEqual([PAT, ROBIN]);
    for (const r of (await env.DB.prepare("SELECT key FROM app_state WHERE key LIKE '%social-help:%'").all<{ key: string }>()).results) await setState(e, r.key, "older", now() - 3601);
    await fromMeta(page(wrote("purple kite, still")));
    expect(sent).toHaveLength(3);
  });
  it("bring them to someone who wrote STOP too", async () => {
    await fromMeta(page(wrote("Hello")));
    await fromMeta(page(wrote("Stop")));
    await fromMeta(page(wrote("purple kite")));
    expect(sent.at(-1)!.text).toBe(CRISIS.text);
  });
  it("say so when Meta wouldn't take them, so a responder knows they never went", async () => {
    meta = () => json({ error: { code: 190 } }, 400);
    await fromMeta(page(wrote("purple kite")));
    expect(lastAfter()).toMatchObject({ needs: "now", replies: [{ kind: "crisis", ok: false, key: null }] });
  });
  it("if saving them fails halfway, it is tried again and the lines don't go twice", async () => {
    afterDown = 2;
    expect(await fromMeta(page(wrote("purple kite")))).toBe(200);
    expect(await heldNow(e)).toMatchObject({ n: 1 });
    await aMinuteLater();
    expect(sent).toHaveLength(1);
    expect([...kept.values()][0].settled).toBe(true);
    expect(await heldNow(e)).toBeNull();
  });
});

/** The minute timer, for what has waited long enough. */
async function aMinuteLater(): Promise<void> {
  await env.DB.prepare("UPDATE app_state SET updated_at = updated_at - 60 WHERE key LIKE 'social-held:%'").run();
  await socialHeld(e);
}

describe("when Salesforce can't be reached", () => {
  it("messages are held, encrypted, and Meta still gets its answer: after an hour of failed calls it would stop sending them", async () => {
    sfDown = 503;
    expect(await fromMeta(page(wrote("A very particular sentence", {}, PAT, T), wrote("Anyone there?", {}, PAT, T + 1000)))).toBe(200);
    expect(sent).toEqual([]);
    expect(await heldNow(e)).toEqual({ n: 2, since: T / 1000 });
    const rows = JSON.stringify((await env.DB.prepare("SELECT key, value FROM app_state").all()).results);
    for (const no of ["particular", "Anyone", PAT]) expect(rows).not.toContain(no);
  });
  it("they go in once it is back, in order, answered as if they had just come, and are gone from here", async () => {
    sfDown = 503;
    await fromMeta(page(wrote("Second", {}, PAT, T + 1000), wrote("First", {}, PAT, T)));
    await aMinuteLater();
    expect(await heldNow(e)).toMatchObject({ n: 2 });
    asked = [];
    sfDown = null;
    await socialHeld(e);   // too soon after the last try
    expect(asked).toEqual([]);
    await aMinuteLater();
    expect(asked.filter((a) => a.path === "in").map((a) => a.body.text)).toEqual(["First", "Second"]);
    expect(sent).toHaveLength(1);
    expect([...kept.values()].every((k) => k.settled)).toBe(true);
    expect(await heldNow(e)).toBeNull();
    await aMinuteLater();
    expect(sent).toHaveLength(1);
  });
  it("what someone took back while it was held never gets to Salesforce", async () => {
    sfDown = 503;
    const first = wrote("Sorry, wrong chat", {}, PAT, T);
    await fromMeta(page(first, wrote("Hello", {}, PAT, T + 1000)));
    sfDown = null;
    await fromMeta(page({ ...first, timestamp: T + 2000, message: { mid: first.message.mid, is_deleted: true } }));
    asked = [];
    await aMinuteLater();
    expect(asked.filter((a) => a.path === "in").map((a) => a.body.text)).toEqual(["Hello"]);
    expect(await heldNow(e)).toBeNull();
  });
  it("one that always fails doesn't keep the others back", async () => {
    sfDown = 503;
    await fromMeta(page(wrote("Breaks it", {}, PAT, T), wrote("Fine", {}, ROBIN, T + 1000)));
    sfDown = null;
    breaks = /Breaks/;
    await aMinuteLater();
    expect([...kept.values()].map((k) => k.settled)).toEqual([true]);
    expect(await heldNow(e)).toEqual({ n: 1, since: T / 1000 });
  });
  it("plain words about ending one's life still bring the crisis lines at once, and only once", async () => {
    sfDown = 500;
    await fromMeta(page(wrote("I want to die")));
    expect(sent.map((s) => s.text)).toEqual([CRISIS.text]);
    await aMinuteLater();
    watchWord = /want to die/;
    sfDown = null;
    await aMinuteLater();
    expect(sent).toHaveLength(1);
    expect(lastAfter()).toMatchObject({ step: "person", needs: "now" });
  });
  it("a slow answer doesn't keep Meta waiting, and nothing is said twice", async () => {
    sfSlow = 3700;
    const started = Date.now(), status = fromMeta(page(wrote("Hello")));
    expect(await status).toBe(200);   // call() also waits for what goes on by itself
    expect(Date.now() - started).toBeGreaterThan(3500);
    sfSlow = 0;
    expect(await heldNow(e)).toMatchObject({ n: 1 });
    await aMinuteLater();
    expect(sent).toHaveLength(1);
    expect(kept.size).toBe(1);
    expect(await heldNow(e)).toBeNull();
  }, 20_000);
  it("one it will never take is left out, so the next ones still come in", async () => {
    sfDown = 400;
    expect(await fromMeta(page(wrote("odd"), wrote("also odd")))).toBe(200);
    expect(paths()).toEqual(["in", "in"]);
    expect([await heldNow(e), (await getState(e, SKIPPED)) !== null]).toEqual([null, true]);
  });
  it("only when holding one fails too is Meta asked to send it again", async () => {
    sfDown = 503;
    const broken = makeEnv({ ...e, TOKEN_ENC_KEY: btoa("too short") });
    expect(await fromMeta(page(wrote("Hello")), { env: broken })).toBe(503);
  });
  it("what the menu did is saved on a second try", async () => {
    afterDown = 1;
    expect(await fromMeta(page(wrote("Hello")))).toBe(200);
    expect(paths()).toEqual(["in", "after", "after"]);
    expect([...kept.values()][0].settled).toBe(true);
    expect(sent).toHaveLength(1);
  });
  it("nothing is held longer than a week", async () => {
    sfDown = 503;
    await fromMeta(page(wrote("Old", {}, PAT, Date.now() - 8 * 86_400_000), wrote("New", {}, PAT, Date.now())));
    await socialDaily(makeEnv({ ...e, SOCIAL_INBOX: "0" }));
    expect(await heldNow(e)).toMatchObject({ n: 1 });
    expect(await getState(e, SKIPPED)).not.toBeNull();
    expect((await env.DB.prepare("SELECT key FROM app_state WHERE key LIKE 'social-held:%'").all()).results).toHaveLength(1);
  });
});

describe("on Systems", () => {
  const feed = async () => { await runWatch(e); return (await readWatch(e)).feeds.find((f) => f.key === "app_social")!; };
  it("shows what couldn't be saved once it has lasted, and one that was left out for a day", async () => {
    expect(await feed()).toMatchObject({ state: "ok" });
    sfDown = 503;
    await fromMeta(page(wrote("Hello", {}, PAT, Date.now())));
    expect(await feed()).toMatchObject({ state: "ok" });   // a moment's trouble is not news
    await fromMeta(page(wrote("Hello", {}, PAT, Date.now() - 3 * 3_600_000)));
    expect(await feed()).toMatchObject({ state: "problem", detail: expect.stringContaining("Salesforce hasn't taken 2 messages since") });
    sfDown = null;
    await aMinuteLater();
    expect(await feed()).toMatchObject({ state: "ok" });
    await setState(e, SKIPPED, "1", now() - 3600);
    expect(await feed()).toMatchObject({ state: "problem", detail: expect.stringContaining("Look for it in Meta Business Suite") });
    await setState(e, SKIPPED, "1", now() - 2 * 86_400);
    expect(await feed()).toMatchObject({ state: "ok" });
  });
  it("asks Meta whether it still sends messages here, and says when it stopped or the key ended", async () => {
    for (const data of [[], [{ id: "1", subscribed_fields: ["feed"] }]]) { subscribed = () => json({ data }); expect(await feed()).toMatchObject({ state: "problem", detail: expect.stringContaining("Meta has stopped sending") }); }
    subscribed = () => new Response("oops", { status: 500 });
    expect(await feed()).toMatchObject({ state: "ok" });   // couldn't tell
    subscribed = () => json({ error: { code: 190 } }, 401);
    expect(await feed()).toMatchObject({ state: "problem", detail: expect.stringContaining("Meta has refused the app's answers") });
  });
});

describe("what WCF said", () => {
  const echo = (text: string, over: Raw = {}) => ({ sender: { id: PAGE }, recipient: { id: PAT }, timestamp: T + 5000, message: { mid: `m_echo_${++mids}`, is_echo: true, text, ...over } });
  it("from Meta's own inbox is kept as the answer", async () => {
    await fromMeta(page(wrote("Hello")));
    asked = [];
    await fromMeta(page(echo("Hi Pat, this is WCF.")));
    expect(asked).toEqual([{ path: "echo", body: { platform: "facebook", account: PAGE, sender: PAT, key: expect.stringMatching(/^[0-9a-f]{64}$/), at: T + 5000, text: "Hi Pat, this is WCF.", files: 0 } }]);
  });
  it("from the app itself is not taken for a colleague's, with Meta's mark on it or without", async () => {
    await fromMeta(page(wrote("Hello")));
    asked = [];
    await fromMeta(page(echo(sent[0].text, { metadata: "wcf-app" })));
    await fromMeta(page(echo(sent[0].text)));   // Instagram leaves the mark off
    expect(asked).toEqual([]);
  });
});

describe("when Meta won't send", () => {
  const cases: [string, () => Response, string][] = [
    ["over", () => json({ error: { code: 10, error_subcode: 2018278 } }, 400), "over"], ["over (Instagram)", () => json({ error: { code: 10, error_subcode: 2534022 } }, 400), "over"],
    ["away", () => json({ error: { code: 551 } }, 400), "away"], ["away (left)", () => json({ error: { code: 100, error_subcode: 2018001 } }, 400), "away"],
    ["key ended", () => json({ error: { code: 190 } }, 401), "refused"], ["no permission", () => json({ error: { code: 200 } }, 403), "refused"],
    ["busy", () => json({ error: { code: 613 } }, 400), "down"], ["broken", () => new Response("oops", { status: 502 }), "down"], ["no answer", () => { throw new Error("timed out"); }, "unsure"],
  ];
  it("says why", async () => {
    for (const [name, answers, why] of cases) { meta = answers; expect(await sendTo(e, "facebook", PAT, { text: "Hello" }), name).toEqual({ ok: false, why }); }
  });
  it("a person gets the question, and the first refusal of the key is remembered until one goes through", async () => {
    meta = () => json({ error: { code: 190 } }, 401);
    await fromMeta(page(wrote("Hello")));
    expect(lastAfter()).toMatchObject({ needs: "now", replies: [{ kind: "welcome", ok: false }] });
    const first = await getState(e, META_REFUSED);
    expect(first).not.toBeNull();
    await setState(e, META_REFUSED, "1", first!.at - 100);
    await sendTo(e, "facebook", PAT, { text: "Hello" });
    expect((await getState(e, META_REFUSED))!.at).toBe(first!.at - 100);
    meta = () => json({ message_id: "m_ok" });
    expect(await sendTo(e, "facebook", PAT, { text: "Hello" }, true)).toMatchObject({ ok: true });
    expect(sent.at(-1)!.type).toBe("MESSAGE_TAG HUMAN_AGENT");
    expect(await getState(e, META_REFUSED)).toBeNull();
  });
  it("a name Meta won't give is no trouble", async () => {
    nameStatus = 400;
    await fromMeta(page(wrote("Hello")));
    expect(lastAfter()).toMatchObject({ name: null, needs: "no" });
  });
});

describe("every day", () => {
  it("has Salesforce take away words older than a year, only while it is on", async () => {
    const run = (w: Env) => (worker as unknown as { scheduled: (c: { cron: string; scheduledTime: number }, w: Env) => Promise<void> }).scheduled({ cron: "0 9 * * *", scheduledTime: Date.now() }, w);
    await run(makeEnv({ ...e, SOCIAL_INBOX: "0" }));
    expect(paths()).not.toContain("tidy");
    await run(e);
    expect(paths().filter((p) => p === "tidy")).toHaveLength(1);
  });
});
