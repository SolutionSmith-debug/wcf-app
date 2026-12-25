// The member's Fitness page: /api/member/fitness/* (Seth and A.J., Dec 23 2026: a workout log, WCF workouts, challenges
// and recipes, built into the app instead of connecting a fitness tracker). Data from the Apex class WCF_MemberFitness,
// run by the member service user:
//   GET  /             their own log (last 91 days), what WCF shows, the challenges they joined, and their sharing choice
//   POST /log          {date, activity, minutes, effort, note, workout}     workout = the ref of a WCF workout, or null
//   POST /log/remove   {entry: ref}
//   POST /challenge    {challenge: ref, join}
//   GET  /programs     the lifting programs and exercise pages WCF shows, and the sets they logged
//   POST /lift         {program: ref, week, day, slot, exercise, date, sets}     one line of a program's table; no sets = take it back
//   POST /lift/restart {program: ref}                                            the tables start empty, their history stays
//   POST /plan         {item: ref, days: [1, 3, 5]}   adds a WCF workout or program to their own workouts, on those weekdays; no days = take it off
//   POST /share        {on: true, version} or {on: false}    version = the words they just read (SHARE_TERMS)
//
// OFF unless MEMBER_FITNESS is "1". For everyone with an account (Seth, Dec 24 2026; people in a program only before that).
//
// Reps and weight (Seth, Dec 23 2026: "record the data for the workout, such as reps and weight") are the member's own:
// staff never get them, whether or not the member shares.
//
// Sharing (Seth, Dec 23 2026: "The member can choose to share"): off until the member turns it on. Then the staff WCF chose
// see days and minutes a week (worker/fitness-staff.ts). Members never see each other's logs, who joined a challenge or how
// many did. The activity log gets "workout logged", "workout removed", "challenge joined", "challenge left", "sets logged", "sets removed", "program started over", "sharing on" and "sharing off": never
// what was done, for how long, how much, or the note. No AI agent tool reads or writes this, and none may be added.
//
// The member side's rules hold: the Contact comes only from the session, records are named by sealed refs made for this
// member alone, every answer must name the session's own Contact and is re-shaped field by field.

import { Hono } from "hono";
import { useMock } from "./data";
import { activityList, fitnessOpen, list, obj, shapeItem, unreadable, wholeIn } from "./fitness-data";
import { SampleStop, sampleMemberFitness } from "./fitness-sample";
import { idIn, isId, refTo } from "./forum-refs";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { firstDay, setsIn } from "./lifts-in";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";
import { CONTACT_EMAIL } from "../src/legal/links";
import { isDay, prose } from "../src/lib/donor-pages";
import { EFFORTS, MINUTES_MAX, NOTE_MAX, SHARE_TERMS, areaOf, type FitnessItem, type FitnessShare, type LoggedWorkout, type MemberFitness } from "../src/lib/fitness";
import { cleanDays, packDays, unpackDays } from "../src/lib/my-plans";
import { LIFT_MAX, PLAN_MAX, packSets, unpackSets, type ExercisePage, type Lift, type MemberLifting, type ProgramText } from "../src/lib/lifting";

export const FITNESS_BASE = "/services/apexrest/wcfmemberfitness/v1";

const words = (x: unknown, max: number): string | null => (typeof x === "string" ? prose(x).slice(0, max) || null : null);

async function entry(env: Env, contactId: string, raw: unknown): Promise<LoggedWorkout | null> {
  const o = obj(raw), activity = words(o.activity, 60), minutes = wholeIn(o.minutes, MINUTES_MAX);
  if (!isId(o.id) || !isDay(o.date) || !activity || !minutes) return null;
  return { ref: await refTo(env, contactId, "fitlog", o.id), date: o.date, activity, minutes, effort: EFFORTS.find((x) => x === o.effort) ?? null, note: words(o.note, NOTE_MAX), workout: words(o.workout, 80) };
}
async function item(env: Env, contactId: string, raw: unknown): Promise<FitnessItem | null> {
  const o = obj(raw), i = shapeItem(o);
  return i && isId(o.id) ? { ...i, ref: await refTo(env, contactId, "fititem", o.id), joined: i.kind === "Challenge" && o.joined === true, days: i.kind === "Workout" ? unpackDays(o.days) : null } : null;
}
/** On only if they agreed to the words as they are today: staff see nobody who agreed to older ones. */
function share(raw: Record<string, unknown>): FitnessShare {
  const on = raw.shares === true && raw.version === SHARE_TERMS.version && isDay(raw.since);
  return { on, since: on ? (raw.since as string) : null };
}
const some = async <T>(all: Promise<T | null>[]): Promise<T[]> => (await Promise.all(all)).filter((x): x is Awaited<T> & T => x !== null);

