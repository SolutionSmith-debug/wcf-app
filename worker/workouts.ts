// Workouts a member builds: /api/member/workouts/* (Seth, Dec 23 2026: "a workout builder for each person where they can
// share it with other users or in posts"). Data from the Apex class WCF_MemberWorkouts, run by the member service user:
//   GET  /         their own workouts, and what they logged for them
//   POST /save     {workout: ref or null, title, rows}                 null = a new one
//   POST /remove   {workout: ref}                                      copies already shared stay where they were shared
//   POST /lift     {workout: ref, slot, exercise, date, sets}          no sets = take them back
//
// OFF unless MEMBER_FITNESS is "1", and for people in a program only, like the rest of the Fitness page.
//
// Nobody else reaches a workout here. Sharing is a choice made each time, on a community post (forum.ts) or a private
// message (messages.ts): Salesforce copies the plan onto it, never what was logged. A reader who saves a copy saves it
// through this route as their own. Staff see a member's workout only on a post, or on a message somebody reported.
//
// The member side's rules hold: the Contact comes only from the session, a workout is named by a sealed ref made for this
// member alone, and every answer must name the session's own Contact and is re-shaped field by field. The activity log
// gets the step only: never the workout's name, what is in it, or how much anyone lifted. No AI agent tool reads this.

import { Hono } from "hono";
import { useMock } from "./data";
import { fitnessOpen, list, obj, unreadable, wholeIn } from "./fitness-data";
import { SampleStop } from "./fitness-sample";
import { idIn, isId, refTo } from "./forum-refs";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { firstDay, setsIn } from "./lifts-in";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { programOnly } from "./member-me";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import { sampleWorkouts } from "./workouts-sample";
import { isDay } from "../src/lib/donor-pages";
import { cleanLine } from "../src/lib/forum";
import { LIFT_MAX, packSets, slugOf, unpackSets } from "../src/lib/lifting";
import { BUILT_MAX, cleanWorkout, packRows, readRows, type BuiltLift, type MyWorkout, type MyWorkouts } from "../src/lib/member-workouts";

export const WORKOUTS_BASE = "/services/apexrest/wcfmemberworkouts/v1";

