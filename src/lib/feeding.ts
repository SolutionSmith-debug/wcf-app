// The feeding tracker: a dog's feeding plan, its daily log, how it went over time, and what the food costs. Shared by the Worker
// (worker/feeding.ts) and the pages, so both use the same rules. No browser or Worker globals here.
//
// The sums and the limits are those of WCF's own tracker workbook (Seth, Dec 30 2026) and of the workbook of rules for this app
// (Seth, Dec 31 2026), which is the stricter one: where the two differ it wins, so an amount is held back rather than shown with a
// warning. test/feeding.test.ts holds both against their numbers. Everything is worked out from what the person typed: it's a
// starting point to take to a vet, and the pages say so.
// Never fill in a number nobody typed, name a brand, or suggest a change to what a dog eats. The energy formula, 70 x kg^0.75, is
// the usual one for a dog at rest.

import { daysApart, plusDays } from "./dog-health";
import { RAW_KINDS, type FoodItem, type FoodStatus, type MainKind } from "./dog-foods";

export const STAGES = ["Neonate", "Weaning", "Puppy under 4 months", "Puppy 4 months or older", "Adolescent", "Adult working dog", "Mature adult", "Senior", "Breeding or nursing"] as const;
export type Stage = (typeof STAGES)[number];
export const MUSCLES = ["Normal", "Mild loss", "Moderate loss", "Severe loss"] as const;
export const APPETITES = ["Normal", "Increased", "Reduced", "None"] as const;
export const RECOVERIES = ["Normal", "Slow", "Poor"] as const;
/** What each number on the stool scale looks like. */
export const STOOLS = ["Very hard and dry", "Formed", "Formed", "Soft but formed", "Very soft", "No shape", "Watery"] as const;
export const UNITS = ["g", "oz wt", "lb wt", "mL", "fl oz", "count"] as const;
export type Unit = (typeof UNITS)[number];
export const UNIT_WORDS: Record<Unit, string> = { g: "grams", "oz wt": "ounces (weight)", "lb wt": "pounds", mL: "milliliters", "fl oz": "fluid ounces", count: "pieces" };

export const LB_PER_KG = 2.20462262, G_PER_OZ = 28.349523125, G_PER_LB = 453.59237;
/** Treats, toppers and supplements from this share of the day's calories on are worth a vet's look. */
export const EXTRAS_SHARE = 0.1;
/** A day's calories inside this band of the target count as on target. */
export const NEAR_TARGET = [0.9, 1.1] as const;
export const REVIEW_DAYS = 30;
/** What the review can look back over. */
export const SPANS = [7, 30, 90] as const;
export type Span = (typeof SPANS)[number];
export const FOOD_MAX = 120, SUPPLEMENT_MAX = 300, VET_MAX = 300, NOTE_MAX = 500, MEALS_MAX = 8, ENTRIES_MAX = 24;
export const WORKLOADS = ["Rest", "Routine", "Working", "Heavy", "Recovery"] as const;
/** How far back a day can be logged, and how many the pages get. */
export const LOG_BACK_DAYS = 120;
export const PRODUCTS_MAX = 12, DOGS_MAX = 200, REVIEW_MAX = 366;

/** A plan as it is typed. null = left blank. */
export interface FeedingPlan {
  startsOn: string | null;
  stage: Stage | null;
  weightLb: number | null;
  goalLb: number | null;
  /** The weight a vet said to work from, when it isn't the dog's own. */
  vetWeightLb: number | null;
  body: number | null;
  muscle: (typeof MUSCLES)[number] | null;
  /** How much the dog works, for whoever reads the plan. It never picks an energy factor. */
  workload: (typeof WORKLOADS)[number] | null;
  factor: number | null;
  vetKcal: number | null;
  food: string | null;
  /** The food in WCF's library and the version of its label these numbers were copied from. null = typed by hand. */
  foodRef: string | null;
  foodKind: MainKind | null;
  /** The label says it's complete and balanced for this dog's life stage. */
  complete: boolean | null;
  foodKcalKg: number | null;
  meals: number | null;
  /** When the meals are, "07:00,17:30". */
  times: string | null;
  supplementKcal: number | null;
  supplement: string | null;
  otherKcalKg: number | null;
  treatOne: string | null;
  treatOneRef: string | null;
  treatOneG: number | null;
  treatOneKcalKg: number | null;
  /** true = it comes out of the main food already weighed, so it isn't counted again. */
  treatOneInMain: boolean | null;
  treatTwo: string | null;
  treatTwoRef: string | null;
  treatTwoG: number | null;
  treatTwoKcalKg: number | null;
  treatTwoInMain: boolean | null;
  rewardKcal: number | null;
  vet: string | null;
  /** The day a vet looked at this plan, as the person typed it. */
  vetOn: string | null;
}
export const BLANK_PLAN: FeedingPlan = {
  startsOn: null, stage: null, weightLb: null, goalLb: null, vetWeightLb: null, body: null, muscle: null, workload: null, factor: null, vetKcal: null,
  food: null, foodRef: null, foodKind: null, complete: null, foodKcalKg: null, meals: null, times: null, supplementKcal: null, supplement: null, otherKcalKg: null,
  treatOne: null, treatOneRef: null, treatOneG: null, treatOneKcalKg: null, treatOneInMain: null, treatTwo: null, treatTwoRef: null, treatTwoG: null, treatTwoKcalKg: null, treatTwoInMain: null,
  rewardKcal: null, vet: null, vetOn: null,
};

