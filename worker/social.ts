// Social messages in the Team Room (/api/social; A.J.'s plan "Social Messaging and Salesforce Workflow", approved). Runs as the
// signed-in staff member through WCF_AppSocial, which alone decides who sees which: a track its own topics, leadership all of them, and
// one that may need help now only the safety responders. Messages come in through social-hook.ts.
//
//   GET  /list/:show            waiting | open | closed: never what was written
//   GET  /chat/:id              one chat, whole (each look is logged)
//   GET  /numbers               eight weeks of counts (leadership)
//   POST /add                   a LinkedIn message, by hand          {name, topic, text, on}
//   POST /:id/answer            sent as WCF's Page or Instagram      {text}
//   POST /:id/log               what was said on LinkedIn, or by email or phone   {way, text, on}
//   POST /:id/topic             whose work it is                     {was, topic}
//   POST /:id/link              which record this is, or none        {person}
//   POST /:id/close             {outcome}     /:id/again  /:id/clear {}
//
// An answer is kept in Salesforce first, sent once (claim in reach.ts), then noted: pressing Send again after an error finishes what
// wasn't done and never sends twice. The activity log gets the chat and the step: never the words, a name or the topic. Never an agent tool.

import { Hono } from "hono";
import {
  SOCIAL_MAX as MAX, answerBy, answerTooLong, isSocialOutcome, isSocialPlatform, isSocialShow, isSocialStep, isSocialTopic,
  type SocialChat, type SocialList, type SocialMessage, type SocialNumbers, type SocialPlatform, type SocialRow, type SocialTopic, type SocialWeek,
} from "../src/lib/social";
import { getState } from "./app-state";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list } from "./member-events";
import { mockMyTrack } from "./my-track";
import { claim, settle } from "./reach";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import { META_REFUSED, sendTo, socialOn } from "./social-meta";
import { sampleSocial } from "./social-sample";
import type { Env, Vars } from "./types";

export const social = new Hono<{ Bindings: Env; Variables: Vars }>();
social.use("*", requireSession);

const PATH = "/social";
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["by_hand", "closed", "urgent_first", "changed"];
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const time = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T/.test(x) && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const day = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? Math.min(x, 1_000_000) : 0);
const mock = (c: C) => useMock(c.env, c.req.url);
const has = (b: Raw | null, ...keys: string[]): b is Raw => b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));
const etToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

// ── shaping ──────────────────────────────────────────────────────────────────

function shapeRow(x: unknown): SocialRow | null {
  const o = obj(x), id = rid(o.id), due = day(o.due), personId = rid(o.personId), urgent = o.urgent === true;
  if (!id || !isSocialPlatform(o.platform)) return null;
  return {
    id, platform: o.platform, name: line(o.name, MAX.name) || null, topic: isSocialTopic(o.topic) ? o.topic : null, urgent, since: time(o.since), due, late: due !== null && due < etToday(),
    lastIn: time(o.lastIn), closedOn: time(o.closedOn), outcome: isSocialOutcome(o.outcome) ? o.outcome : null, person: personId && (line(o.person, 121) || "Someone in Salesforce"), personId,
  };
}
const WAYS = ["in", "auto", "staff", "meta"] as const, STATES = ["sent", "sending", "failed", "gone"] as const;
function shapeMessage(x: unknown): SocialMessage | null {
  const o = obj(x), id = rid(o.id), at = time(o.at), way = WAYS.find((w) => w === o.way), state = STATES.find((s) => s === o.state);
  return id && at && way && state ? { id, way, text: details(o.text, MAX.body) || null, files: count(o.files), at, state, by: line(o.by, 121) || null } : null;
}
function shapeChat(env: Env, x: unknown): SocialChat {
  const o = obj(x), row = shapeRow(x);
  if (!row || !Array.isArray(o.messages)) throw new SalesforceError("upstream", "could not read the chat");
  return {
    ...row, messages: list(o.messages).flatMap((m) => shapeMessage(m) ?? []), older: o.older === true, step: isSocialStep(o.step) ? o.step : null, stopped: o.stopped === true,
    source: line(o.source, MAX.source) || null, reachBy: line(o.reachBy, MAX.reach) || null, reachOkOn: time(o.reachOkOn), closedBy: line(o.closedBy, 121) || null,
    clearedOn: time(o.clearedOn), clearedBy: line(o.clearedBy, 121) || null, safety: o.safety === true,
    same: list(o.same).flatMap((p) => { const id = rid(p.id), name = line(p.name, 121); return id && name ? [{ id, name }] : []; }).slice(0, 6),
    answer: answerBy(row.platform, row.lastIn, Date.now(), env.META_HUMAN_AGENT === "1"),
  };
}
const WEEK = ["facebook", "instagram", "linkedin", "auto", "fast", "needed", "onTime", "late", "waiting", "overdue", "failed"] as const;
function shapeNumbers(x: unknown): SocialNumbers {
  const o = obj(x), today = day(o.today);
  if (!Array.isArray(o.weeks) || !today) throw new SalesforceError("upstream", "could not read the numbers");
  return {
    today, topics: Object.fromEntries(Object.entries(obj(o.topics)).filter(([k]) => k === "none" || isSocialTopic(k)).map(([k, n]) => [k, count(n)])),
    weeks: list(o.weeks).flatMap((w) => { const week = day(w.week); return week ? [{ week, ...Object.fromEntries(WEEK.map((k) => [k, count(w[k])])) } as SocialWeek] : []; }),
  };
}

