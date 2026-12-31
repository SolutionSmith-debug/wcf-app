// Messages to WCF's Facebook Page and Instagram account, as Meta sends them (/hooks/meta).
//
//   GET  /hooks/meta   Meta's one-time check of this address (secret META_VERIFY_TOKEN)
//   POST /hooks/meta   messages, signed with the Meta app's secret
//
// In this order, for each message: saved in Salesforce (WCF_SocialService), then answered from the menu (social-menu.ts), then what the
// menu did is saved. Words on the community's watch list (Salesforce has it) put a message in front of the safety responders at once,
// and the crisis lines go back before anything else. If Salesforce can't be asked, a few plain phrases here still bring them.
//
// Meta wants its answer within 5 seconds, and after an hour of failed calls it stops sending WCF's messages altogether. So a message
// Salesforce can't take right away is held here, encrypted, and tried again every minute (socialHeld). It is gone from here the moment
// Salesforce has it, and after a week at the latest.
//
// Only counts of files are kept: files sent here are never opened or saved. A staff member's answer from Meta's own inbox comes back as
// an echo and counts as the answer. Nothing a person wrote, and no id of theirs, goes in D1, the activity log or the server's log.

import { Hono } from "hono";
import { isSocialStep, isSocialTopic, SOCIAL_MAX, type SocialPlatform } from "../src/lib/social";
import { dropState, setState } from "./app-state";
import { open, sameHex, seal, sha256Hex } from "./crypto";
import { useMock } from "./data";
import { readSmall } from "./guard";
import { serviceFetch } from "./member-data";
import { now } from "./session";
import { CONTACT_WORDS, CRISIS, answer, type Plan, type Reply, type Said, type Where } from "./social-menu";
import { HELD, OURS, SKIPPED, accountOf, markOf, nameOf, sendTo, setHelped, setTaken, signedByMeta, socialOn, wasHelped, wasTaken, weSaid } from "./social-meta";
import type { Env, Vars } from "./types";

export const socialHook = new Hono<{ Bindings: Env; Variables: Vars }>();

export const SOCIAL_BASE = "/services/apexrest/wcfsocial/v1";
const MAX_BODY = 1_000_000;
/** What isn't saved by then is held. */
const TIME_MS = 3500;
/** Asked only when Salesforce can't be: too few to be a watch list, and only to bring the crisis lines. */
const PLAIN = /\b(suicid|kill(ing)? myself|end(ing)? my life|take my (own )?life|don'?t want to (live|be alive)|want to die)/i;

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const list = (x: unknown): Raw[] => (Array.isArray(x) ? x.map(obj) : []);
const str = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().slice(0, max) : "");
const idIn = (x: unknown): string | null => (typeof x === "string" && /^\d{3,40}$/.test(x) ? x : null);
const why = (e: unknown) => (e instanceof Error ? e.message.slice(0, 80) : "unknown");

socialHook.get("/", async (c) => {
  if (useMock(c.env, c.req.url) || !socialOn(c.env) || !c.env.META_VERIFY_TOKEN) return c.text("Not here.", 404);
  const said = c.req.query("hub.challenge") ?? "", token = c.req.query("hub.verify_token") ?? "";
  if (c.req.query("hub.mode") !== "subscribe" || !/^[\w-]{1,200}$/.test(said) || !sameHex(await sha256Hex(token), await sha256Hex(c.env.META_VERIFY_TOKEN))) return c.text("No.", 403);
  return c.text(said);
});