/** One feeding: main food by weight, or something else by its calories. key: made by the page, so the same press never adds it twice. */
export interface Entry { key: string; at: string; kind: "main" | "extra"; name: string | null; grams: number | null; kcal: number | null; /** Left in the bowl, in grams. It isn't in grams. */ left: number | null }
export const BLANK_ENTRY: Entry = { key: "", at: "", kind: "main", name: null, grams: null, kcal: null, left: null };
export interface FeedingDay {
  day: string;
  /** Each feeding, when the day is logged one at a time. Then mainG and extraKcal are their sums. */
  entries: Entry[];
  /** More may come: nobody has said that's everything, so the day isn't held against the target yet. */
  open: boolean;
  mainG: number | null;
  extraKcal: number | null;
  /** The plan's target and the food's calories when the day was saved, so a later plan never changes a day that is over. */
  targetKcal: number | null;
  foodKcalKg: number | null;
  water: boolean | null;
  stool: number | null;
  appetite: (typeof APPETITES)[number] | null;
  activityMin: number | null;
  recovery: (typeof RECOVERIES)[number] | null;
  weightLb: number | null;
  body: number | null;
  muscle: (typeof MUSCLES)[number] | null;
  note: string | null;
}
export const BLANK_DAY: Omit<FeedingDay, "day" | "entries" | "open"> = {
  mainG: null, extraKcal: null, targetKcal: null, foodKcalKg: null, water: null, stool: null, appetite: null, activityMin: null, recovery: null, weightLb: null, body: null, muscle: null, note: null,
};

/** Which part of the plan a product is, so its daily amount can come from there. */
export const SOURCES = ["main", "treatOne", "treatTwo", "other"] as const;
export type Source = (typeof SOURCES)[number];
export interface Product { source: Source; name: string | null; unit: Unit; pack: number | null; price: number | null; daily: number | null; used: number | null;
  /** From the label: how many days it keeps once opened. */
  openDays: number | null;
  /** At home on the day it was counted: packages not opened, and what is left in the open one. */
  sealed: number | null; left: number | null; openedOn: string | null }
/** countedOn: the day of what is at home. */
export interface Supplies { dogs: number; days: number; countedOn: string | null; products: Product[] }

/** Earlier plans, as one line each. */
export interface PlanLine { startsOn: string; food: string | null; kcal: number | null; mainG: number | null }

/** What WCF said about a plan. A plan changed afterwards has none: it isn't the one they looked at. */
export const REVIEWS = ["Reviewed", "Changes needed", "On hold"] as const;
export type Review = (typeof REVIEWS)[number];
/** What happened to a plan. by: for staff only. */
export interface Step { what: Review | "Asked" | "Changed"; at: string; by: string | null; note: string | null; vet: string | null; vetOn: string | null; kcal: number | null; mainG: number | null }
export interface PlanReview { state: Review | null; /** Waiting for WCF since. */ askedOn: string | null; steps: Step[] }
export const NO_REVIEW: PlanReview = { state: null, askedOn: null, steps: [] };

/** One dog's tracker, as one keeper filled it in: a handler, or WCF. days: newest first. */
export interface FeedingBook {
  plan: FeedingPlan | null;
  /** Which copy of which plan this is. A change names it, so nobody saves over what someone else has changed since. */
  copy: string | null;
  review: PlanReview;
  earlier: PlanLine[];
  days: FeedingDay[];
  supplies: Supplies | null;
}
export interface MemberFeeding { dogs: ({ ref: string; name: string } & FeedingBook)[]; /** Foods to pick from, and any other one a plan names. */ foods: FoodItem[] }
export interface StaffFeeding {
  id: string;
  name: string;
  mayChange: boolean;
  wcf: FeedingBook;
  foods: FoodItem[];
  /** What each handler kept for this dog. Never what they paid. */
  handlers: ({ personId: string; name: string; now: boolean; /** This staff member's own dog: someone else looks at that plan. */ own: boolean } & Omit<FeedingBook, "supplies">)[];
}

// ── what may be typed ────────────────────────────────────────────────────────

