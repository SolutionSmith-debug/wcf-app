// What someone did in one week of their log, and how each lift changed (Seth, Dec 24 2026: "you should be able to open up the
// weeks and see what workouts you did and overall progression and weight"). Weight is what they lifted, never what they
// weigh. The member's own page only: staff never get reps or weight. No browser or Worker globals here.

import type { LoggedWorkout } from "./fitness";
import { sameName, timed, type Lift, type LiftSet, type PlanWeek } from "./lifting";
import { weekStart } from "./practice";

type Program = { ref: string; title: string; weeks: PlanWeek[] };
/** Against the last day before it with the same exercise. null = the first time. */
export interface LiftChange { pounds: number; reps: number }
export interface DidLift { exercise: string; sec: boolean; sets: LiftSet[]; change: LiftChange | null }
/** program null = a workout of their own, or one WCF no longer shows. */
export interface DidSession { program: string | null; week: number; day: number; lifts: DidLift[] }
export interface DidDay { date: string; workouts: LoggedWorkout[]; sessions: DidSession[] }

/** The heaviest set, and the most reps at that weight. No weight counts as 0. */
const best = (sets: LiftSet[]): LiftChange => {
  const pounds = Math.max(...sets.map((s) => s.pounds ?? 0));
  return { pounds, reps: Math.max(...sets.filter((s) => (s.pounds ?? 0) === pounds).map((s) => s.reps)) };
};
/** Exercises a program counts in seconds. */
export const secondsIn = (programs: Program[]): Set<string> =>
  new Set(programs.flatMap((p) => p.weeks.flatMap((w) => w.days.flatMap((d) => d.rows.filter((r) => timed(r.reps)).map((r) => sameName(r.exercise))))));

/** The week that starts on this Monday, day by day, latest first. */
export function weekDetail(start: string, log: LoggedWorkout[], lifts: Lift[], programs: Program[]): DidDay[] {
  const sec = secondsIn(programs), titles = new Map(programs.map((p) => [p.ref, p.title]));
  const on = (l: Lift, date: string) => l.date === date, its = lifts.filter((l) => weekStart(l.date) === start && l.sets.length > 0), done = log.filter((w) => weekStart(w.date) === start);
  return [...new Set([...its, ...done].map((x) => x.date))].sort().reverse().map((date) => {
    const sessions = new Map<string, DidSession>();
    for (const l of its.filter((x) => on(x, date)).sort((a, b) => a.week - b.week || a.day - b.day || a.slot - b.slot)) {
      const program = titles.get(l.program ?? "") ?? null, key = program === null ? "" : `${l.program} ${l.week} ${l.day}`;
      const s = sessions.get(key) ?? { program, week: l.week, day: l.day, lifts: [] };
      sessions.set(key, s);
      const had = s.lifts.find((x) => sameName(x.exercise) === sameName(l.exercise));
      if (had) had.sets = [...had.sets, ...l.sets];   // one exercise on two lines of a day: a heavy set, then lighter ones
      else s.lifts.push({ exercise: l.exercise, sec: sec.has(sameName(l.exercise)), sets: l.sets, change: null });
    }
    for (const s of sessions.values()) for (const x of s.lifts) x.change = changeSince(x.exercise, date, x.sets, lifts);
    return { date, workouts: done.filter((w) => w.date === date), sessions: [...sessions.values()] };
  });
}

function changeSince(exercise: string, date: string, sets: LiftSet[], lifts: Lift[]): LiftChange | null {
  const before = lifts.filter((l) => l.date < date && l.sets.length > 0 && sameName(l.exercise) === sameName(exercise));
  const last = before.map((l) => l.date).sort().at(-1);
  if (!last) return null;
  const now = best(sets), then = best(before.filter((l) => l.date === last).flatMap((l) => l.sets));
  return { pounds: now.pounds - then.pounds, reps: now.reps - then.reps };
}

const some = (n: number, one: string, many: string): string => `${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 })} ${Math.abs(n) === 1 ? one : many}`;
export function changeText(c: LiftChange | null, sec: boolean): string {
  if (!c) return "First time";
  if (c.pounds) return `${some(c.pounds, "lb", "lb")} ${c.pounds > 0 ? "more" : "less"}`;
  return c.reps ? `${sec ? some(c.reps, "second", "seconds") : some(c.reps, "rep", "reps")} ${c.reps > 0 ? "more" : "less"}` : "Same";
}
/** More weight, or the same weight for more reps. A machine that takes weight off counts the other way, so it is left out. */
export const wentUp = (x: Pick<DidLift, "exercise" | "change">): boolean =>
  x.change !== null && !/\bassisted\b/i.test(x.exercise) && (x.change.pounds > 0 || (x.change.pounds === 0 && x.change.reps > 0));

export interface LiftTrend { exercise: string; first: number; now: number; weeks: { start: string; pounds: number }[] }
/** Each exercise done with weight in two weeks or more: the heaviest set of each week, latest week first. The latest exercise first. */
export function liftTrends(lifts: Lift[]): LiftTrend[] {
  const by = new Map<string, { exercise: string; last: string; weeks: Map<string, number> }>();
  for (const l of [...lifts].sort((a, b) => b.date.localeCompare(a.date))) {
    const pounds = Math.max(0, ...l.sets.map((s) => s.pounds ?? 0));
    if (!pounds) continue;
    const x = by.get(sameName(l.exercise)) ?? { exercise: l.exercise, last: l.date, weeks: new Map<string, number>() };
    by.set(sameName(l.exercise), x);
    x.weeks.set(weekStart(l.date), Math.max(pounds, x.weeks.get(weekStart(l.date)) ?? 0));
  }
  return [...by.values()].filter((x) => x.weeks.size > 1).sort((a, b) => b.last.localeCompare(a.last) || a.exercise.localeCompare(b.exercise)).map((x) => {
    const weeks = [...x.weeks].map(([start, pounds]) => ({ start, pounds }));
    return { exercise: x.exercise, first: weeks.at(-1)!.pounds, now: weeks[0]!.pounds, weeks };
  });
}