async function shapeWorkout(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MyWorkout | null> {
  const w = readRows(raw.title, raw.plan);
  return w && isId(raw.id) ? { ...w, ref: await refTo(env, contactId, "fitmine", raw.id) } : null;
}
export async function shapeWorkouts(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MyWorkouts> {
  const workouts: MyWorkout[] = [], refs = new Map<string, string>(), names = new Set<string>();
  for (const o of list(raw.workouts, BUILT_MAX.saved * 2)) { // two records merged into one can leave more than the limit
    const w = await shapeWorkout(env, contactId, o);
    if (w) {
      // A name is also the page's address. Merged records can hold the same name twice: the second one gets a number.
      const name = w.title;
      for (let n = 2; names.has(slugOf(w.title)); n++) w.title = `${name.slice(0, BUILT_MAX.title - 5)} (${n})`;
      names.add(slugOf(w.title));
      workouts.push(w);
      refs.set(o.id as string, w.ref);
    }
  }
  const lifts = list(raw.lifts, 2000).flatMap((o): BuiltLift[] => {
    const workout = typeof o.workout === "string" ? refs.get(o.workout) : undefined, slot = wholeIn(o.slot, BUILT_MAX.rows), exercise = cleanLine(o.exercise, LIFT_MAX.name), sets = unpackSets(o.sets);
    return workout && slot && exercise && sets && isDay(o.date) ? [{ workout, slot, exercise, date: o.date, sets }] : [];
  });
  return { workouts, lifts };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

const REFUSALS = ["same_name", "full", "bad_details"] as const;
class WorkoutRefused extends Error {
  constructor(readonly code: (typeof REFUSALS)[number]) {
    super(code);
  }
}
function refuse(status: number, code: unknown): never {
  const no = REFUSALS.find((r) => r === code);
  if (no && (status === 409 || status === 400)) throw new WorkoutRefused(no);
  throw new SalesforceError(status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 400 ? "bad_request" : "upstream", `member workouts ${status}`);
}
async function ask(c: MC, path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const contactId = c.get("member").contactId;
  if (useMock(c.env, c.req.url)) {
    try {
      return sampleWorkouts(path, contactId, body ?? {});
    } catch (e) {
      if (e instanceof SampleStop) refuse(e.status, e.code);
      throw e;
    }
  }
  const res = await serviceFetch(c.env, path, body ? { base: WORKOUTS_BASE, body: { contact: contactId, ...body } } : { base: WORKOUTS_BASE, query: { contact: contactId } });
  if (!res.ok) refuse(res.status, obj(await res.json().catch(() => null)).error);
  return mustBeFor(await res.json(), contactId);
}

// ── routes ───────────────────────────────────────────────────────────────────

export const workouts = new Hono<{ Bindings: Env; Variables: MemberVars }>();
workouts.use("*", requireMember, noInput, async (c, next) => {
  if (!fitnessOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
}, programOnly);

const LIMIT: Limit = { free: 60, capS: 3600 };
const LIFTS: Limit = { free: 300, capS: 3600 };
/** Exactly these keys, nothing else: anything naming a record is refused. */
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> =>
  b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof WorkoutRefused) return c.json({ error: e.code }, e.code === "bad_details" ? 400 : 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_workouts_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

workouts.get("/", async (c) => {
  try {
    return c.json(await shapeWorkouts(c.env, c.get("member").contactId, await ask(c, "/list")));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

workouts.post("/save", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["workout", "title", "rows"])) return c.json({ error: "bad_request" }, 400);
  const v = cleanWorkout(b.title, b.rows);
  if (!v) return c.json({ error: "bad_details" }, 400);
  const id = b.workout === null ? null : await idIn(c.env, m.contactId, "fitmine", b.workout);
  if (b.workout !== null && !id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-workouts", m.memberId, LIMIT);
  if (w) return wait(c, w);
  try {
    const workout = await shapeWorkout(c.env, m.contactId, obj((await ask(c, "/save", { workout: id, title: v.title, plan: packRows(v.rows) })).workout));
    if (!workout) throw unreadable("the workout");
    await log(c, "member.fitness", m.contactId, "ok", id ? "own workout changed" : "own workout saved");
    return c.json({ workout });
  } catch (e) {
    return trouble(c, "save", e);
  }
});

workouts.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["workout"])) return c.json({ error: "bad_request" }, 400);
  const workout = await idIn(c.env, m.contactId, "fitmine", b.workout);
  if (!workout) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-workouts", m.memberId, LIMIT);
  if (w) return wait(c, w);
  try {
    if ((await ask(c, "/remove", { workout })).removed !== true) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", "own workout removed");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

workouts.post("/lift", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["workout", "slot", "exercise", "date", "sets"])) return c.json({ error: "bad_request" }, 400);
  const today = todayEt(), slot = wholeIn(b.slot, BUILT_MAX.rows), sets = setsIn(b.sets), exercise = cleanLine(b.exercise, LIFT_MAX.name);
  if (!slot || !sets || !exercise || !isDay(b.date) || b.date > today || b.date < firstDay(today)) return c.json({ error: "bad_details" }, 400);
  const workout = await idIn(c.env, m.contactId, "fitmine", b.workout);
  if (!workout) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-lifts", m.memberId, LIFTS);
  if (w) return wait(c, w);
  try {
    if ((await ask(c, "/lift", { workout, slot, exercise, date: b.date, sets: sets.length ? packSets(sets) : null })).saved !== sets.length > 0) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", sets.length ? "sets logged" : "sets removed"); // never which exercise, how many or how heavy
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "lift", e);
  }
});