export interface Limit { min: number; max: number; whole?: boolean; what: string }
const WEIGHT = { min: 1, max: 300 }, DENSITY = { min: 100, max: 10_000 }, KCAL = { min: 0, max: 25_000 }, GRAMS = { min: 0, max: 15_000 };
type NumberKeys<T> = { [K in keyof T]-?: number | null extends T[K] ? (T[K] extends number | null ? K : never) : never }[keyof T];
export const PLAN_LIMITS: Record<NumberKeys<FeedingPlan>, Limit> = {
  weightLb: { ...WEIGHT, what: "The weight" }, goalLb: { ...WEIGHT, what: "The goal weight" }, vetWeightLb: { ...WEIGHT, what: "The weight from the vet" },
  body: { min: 1, max: 9, whole: true, what: "Body condition" }, factor: { min: 0.5, max: 10, what: "The energy factor" }, vetKcal: { min: 1, max: 25_000, what: "The vet's calories a day" },
  foodKcalKg: { ...DENSITY, what: "The main food's calories in a kilogram" }, meals: { min: 1, max: MEALS_MAX, whole: true, what: "Meals a day" },
  supplementKcal: { ...KCAL, what: "Supplement and topper calories" }, otherKcalKg: { ...DENSITY, what: "The other food's calories in a kilogram" },
  treatOneG: { ...GRAMS, what: "Training food 1" }, treatOneKcalKg: { ...DENSITY, what: "Training food 1's calories in a kilogram" },
  treatTwoG: { ...GRAMS, what: "Training food 2" }, treatTwoKcalKg: { ...DENSITY, what: "Training food 2's calories in a kilogram" },
  rewardKcal: { ...KCAL, what: "Other reward calories" },
};
export const DAY_LIMITS: Record<Exclude<NumberKeys<FeedingDay>, "targetKcal" | "foodKcalKg">, Limit> = {
  mainG: { ...GRAMS, what: "Main food" }, extraKcal: { ...KCAL, what: "Extra calories" }, stool: { min: 1, max: 7, whole: true, what: "Stool" },
  activityMin: { min: 0, max: 1440, whole: true, what: "Activity" }, weightLb: { ...WEIGHT, what: "The weight" }, body: { min: 1, max: 9, whole: true, what: "Body condition" },
};
export const ENTRY_LIMITS: Record<"grams" | "kcal" | "left", Limit> = { grams: { ...GRAMS, what: "The amount eaten" }, kcal: { ...KCAL, what: "The calories" }, left: { ...GRAMS, what: "What was left" } };
export const PRODUCT_LIMITS: Record<NumberKeys<Product>, Limit> = {
  pack: { min: 0.001, max: 1_000_000, what: "How much is in a package" }, price: { min: 0, max: 1_000_000, what: "The price" },
  daily: { min: 0, max: 1_000_000, what: "The amount a day" }, used: { min: 0, max: 10_000_000, what: "The amount used" },
  openDays: { min: 1, max: 730, whole: true, what: "Days it keeps once opened" }, sealed: { min: 0, max: 1000, whole: true, what: "Packages not opened" }, left: { min: 0, max: 1_000_000, what: "What is left in the open one" },
};
export const inLimit = (n: number, l: Limit): boolean => Number.isFinite(n) && n >= l.min && n <= l.max && (!l.whole || Number.isInteger(n));
export const limitWords = (l: Limit): string => `${l.what} is ${l.whole ? "a whole number " : ""}from ${l.min.toLocaleString("en-US")} to ${l.max.toLocaleString("en-US")}.`;

// ── the plan's sums ──────────────────────────────────────────────────────────

const has = (n: number | null): n is number => n !== null;
export const restingKcal = (lb: number): number => 70 * (lb / LB_PER_KG) ** 0.75;
export const oz = (g: number): number => g / G_PER_OZ;

/** Why there is no amount yet, or ready. In the order they are looked at: the first that is true is the one shown. */
export type PlanState = "on_hold" | "food_recalled" | "food_hold" | "newborn" | "nursing" | "raw" | "incomplete" | "not_complete" | "extras_blank" | "treats" | "extras_over" | "rewards_over" | "extras_share" | "ready";
export interface PlanSums {
  resting: number | null;
  target: number | null;
  /** Calories from training food and rewards, and all extras together. */
  treats: number | null;
  extras: number | null;
  share: number | null;
  /** Main food in all, with the rewards that come out of it. null while the plan is held: never 0, and never a number with a warning. */
  mainKcal: number | null;
  mainG: number | null;
  /** Rewards that come out of the main food, in grams. They are in mainG and not in the meals. */
  rewardsG: number;
  /** What goes in the bowl at each meal, in whole grams: the last one takes what is left over by rounding. */
  mealsG: number[] | null;
  /** The other food in place of the main one: a comparison, never more to feed. */
  otherG: number | null;
  state: PlanState;
}
const treatKcal = (g: number | null, density: number | null, inMain: boolean | null) => (g === null || inMain ? 0 : (g * (density ?? 0)) / 1000);
/** Training food was typed without saying where it comes from, or its calories when it's on top: the extras can't be counted. */
const treatUnclear = (g: number | null, density: number | null, inMain: boolean | null) => has(g) && (inMain === null || (!inMain && density === null));
export const treatsUnclear = (p: FeedingPlan): boolean => treatUnclear(p.treatOneG, p.treatOneKcalKg, p.treatOneInMain) || treatUnclear(p.treatTwoG, p.treatTwoKcalKg, p.treatTwoInMain);
/** Nobody has said what else is fed. Nothing else is a 0 in both boxes: a blank is never read as none. */
export const extrasBlank = (p: FeedingPlan): boolean => p.supplementKcal === null || p.rewardKcal === null;
/** Nothing but the main food, said in so many words. */
export const noExtras = (p: FeedingPlan): boolean => p.supplementKcal === 0 && p.rewardKcal === 0 && p.treatOneG === null && p.treatTwoG === null && p.supplement === null;

function evenMeals(grams: number, meals: number): number[] {
  const all = Math.round(grams), each = Math.floor(all / meals);
  return Array.from({ length: meals }, (_, i) => (i < meals - 1 ? each : all - each * (meals - 1)));
}

