// Workouts members build themselves (Seth, Dec 23 2026: "a workout builder for each person where they can share it with
// other users or in posts"). Shared by the Worker (worker/workouts.ts, forum.ts, messages.ts) and the pages. No browser
// or Worker globals here.
//
// A workout is a name and up to 15 exercises: sets, reps, rest and a note each. It is the member's own until they share
// it. Sharing puts a copy of the plan, as it is that moment, on one community post or one private message: never what
// they logged. The community's own rules then decide who sees that post or message, and what a report does.

import { cleanLine } from "./forum";
import { LIFT_MAX, PLAN_MAX, sameName, slugOf, type LiftSet, type PlanDay } from "./lifting";

/** The same limits as WCF_MemberWorkouts (Salesforce). */
export const BUILT_MAX = { title: 60, rows: PLAN_MAX.rows, saved: 30 } as const;

export interface BuiltRow { exercise: string; sets: number; reps: string; rest: string | null; note: string | null }
export interface BuiltWorkout { title: string; rows: BuiltRow[] }
/** ref is an opaque handle for this member only. */
export interface MyWorkout extends BuiltWorkout { ref: string }
/** What they logged for one line of one of their workouts, on one day. */
export interface BuiltLift { workout: string; slot: number; exercise: string; date: string; sets: LiftSet[] }
export type BuiltLiftInput = BuiltLift;
/** GET /api/member/workouts */
export interface MyWorkouts { workouts: MyWorkout[]; lifts: BuiltLift[] }

/** One line of text with no "|" in it: that is what keeps the parts apart where it is saved. */
const cell = (x: unknown, max: number): string | null => cleanLine(typeof x === "string" ? x.replace(/\|/g, "/") : x, max);

/** A workout from the form, or null when any part of it can't be saved as it is. Every part is checked, and nothing else is let in. */
export function cleanWorkout(title: unknown, rows: unknown): BuiltWorkout | null {
  const name = cleanLine(title, BUILT_MAX.title);
  if (!name || !slugOf(name) || !Array.isArray(rows) || rows.length < 1 || rows.length > BUILT_MAX.rows) return null;
  const out: BuiltRow[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object" || Object.keys(raw).some((k) => !["exercise", "sets", "reps", "rest", "note"].includes(k))) return null;
    const r = raw as Record<string, unknown>, blank = (x: unknown) => x === null || x === undefined || x === "";
    const exercise = cell(r.exercise, LIFT_MAX.name), reps = cell(r.reps, PLAN_MAX.cell);
    const rest = blank(r.rest) ? null : cell(r.rest, PLAN_MAX.cell), note = blank(r.note) ? null : cell(r.note, PLAN_MAX.note);
    if (!exercise || !reps || (!blank(r.rest) && !rest) || (!blank(r.note) && !note)) return null;
    if (typeof r.sets !== "number" || !Number.isInteger(r.sets) || r.sets < 1 || r.sets > LIFT_MAX.sets) return null;
    out.push({ exercise, sets: r.sets, reps, rest, note });
  }
  return { title: name, rows: out };
}

/** The exercises as they are kept: one line each, "Goblet squat | 3 | 10 | 1 min | Slow on the way down". */
export const packRows = (rows: BuiltRow[]): string => rows.map((r) => [r.exercise, r.sets, r.reps, r.rest ?? "", r.note ?? ""].join(" | ")).join("\n");
export function readRows(title: unknown, text: unknown): BuiltWorkout | null {
  if (typeof text !== "string" || !text) return null;
  return cleanWorkout(title, text.split(/\r?\n/).map((l) => {
    const [exercise, sets, reps, rest, note] = l.split("|").map((x) => x.trim());
    return { exercise, sets: Number(sets || NaN), reps, rest, note };
  }));
}
/** The copy on a post or a message: its name on the first line, then its exercises. */
export const packShared = (w: BuiltWorkout): string => `${w.title}\n${packRows(w.rows)}`;
export function readShared(text: unknown): BuiltWorkout | null {
  if (typeof text !== "string") return null;
  const at = text.indexOf("\n");
  return at < 0 ? null : readRows(text.slice(0, at), text.slice(at + 1));
}

/** The same table WCF's programs use. */
export const asDay = (w: BuiltWorkout): PlanDay => ({ name: w.title, rows: w.rows.map((r) => ({ ...r, pair: null, hard: null })) });

/** What they logged for one line on one day. A line that is another exercise now starts empty. */
export const builtLiftOn = (lifts: BuiltLift[], workout: string, slot: number, exercise: string, date: string): BuiltLift | undefined =>
  lifts.find((l) => l.workout === workout && l.slot === slot && l.date === date && sameName(l.exercise) === sameName(exercise));

export const MINE_HREF = "/member/fitness/mine";
export const BUILD_HREF = "/member/fitness/build";
export const builtHref = (title: string, slot?: number): string => [MINE_HREF, slugOf(title), slot].filter((x) => x !== undefined).join("/");
export const editHref = (title: string): string => `${BUILD_HREF}/${slugOf(title)}`;

/** Where an address points: the list, one workout, one exercise in it, or the builder (build true; workout = the one being changed). */
export interface MinePlace { workout?: string; slot?: number; build?: boolean }
export function mineAddress(path: string): MinePlace | null {
  const m = /^\/member\/fitness\/(mine|build)(?:\/([a-z0-9-]{1,80})(?:\/([1-9]\d?))?)?$/.exec(path);
  if (!m || (m[1] === "build" && m[3])) return null;
  return { ...(m[2] ? { workout: m[2] } : {}), ...(m[3] ? { slot: Number(m[3]) } : {}), ...(m[1] === "build" ? { build: true } : {}) };
}
