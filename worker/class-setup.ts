// Setting up a whole Resiliency class (/api/class-setup; Seth, Dec 31 2026: "Full cohort set up in app"): its name, seven
// dates, time, teacher and seats, when it offers seats and when its emails go out, without opening Salesforce.
//
//   GET  /[?id=<class>]  the classes being planned or running, who has taught before, and one class in full
//   POST /create         {name, type, capacity, teacher, dates, time, minutes}: a new class, with no seats offered and no emails
//   POST /details        {cohort, stamp, name, type, capacity, teacher}
//   POST /schedule       {cohort, stamp, dates, time, minutes, tell}: tell = the person knows this emails everyone in the class
//   POST /quiet          {cohort}: that email doesn't go out
//   GET  /waiting?id=<class>  who "Put everyone in the class" would put in, and how many more are waiting
//   POST /place          {cohort, stamp, person}: puts one of them in, which emails them a welcome. The page goes one by one.
//   POST /seats          {cohort, stamp, offer}   POST /emails {cohort, stamp, on}   POST /start, /remove {cohort, stamp}
//
// Runs as the signed-in staff member through WCF_AppClassSetup (the Class planning role), which holds every rule and answers
// each step but "place" with the class as it is now. "stamp" is the class as the page showed it: when someone changed it since, nothing is
// saved. Zoom is still set up through /api/run-class, and who sits in the class through /api/next-class. Only the
// people about to be put in are named here, never with a way to reach them. The activity log gets the class and the step: never a name, a date or a number. Never an agent tool.

import { Hono } from "hono";
import { samplePlace, sampleSetup, sampleStep, sampleWaiting } from "./class-setup-sample";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { line, list, ymd } from "./member-events";
import { step } from "./run-class";
import { apex, SalesforceError } from "./salesforce";
import type { Env, Vars } from "./types";
import { todayEt } from "../src/lib/format";
import { CLASS_TYPES, NIGHTS, SEATS_MAX, SETUP_NAME_MAX, isDay, nameOk, seatsOk, tidyName, timesProblem, type ClassAbout, type ClassSetup, type ClassTimes, type ClassWaiting, type SetupClass, type SetupRow, type Teacher } from "../src/lib/class-setup";

export const classSetup = new Hono<{ Bindings: Env; Variables: Vars }>();
classSetup.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const count = (x: unknown, max: number): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max ? x : 0);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/, STAMP = /^[0-9a-f]{16}$/, ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/, SAMPLE = /^(a0Y|003)SAMPLE[0-9]{6,7}$/;
const clock = (x: unknown): string | null => (typeof x === "string" && CLOCK.test(x) ? x : null);
const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (isSfId(x) || (sample && SAMPLE.test(x)));
const classIn = (x: unknown, sample: boolean): x is string => idIn(x, sample) && !x.startsWith("003");
const same = (a: string, b: string) => a.slice(0, 15) === b.slice(0, 15);
const personIn = (x: unknown, sample: boolean): x is string => idIn(x, sample) && x.startsWith("003");

// ── shaping what comes back ──────────────────────────────────────────────────

const teacherOut = (x: unknown): Teacher | null => { const o = obj(x); return personIn(o.id, true) ? { id: o.id, name: line(o.name, 120) || "Name not shared" } : null; };
function rowOut(o: Record<string, unknown>): SetupRow | null {
  if (!classIn(o.id, true)) return null;
  const dates: unknown[] = Array.isArray(o.dates) ? o.dates : [];
  return {
    id: o.id, name: line(o.name, 80), status: line(o.status, 40), type: CLASS_TYPES.find((t) => t === o.type) ?? null, capacity: count(o.capacity, 999),
    dates: Array.from({ length: NIGHTS }, (_, i) => { const d = dates[i]; return isDay(d) ? d : null; }), time: clock(o.time), minutes: count(o.minutes, 1440) || null, dayTime: line(o.dayTime, 80) || null, teacher: teacherOut(o.teacher),
    // Anything this page doesn't know about reads as the setting that enrolls people unasked, so staff look at it.
    seats: o.seats === "offer" || o.seats === "closed" ? o.seats : "auto", emails: o.emails === true, zoom: o.zoom === true, people: count(o.people, 999), held: count(o.held, 999),
  };
}
export function shapeSetup(raw: unknown): ClassSetup {
  const o = obj(raw), today = ymd(o.today), k = obj(o.cohort), row = rowOut(k), u = obj(o.usual);
  // An answer without the list must never read as "no classes": someone would set the same class up again.
  if (!today || !Array.isArray(o.classes) || (row && !(typeof k.stamp === "string" && STAMP.test(k.stamp)))) throw new SalesforceError("upstream", "class setup answer was not whole");
  const cohort: SetupClass | null = row && {
    ...row, stamp: k.stamp as string, linked: count(k.linked, 999), list: k.list === true, notice: typeof k.notice === "string" && ISO.test(k.notice) ? k.notice : null, waiting: count(k.waiting, 9999), canRemove: k.canRemove === true,
  };
  return {
    asOf: line(o.asOf, 40), today, classes: list(o.classes).slice(0, 50).flatMap((x) => rowOut(x) ?? []), teachers: list(o.teachers).slice(0, 12).flatMap((x) => teacherOut(x) ?? []), cohort, firstNotices: o.firstNotices === true,
    usual: { time: clock(u.time), minutes: count(u.minutes, 1440) || null, capacity: count(u.capacity, SEATS_MAX) || null, teacher: personIn(u.teacher, true) ? u.teacher : null },
  };
}