export function planSums(p: FeedingPlan): PlanSums {
  // A newborn, or a mother feeding puppies, never gets a number worked out from a weight: only a vet's own.
  const byVet = p.stage === "Neonate" || p.stage === "Breeding or nursing";
  const lb = p.vetWeightLb ?? p.weightLb, resting = lb === null || byVet ? null : restingKcal(lb);
  const target = p.vetKcal ?? (resting === null || p.factor === null ? null : resting * p.factor);
  const unclear = treatsUnclear(p), blank = extrasBlank(p);
  const treats = unclear || p.rewardKcal === null ? null : treatKcal(p.treatOneG, p.treatOneKcalKg, p.treatOneInMain) + treatKcal(p.treatTwoG, p.treatTwoKcalKg, p.treatTwoInMain) + p.rewardKcal;
  const extras = treats === null || p.supplementKcal === null ? null : treats + p.supplementKcal, share = !target || extras === null ? null : extras / target;
  const rewardsG = (p.treatOneInMain ? p.treatOneG ?? 0 : 0) + (p.treatTwoInMain ? p.treatTwoG ?? 0 : 0);
  const kcal = target === null || extras === null ? null : target - extras, grams = kcal === null || p.foodKcalKg === null ? null : (kcal * 1000) / p.foodKcalKg;
  const state: PlanState = p.stage === "Neonate" ? "newborn" : byVet && p.vetKcal === null ? "nursing" : p.foodKind !== null && RAW_KINDS.includes(p.foodKind) ? "raw"
    : p.stage === null || p.weightLb === null || target === null || p.foodKcalKg === null || p.meals === null || p.foodKind === null || p.complete === null ? "incomplete" : !p.complete ? "not_complete"
    : unclear ? "treats" : blank ? "extras_blank" : share! >= 1 ? "extras_over" : rewardsG > grams! ? "rewards_over" : share! >= EXTRAS_SHARE && p.vetOn === null ? "extras_share" : "ready";
  const go = state === "ready", mainG = go ? grams : null;
  return {
    resting, target, treats, extras, share, mainKcal: go ? kcal : null, mainG, rewardsG,
    mealsG: mainG === null || p.meals === null ? null : evenMeals(mainG - rewardsG, p.meals),
    otherG: !go || kcal === null || p.otherKcalKg === null ? null : (kcal * 1000) / p.otherKcalKg,
    state,
  };
}

/** The food and label version a plan copied: "FOOD-00012/3". */
export const foodRef = (f: Pick<FoodItem, "ref" | "version">): string => `${f.ref}/${f.version}`;
export const refOf = (r: string | null): { ref: string; version: number } | null => {
  const m = /^(FOOD-\d{5,9})\/(\d{1,4})$/.exec(r ?? "");
  return m && { ref: m[1], version: Number(m[2]) };
};
/** The main food as WCF's library has it now. null = typed by hand, or no longer there. */
export const libraryFood = (p: FeedingPlan, foods: FoodItem[]): FoodItem | null => foods.find((f) => f.ref === refOf(p.foodRef)?.ref) ?? null;
const HELD: Partial<Record<FoodStatus, PlanState>> = { Recalled: "food_recalled", "On hold": "food_hold" };
/** The plan that is running, as anyone may read it: nothing to feed while WCF holds the plan or its food. */
export function bookSums(b: Pick<FeedingBook, "plan" | "review">, foods: FoodItem[]): PlanSums | null {
  if (!b.plan) return null;
  const s = planSums(b.plan), state = HELD[libraryFood(b.plan, foods)?.status ?? "Approved"] ?? (b.review.state === "On hold" ? "on_hold" : null);
  return state ? { ...s, state, mainKcal: null, mainG: null, mealsG: null, otherG: null } : s;
}

/** What is still missing, in the words of the form. */
function missing(p: FeedingPlan): string {
  return [
    p.stage === null && "life stage", p.weightLb === null && "weight", p.vetKcal === null && p.factor === null && "energy factor, or your vet\u2019s calories", p.foodKind === null && "what kind of food it is",
    p.foodKcalKg === null && "the main food\u2019s calories in a kilogram", p.complete === null && "whether the label says it\u2019s complete for this dog\u2019s life stage", p.meals === null && "meals a day",
  ].filter(Boolean).join(", ");
}
const share1 = (n: number) => `${Math.round(n * 1000) / 10}%`;
/** Why there is no amount yet and what to do about it, or that there is one. day: how a day is written. */
export function stateWords(p: FeedingPlan, s: PlanSums, day: (d: string) => string): string {
  switch (s.state) {
    case "on_hold": return "WCF put this plan on hold, so it shows no amount. What they wrote is below.";
    case "food_recalled": return "This food was recalled. Don\u2019t feed it. Call your vet about what to feed now, then make a new plan.";
    case "food_hold": return "WCF is checking this food, so the plan shows no amount for now. Ask your vet what to feed until then.";
    case "newborn": return "The app gives no amounts for a newborn. Go by your vet\u2019s own plan.";
    case "nursing": return "For a dog that is breeding or nursing, the amount has to come from your vet. Fill in the calories a day your vet gave you.";
    case "raw": return "The app gives no amounts for raw food. Go by your vet\u2019s own plan.";
    case "incomplete": return `Still to fill in: ${missing(p)}.`;
    case "not_complete": return "The label has to say the main food is complete and balanced for this dog\u2019s life stage. Until then there\u2019s no amount: ask your vet.";
    case "extras_blank": return "Say whether anything is fed besides the main food, and its calories. Until then there\u2019s no amount.";
    case "treats": return "Training food needs to say where it comes from, and its calories in a kilogram if it\u2019s on top of the main food. Until then there\u2019s no amount.";
    case "extras_over": return "The extras alone reach the whole day\u2019s calories, so there\u2019s no amount of main food to give. Check the numbers.";
    case "rewards_over": return "The rewards that come out of the main food are more than the whole day\u2019s main food. Check the numbers.";
    case "extras_share": return `Extras are ${share1(s.share!)} of the day. From ${EXTRAS_SHARE * 100}% on, the food may no longer balance, so there\u2019s no amount until your vet has looked at this plan. Then fill in the day they did.`;
    case "ready": return p.vetOn === null ? "Everything needed is filled in. It\u2019s an estimate until your vet has looked at it." : `Your vet looked at this plan on ${day(p.vetOn)}.`;
  }
}