export async function shapeFitness(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberFitness> {
  return {
    activities: activityList(raw.activities), log: await some(list(raw.log, 500).map((w) => entry(env, contactId, w))),
    items: await some(list(raw.items, 400).map((i) => item(env, contactId, i))), share: share(raw),
  };
}

/** WCF Admin's address is only in the Worker's own settings (this repo is public). Unset or mistyped = WCF's info address. */
const workoutMail = (env: Env): string => {
  const to = (env.WORKOUT_MAIL ?? "").trim();
  return /^[A-Za-z0-9._-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(to) ? to : CONTACT_EMAIL;
};

export async function shapeLifting(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberLifting> {
  const programs: ProgramText[] = [], exercises: ExercisePage[] = [], refs = new Map<string, string>();
  for (const o of list(raw.items, 400)) {
    const i = shapeItem(o);
    if (!i || !isId(o.id)) continue;
    const { title, about, activity, minutes, level, needs, steps, watch, swap, video, also } = i;
    if (i.kind === "Exercise") exercises.push({ area: areaOf(activity), title, about, needs, steps, watch, swap, video, also });
    if (i.kind !== "Program" || !i.plan) continue;
    const ref = await refTo(env, contactId, "fititem", o.id);
    refs.set(o.id, ref);
    programs.push({ ref, title, about, activity, minutes, level, needs, steps, plan: i.plan, days: unpackDays(o.days) });
  }
  const lifts = list(raw.lifts, 2000).flatMap((o): Lift[] => {
    const week = wholeIn(o.week, PLAN_MAX.weeks), day = wholeIn(o.day, PLAN_MAX.days), slot = wholeIn(o.slot, PLAN_MAX.rows), exercise = words(o.exercise, LIFT_MAX.name), sets = unpackSets(o.sets);
    if (!week || !day || !slot || !exercise || !sets || !isDay(o.date)) return [];
    return [{ program: (typeof o.program === "string" && refs.get(o.program)) || null, now: o.past !== true, week, day, slot, exercise, date: o.date, sets }];
  });
  return { mail: workoutMail(env), programs, exercises, lifts };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

const REFUSALS = ["day_full", "over", "bad_details"] as const;
class FitnessRefused extends Error {
  constructor(readonly code: (typeof REFUSALS)[number]) {
    super(code);
  }
}
function refuse(status: number, code: unknown): never {
  const no = REFUSALS.find((r) => r === code);
  if (no && (status === 409 || status === 400)) throw new FitnessRefused(no);
  throw new SalesforceError(status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 400 ? "bad_request" : "upstream", `member fitness ${status}`);
}
async function ask(env: Env, mock: boolean, path: string, contactId: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (mock) {
    try {
      return sampleMemberFitness(path, contactId, body ?? {});
    } catch (e) {
      if (e instanceof SampleStop) refuse(e.status, e.code);
      throw e;
    }
  }
  const res = await serviceFetch(env, path, body ? { base: FITNESS_BASE, body: { contact: contactId, ...body } } : { base: FITNESS_BASE, query: { contact: contactId } });
  if (!res.ok) refuse(res.status, obj(await res.json().catch(() => null)).error);
  return mustBeFor(await res.json(), contactId);
}

// ── routes ───────────────────────────────────────────────────────────────────

export const fitness = new Hono<{ Bindings: Env; Variables: MemberVars }>();
fitness.use("*", requireMember, noInput, async (c, next) => {
  if (!fitnessOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

// Someone who logs every day never has a day without a try, so a count that waits for one would only go up until it slowed them
// for good. These clear after six quiet hours, a night's sleep.
const QUIET_S = 6 * 3600;
const LIMIT: Limit = { free: 60, capS: 3600, quietS: QUIET_S };
const mock = (c: MC) => useMock(c.env, c.req.url);
/** Exactly these keys, nothing else: anything naming a record is refused. */
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> =>
  b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof FitnessRefused) return c.json({ error: e.code === "over" ? "challenge_over" : e.code }, e.code === "bad_details" ? 400 : 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_fitness_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}
/** A workout has 20 or 30 sets to save, one line at a time, so lifting has a count of its own. */
const LIFTS: Limit = { free: 300, capS: 3600, quietS: QUIET_S };
const slowLifts = (c: MC) => slowDown(c.env, "member-lifts", c.get("member").memberId, LIFTS);
const slow = (c: MC) => slowDown(c.env, "member-fitness", c.get("member").memberId, LIMIT);

fitness.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shapeFitness(c.env, id, await ask(c.env, mock(c), "/mine", id)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

fitness.post("/log", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["date", "activity", "minutes", "effort", "note", "workout"])) return c.json({ error: "bad_request" }, 400);
  const today = todayEt(), first = firstDay(today);
  const minutes = wholeIn(b.minutes, MINUTES_MAX), effort = b.effort === null ? null : EFFORTS.find((x) => x === b.effort);
  const note = b.note === null ? null : typeof b.note === "string" ? prose(b.note) || null : undefined;
  if (!isDay(b.date) || b.date > today || b.date < first || typeof b.activity !== "string" || !b.activity || b.activity.length > 60 || !minutes || effort === undefined || note === undefined || (note?.length ?? 0) > NOTE_MAX)
    return c.json({ error: "bad_details" }, 400);
  const workout = b.workout === null ? null : await idIn(c.env, m.contactId, "fititem", b.workout);
  if (b.workout !== null && !workout) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    const key = saveKey(c), save = () => ask(c.env, mock(c), "/log", m.contactId, { date: b.date, activity: b.activity, minutes, effort, note, workout, saveKey: key });
    const r = await (mock(c) ? sampleOnce(`workout:${m.contactId}`, key, save) : save());
    const done = await entry(c.env, m.contactId, r.entry);
    if (!done) throw unreadable("the workout");
    await log(c, "member.fitness", m.contactId, "ok", "workout logged"); // never what, how long or the note
    return c.json({ entry: done });
  } catch (e) {
    return trouble(c, "log", e);
  }
});

fitness.post("/log/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["entry"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "fitlog", b.entry);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    if ((await ask(c.env, mock(c), "/log/remove", m.contactId, { entry: id })).removed !== true) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", "workout removed");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

fitness.post("/challenge", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["challenge", "join"]) || typeof b.join !== "boolean") return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "fititem", b.challenge);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    if ((await ask(c.env, mock(c), "/challenge", m.contactId, { challenge: id, join: b.join })).joined !== b.join) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", b.join ? "challenge joined" : "challenge left");
    return c.json({ joined: b.join });
  } catch (e) {
    return trouble(c, "challenge", e);
  }
});

