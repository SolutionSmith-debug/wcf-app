// WCF's workouts and lifting programs a member added to My workouts (Seth, Dec 25 2026: "click a button to move it to your
// workouts, and then it's tracked under that tab, so you can see what days of the week you need to go, what exercises you're
// going to be doing ... and see your progress"). Shared by the Worker and the pages. No browser or Worker globals here.
//
// Only the days of the week are kept. What comes next and how far along they are is worked out here from what they logged:
// a program waits for them, so a day that went by without a workout is never called missed.

import type { FitnessItem, LoggedWorkout } from "./fitness";
import { nextDay, sameName, timed, type Lift, type LiftSet, type PlanRow, type PlanWeek, type ProgramText } from "./lifting";
import { weekStart } from "./practice";

/** 1 is Monday, 7 is Sunday. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
/** The days in order, each once, or null. */
export const cleanDays = (x: unknown): number[] | null =>
  Array.isArray(x) && x.length <= 7 && x.every((d) => Number.isInteger(d) && d >= 1 && d <= 7) && new Set(x).size === x.length ? [...(x as number[])].sort() : null;
/** How they are kept in Salesforce: "135". */
export const packDays = (days: number[]): string => days.join("");
export const unpackDays = (x: unknown): number[] | null => (typeof x === "string" && /^[1-7]{1,7}$/.test(x) ? cleanDays([...x].map(Number)) : null);

/** Days to start from, with rest between them where there is room. The member changes them as they like. */
export const suggestDays = (n: number): number[] => [[1], [1, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6, 7]][Math.min(7, Math.max(1, n)) - 1]!;
/** A program's own number of days a week; two for a single workout. */
export const daysFor = (weeks: PlanWeek[] | null): number[] => suggestDays(weeks ? Math.max(...weeks.map((w) => w.days.length)) : 2);
/** "Monday, Wednesday and Friday" */
export function daysText(days: number[]): string {
  if (days.length === 7) return "Every day";
  const names = days.map((d) => WEEKDAYS[d - 1]!);
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const DAY = 86_400_000;
const plus = (date: string, n: number): string => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const weekdayOf = (date: string): number => new Date(`${date}T12:00:00Z`).getUTCDay() || 7;

type Program = Pick<ProgramText, "ref" | "title" | "days"> & { weeks: PlanWeek[] };
type Workout = Pick<FitnessItem, "ref" | "title" | "days">;

/** One workout on one day. at = which day of a program; logged of all = how many of its exercises have sets. */
export interface Session { date: string; ref: string; title: string; done: boolean; at: { week: number; day: number; name: string; exercises: string[]; logged: number } | null }

/** Each day of the program they logged something for, this time through, on the last date they did. */
function logged(p: Program, lifts: Lift[]): Session[] {
  return p.weeks.flatMap((w, i) => w.days.flatMap((d, j) => {
    const its = lifts.filter((l) => l.now && l.program === p.ref && l.week === i + 1 && l.day === j + 1 && sameName(d.rows[l.slot - 1]?.exercise ?? "") === sameName(l.exercise));
    if (!its.length) return [];
    return [{ ...session(p, i + 1, j + 1, its.map((l) => l.date).sort().at(-1)!), done: true, at: { ...session(p, i + 1, j + 1, "").at!, logged: new Set(its.map((l) => l.slot)).size } }];
  }));
}
function session(p: Program, week: number, day: number, date: string): Session {
  const d = p.weeks[week - 1]!.days[day - 1]!;
  return { date, ref: p.ref, title: p.title, done: false, at: { week, day, name: d.name, exercises: d.rows.map((r) => r.exercise), logged: 0 } };
}

/** What they did of a program this week, and its next days, each on the next of their weekdays. */
function programDays(p: Program, lifts: Lift[], today: string, until: string): Session[] {
  const past = logged(p, lifts), next = nextDay(p, lifts), out = past.filter((s) => s.date >= weekStart(today));
  if (!next) return out;
  const all = p.weeks.flatMap((w, i) => w.days.map((_, j) => [i + 1, j + 1] as const));
  let k = all.findIndex(([w, d]) => w === next.week && d === next.day);
  for (let date = today; date <= until && k < all.length; date = plus(date, 1)) {
    if (p.days!.includes(weekdayOf(date)) && !past.some((s) => s.date === date)) out.push(session(p, all[k]![0], all[k++]![1], date));
  }
  return out;
}
function workoutDays(w: Workout, log: LoggedWorkout[], today: string, until: string): Session[] {
  const did = new Set(log.filter((l) => l.workout === w.title && l.date >= weekStart(today)).map((l) => l.date));
  const out: Session[] = [...did].map((date) => ({ date, ref: w.ref, title: w.title, done: true, at: null }));
  for (let date = today; date <= until; date = plus(date, 1)) if (w.days!.includes(weekdayOf(date)) && !did.has(date)) out.push({ date, ref: w.ref, title: w.title, done: false, at: null });
  return out;
}

/** This week, Monday to Sunday: what they did, and what is still to come. next = the first one after this week. */
export function myWeek(programs: Program[], workouts: Workout[], lifts: Lift[], log: LoggedWorkout[], today: string): { sessions: Session[]; next: Session | null } {
  const sunday = plus(weekStart(today), 6), until = plus(sunday, 7);
  const all = [...programs.filter((p) => p.days).flatMap((p) => programDays(p, lifts, today, until)), ...workouts.filter((w) => w.days).flatMap((w) => workoutDays(w, log, today, until))]
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  return { sessions: all.filter((s) => s.date <= sunday), next: all.find((s) => s.date > sunday) ?? null };
}

/** Days of the program with something logged, of all its days. */
export const programDone = (p: Program, lifts: Lift[]): { done: number; all: number } => ({ done: logged(p, lifts).length, all: p.weeks.reduce((n, w) => n + w.days.length, 0) });

export interface ThenNow { exercise: string; sec: boolean; first: { date: string; sets: LiftSet[] }; last: { date: string; sets: LiftSet[] } }
/** Each exercise of the program they logged on two days or more, this time through: the first time and the latest, latest first. */
export function thenAndNow(p: Program, lifts: Lift[]): ThenNow[] {
  const by = new Map<string, Lift[]>();
  for (const l of lifts) if (l.now && l.program === p.ref) by.set(sameName(l.exercise), [...(by.get(sameName(l.exercise)) ?? []), l]);
  const row = (l: Lift): PlanRow | undefined => p.weeks[l.week - 1]?.days[l.day - 1]?.rows[l.slot - 1];
  return [...by.values()].flatMap((all) => {
    const [first, ...rest] = [...all].sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week || a.day - b.day), last = rest.at(-1);
    return last && last.date > first!.date ? [{ exercise: last.exercise, sec: timed(row(last)?.reps ?? ""), first: { date: first!.date, sets: first!.sets }, last: { date: last.date, sets: last.sets } }] : [];
  }).sort((a, b) => b.last.date.localeCompare(a.last.date));
}