/** What WCF, or its library, tells a handler to do something about. The most pressing first. null = nothing. */
export type FeedingTold = "recalled" | "held" | "changes";
export function feedingTold(b: Pick<FeedingBook, "plan" | "review">, foods: FoodItem[]): FeedingTold | null {
  if (!b.plan) return null;
  if (libraryFood(b.plan, foods)?.status === "Recalled") return "recalled";
  // Once they asked again it waits on WCF, not on them.
  return b.review.askedOn !== null ? null : b.review.state === "On hold" ? "held" : b.review.state === "Changes needed" ? "changes" : null;
}

/** The plan's meal times, soonest first. */
export const timesOf = (p: Pick<FeedingPlan, "times"> | null): string[] => (p?.times ? p.times.split(",") : []);
export const isTime = (x: unknown): x is string => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
/** The next meal after now ("16:05"), and which one of the day it is. tomorrow = today's are over. */
export function nextMeal(p: FeedingPlan, now: string): { at: string; n: number; tomorrow: boolean } | null {
  const t = timesOf(p), i = t.findIndex((x) => x > now);
  return t.length === 0 ? null : i < 0 ? { at: t[0], n: 0, tomorrow: true } : { at: t[i], n: i, tomorrow: false };
}

/** A plan for each weight, five pounds apart, for the page that shows how fast the amounts change. */
export const SCALE_WEIGHTS = Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
export const SCALE_FACTORS = [1.4, 1.6, 1.8, 2, 3];

/** A batch cooked from a recipe: how much of it a day takes, and how many whole days it lasts. */
export function batchSums(b: { grams: number | null; kcal: number | null; kcalKg: number | null }, mainKcal: number | null): { kcalKg: number | null; dayG: number | null; days: number | null } {
  const kcalKg = has(b.grams) && b.grams > 0 && has(b.kcal) ? (b.kcal * 1000) / b.grams : b.kcalKg;
  const dayG = kcalKg === null || kcalKg <= 0 || mainKcal === null ? null : (mainKcal * 1000) / kcalKg;
  return { kcalKg, dayG, days: b.grams === null || dayG === null || dayG <= 0 ? null : Math.floor(b.grams / dayG) };
}

// ── the daily log ────────────────────────────────────────────────────────────

export const dayKcal = (d: FeedingDay): number | null => (d.open || d.mainG === null || d.extraKcal === null || d.foodKcalKg === null ? null : (d.mainG * d.foodKcalKg) / 1000 + d.extraKcal);
export function dayShare(d: FeedingDay): number | null {
  const k = dayKcal(d);
  return k === null || !d.targetKcal ? null : k / d.targetKcal;
}
export type DayFlag = "today" | "trend" | "part" | "done";
const near = (share: number) => share >= NEAR_TARGET[0] && share <= NEAR_TARGET[1];
/** What a day says to look at. null = only a weight or a note was saved. Never a diagnosis, and never told to anyone. */
export function dayFlag(d: FeedingDay): DayFlag | null {
  const seen = [d.mainG, d.extraKcal, d.water, d.stool, d.appetite, d.activityMin, d.recovery];
  if (seen.every((x) => x === null) && !d.entries.length) return null;
  if (d.water === false || d.stool === 7 || d.appetite === "None" || d.recovery === "Poor") return "today";
  const share = dayShare(d);
  if (d.stool === 1 || (d.stool ?? 0) >= 5 || d.appetite === "Reduced" || d.recovery === "Slow" || (share !== null && !near(share))) return "trend";
  return d.open || seen.some((x) => x === null) ? "part" : "done";
}
/** Why, in a few words, for the row. */
export function dayWhy(d: FeedingDay): string[] {
  const share = dayShare(d);
  return [
    d.water === false && "no fresh water all day", d.stool !== null && (d.stool === 1 || d.stool >= 5) && `stool ${d.stool}`,
    (d.appetite === "None" || d.appetite === "Reduced") && (d.appetite === "None" ? "didn't eat" : "ate less"),
    (d.recovery === "Poor" || d.recovery === "Slow") && `${d.recovery.toLowerCase()} recovery`,
    share !== null && !near(share) && `${Math.round(share * 100)}% of the target`,
  ].filter((x): x is string => typeof x === "string");
}

