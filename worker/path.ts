// Where people drop off, for staff: how many people go from the interest form to a finished class, how long each step
// takes, how fast staff get back to people, class seats, later check-ins and service dog applications (Seth, Dec 23 2026).
//
//   GET /api/path     everything the page draws, in one answer; no parameters
//
// Salesforce (WCF_AppPath) counts as the signed-in person and leaves out any group under 5 people. The answer is built
// again here field by field, and anything under 5 people, or that doesn't add up, is dropped a second time. Counts and
// days only: no names, scores or reasons, and never the high-risk or check-in follow-ups. Never an agent tool.

import { Hono } from "hono";
import {
  DOG_LEGS, DOG_STEPS, KINDS, MIN_GROUP, PATH_LEGS, PATH_STEPS, SPEEDS, WINDOWS,
  type CheckIn, type ClassSeats, type Leg, type PathData, type PathWindow, type Quarter, type Speed, type Step, type WindowKey,
} from "../src/lib/path";
import { POINTS } from "../src/lib/progress";
import { useMock } from "./data";
import { handleSfError, requireSession } from "./guard";
import { mockMyTrack, myTrack } from "./my-track";
import { samplePath } from "./path-mock";
import { SalesforceError, apex } from "./salesforce";
import type { Env, Vars } from "./types";

type Row = Record<string, unknown>;
const obj = (x: unknown): Row => (x && typeof x === "object" && !Array.isArray(x) ? (x as Row) : {});
const list = (x: unknown, max: number): Row[] => (Array.isArray(x) ? x.slice(0, max).filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const count = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1_000_000 ? x : null);
/** How many people: 0, or enough to say. */
const enough = (x: unknown): number | null => { const n = count(x); return n === 0 || (n !== null && n >= MIN_GROUP) ? n : null; };
const day = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);

/** The four time spans, each once, in the app's order. */
function perWindow<T>(x: unknown, make: (w: Row, key: WindowKey) => T): T[] {
  const rows = list(x, 20);
  return WINDOWS.map(({ key }) => make(rows.find((r) => r.window === key) ?? {}, key));
}

function cleanSteps(x: unknown, keys: readonly { key: string }[], total: number): Step[] {
  const rows = list(x, 10);
  const steps = keys.flatMap(({ key }): Step[] => {
    const r = rows.find((i) => i.key === key) ?? {};
    const reached = count(r.reached), waiting = count(r.waiting), stopped = count(r.stopped);
    if (reached === null || waiting === null || stopped === null) return [];
    const long = waiting >= MIN_GROUP;
    return [{ key, reached, waiting, stopped, waitDays: long ? count(r.waitDays) : null, overMonth: long ? count(r.overMonth) : null }];
  });
  // Every step is there, everyone starts at the first, and whoever isn't at the next step is waiting or stopped.
  const sound = steps.length === keys.length && steps[0].reached === total
    && steps.every((s, i) => i === steps.length - 1 || s.reached - s.waiting - s.stopped === steps[i + 1].reached);
  return sound ? steps : [];
}
function cleanLeg(r: Row, key: string): Leg {
  const n = enough(r.n), low = count(r.low), median = count(r.median), high = count(r.high);
  if (n && low !== null && median !== null && high !== null && low <= median && median <= high) return { key, n, low, median, high };
  return { key, n: n === 0 ? 0 : null, low: null, median: null, high: null };
}
function cleanPath(x: unknown, steps: readonly { key: string }[], legs: readonly { key: string }[]): PathWindow[] {
  return perWindow(x, (w, key) => {
    const total = enough(w.total), rows = total ? cleanSteps(w.steps, steps, total) : [], days = list(w.legs, 10);
    if (total && !rows.length) throw new SalesforceError("upstream", "path: steps that don't add up");
    return { window: key, total, steps: rows, legs: total ? legs.map((l) => cleanLeg(days.find((i) => i.key === l.key) ?? { n: 0 }, l.key)) : [] };
  });
}
function cleanQuarter(r: Row): Quarter[] {
  const starts = day(r.starts), n = enough(r.n);
  const reached = Array.isArray(r.reached) ? r.reached.map(count) : [];
  const sound = n && reached.length === PATH_STEPS.length && reached.every((v, i) => v !== null && v <= (i ? reached[i - 1]! : n)) && reached[0] === n;
  return starts ? [{ starts, n: n === 0 ? 0 : sound ? n : null, reached: sound ? (reached as number[]) : [] }] : [];
}
function cleanSpeed(r: Row): Speed[] {
  const kind = KINDS.find((k) => k.key === r.kind)?.key, n = enough(r.n);
  if (!kind || n === 0) return [];
  const buckets = Array.isArray(r.buckets) ? r.buckets.map(count) : [];
  const sound = n && buckets.length === SPEEDS.length && buckets.every((b) => b !== null) && buckets.reduce<number>((t, b) => t + b!, 0) === n;
  return [{ kind, n: sound ? n : null, buckets: sound ? (buckets as number[]) : [], halfHours: sound ? count(r.halfHours) : null }];
}
function cleanCheckIn(r: Row): CheckIn[] {
  const p = POINTS.find((i) => i.key === r.point), asked = enough(r.asked), done = count(r.done), lapsed = count(r.lapsed);
  if (!p || p.key === "latest" || asked === 0) return [];
  if (asked === null || done === null || lapsed === null || done + lapsed > asked) return [{ point: p.key, asked: null, done: 0, lapsed: 0, days: null }];
  return [{ point: p.key, asked, done, lapsed, days: done >= MIN_GROUP ? count(r.days) : null }];
}
function cleanClass(r: Row): ClassSeats[] {
  const state = (["planned", "running", "finished"] as const).find((s) => s === r.state);
  if (!state) return [];
  const filled = enough(r.filled), finished = filled === null ? null : count(r.finished), left = filled === null ? null : count(r.left);
  return [{ name: line(r.name, 80) || "Class", starts: day(r.starts), state, capacity: count(r.capacity) || null, filled, finished: finished !== null && finished <= filled! ? finished : null, left }];
}