fitness.get("/programs", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shapeLifting(c.env, id, await ask(c.env, mock(c), "/programs", id)));
  } catch (e) {
    return trouble(c, "programs", e);
  }
});

fitness.post("/lift", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["program", "week", "day", "slot", "exercise", "date", "sets"])) return c.json({ error: "bad_request" }, 400);
  const today = todayEt(), week = wholeIn(b.week, PLAN_MAX.weeks), day = wholeIn(b.day, PLAN_MAX.days), slot = wholeIn(b.slot, PLAN_MAX.rows), sets = setsIn(b.sets);
  // New sets go on a day in the last 30. Taking sets back is for any day: a program runs up to 16 weeks, and week 1 can still be wrong in week 7.
  if (!week || !day || !slot || !sets || !isDay(b.date) || (sets.length > 0 && (b.date > today || b.date < firstDay(today))) || typeof b.exercise !== "string" || !b.exercise.trim() || b.exercise.length > LIFT_MAX.name)
    return c.json({ error: "bad_details" }, 400);
  const program = await idIn(c.env, m.contactId, "fititem", b.program);
  if (!program) return c.json({ error: "not_found" }, 404);
  const w = await slowLifts(c);
  if (w) return wait(c, w);
  try {
    // Salesforce finds the sets by program, week, day and exercise, and checks the day on whatever it is sent: with nothing to keep, today goes.
    const r = await ask(c.env, mock(c), "/lift", m.contactId, { program, week, day, slot, exercise: b.exercise, date: sets.length ? b.date : today, sets: sets.length ? packSets(sets) : null });
    if (r.saved !== sets.length > 0) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", sets.length ? "sets logged" : "sets removed"); // never which exercise, how many or how heavy
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "lift", e);
  }
});

fitness.post("/lift/restart", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["program"])) return c.json({ error: "bad_request" }, 400);
  const program = await idIn(c.env, m.contactId, "fititem", b.program);
  if (!program) return c.json({ error: "not_found" }, 404);
  const w = await slowLifts(c);
  if (w) return wait(c, w);
  try {
    if ((await ask(c.env, mock(c), "/lift/restart", m.contactId, { program })).restarted !== true) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", "program started over");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "restart", e);
  }
});

fitness.post("/plan", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["item", "days"])) return c.json({ error: "bad_request" }, 400);
  const days = cleanDays(b.days);
  if (!days) return c.json({ error: "bad_details" }, 400);
  const item = await idIn(c.env, m.contactId, "fititem", b.item);
  if (!item) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    const want = days.length ? packDays(days) : null;
    if (((await ask(c.env, mock(c), "/plan", m.contactId, { item, days: want })).days ?? null) !== want) throw unreadable("the answer");
    await log(c, "member.fitness", m.contactId, "ok", want ? "WCF workout added or its days changed" : "WCF workout taken off their own"); // never which one, or the days
    return c.json({ days: want ? days : null });
  } catch (e) {
    return trouble(c, "plan", e);
  }
});

/** Old words on the screen are refused, so nobody agrees to something they didn't see. */
fitness.post("/share", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!(only(b, ["on", "version"]) && b.on === true) && !(only(b, ["on"]) && b.on === false)) return c.json({ error: "bad_request" }, 400);
  const on = b!.on === true;
  if (on && b!.version !== SHARE_TERMS.version) return c.json({ error: "changed" }, 409);
  // Turning sharing off is never slowed down.
  const w = on ? await slow(c) : 0;
  if (w) return wait(c, w);
  try {
    const now = share(await ask(c.env, mock(c), "/share", m.contactId, on ? { on, version: SHARE_TERMS.version } : { on }));
    if (now.on !== on) throw unreadable("the sharing choice");
    await log(c, "member.fitness", m.contactId, "ok", on ? `sharing on (${SHARE_TERMS.version})` : "sharing off");
    return c.json(now);
  } catch (e) {
    return trouble(c, "share", e);
  }
});