/** n of these days said yes, out of the days that said anything. */
export interface Share { yes: number; of: number }
export interface WeighIn { day: string; weightLb: number; body: number | null; muscle: FeedingDay["muscle"]; change: number | null }
export interface FeedingReview {
  from: string;
  to: string;
  /** Days with anything logged, with main food, and with all that was eaten: only the last are held against the target. */
  logged: number;
  fed: number;
  counted: number;
  meanKcal: number | null;
  meanShare: number | null;
  onTarget: Share;
  water: Share;
  stool: Share;
  appetite: Share;
  recovery: Share;
  meanActivity: number | null;
  today: number;
  trend: number;
  done: number;
  mainG: number;
  weighIns: WeighIn[];
}
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** The days that end on `to`. A day nobody logged is left out of every average, never counted as zero. */
export function review(all: FeedingDay[], to: string, span: number = REVIEW_DAYS): FeedingReview {
  const from = plusDays(to, 1 - span), days = all.filter((d) => d.day >= from && d.day <= to).sort((a, b) => a.day.localeCompare(b.day));
  const some = <T,>(f: (d: FeedingDay) => T | null): T[] => days.flatMap((d) => { const x = f(d); return x === null ? [] : [x]; });
  const share = <T,>(f: (d: FeedingDay) => T | null, ok: (x: T) => boolean): Share => { const xs = some(f); return { yes: xs.filter(ok).length, of: xs.length }; };
  const flags = days.map(dayFlag), fed = some((d) => d.mainG), weighed = days.flatMap((d) => (d.weightLb === null ? [] : [{ day: d.day, weightLb: d.weightLb, body: d.body, muscle: d.muscle }]));
  return {
    from, to, logged: days.length, fed: fed.length, counted: some(dayShare).length, meanKcal: mean(some(dayKcal)), meanShare: mean(some(dayShare)), onTarget: share(dayShare, near),
    water: share((d) => d.water, (x) => x), stool: share((d) => d.stool, (x) => x === 2 || x === 3), appetite: share((d) => d.appetite, (x) => x === "Normal"),
    recovery: share((d) => d.recovery, (x) => x === "Normal"), meanActivity: mean(some((d) => d.activityMin)),
    today: flags.filter((f) => f === "today").length, trend: flags.filter((f) => f === "trend").length, done: flags.filter((f) => f === "done").length,
    mainG: fed.reduce((a, b) => a + b, 0),
    weighIns: weighed.map((w, i) => ({ ...w, change: i ? (w.weightLb - weighed[i - 1].weightLb) / weighed[i - 1].weightLb : null })),
  };
}

/** One place along the trend charts: a day, or a week when there are many days. share: of the target, over the days that say it. weightLb: the last weigh-in. */
export interface TrendPoint { from: string; to: string; share: number | null; counted: number; weightLb: number | null }
export function trend(all: FeedingDay[], to: string, span: number): TrendPoint[] {
  const step = span > 31 ? 7 : 1, first = plusDays(to, 1 - span), places = Math.ceil(span / step);
  return Array.from({ length: places }, (_, i) => {
    const end = plusDays(to, -step * (places - 1 - i)), begin = plusDays(end, 1 - step), from = begin < first ? first : begin;
    const days = all.filter((d) => d.day >= from && d.day <= end).sort((a, b) => a.day.localeCompare(b.day)), shares = days.flatMap((d) => dayShare(d) ?? []);
    return { from, to: end, share: mean(shares), counted: shares.length, weightLb: days.flatMap((d) => d.weightLb ?? []).at(-1) ?? null };
  });
}

// ── cost and supply ──────────────────────────────────────────────────────────

export const BLANK_PRODUCT: Product = { source: "other", name: null, unit: "count", pack: null, price: null, daily: null, used: null, openDays: null, sealed: null, left: null, openedOn: null };
export const FIRST_SUPPLIES: Supplies = { dogs: 1, days: REVIEW_DAYS, countedOn: null, products: [{ ...BLANK_PRODUCT, source: "main", unit: "g" }] };
/** Grams in the package's own unit. null = that unit isn't a weight, so grams can't be turned into it. */
export const gramsIn = (g: number, u: Unit): number | null => (u === "g" ? g : u === "oz wt" ? g / G_PER_OZ : u === "lb wt" ? g / G_PER_LB : null);

export interface Stock {
  /** Packages opened in those days, and to buy: whole ones, after what is at home. */
  opened: number; buy: number;
  /** Thrown away because it was open too long. null = nobody typed how long it keeps, so nobody can say. */
  waste: number | null;
  /** Left over at the end, in the open package and in ones not opened. */
  over: number;
  /** Whole days that what is at home lasts, counted no further than these days. null = nothing at home was typed. */
  lasts: number | null;
}
const SMALL = 1e-6;
/**
 * Day by day: the open package first, thrown away on the day its time is up, then a new one. It never uses more to waste less.
 * use: all the dogs together, in the package's own unit.
 */