socialHook.post("/", async (c) => {
  const env = c.env;
  if (useMock(env, c.req.url) || !socialOn(env)) return c.text("Not here.", 404);
  const raw = await readSmall(c.req.raw, MAX_BODY);
  if (raw === null) return c.text("Too long.", 413);
  if (!(await signedByMeta(env, c.req.header("X-Hub-Signature-256"), raw))) return c.text("No.", 403);
  let body: Raw;
  try { body = obj(JSON.parse(raw)); } catch { return c.text("No.", 400); }

  const until = Date.now() + TIME_MS, after: (() => Promise<void>)[] = [];
  let done = true;
  try {
    for (const e of eventsIn(env, body)) {
      const left = until - Date.now();
      if (left <= 0) { await hold(env, e); continue; }
      const job = take(env, e), got = await Promise.race([job.then((menu) => ({ menu }), (x: unknown) => ({ failed: x })), new Promise<null>((ok) => setTimeout(() => ok(null), left))]);
      if (got && "menu" in got) { if (got.menu) after.push(got.menu); continue; }
      if (got?.failed instanceof NotTaken) { await skipped(env, e, got.failed); continue; }
      if (got) console.error("social_in_failed", e.platform, why(got.failed));
      // Slow: it goes on by itself, and what is held is only for when it doesn't get there.
      else after.push(async () => { await (await job)?.(); });
      await hold(env, e);
    }
  } catch (x) {
    console.error("social_hold_failed", why(x));
    done = false;
  }
  if (after.length) c.executionCtx.waitUntil((async () => { for (const run of after) await run().catch((x: unknown) => console.error("social_menu_failed", why(x))); })());
  return done ? c.text("OK") : c.text("Send it again.", 503);
});

// ── held until Salesforce has it ─────────────────────────────────────────────

/** Longer than a slow one goes on by itself, so two tries at one message never run side by side. */
const HELD_AGAIN_S = 55, HELD_DAYS = 7, HELD_EACH = 20;
const heldKey = (at: number) => HELD + String(at).padStart(13, "0");
/** The words, encrypted. In the order they were written. */
async function hold(env: Env, e: Event): Promise<void> {
  await setState(env, `${heldKey(e.at)}:${e.what}:${await markOf(env, e.platform, e.mid)}`, await seal(env.TOKEN_ENC_KEY, JSON.stringify(e)));
}
/** Salesforce says there is something wrong with the message itself. It would say so every time, so the hourly check tells staff to look in Meta. */
async function skipped(env: Env, e: Event | null, x: unknown): Promise<void> {
  console.error("social_in_skipped", e?.platform ?? "", why(x));
  await setState(env, SKIPPED, "1");
}

/** Every minute: what is held, oldest first. Two failures in a row mean Salesforce is down; one alone never keeps the others back. */
export async function socialHeld(env: Env): Promise<void> {
  if (!socialOn(env)) return;
  for (let i = 0, failed = 0; i < HELD_EACH && failed < 2; i++) {
    const t = now();
    // Takes its turn in the same step, so two runs never have the same one.
    const r = await env.DB.prepare("UPDATE app_state SET updated_at = ?1 WHERE key = (SELECT key FROM app_state WHERE key >= ?2 AND key < ?3 AND updated_at <= ?4 ORDER BY key LIMIT 1) RETURNING key, value")
      .bind(t, HELD, `${HELD}~`, t - HELD_AGAIN_S).first<{ key: string; value: string }>();
    if (!r) return;
    let e: Event | null = null;
    try {
      e = JSON.parse(await open(env.TOKEN_ENC_KEY, r.value)) as Event;
      await (await take(env, e))?.();
    } catch (x) {
      if (e && !(x instanceof NotTaken)) { console.error("social_held_failed", why(x)); failed++; continue; }
      await skipped(env, e, x);
    }
    failed = 0;
    await dropState(env, r.key);
  }
}

// ── reading what Meta sent ───────────────────────────────────────────────────

interface Event {
  platform: SocialPlatform; account: string; sender: string; mid: string; at: number;
  what: "in" | "echo" | "gone";
  said: Said; source: string | null;
  /** What staff read: a button's own words, not its code. */
  shown: string | null;
  /** Another tool holds this chat in Meta: saved, and left to people. */
  aside: boolean; ours: boolean;
}

function* eventsIn(env: Env, body: Raw): Generator<Event> {
  const platform: SocialPlatform | null = body.object === "page" ? "facebook" : body.object === "instagram" ? "instagram" : null, account = platform && accountOf(env, platform);
  if (!platform || !account) return;
  for (const entry of list(body.entry)) {
    if (entry.id !== account) continue;
    for (const [items, aside] of [[list(entry.messaging), false], [list(entry.standby), true]] as const) {
      for (const m of items) { const e = eventOf(platform, account, m, aside); if (e) yield e; }
    }
  }
}