export function shapeWaiting(raw: unknown, id: string): ClassWaiting {
  const o = obj(raw);
  // A broken list must never read as "nobody is waiting", and never be about another class.
  if (!Array.isArray(o.people) || !classIn(o.cohort, true) || !same(o.cohort, id)) throw new SalesforceError("upstream", "waiting answer was not whole");
  return { people: list(o.people).slice(0, SEATS_MAX).flatMap((x) => { const p = obj(x); return personIn(p.id, true) ? [{ id: p.id, name: line(p.name, 120) || "Name not shared", since: ymd(p.since) }] : []; }), others: count(o.others, 9999), noEmail: count(o.noEmail, 9999) };
}

// ── checking what comes in ───────────────────────────────────────────────────

type Body = Record<string, unknown>;
const only = (b: Body | null, keys: string[]): b is Body => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
const ABOUT = ["name", "type", "capacity", "teacher"], TIMES = ["dates", "time", "minutes"];

export function cleanAbout(b: Body, sample: boolean): ClassAbout | "bad_name" | "bad_request" {
  const type = CLASS_TYPES.find((t) => t === b.type), { capacity, teacher } = b;
  if (typeof b.name !== "string" || b.name.length > SETUP_NAME_MAX * 2 || !type || typeof capacity !== "number" || !seatsOk(capacity) || (teacher !== null && !personIn(teacher, sample))) return "bad_request";
  const name = tidyName(b.name);
  return nameOk(name) ? { name, type, capacity, teacher } : "bad_name";
}
/** Only what no class could have. Which nights are over, and whether Zoom is set up, Salesforce knows. */
export function cleanTimes(b: Body, fresh: boolean): ClassTimes | string {
  const { dates, time, minutes } = b;
  if (!Array.isArray(dates) || dates.length !== NIGHTS || !dates.every(isDay) || typeof time !== "string" || typeof minutes !== "number") return "bad_request";
  const t: ClassTimes = { dates: [...dates], time, minutes }, no = timesProblem(t, todayEt(), fresh ? [] : t.dates, !fresh);
  return no === "bad_time" ? "bad_request" : no ?? t;
}

// ── routes ───────────────────────────────────────────────────────────────────

/** Putting the first person in a class after a change to Salesforce took it 17 seconds (Dec 31 2026), and half a second from then on. */
const STEP_TIMEOUT_MS = 60_000;
/** Salesforce's own words for a step that no longer fits, and for a name, date or length it can't take. */
const REFUSED = ["changed", "name_taken", "seats_taken", "needs_teacher", "tell_people", "no_notice", "started", "not_ready", "not_yet", "in_use", "class_over", "begun", "too_early", "not_waiting"];
const BAD = ["bad_name", "bad_length", "past_date", "date_order", "weekday", "too_long"];