export function stock(x: Pick<Product, "pack" | "openDays" | "sealed" | "left" | "openedOn">, use: number, days: number, from: string): Stock | null {
  const { pack, openDays } = x;
  if (!pack || use < 0) return null;
  const counted = x.sealed !== null || x.left !== null;
  // since: the day the open one was opened, counted from the first day.
  let open = x.left ?? 0, since = x.openedOn ? Math.min(0, -daysApart(x.openedOn, from)) : 0, sealed = x.sealed ?? 0, opened = 0, buy = 0, waste = 0, lasts: number | null = null;
  for (let d = 0; d < days; d++) {
    if (open > SMALL && openDays !== null && d - since >= openDays) { waste += open; open = 0; }
    let need = use;
    const some = Math.min(open, need);
    open -= some;
    need -= some;
    if (need <= SMALL) continue;
    const more = Math.ceil(need / pack - SMALL), short = Math.max(0, more - sealed);
    if (short > 0 && lasts === null) lasts = d;
    opened += more;
    buy += short;
    sealed = Math.max(0, sealed - more);
    open = Math.max(0, more * pack - need);
    since = d;
  }
  return { opened, buy, waste: openDays === null ? null : waste, over: open + sealed * pack, lasts: counted ? lasts ?? days : null };
}

/** ready = priced; in_main = already part of the main food, so it isn't bought or counted again; check = something is missing. */
export interface SupplyLine {
  state: "ready" | "in_main" | "check";
  daily: number | null; week: number | null; month: number | null;
  dayCost: number | null; weekCost: number | null; monthCost: number | null;
  weekPacks: number | null; monthPacks: number | null; weekBuy: number | null; monthBuy: number | null;
  /** The same days, one by one, with how long it keeps and what is at home. */
  stock: Stock | null;
  /** What the log says was used, at today's price. */
  used: number | null; usedCost: number | null;
}
const NOTHING: Omit<SupplyLine, "state"> = { daily: null, week: null, month: null, dayCost: null, weekCost: null, monthCost: null, weekPacks: null, monthPacks: null, weekBuy: null, monthBuy: null, stock: null, used: null, usedCost: null };

/** One product. loggedG = main food in the log's 30 days, for one dog; null while none is logged. */
export function supplyLine(x: Product, s: Pick<Supplies, "dogs" | "days" | "countedOn">, p: FeedingPlan | null, loggedG: number | null, sums: PlanSums | null = p && planSums(p)): SupplyLine {
  const inMain = x.source === "treatOne" ? p?.treatOneInMain : x.source === "treatTwo" ? p?.treatTwoInMain : false;
  if (inMain) return { state: "in_main", ...NOTHING };
  const planned = !p ? null : x.source === "main" ? sums?.mainG ?? null : x.source === "treatOne" ? p.treatOneG : x.source === "treatTwo" ? p.treatTwoG : null;
  const daily = x.daily ?? (planned === null ? null : gramsIn(planned, x.unit)), logged = x.source === "main" && loggedG !== null ? gramsIn(loggedG, x.unit) : null, used = x.used ?? logged;
  const each = x.pack && x.price !== null ? x.price / x.pack : null;
  const week = daily === null ? null : daily * 7 * s.dogs, month = daily === null ? null : daily * s.days * s.dogs;
  const times = (a: number | null, b: number | null) => (a === null || b === null ? null : a * b);
  const from = s.countedOn ?? "2000-01-01", over = (days: number) => (daily === null ? null : stock(x, daily * s.dogs, days, from));
  const all = over(s.days), weekPacks = over(7)?.buy ?? null, monthPacks = all?.buy ?? null;
  return {
    state: daily === null || each === null ? "check" : "ready", daily, week, month,
    dayCost: times(daily, each), weekCost: times(week, each), monthCost: times(month, each), weekPacks, monthPacks, weekBuy: times(weekPacks, x.price), monthBuy: times(monthPacks, x.price), stock: all,
    used, usedCost: times(used, each),
  };
}
/** All of them together. missing = how many still lack an amount or a price, so the totals say what they leave out. */
export function supplyTotals(lines: SupplyLine[]) {
  const sum = (k: "dayCost" | "weekCost" | "monthCost" | "weekBuy" | "monthBuy" | "usedCost") => lines.reduce((a, l) => a + (l[k] ?? 0), 0);
  return {
    dayCost: sum("dayCost"), weekCost: sum("weekCost"), monthCost: sum("monthCost"), weekBuy: sum("weekBuy"), monthBuy: sum("monthBuy"), usedCost: sum("usedCost"),
    missing: lines.filter((l) => l.state === "check").length, notUsed: lines.filter((l) => l.state !== "in_main" && l.usedCost === null).length,
  };
}

// ── where every dog's plan stands, for staff ─────────────────────────────────