/** What isn't a message (someone read one, or put a heart on it) is null. */
export function eventOf(platform: SocialPlatform, account: string, m: Raw, aside = false): Event | null {
  const msg = obj(m.message), post = obj(m.postback), from = idIn(obj(m.sender).id), to = idIn(obj(m.recipient).id), echo = msg.is_echo === true;
  const sender = echo ? to : from, mid = str(msg.mid ?? post.mid, 400), at = typeof m.timestamp === "number" && m.timestamp > 0 ? Math.floor(m.timestamp) : Date.now();
  if (!sender || sender === account || !mid || (echo && from !== account)) return null;
  const base = { platform, account, sender, mid, at, aside, ours: msg.metadata === OURS };
  if (msg.is_deleted === true) return { ...base, what: "gone", said: { kind: "note", text: "", files: 0 }, shown: null, source: null };
  const ref = obj(m.referral ?? msg.referral ?? post.referral), ad = str(obj(ref.ads_context_data).ad_title, SOCIAL_MAX.source) || str(ref.ref, SOCIAL_MAX.source);
  const source = ad ? `${ref.source === "ADS" ? "Ad: " : ""}${ad}`.slice(0, SOCIAL_MAX.source) : ref.source === "ADS" ? "An ad" : null;
  const what = said(m, msg, post);
  return { ...base, what: echo ? "echo" : "in", said: what, shown: (what.kind === "pick" ? str(msg.text, SOCIAL_MAX.body) || str(post.title, 200) : "") || what.text || null, source };
}

const NOT_FILES: Record<string, string> = { story_mention: "(Mentioned WCF in their story)", share: "(Shared a post)", ig_reel: "(Shared a reel)", reel: "(Shared a reel)", ig_post: "(Shared a post)" };
function said(m: Raw, msg: Raw, post: Raw): Said {
  if (m.postback) return { kind: "pick", text: str(post.payload, 100) || str(post.title, 100), files: 0 };
  const quick = str(obj(msg.quick_reply).payload, 100);
  if (quick) return { kind: "pick", text: quick, files: 0 };
  const text = str(msg.text, SOCIAL_MAX.body), parts = list(msg.attachments);
  // A sticker or a thumbs-up comes as a picture.
  const sticker = parts.length > 0 && parts.every((a) => obj(a.payload).sticker_id !== undefined);
  const notes = [...new Set(parts.map((a) => NOT_FILES[String(a.type)]).filter(Boolean))], files = sticker ? 0 : parts.filter((a) => !NOT_FILES[String(a.type)] && a.type !== "fallback").length;
  if (text || files) return { kind: "words", text: [text, ...notes].filter(Boolean).join("\n"), files: Math.min(files, 100) };
  if (sticker) return { kind: "note", text: "(Sent a sticker)", files: 0 };
  if (notes.length) return { kind: "note", text: notes.join("\n"), files: 0 };
  // Meta says only that there was one. A person has to look.
  return { kind: "words", text: "(Meta couldn't pass this message on. Look in Meta's own inbox.)", files: 0 };
}

// ── one message ──────────────────────────────────────────────────────────────

class NotTaken extends Error {}
async function ask(env: Env, path: string, body: Raw): Promise<Raw> {
  const res = await serviceFetch(env, path, { base: SOCIAL_BASE, body });
  if (res.status === 400) throw new NotTaken("salesforce 400");
  if (!res.ok) throw new Error(`salesforce ${res.status}`);
  return obj(await res.json());
}

