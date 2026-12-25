// The weight to aim for on one line of a lifting program (Seth, Dec 24 2026: "with the workouts that have known increases from
// week to week, we should have those auto-filled so people can see what weight they could be or should be targeting and then
// change it to what they actually do"). Used by the member pages only. No browser or Worker globals here.
//
// A target comes from two things and nothing else: what this member lifted on this exercise earlier in this program, and
// what the program itself says about the next time. That is its percentages, or a step such as "When you get every rep, add
// 5 pounds next time". With nothing to go by there is no number: the member picks the first weight. A target is never saved
// by itself and never counts as something they did.

import { liftAt, sameName, type Lift, type LiftSet, type PlanRow, type PlanWeek } from "./lifting";

/** pounds: one for each set of the line, null where last time had no weight. null = no number, and why says so. */
export interface Target { pounds: (number | null)[] | null; why: string }
export interface TargetProgram { ref: string; steps: string[]; weeks: PlanWeek[] }

/** After this many days away, a target never goes up. */
export const AWAY_DAYS = 28;
/** No target above this part of someone's best, or for a single: that is a test, not a step up. */
const TEST_PERCENT = 90;
/** Adding more than this part of the weight at once is a big jump, as 5 pounds is on a 15-pound curl. */
const BIG_JUMP = 0.15;

/** "70%" is 70, "75-80%, RPE 8" is the middle, 77.5. */
export function percentOf(hard: string | null): number | null {
  const m = /(\d{2,3}(?:\.\d)?)(?:\s*[-–]\s*(\d{2,3}(?:\.\d)?))?\s*%/.exec(hard ?? "");
  return m ? (Number(m[1]) + Number(m[2] ?? m[1])) / 2 : null;
}
/** How hard a line is, on the RPE scale. "Stop 3 short" is RPE 7. */
function effortOf(hard: string | null): number | null {
  const rpe = /\bRPE\s*(\d{1,2}(?:\.5)?)/i.exec(hard ?? ""), short = /\bstop\s+(\d)\s+short\b/i.exec(hard ?? "");
  return rpe ? Number(rpe[1]) : short ? 10 - Number(short[1]) : null;
}
const isEasy = (r: PlanRow): boolean => /^easy\b/i.test(r.hard ?? "");
/** The most reps a line asks for: 10 for "8-10". null when it has no number, such as "As many as you can". */
function mostReps(reps: string): number | null {
  const m = /(\d+)(?:\s*[-–]\s*(\d+))?/.exec(reps);
  return m ? Number(m[2] ?? m[1]) : null;
}
/** What the program says to add once every rep is done: pounds, "some" when it gives no number, or null when it says nothing. */
export function increaseOf(steps: string[]): number | "some" | null {
  const step = steps.find((s) => /\bevery rep\b/i.test(s) && /\badd\b/i.test(s));
  if (!step) return null;
  const n = Number(/\badd\s+(\d{1,2}(?:\.5)?)\s*(?:pounds?|lbs?)\b/i.exec(step)?.[1]);
  return n > 0 && n <= 20 ? n : "some";
}

const lb = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const top = (sets: LiftSet[]): number => Math.max(...sets.map((s) => s.pounds ?? 0));
/** The nearest weight a bar can be loaded to. Always rounding down would lose a few pounds more each week. */
const loadable = (n: number): number => { const by = n >= 45 ? 5 : 2.5; return Math.round(n / by) * by; };
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** What they did on this exercise on earlier lines of the program, this time through, each with the line it was for. Latest first. */
function earlier(p: TargetProgram, lifts: Lift[], week: number, day: number, slot: number, exercise: string): { lift: Lift; row: PlanRow }[] {
  const at = (w: number, d: number, s: number) => w * 10_000 + d * 100 + s;
  return p.weeks.flatMap((w, i) => w.days.flatMap((d, j) => d.rows.flatMap((row, k) => {
    if (sameName(row.exercise) !== sameName(exercise) || at(i + 1, j + 1, k + 1) >= at(week, day, slot)) return [];
    const lift = liftAt(lifts, p.ref, i + 1, j + 1, k + 1, row.exercise);
    return lift ? [{ lift, row }] : [];
  }))).reverse().sort((a, b) => b.lift.date.localeCompare(a.lift.date));
}

