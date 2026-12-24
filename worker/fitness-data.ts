// What both sides of the Fitness page share: its switch, and shaping what WCF wrote (a workout, challenge, recipe, lifting program or exercise) from Salesforce.

import { useMock } from "./data";
import { line, list, obj } from "./donor-data";
import { SalesforceError } from "./salesforce";
import type { Env } from "./types";
import { isDay } from "../src/lib/donor-pages";
import { EFFORTS, FITNESS_KINDS, GOAL_TYPES, ITEM_MAX, areaOf, type FitnessWords } from "../src/lib/fitness";
import { PLAN_MAX, isVideo, readPlan, tidyPlan } from "../src/lib/lifting";

/**
 * Off = the Fitness page isn't in the app: no menu item, and its member routes answer 503. Set MEMBER_FITNESS to "1" only
 * once WCF_Fitness, WCF_MemberFitness, WCF_AppFitness and their objects are in that org. Staff can write workouts,
 * challenges and recipes before then. Always on with sample data on localhost.
 */
export const fitnessOpen = (env: Env, url: string): boolean => useMock(env, url) || env.MEMBER_FITNESS === "1";

export const wholeIn = (x: unknown, max: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= max ? x : null);
export const lines = (x: unknown, max: number): string[] => (Array.isArray(x) ? x.slice(0, ITEM_MAX.rows).flatMap((s) => line(s, max) ?? []) : []);
export const activityList = (x: unknown): string[] => (Array.isArray(x) ? x.slice(0, 50).flatMap((s) => line(s, 60) ?? []) : []);
export { list, obj };

/** A program's plan: plain lines of text, kept only when the app can read it. */
function planText(x: unknown): string | null {
  if (typeof x !== "string" || x.length > PLAN_MAX.chars * 1.1) return null;
  const s = tidyPlan(x.replace(/[^\P{Cc}\n\t]/gu, ""));
  return readPlan(s).problems.length ? null : s;
}
/** One item, field by field. Null when it can't be shown: no name, a challenge without its rules, or a program without its plan. */
export function shapeItem(raw: unknown): FitnessWords | null {
  const o = obj(raw), kind = FITNESS_KINDS.find((k) => k === o.kind), title = line(o.title, ITEM_MAX.title);
  if (!kind || !title) return null;
  const c = kind === "Challenge", x = kind === "Exercise";
  const i: FitnessWords = {
    kind, title, about: line(o.about, ITEM_MAX.about) ?? "", activity: x ? areaOf(o.activity) : kind === "Recipe" ? null : line(o.activity, 60),
    minutes: c || x ? null : wholeIn(o.minutes, ITEM_MAX.minutes), level: kind === "Workout" || kind === "Program" ? EFFORTS.find((l) => l === o.level) ?? null : null,
    needs: c ? [] : lines(o.needs, ITEM_MAX.need), steps: c ? [] : lines(o.steps, ITEM_MAX.step), serves: kind === "Recipe" ? wholeIn(o.serves, ITEM_MAX.serves) : null,
    goalType: c ? GOAL_TYPES.find((g) => g === o.goalType) ?? null : null, goal: c ? wholeIn(o.goal, ITEM_MAX.goal) : null,
    plan: kind === "Program" ? planText(o.plan) : null, watch: x ? lines(o.watch, ITEM_MAX.step) : [], swap: x ? line(o.swap, ITEM_MAX.swap) : null,
    video: x && isVideo(o.video) ? o.video : null, also: x ? lines(o.also, ITEM_MAX.also) : [],
    starts: c && isDay(o.starts) ? o.starts : null, ends: c && isDay(o.ends) ? o.ends : null,
  };
  return (c && (!i.goalType || !i.goal || !i.starts || !i.ends)) || (kind === "Program" && !i.plan) ? null : i;
}
export const unreadable = (what: string) => new SalesforceError("upstream", `could not read ${what}`);