/** Saves one. Answers with what the menu still has to do, once Meta has been told that it is saved. */
async function take(env: Env, e: Event): Promise<(() => Promise<void>) | null> {
  const mark = await markOf(env, e.platform, e.mid);
  if (e.what === "gone") {
    // Words still held here would go into Salesforce after they were taken back.
    await env.DB.prepare("DELETE FROM app_state WHERE key >= ? AND key < ? AND instr(key, ?) > 0").bind(HELD, `${HELD}~`, `:in:${mark}`).run();
    await ask(env, "/gone", { platform: e.platform, key: mark });
    return null;
  }
  if (await wasTaken(env, mark)) return null;
  const row = { platform: e.platform, account: e.account, sender: e.sender, key: mark, at: e.at, text: e.shown, files: e.said.files };
  if (e.what === "echo") {
    if (!e.ours && !(e.said.text && (await weSaid(env, e.platform, e.sender, e.said.text)))) await ask(env, "/echo", row);
    await setTaken(env, mark);
    return null;
  }
  let was: Raw;
  try {
    was = await ask(env, "/in", { ...row, source: e.source });
    if (typeof was.message !== "string" || typeof was.watch !== "boolean") throw new Error("the answer did not match");
  } catch (x) {
    if (PLAIN.test(e.said.text)) await help(env, e, mark);
    throw x;
  }
  if (was.settled === true) { await setTaken(env, mark); return null; }
  if (was.watch) {
    // Before Meta gets its answer: if this stops halfway, Meta sends the message again.
    const sent = await help(env, e, mark);
    await settle(env, was.message, { step: "person", topic: null, needs: "now", restart: false, stop: null, reachBy: null, reachOk: false, reachNo: false, replies: [] }, sent ? [sent] : [], null);
    await setTaken(env, mark);
    return null;
  }
  await setTaken(env, mark);
  const message = was.message;
  return () => menu(env, e, was, message);
}

type Sent = { key: string | null; kind: string; text: string; ok: boolean };
async function say(env: Env, e: Event, r: Reply): Promise<Sent> {
  const went = await sendTo(env, e.platform, e.sender, r);
  return { key: went.ok ? went.key : null, kind: r.kind, text: r.text, ok: went.ok };
}
/** The crisis lines. Null when they went out already. */
async function help(env: Env, e: Event, mark: string): Promise<Sent | null> {
  if (await wasHelped(env, e.platform, e.sender, mark)) return null;
  const sent = await say(env, e, CRISIS);
  if (sent.ok) await setHelped(env, e.platform, e.sender, mark);
  return sent;
}

async function menu(env: Env, e: Event, was: Raw, message: string): Promise<void> {
  const before = typeof was.before === "string" ? Date.parse(was.before) : NaN;
  const where: Where = {
    step: isSocialStep(was.step) ? was.step : null, topic: isSocialTopic(was.topic) ? was.topic : null, wasClosed: was.wasClosed === true, wasWaiting: was.wasWaiting === true, pending: was.pending === true,
    stopped: was.stopped === true, reachBy: str(was.reachBy, SOCIAL_MAX.reach) || null, ago: Number.isNaN(before) ? null : Math.max(0, (e.at - before) / 1000),
  };
  // Where another tool answers in Meta, only people do here.
  const plan: Plan = answer({ ...where, stopped: where.stopped || e.aside }, e.aside ? { ...e.said, kind: "words", text: "-" } : e.said);
  const sent: Sent[] = [];
  for (const r of plan.replies) {
    const one = await say(env, e, r);
    sent.push(one);
    if (!one.ok) break;
  }
  // They heard nothing back, so a person has to answer.
  if (sent.some((s) => !s.ok)) plan.needs = "now";
  await settle(env, message, plan, sent, was.named === false ? await nameOf(env, e.platform, e.sender) : null);
}

async function settle(env: Env, message: string, p: Plan, sent: Sent[], name: string | null): Promise<void> {
  const body = { message, step: p.step, topic: p.topic, needs: p.needs, restart: p.restart, stop: p.stop, reachBy: p.reachBy, reachOk: p.reachOk, reachNo: p.reachNo, words: p.reachOk ? CONTACT_WORDS : null, name, replies: sent };
  // Asked twice when the first try fails. Left unsettled, the message waits for a person after an hour.
  try { await ask(env, "/after", body); } catch (e) { console.error("social_after_failed", why(e)); await ask(env, "/after", body); }
}

/** Daily: words older than a year go (WCF_SocialService "tidy"), and what Salesforce didn't take in a week. */
export async function socialDaily(env: Env): Promise<void> {
  const old = await env.DB.prepare("DELETE FROM app_state WHERE key >= ? AND key < ? RETURNING key").bind(HELD, heldKey(Date.now() - HELD_DAYS * 86_400_000)).all();
  if (old.results.length) await skipped(env, null, "too old");
  if (env.SOCIAL_INBOX !== "1") return;
  for (let i = 0; i < 10; i++) if ((await ask(env, "/tidy", {})).more !== true) return;
}