// ── asking ───────────────────────────────────────────────────────────────────

const get = (c: C, route: string, query?: Record<string, string>) =>
  mock(c) ? Promise.resolve().then(() => sampleSocial(mockMyTrack(c.env).track, route, query ?? {})) : apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/${route}`, query);
/** key: one press of a button that adds something. */
const post = (c: C, route: string, body: Raw, key?: string) => {
  const send = () => sampleSocial(mockMyTrack(c.env).track, route, body);
  return mock(c) ? Promise.resolve().then(() => (key ? sampleOnce(`social:${route}`, key, send) : send())) : apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/${route}`, undefined, key ? { ...body, key } : body);
};
const note = (c: C, step: string, id: string | null, outcome: "ok" | "denied" | "error", detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `social.${step}`, recordId: id, outcome, detail });
};
async function refused(c: C, step: string, id: string | null, e: unknown) {
  const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error";
  await note(c, step, id, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", code);
  return REASONS.includes(code) ? c.json({ error: code }, 409) : handleSfError(c, e);
}

social.get("/list/:show", async (c) => {
  const show = c.req.param("show");
  if (!isSocialShow(show) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const o = obj(await get(c, "list", { show }));
    if (!Array.isArray(o.items)) throw new SalesforceError("upstream", "could not read the list");
    const refusal = mock(c) ? null : await getState(c.env, META_REFUSED);
    return c.json({
      show, items: list(o.items).flatMap((x) => shapeRow(x) ?? []), more: o.more === true, leads: o.leads === true, held: count(o.held),
      refusedSince: refusal ? new Date(refusal.at * 1000).toISOString() : null, on: mock(c) || socialOn(c.env),
    } satisfies SocialList);
  } catch (e) {
    return handleSfError(c, e);
  }
});

social.get("/numbers", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeNumbers(await get(c, "numbers")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

social.get("/chat/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const chat = shapeChat(c.env, await get(c, "chat", { id }));
    await note(c, "view", id, "ok");
    return c.json(chat);
  } catch (e) {
    return refused(c, "view", id, e);
  }
});

// ── changing ─────────────────────────────────────────────────────────────────

/** Salesforce answers every change with the chat as it is now, or without it when it has become someone else's. */
async function change(c: C, step: string, id: string | null, body: Raw, key?: string) {
  try {
    const o = obj(await post(c, step, body, key));
    await note(c, step, id ?? rid(o.id), "ok");
    return c.json({ chat: o.chat ? shapeChat(c.env, o.chat) : null });
  } catch (e) {
    return refused(c, step, id, e);
  }
}
const bad = (c: C, error = "bad_request") => c.json({ error }, 400);

social.post("/add", requireAppWrite, async (c) => {
  const b = await jsonObject(c), key = saveKey(c);
  if (!key || !has(b, "name", "topic", "text", "on") || !isSocialTopic(b.topic) || !day(b.on)) return bad(c);
  const name = line(b.name, MAX.name + 1), text = details(b.text, MAX.body + 1) ?? "";
  if (!name || name.length > MAX.name || !text || text.length > MAX.body) return bad(c);
  return change(c, "add", null, { name, topic: b.topic, text, on: b.on }, key);
});

social.post("/:id/:step{log|topic|link|close|again|clear}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), step = c.req.param("step"), b = await jsonObject(c);
  if (!validId(c, id)) return bad(c);
  if (step === "again" || step === "clear") return has(b) ? change(c, step, id, { id }) : bad(c);
  if (step === "close") return has(b, "outcome") && isSocialOutcome(b.outcome) ? change(c, step, id, { id, outcome: b.outcome }) : bad(c);
  if (step === "topic") return has(b, "was", "topic") && isSocialTopic(b.topic) && (b.was === null || isSocialTopic(b.was)) && b.was !== b.topic ? change(c, step, id, { id, was: b.was, topic: b.topic as SocialTopic }) : bad(c);
  if (step === "link") return has(b, "person") && (b.person === null || (typeof b.person === "string" && validId(c, b.person))) ? change(c, step, id, { id, person: b.person }) : bad(c);
  const key = saveKey(c), text = has(b, "way", "text", "on") ? details(b.text, MAX.body + 1) ?? "" : "";
  if (!key || !b || !text || text.length > MAX.body || (b.way !== "in" && b.way !== "staff") || !day(b.on)) return bad(c);
  return change(c, step, id, { id, way: b.way, text, on: b.on }, key);
});