classSetup.get("/", async (c) => {
  const q = new URL(c.req.url).searchParams, id = q.get("id");
  if ([...q.keys()].some((k) => k !== "id") || (id !== null && !classIn(id, mock(c)))) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeSetup(mock(c) ? sampleSetup(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/class-setup/board", id ? { id } : undefined)));
  } catch (e) {
    return handleSfError(c, e);
  }
});

classSetup.get("/waiting", async (c) => {
  const q = new URL(c.req.url).searchParams, id = q.get("id");
  if ([...q.keys()].some((k) => k !== "id") || !classIn(id, mock(c))) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeWaiting(mock(c) ? sampleWaiting(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/class-setup/waiting", { id }), id));
  } catch (e) {
    return handleSfError(c, e);
  }
});

const no = (c: C, error = "bad_request") => c.json({ error }, 400);
function go(c: C, name: string, body: Body, detail?: string): Promise<Response> {
  const record = typeof body.cohort === "string" ? body.cohort : undefined;
  return step(c, `class_setup.${name}`, { record, detail }, async () => {
    try {
      return c.json(shapeSetup(mock(c) ? sampleStep(name, body) : await apex<unknown>(c.env, c.get("session"), "POST", `/class-setup/${name}`, undefined, body, undefined, STEP_TIMEOUT_MS)));
    } catch (e) {
      // Refused by both counts the same: nothing was saved, the log says why, and the page has words for it.
      if (e instanceof SalesforceError && e.code === "bad_request" && e.apexCode && BAD.includes(e.apexCode)) throw new SalesforceError("upstream", "salesforce 409", null, { error: e.apexCode });
      throw e;
    }
  }, [...REFUSED, ...BAD]);
}

classSetup.post("/create", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, [...ABOUT, ...TIMES])) return no(c);
  const about = cleanAbout(b, mock(c)), times = cleanTimes(b, true);
  return typeof about === "string" ? no(c, about) : typeof times === "string" ? no(c, times) : go(c, "create", { ...about, ...times });
});

/** The class and how the page showed it, or null. */
const shown = (c: C, b: Body): { cohort: string; stamp: string } | null => (classIn(b.cohort, mock(c)) && typeof b.stamp === "string" && STAMP.test(b.stamp) ? { cohort: b.cohort, stamp: b.stamp } : null);

classSetup.post("/details", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const at = only(b, ["cohort", "stamp", ...ABOUT]) ? shown(c, b) : null;
  if (!at) return no(c);
  const about = cleanAbout(b!, mock(c));
  return typeof about === "string" ? no(c, about) : go(c, "details", { ...at, ...about });
});
classSetup.post("/schedule", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const at = only(b, ["cohort", "stamp", "tell", ...TIMES]) && typeof b.tell === "boolean" ? shown(c, b) : null;
  if (!at) return no(c);
  const times = cleanTimes(b!, false), tell = b!.tell === true;
  return typeof times === "string" ? no(c, times) : go(c, "schedule", { ...at, ...times, tell }, tell ? "emails the class" : undefined);
});
classSetup.post("/quiet", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  return only(b, ["cohort"]) && classIn(b.cohort, mock(c)) ? go(c, "quiet", { cohort: b.cohort }) : no(c);
});
/** Logged with the person's record: who was put in which class is in Salesforce. */
classSetup.post("/place", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const at = only(b, ["cohort", "stamp", "person"]) ? shown(c, b) : null, person = b?.person;
  if (!at || !personIn(person, mock(c))) return no(c);
  return step(c, "class_setup.place", { record: person, detail: "emails them" }, async () => {
    const body = { ...at, person }, o = obj(mock(c) ? samplePlace(body) : await apex<unknown>(c.env, c.get("session"), "POST", "/class-setup/place", undefined, body, undefined, STEP_TIMEOUT_MS));
    if (!personIn(o.placed, true) || !same(o.placed, person)) throw new SalesforceError("upstream", "answer was for someone else");
    return c.json({ placed: person });
  }, REFUSED);
});
for (const [name, key] of [["seats", "offer"], ["emails", "on"]] as const) {
  classSetup.post(`/${name}`, requireAppWrite, async (c) => {
    const b = await jsonObject(c), on = b?.[key];
    const at = only(b, ["cohort", "stamp", key]) && typeof on === "boolean" ? shown(c, b) : null;
    return at ? go(c, name, { ...at, [key]: on }, on ? "on" : "off") : no(c);
  });
}
for (const name of ["start", "remove"] as const) {
  classSetup.post(`/${name}`, requireAppWrite, async (c) => {
    const b = await jsonObject(c);
    const at = only(b, ["cohort", "stamp"]) ? shown(c, b) : null;
    return at ? go(c, name, at) : no(c);
  });
}