export function cleanPathData(x: unknown): PathData {
  const o = obj(x);
  const part = <T>(name: string, make: (p: Row) => T): T | null => {
    const p = obj(o[name]);
    if (typeof p.available !== "boolean") throw new SalesforceError("upstream", `path: unexpected answer (${name})`);
    return p.available ? make(p) : null;
  };
  return {
    asOf: typeof o.asOf === "string" && !Number.isNaN(Date.parse(o.asOf)) ? o.asOf : new Date().toISOString(),
    minGroup: MIN_GROUP, testPeople: o.testPeople === true,
    path: part("path", (p) => ({ windows: cleanPath(p.windows, PATH_STEPS, PATH_LEGS), quarters: list(p.quarters, 8).flatMap(cleanQuarter), noForm: enough(p.noForm) })),
    followUps: part("followUps", (p) => ({ windows: perWindow(p.windows, (w, window) => ({ window, kinds: list(w.kinds, 20).flatMap(cleanSpeed) })) })),
    checkIns: part("checkIns", (p) => ({ windows: perWindow(p.windows, (w, window) => ({ window, points: list(w.points, 20).flatMap(cleanCheckIn) })) })),
    seats: part("seats", (p) => {
      const classes = list(p.classes, 12).flatMap(cleanClass);
      return { classes, openSeats: classes.some((c) => c.state === "planned" && c.capacity && c.filled === null) ? null : count(p.openSeats), waiting: enough(p.waiting) };
    }),
    dogs: part("dogs", (p) => ({ windows: cleanPath(p.windows, DOG_STEPS, DOG_LEGS), unknownStage: enough(p.unknownStage) })),
  };
}

export const path = new Hono<{ Bindings: Env; Variables: Vars }>();
path.use("*", requireSession);

path.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const mock = useMock(c.env, c.req.url);
    const d = cleanPathData(mock ? samplePath(mockMyTrack(c.env).track) : await apex<unknown>(c.env, c.get("session"), "GET", "/path/steps"));
    // A sandbox has too few test people to fill the page, so it also gets the made-up figures to show it with.
    if (d.testPeople) d.sample = cleanPathData(samplePath((await myTrack(c)).track));
    return c.json(d);
  } catch (e) {
    return handleSfError(c, e);
  }
});
