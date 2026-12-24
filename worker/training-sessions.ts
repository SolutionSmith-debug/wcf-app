// One-on-one training, the handler's side (/api/member/training-sessions; Seth, Dec 24 2026): ask for a Zoom session with a trainer about
// their dog, see when it is, and read the trainer's notes after it.
//
//   GET  /               their dogs, what they can ask about, and their sessions
//   POST /               {dog, topics, ask, days, times}: ask for one
//   POST /:ref/time      {days, times}: the time set doesn't work, so back to the trainers
//   POST /:ref/cancel    before it starts
//   POST /:ref/seen      they opened the notes
//
// The member side's rules: the Contact comes only from the session, dogs and sessions are named by sealed refs made for this member, and
// Salesforce's answer (WCF_MemberTrainingSessions) is refused unless it is about the same Contact. The handler never gets a trainer's name,
// the rough notes, or a hint that there is a draft. The log gets the step only: never the dog, the topics, the words or the time.

import { Hono } from "hono";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { openDogRef, openSessionRef, sessionRef, sessionDogRef } from "./handler-data";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch } from "./member-data";
import { details, line, list } from "./member-events";
import { programOnly } from "./member-me";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { sampleMine, sampleStep } from "./training-sessions-sample";
import type { Env, MemberVars } from "./types";
import {
  ASK_MAX, PART_MAX, SESSION_DAYS, SESSION_TIMES, TOPICS_MAX, TOPIC_LEN, sessionOver, zoomLink, type MemberSessionState, type MemberTrainingSession, type MemberTrainingSessions,
} from "../src/lib/training-sessions";

export const TRAIN_SESSION_BASE = "/services/apexrest/wcfmembertrainsession/v1";
export const trainingSessions = new Hono<{ Bindings: Env; Variables: MemberVars }>();
trainingSessions.use("*", requireMember, noInput, programOnly);

const LIMIT: Limit = { free: 30, capS: 600 };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/, SAMPLE = /^a0XSAMPLE[0-9]{7}$/;
const STATE: Record<string, MemberSessionState> = { Asked: "asked", Scheduled: "set", Done: "done", Cancelled: "off" };

export const isoTime = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);
export const minutesOf = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 600 ? x : null);
/** The ones of these that are on the list, in the list's order. */
export const among = (x: unknown, all: readonly string[]): string[] => (Array.isArray(x) ? all.filter((a) => x.includes(a)) : []);
export const words = (x: unknown): string[] => (Array.isArray(x) ? x.flatMap((t) => line(t, TOPIC_LEN) || []) : []);

async function shape(env: Env, contactId: string, raw: Record<string, unknown>, sample: boolean): Promise<MemberTrainingSessions> {
  const ok = (x: unknown): x is string => typeof x === "string" && (ID.test(x) || (sample && SAMPLE.test(x)));
  const dogs = list(raw.dogs).slice(0, 10).flatMap((d) => (ok(d.id) && line(d.name, 80) ? [{ id: d.id, name: line(d.name, 80) }] : []));
  const names = new Map(dogs.map((d) => [d.id, d.name]));
  const sessions: MemberTrainingSession[] = [], busy = new Set<string>();
  for (const s of list(raw.sessions).slice(0, 100)) {
    const state = STATE[String(s.status)], dog = names.get(String(s.dogId)), startsAt = isoTime(s.startsAt), sharedOn = isoTime(s.sharedOn);
    // Only about a dog on their own list. One that is set needs its time, and a finished one its notes.
    if (!ok(s.id) || !state || !dog || (state === "set" && !startsAt) || (state === "done" && !sharedOn)) continue;
    const timed = state === "set" || state === "done", minutes = timed ? minutesOf(s.minutes) : null;
    if (state === "asked" || (state === "set" && !sessionOver({ startsAt, minutes }))) busy.add(String(s.dogId));
    sessions.push({
      ref: await sessionRef(env, contactId, s.id), dog, state, topics: words(s.topics).slice(0, TOPICS_MAX), ask: details(s.ask, ASK_MAX), days: among(s.days, SESSION_DAYS), times: among(s.times, SESSION_TIMES),
      newTime: state === "asked" && s.newTime === true, askedOn: isoTime(s.askedOn), startsAt: timed ? startsAt : null, minutes, joinUrl: state === "set" ? zoomLink(s.link) : null,
      notes: state === "done" && sharedOn ? {
        sharedOn, seen: s.seen === true, workedOn: details(s.workedOn, PART_MAX), howItWent: details(s.howItWent, PART_MAX), practiceNext: details(s.practiceNext, PART_MAX), watchFor: details(s.watchFor, PART_MAX),
      } : null,
    });
  }
  return { topics: words(raw.topics).slice(0, 60), dogs: await Promise.all(dogs.map(async (d) => ({ ref: await sessionDogRef(env, contactId, d.id), name: d.name, canAsk: !busy.has(d.id) }))), sessions };
}