// ── answering ────────────────────────────────────────────────────────────────

/** Why it wasn't sent, as the page says it. */
const NOT_SENT = { over: "over", away: "away", refused: "meta_refused", down: "not_sent", unsure: "unsure" } as const;

social.post("/:id/answer", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), key = saveKey(c);
  if (!validId(c, id) || !key || !has(b, "text")) return bad(c);
  const text = details(b.text, MAX.answer + 1) ?? "";
  if (!text) return bad(c, "empty");
  try {
    const now = shapeChat(c.env, await get(c, "chat", { id }));
    if (now.answer === "hand") return c.json({ error: "by_hand" }, 409);
    if (answerTooLong(now.platform, text)) return bad(c, "message_too_long");
    if (!mock(c) && !socialOn(c.env)) return c.json({ error: "switched_off" }, 409);
    // Before anything is kept, so a chat never fills up with answers that couldn't go.
    if (now.answer === "over") return c.json({ error: "over" }, 409);
    if (mock(c)) return await change(c, "answer", id, { id, text }, key);

    const m = await start(c, id, text, key);
    let mark: string | null = null;
    if (m.state !== "sent") {
      const before = await claim(c.env, m.id);
      // Another press is sending it now, or was cut off while it did: whether it went can't be known.
      if (before === "sending") { await note(c, "answer", id, "error", "not known if sent"); return c.json({ error: "unsure" }, 409); }
      if (before === null) {
        const went = await sendTo(c.env, m.platform, m.sender, { text }, now.answer === "person");
        if (!went.ok) {
          // Its turn stays taken when nobody knows, so it is never sent twice.
          if (went.why !== "unsure") {
            await settle(c.env, m.id, "failed");
            await finish(c, m.id, "failed", null).catch(() => null);
          }
          await note(c, "answer", id, "error", NOT_SENT[went.why]);
          return went.why === "down" ? c.json({ error: "not_sent" }, 502) : c.json({ error: NOT_SENT[went.why] }, 409);
        }
        await settle(c.env, m.id, "sent");
        mark = went.key;
      }
    }
    const o = await finish(c, m.id, "sent", mark).catch(() => null);
    await note(c, "answer", id, "ok", o ? undefined : "not noted yet");
    if (!o) return c.json({ error: "not_noted" }, 502);
    return c.json({ chat: o.chat ? shapeChat(c.env, o.chat) : null });
  } catch (e) {
    return refused(c, "answer", id, e);
  }
});

/** Asked a second time when the answer is lost: the key makes it the same message. */
async function start(c: C, id: string, text: string, key: string): Promise<{ id: string; state: string; platform: SocialPlatform; sender: string }> {
  const ask = () => post(c, "start", { id, text }, key);
  const o = obj(await ask().catch((e: unknown) => {
    if (e instanceof SalesforceError && (e.code !== "upstream" || e.apexCode)) throw e;
    return ask();
  }));
  const message = rid(o.message);
  if (!message || typeof o.state !== "string" || !isSocialPlatform(o.platform) || typeof o.sender !== "string" || !/^\d{3,40}$/.test(o.sender)) throw new SalesforceError("upstream", "the answer did not match");
  return { id: message, state: o.state, platform: o.platform, sender: o.sender };
}
async function finish(c: C, message: string, result: "sent" | "failed", key: string | null): Promise<Raw> {
  const ask = async () => obj(await post(c, "done", { message, result, key }));
  try { return await ask(); } catch (e) { console.error("social_done_failed", e instanceof SalesforceError ? e.apexCode ?? e.code : "error"); return ask(); }
}