/** The target for one line, or null when weight says nothing there: no weight last time, or a machine that takes weight off. */
export function targetFor(p: TargetProgram, lifts: Lift[], week: number, day: number, slot: number, today: string): Target | null {
  const row = p.weeks[week - 1]?.days[day - 1]?.rows[slot - 1];
  if (!row || /\bassisted\b/i.test(row.exercise)) return null;
  const percent = percentOf(row.hard), reps = mostReps(row.reps);
  if ((percent !== null && (percent > TEST_PERCENT || reps === null)) || (reps === 1 && !/\bsec/i.test(row.reps)))
    return { pounds: null, why: "This one tests how much you can lift, so there is no target. Work up slowly, with a spotter, and stop when your form goes." };

  const before = earlier(p, lifts, week, day, slot, row.exercise);
  const first: Target = { pounds: null, why: "Nothing to go by yet in this program. Pick a weight you can do for every rep with a few to spare. Your next target starts from it." };
  if (!before.length) return first;
  const each = (from: LiftSet[], f: (n: number) => number) => Array.from({ length: row.sets }, (_, k) => {
    const n = (from[k] ?? from.at(-1)!).pounds;
    return n === null ? null : f(n);
  });
  const every = (x: { lift: Lift; row: PlanRow }) => {
    const want = mostReps(x.row.reps);
    return want !== null && x.lift.sets.length >= x.row.sets && x.lift.sets.every((s) => s.reps >= want);
  };
  const away = (x: { lift: Lift }) => daysBetween(x.lift.date, today) > AWAY_DAYS;
  const AWAY = "It has been a while, so this is no more than last time. Go lighter if you need to.";

  if (percent !== null) {
    const base = before.find((x) => percentOf(x.row.hard) !== null);
    if (!base) return first;
    const was = percentOf(base.row.hard)!, had = top(base.lift.sets);
    if (!had) return null;
    const up = percent > was, hold = up && (away(base) || !every(base));
    const pounds = each(base.lift.sets, (n) => (hold || percent === was ? n : up ? Math.max(n, loadable((n * percent) / was)) : loadable((n * percent) / was)));
    if (hold) return { pounds, why: away(base) ? AWAY : `The same ${lb(had)} lb as last time. Get every rep, then go up.` };
    return { pounds, why: percent === was ? `The program stays at ${lb(percent)}%, so this is what you did last time.` : `The program goes from ${lb(was)}% to ${lb(percent)}%. This is worked out from the ${lb(had)} lb you did at ${lb(was)}%.` };
  }

  // Lighter weeks are never what a harder one starts from.
  const worked = before.filter((x) => !isEasy(x.row) && percentOf(x.row.hard) === null);
  if (isEasy(row)) {
    const base = worked[0], had = base ? top(base.lift.sets) : 0;
    if (!base) return first;
    if (!had) return null;
    if (/\btwo[- ]thirds\b/i.test(row.note ?? "")) return { pounds: each(base.lift.sets, (n) => loadable((n * 2) / 3)), why: `Lighter on purpose: about two thirds of your ${lb(had)} lb.` };
    return { pounds: null, why: `Lighter on purpose. Use less than the ${lb(had)} lb you did before.` };
  }
  const effort = effortOf(row.hard), level = (x: { row: PlanRow }) => effortOf(x.row.hard) ?? effort ?? 0;
  // Up to a third more reps can start from the same weight. More than that needs a lighter one, and the program doesn't say how much.
  const fits = worked.filter((x) => { const r = mostReps(x.row.reps); return reps === null || r === null || reps <= (r * 4) / 3; });
  const able = fits.filter((x) => effort === null || level(x) <= effort);
  // The latest, unless an earlier one that was just as hard was heavier: an easier week in between is not a step back.
  const same = able.find((x) => level(x) === effort), base = same && top(same.lift.sets) > top(able[0]!.lift.sets) ? same : able[0];
  if (!base) {
    const had = worked[0] ? top(worked[0].lift.sets) : 0;
    if (!worked[0]) return first;
    return had ? { pounds: null, why: `${fits.length ? "Easier" : "More reps"} than last time, so use less than the ${lb(had)} lb you did.` } : null;
  }
  const had = top(base.lift.sets), add = increaseOf(p.steps), most = mostReps(base.row.reps);
  if (!had) return null;
  const keep = (why: string): Target => ({ pounds: each(base.lift.sets, (n) => n), why });
  if (away(base)) return keep(AWAY);
  if (add === null) return keep("What you did last time.");
  if (!every(base)) return keep(`The same ${lb(had)} lb as last time. Get every rep, then go up.`);
  if (reps !== null && most !== null && reps > most) return keep(`The same ${lb(had)} lb as last time, now for more reps.`);
  if (add === "some") return keep("What you did last time. You got every rep, so add a little if it feels right.");
  if (add > had * BIG_JUMP) return keep(`What you did last time. You got every rep, so add the smallest weight you have. ${lb(add)} pounds is a big jump here.`);
  return { pounds: each(base.lift.sets, (n) => n + add), why: `You got every rep at ${lb(had)} lb last time, and this program adds ${lb(add)} pounds when you do.` };
}

/** "100 lb", or "45, 95, 135 lb" when the sets differ. "" when there is no number. */
export function poundsText(pounds: (number | null)[] | null): string {
  const all = (pounds ?? []).map((n) => (n === null ? "0" : lb(n)));
  return !pounds?.some((n) => n !== null) ? "" : `${new Set(all).size === 1 ? all[0] : all.join(", ")}\u00a0lb`;
}