/** Salesforce said no for a reason the handler can act on. */
class No extends Error { constructor(public code: string) { super(code); } }
const REASONS = ["not_your_dog", "already_asked", "too_late"];

async function call(env: Env, contactId: string, path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await serviceFetch(env, `/${path}`, { base: TRAIN_SESSION_BASE, ...(body ? { body: { contact: contactId, ...body } } : { query: { contact: contactId } }) });
  if (res.status === 409) {
    const code = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    if (typeof code === "string" && REASONS.includes(code)) throw new No(code);
  }
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `training sessions ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}
function trouble(c: MC, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof No) return c.json({ error: e.code === "too_late" ? "session_changed" : e.code }, 409);
  if (e instanceof SalesforceError && e.code === "not_found") return c.json({ error: "not_found" }, 404);
  console.error("training_sessions_failed", sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

trainingSessions.get("/", async (c) => {
  const id = c.get("member").contactId, mock = useMock(c.env, c.req.url);
  try {
    return c.json(await shape(c.env, id, mock ? sampleMine(id) : await call(c.env, id, "mine"), mock));
  } catch (e) {
    return trouble(c, e);
  }
});

const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
/** Every one of these is on the list, each once. */
const allOf = (x: unknown, all: readonly string[]): string[] | null => (Array.isArray(x) && x.length <= all.length && among(x, all).length === x.length ? among(x, all) : null);

/** One change: slowed down, sent, and logged by its step alone. */
async function change(c: MC, step: "ask" | "time" | "cancel" | "seen", body: Record<string, unknown>) {
  const m = c.get("member"), mock = useMock(c.env, c.req.url);
  const w = mock ? 0 : await slowDown(c.env, "training-sessions", m.memberId, LIMIT);
  if (w) return wait(c, w);
  try {
    const raw = mock ? sampleStep(m.contactId, step, body, (code) => new No(code)) : await call(c.env, m.contactId, step, body);
    if (step !== "seen") await log(c, `member.training_session.${step}`, m.contactId, "ok");
    return c.json(await shape(c.env, m.contactId, raw, mock));
  } catch (e) {
    if (e instanceof No) await log(c, `member.training_session.${step}`, m.contactId, "denied", e.code);
    return trouble(c, e);
  }
}

trainingSessions.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["dog", "topics", "ask", "days", "times"])) return c.json({ error: "bad_request" }, 400);
  const days = allOf(b.days, SESSION_DAYS), times = allOf(b.times, SESSION_TIMES), topics = Array.isArray(b.topics) ? b.topics : null;
  if (!days || !times || !topics || topics.length > TOPICS_MAX || new Set(topics).size !== topics.length || !topics.every((t) => typeof t === "string" && t !== "" && t === line(t, TOPIC_LEN))
    || typeof b.ask !== "string" || b.ask.length > ASK_MAX) return c.json({ error: "bad_request" }, 400);
  const ask = details(b.ask, ASK_MAX);
  if (!ask && topics.length === 0) return c.json({ error: "bad_ask" }, 400);
  const dog = await openDogRef(c.env, c.get("member").contactId, b.dog);
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  return change(c, "ask", { dog: dog.id, topics, ask, days, times });
});
trainingSessions.post("/:ref/:step{time|cancel|seen}", requireAppWrite, async (c) => {
  const step = c.req.param("step") as "time" | "cancel" | "seen", b = await jsonObject(c);
  if (!only(b, step === "time" ? ["days", "times"] : [])) return c.json({ error: "bad_request" }, 400);
  const days = allOf(b.days, SESSION_DAYS), times = allOf(b.times, SESSION_TIMES);
  if (step === "time" && (!days || !times)) return c.json({ error: "bad_request" }, 400);
  const s = await openSessionRef(c.env, c.get("member").contactId, c.req.param("ref"));
  if (!s) return c.json({ error: "not_found" }, 404);
  return change(c, step, { session: s.id, ...(step === "time" ? { days, times } : {}) });
});
