// What a member may log for an exercise, checked the same way for WCF's programs (fitness.ts) and their own workouts (workouts.ts).
import { obj } from "./fitness-data";
import { BACK_DAYS } from "../src/lib/fitness";
import { LIFT_MAX, setsOk, type LiftSet } from "../src/lib/lifting";

/** The first day a workout can still be logged on. */
export const firstDay = (today: string): string => new Date(Date.parse(`${today}T12:00:00Z`) - BACK_DAYS * 86_400_000).toISOString().slice(0, 10);

export const setsIn = (x: unknown): LiftSet[] | null => {
  if (!Array.isArray(x) || x.length > LIFT_MAX.sets) return null;
  const sets = x.map((s) => obj(s));
  return sets.every((s) => Object.keys(s).length === 2 && typeof s.reps === "number" && (s.pounds === null || typeof s.pounds === "number")) && setsOk(sets as unknown as LiftSet[]) ? (sets as unknown as LiftSet[]) : null;
};