/** One dog and whoever has it now, or a dog nobody has that WCF keeps a plan for. */
export interface FeedingRow {
  dogId: string; dog: string; handlerId: string | null; handler: string | null; own: boolean;
  /** The newest plan: null = none yet. amount: it says how much to feed. */
  startsOn: string | null; state: Review | null; askedOn: string | null; amount: boolean;
  /** The plan uses a food nobody should be feeding from now. */
  food: "On hold" | "Recalled" | null;
  /** In the last 90 days. null = not in that time. */
  loggedOn: string | null; weighedOn: string | null;
}
/** Nothing logged for this many days, and no weight for this many, is worth a hello. */
export const QUIET_DAYS = 14, WEIGH_DAYS = 45;
export type Need = "recalled" | "asked" | "held" | "food_hold" | "changes" | "no_amount" | "no_plan" | "quiet" | "weigh";
/** What a row has to look at, the most pressing first. */
export function needs(r: FeedingRow, today: string): Need[] {
  const ago = (d: string | null) => (d === null ? Infinity : daysApart(d, today));
  if (r.startsOn === null) return ["no_plan"];
  const old = ago(r.startsOn);
  const all: [Need, boolean][] = [
    ["recalled", r.food === "Recalled"], ["asked", r.askedOn !== null], ["held", r.state === "On hold"], ["food_hold", r.food === "On hold"], ["changes", r.state === "Changes needed"], ["no_amount", !r.amount],
    ["quiet", old >= QUIET_DAYS && ago(r.loggedOn) >= QUIET_DAYS], ["weigh", old >= WEIGH_DAYS && ago(r.weighedOn) >= WEIGH_DAYS],
  ];
  return all.filter(([, on]) => on).map(([k]) => k);
}
export const NEED_WORDS: Record<Need, string> = {
  recalled: "Uses a recalled food", asked: "Asked WCF to look", held: "On hold", food_hold: "Uses a food on hold", changes: "Waiting for changes", no_amount: "No amount yet", no_plan: "No plan yet",
  quiet: `Nothing logged for ${QUIET_DAYS} days`, weigh: `Not weighed for ${WEIGH_DAYS} days`,
};
const NEED_ORDER = Object.keys(NEED_WORDS) as Need[];
/** The most pressing first, whoever asked longest ago at the top of theirs, then by name. */
export const byNeed = (rows: FeedingRow[], today: string): FeedingRow[] => {
  const at = (r: FeedingRow) => { const n = needs(r, today)[0]; return n ? NEED_ORDER.indexOf(n) : 99; };
  return [...rows].sort((a, b) => at(a) - at(b) || (a.askedOn ?? "").localeCompare(b.askedOn ?? "") || a.dog.localeCompare(b.dog));
};
export interface StaffFeedings { rows: FeedingRow[] }

/** What staff say about a plan. label: they looked at the food's own label. */
export interface PlanAnswer { decision: Review; note: string | null; vet: string | null; vetOn: string | null; label: boolean }
/** Why an answer can't be saved yet, box by box. */
export function answerProblems(a: PlanAnswer, today: string): Partial<Record<keyof PlanAnswer, string>> {
  if (a.decision !== "Reviewed") return a.note ? {} : { note: "Say what the handler has to change or do." };
  return {
    ...(!a.vet && { vet: "Write which vet agreed with this plan." }),
    ...((!a.vetOn || a.vetOn > today) && { vetOn: "Pick the day the vet agreed, up to today." }),
    ...(!a.label && { label: "Look at the food\u2019s own label first, then check this." }),
  };
}

/** Which set of rules a plan's amounts were worked out by. Saved with it. */
export const FEEDING_RULES = "2026-12-31";
/** The file name of the record for a vet visit: "WCF-feeding-30.pdf". */
export const recordFile = (span: Span): string => `WCF-feeding-${span}.pdf`;
export const recordSpan = (file: string): Span | null => SPANS.find((n) => recordFile(n) === file) ?? null;

/** ask = "Ask WCF to look at this plan": a handler's only. */
export const FEEDING_CHANGES = ["plan", "day", "day/remove", "entry", "entry/remove", "done", "supplies", "ask"] as const;
export type FeedingChange = (typeof FEEDING_CHANGES)[number];
export const FEEDING_TABS = ["log", "plan", "review", "supplies"] as const;
export type FeedingTab = (typeof FEEDING_TABS)[number];

/** What a handler is told at the top of the page. Staff can read it, so never take this away while they can. */
export const FEEDING_READ_BY = "WCF staff who look after the dogs can read the plan, the log and the weights. They can\u2019t see what you pay.";
/** A plan before anyone at WCF looked at it, and what a look means. Never a promise of when. */
export const ASK_HINT = "Staff who look after the dogs read it and write back here. It isn\u2019t for anything urgent: call your vet for that.";
/** What goes in the bowl: "379 g", or "166 g, and 168 g at the last" when it doesn't split evenly. */
export const mealWords = (m: number[]): string => {
  const g = (n: number) => `${n.toLocaleString("en-US")} g`, last = m[m.length - 1];
  return last === m[0] ? g(last) : `${g(m[0])}, and ${g(last)} at the last`;
};
/** On every plan, whoever opens it. */
export const NOT_ADVICE = "It\u2019s a starting point worked out from what was typed, not a vet\u2019s prescription. Your vet\u2019s word comes first.";

/** Why Salesforce said no, in plain words. */
export const FEEDING_NO: Record<string, string> = {
  no_plan: "Make a feeding plan first. The amounts come from it.",
  changed: "This plan changed while the page was open. Copy anything you typed, open the page again and look at the plan as it is now.",
  food_changed: "WCF changed that food in its library while the page was open. Open the page again and pick it once more.",
  whole_day: "That day is already logged as a whole. Use \u201cChange it\u201d on its line.",
  day_full: `A day holds ${ENTRIES_MAX} feedings.`,
  no_amount: "The plan shows no amount right now, so it can\u2019t be marked as reviewed.",
  food_not_ready: "An approved food needs its calories, where the label was read and the day. Raw food can\u2019t be approved.",
  food_twice: "That food is already on the list.",
  food_edited: "Someone else changed this food while the page was open. Open the page again and look at it as it is now.",
  own_record: "This is your own dog\u2019s plan. Someone else at WCF has to look at it.",
};
export const isFeedingNo = (code: unknown): code is string => typeof code === "string" && Object.hasOwn(FEEDING_NO, code);
