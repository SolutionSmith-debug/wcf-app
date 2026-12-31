// The feeding tracker: a dog's feeding plan, its daily log, the 30-day review, and what the food costs. Shared by the Worker
// (worker/feeding.ts) and the pages, so both use the same rules. No browser or Worker globals here.
//
// The sums and the limits are those of WCF's own tracker workbook (Seth, Dec 30 2026) and of the workbook of rules for this app
// (Seth, Dec 31 2026), which is the stricter one: where the two differ it wins, so an amount is held back rather than shown with a
// warning. test/feeding.test.ts holds both against their numbers. Everything is worked out from what the person typed: it's a
// starting point to take to a vet, and the pages say so.
// Never fill in a number nobody typed, name a brand, or suggest a change to what a dog eats. The energy formula, 70 x kg^0.75, is
// the usual one for a dog at rest.

import { plusDays } from "./dog-health";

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
export const FOOD_MAX = 120, SUPPLEMENT_MAX = 300, VET_MAX = 300, NOTE_MAX = 500;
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
  factor: number | null;
  vetKcal: number | null;
  food: string | null;
  foodKcalKg: number | null;
  meals: number | null;
  supplementKcal: number | null;
  supplement: string | null;
  otherKcalKg: number | null;
  treatOneG: number | null;
  treatOneKcalKg: number | null;
  /** true = it comes out of the main food already weighed, so it isn't counted again. */
  treatOneInMain: boolean | null;
  treatTwoG: number | null;
  treatTwoKcalKg: number | null;
  treatTwoInMain: boolean | null;
  rewardKcal: number | null;
  vet: string | null;
  /** The day a vet looked at this plan, as the person typed it. */
  vetOn: string | null;
}
export const BLANK_PLAN: FeedingPlan = {
  startsOn: null, stage: null, weightLb: null, goalLb: null, vetWeightLb: null, body: null, muscle: null, factor: null, vetKcal: null, food: null, foodKcalKg: null, meals: null,
  supplementKcal: null, supplement: null, otherKcalKg: null, treatOneG: null, treatOneKcalKg: null, treatOneInMain: null, treatTwoG: null, treatTwoKcalKg: null, treatTwoInMain: null,
  rewardKcal: null, vet: null, vetOn: null,
};

export interface FeedingDay {
  day: string;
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
export const BLANK_DAY: Omit<FeedingDay, "day"> = {
  mainG: null, extraKcal: null, targetKcal: null, foodKcalKg: null, water: null, stool: null, appetite: null, activityMin: null, recovery: null, weightLb: null, body: null, muscle: null, note: null,
};

/** Which part of the plan a product is, so its daily amount can come from there. */
export const SOURCES = ["main", "treatOne", "treatTwo", "other"] as const;
export type Source = (typeof SOURCES)[number];
export interface Product { source: Source; name: string | null; unit: Unit; pack: number | null; price: number | null; daily: number | null; used: number | null }
export interface Supplies { dogs: number; days: number; products: Product[] }

/** Earlier plans, as one line each. */
export interface PlanLine { startsOn: string; food: string | null; kcal: number | null; mainG: number | null }
/** One dog's tracker, as one keeper filled it in: a handler, or WCF. days: newest first. */
export interface FeedingBook { plan: FeedingPlan | null; earlier: PlanLine[]; days: FeedingDay[]; supplies: Supplies | null }
export interface MemberFeeding { dogs: ({ ref: string; name: string } & FeedingBook)[] }
export interface StaffFeeding {
  id: string;
  name: string;
  mayChange: boolean;
  wcf: FeedingBook;
  /** What each handler kept for this dog. Never what they paid. */
  handlers: ({ personId: string; name: string; now: boolean } & Omit<FeedingBook, "supplies">)[];
}

// ── what may be typed ────────────────────────────────────────────────────────

export interface Limit { min: number; max: number; whole?: boolean; what: string }
const WEIGHT = { min: 1, max: 300 }, DENSITY = { min: 100, max: 10_000 }, KCAL = { min: 0, max: 25_000 }, GRAMS = { min: 0, max: 15_000 };
type NumberKeys<T> = { [K in keyof T]-?: number | null extends T[K] ? (T[K] extends number | null ? K : never) : never }[keyof T];
export const PLAN_LIMITS: Record<NumberKeys<FeedingPlan>, Limit> = {
  weightLb: { ...WEIGHT, what: "The weight" }, goalLb: { ...WEIGHT, what: "The goal weight" }, vetWeightLb: { ...WEIGHT, what: "The weight from the vet" },
  body: { min: 1, max: 9, whole: true, what: "Body condition" }, factor: { min: 0.5, max: 10, what: "The energy factor" }, vetKcal: { min: 1, max: 25_000, what: "The vet's calories a day" },
  foodKcalKg: { ...DENSITY, what: "The main food's calories in a kilogram" }, meals: { min: 1, max: 12, whole: true, what: "Meals a day" },
  supplementKcal: { ...KCAL, what: "Supplement and topper calories" }, otherKcalKg: { ...DENSITY, what: "The other food's calories in a kilogram" },
  treatOneG: { ...GRAMS, what: "Training food 1" }, treatOneKcalKg: { ...DENSITY, what: "Training food 1's calories in a kilogram" },
  treatTwoG: { ...GRAMS, what: "Training food 2" }, treatTwoKcalKg: { ...DENSITY, what: "Training food 2's calories in a kilogram" },
  rewardKcal: { ...KCAL, what: "Other reward calories" },
};
export const DAY_LIMITS: Record<Exclude<NumberKeys<FeedingDay>, "targetKcal" | "foodKcalKg">, Limit> = {
  mainG: { ...GRAMS, what: "Main food" }, extraKcal: { ...KCAL, what: "Extra calories" }, stool: { min: 1, max: 7, whole: true, what: "Stool" },
  activityMin: { min: 0, max: 1440, whole: true, what: "Activity" }, weightLb: { ...WEIGHT, what: "The weight" }, body: { min: 1, max: 9, whole: true, what: "Body condition" },
};
export const PRODUCT_LIMITS: Record<"pack" | "price" | "daily" | "used", Limit> = {
  pack: { min: 0.001, max: 1_000_000, what: "How much is in a package" }, price: { min: 0, max: 1_000_000, what: "The price" },
  daily: { min: 0, max: 1_000_000, what: "The amount a day" }, used: { min: 0, max: 10_000_000, what: "The amount used" },
};
export const inLimit = (n: number, l: Limit): boolean => Number.isFinite(n) && n >= l.min && n <= l.max && (!l.whole || Number.isInteger(n));
export const limitWords = (l: Limit): string => `${l.what} is ${l.whole ? "a whole number " : ""}from ${l.min.toLocaleString("en-US")} to ${l.max.toLocaleString("en-US")}.`;

// ── the plan's sums ──────────────────────────────────────────────────────────

const has = (n: number | null): n is number => n !== null;
export const restingKcal = (lb: number): number => 70 * (lb / LB_PER_KG) ** 0.75;
export const oz = (g: number): number => g / G_PER_OZ;

/** Why there is no amount yet, or ready. In the order they are looked at: the first that is true is the one shown. */
export type PlanState = "newborn" | "nursing" | "incomplete" | "extras_blank" | "treats" | "extras_over" | "rewards_over" | "extras_share" | "ready";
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
  const state: PlanState = p.stage === "Neonate" ? "newborn" : byVet && p.vetKcal === null ? "nursing"
    : p.stage === null || p.weightLb === null || target === null || p.foodKcalKg === null || p.meals === null ? "incomplete"
    : unclear ? "treats" : blank ? "extras_blank" : share! >= 1 ? "extras_over" : rewardsG > grams! ? "rewards_over" : share! >= EXTRAS_SHARE && p.vetOn === null ? "extras_share" : "ready";
  const go = state === "ready", mainG = go ? grams : null;
  return {
    resting, target, treats, extras, share, mainKcal: go ? kcal : null, mainG, rewardsG,
    mealsG: mainG === null || p.meals === null ? null : evenMeals(mainG - rewardsG, p.meals),
    otherG: !go || kcal === null || p.otherKcalKg === null ? null : (kcal * 1000) / p.otherKcalKg,
    state,
  };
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

export const dayKcal = (d: FeedingDay): number | null => (d.mainG === null || d.extraKcal === null || d.foodKcalKg === null ? null : (d.mainG * d.foodKcalKg) / 1000 + d.extraKcal);
export function dayShare(d: FeedingDay): number | null {
  const k = dayKcal(d);
  return k === null || !d.targetKcal ? null : k / d.targetKcal;
}
export type DayFlag = "today" | "trend" | "part" | "done";
const near = (share: number) => share >= NEAR_TARGET[0] && share <= NEAR_TARGET[1];
/** What a day says to look at. null = only a weight or a note was saved. Never a diagnosis, and never told to anyone. */
export function dayFlag(d: FeedingDay): DayFlag | null {
  const seen = [d.mainG, d.extraKcal, d.water, d.stool, d.appetite, d.activityMin, d.recovery];
  if (seen.every((x) => x === null)) return null;
  if (d.water === false || d.stool === 7 || d.appetite === "None" || d.recovery === "Poor") return "today";
  const share = dayShare(d);
  if (d.stool === 1 || (d.stool ?? 0) >= 5 || d.appetite === "Reduced" || d.recovery === "Slow" || (share !== null && !near(share))) return "trend";
  return seen.some((x) => x === null) ? "part" : "done";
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
/** The 30 days that end on `to`. A day nobody logged is left out of every average, never counted as zero. */
export function review(all: FeedingDay[], to: string): FeedingReview {
  const from = plusDays(to, 1 - REVIEW_DAYS), days = all.filter((d) => d.day >= from && d.day <= to).sort((a, b) => a.day.localeCompare(b.day));
  const some = <T,>(f: (d: FeedingDay) => T | null): T[] => days.flatMap((d) => { const x = f(d); return x === null ? [] : [x]; });
  const share = <T,>(f: (d: FeedingDay) => T | null, ok: (x: T) => boolean): Share => { const xs = some(f); return { yes: xs.filter(ok).length, of: xs.length }; };
  const flags = days.map(dayFlag), fed = some((d) => d.mainG), weighed = days.flatMap((d) => (d.weightLb === null ? [] : [{ day: d.day, weightLb: d.weightLb, body: d.body, muscle: d.muscle }]));
  return {
    from, to, fed: fed.length, counted: some(dayShare).length, meanKcal: mean(some(dayKcal)), meanShare: mean(some(dayShare)), onTarget: share(dayShare, near),
    water: share((d) => d.water, (x) => x), stool: share((d) => d.stool, (x) => x === 2 || x === 3), appetite: share((d) => d.appetite, (x) => x === "Normal"),
    recovery: share((d) => d.recovery, (x) => x === "Normal"), meanActivity: mean(some((d) => d.activityMin)),
    today: flags.filter((f) => f === "today").length, trend: flags.filter((f) => f === "trend").length, done: flags.filter((f) => f === "done").length,
    mainG: fed.reduce((a, b) => a + b, 0),
    weighIns: weighed.map((w, i) => ({ ...w, change: i ? (w.weightLb - weighed[i - 1].weightLb) / weighed[i - 1].weightLb : null })),
  };
}

// ── cost and supply ──────────────────────────────────────────────────────────

export const BLANK_PRODUCT: Product = { source: "other", name: null, unit: "count", pack: null, price: null, daily: null, used: null };
export const FIRST_SUPPLIES: Supplies = { dogs: 1, days: REVIEW_DAYS, products: [{ ...BLANK_PRODUCT, source: "main", unit: "g" }] };
/** Grams in the package's own unit. null = that unit isn't a weight, so grams can't be turned into it. */
export const gramsIn = (g: number, u: Unit): number | null => (u === "g" ? g : u === "oz wt" ? g / G_PER_OZ : u === "lb wt" ? g / G_PER_LB : null);

/** ready = priced; in_main = already part of the main food, so it isn't bought or counted again; check = something is missing. */
export interface SupplyLine {
  state: "ready" | "in_main" | "check";
  daily: number | null; week: number | null; month: number | null;
  dayCost: number | null; weekCost: number | null; monthCost: number | null;
  weekPacks: number | null; monthPacks: number | null; weekBuy: number | null; monthBuy: number | null;
  /** What the log says was used, at today's price. */
  used: number | null; usedCost: number | null;
}
const packs = (qty: number, pack: number) => Math.ceil(qty / pack - 1e-9);
const NOTHING: Omit<SupplyLine, "state"> = { daily: null, week: null, month: null, dayCost: null, weekCost: null, monthCost: null, weekPacks: null, monthPacks: null, weekBuy: null, monthBuy: null, used: null, usedCost: null };

/** One product. loggedG = main food in the log's 30 days, for one dog; null while none is logged. */
export function supplyLine(x: Product, s: Pick<Supplies, "dogs" | "days">, p: FeedingPlan | null, loggedG: number | null): SupplyLine {
  const inMain = x.source === "treatOne" ? p?.treatOneInMain : x.source === "treatTwo" ? p?.treatTwoInMain : false;
  if (inMain) return { state: "in_main", ...NOTHING };
  const planned = !p ? null : x.source === "main" ? planSums(p).mainG : x.source === "treatOne" ? p.treatOneG : x.source === "treatTwo" ? p.treatTwoG : null;
  const daily = x.daily ?? (planned === null ? null : gramsIn(planned, x.unit)), logged = x.source === "main" && loggedG !== null ? gramsIn(loggedG, x.unit) : null, used = x.used ?? logged;
  const each = x.pack && x.price !== null ? x.price / x.pack : null;
  const week = daily === null ? null : daily * 7 * s.dogs, month = daily === null ? null : daily * s.days * s.dogs;
  const times = (a: number | null, b: number | null) => (a === null || b === null ? null : a * b);
  const weekPacks = week === null || !x.pack ? null : packs(week, x.pack), monthPacks = month === null || !x.pack ? null : packs(month, x.pack);
  return {
    state: daily === null || each === null ? "check" : "ready", daily, week, month,
    dayCost: times(daily, each), weekCost: times(week, each), monthCost: times(month, each), weekPacks, monthPacks, weekBuy: times(weekPacks, x.price), monthBuy: times(monthPacks, x.price),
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

export const FEEDING_CHANGES = ["plan", "day", "day/remove", "supplies"] as const;
export type FeedingChange = (typeof FEEDING_CHANGES)[number];
export const FEEDING_TABS = ["log", "plan", "review", "supplies"] as const;
export type FeedingTab = (typeof FEEDING_TABS)[number];

/** What a handler is told at the top of the page. Staff can read it, so never take this away while they can. */
export const FEEDING_READ_BY = "WCF staff who look after the dogs can read the plan, the log and the weights. They can\u2019t see what you pay.";
/** What goes in the bowl: "379 g", or "166 g, and 168 g at the last" when it doesn't split evenly. */
export const mealWords = (m: number[]): string => {
  const g = (n: number) => `${n.toLocaleString("en-US")} g`, last = m[m.length - 1];
  return last === m[0] ? g(last) : `${g(m[0])}, and ${g(last)} at the last`;
};
/** On every plan, whoever opens it. */
export const NOT_ADVICE = "It\u2019s a starting point worked out from what was typed, not a vet\u2019s prescription. Your vet\u2019s word comes first.";

/** Why Salesforce said no, in plain words. */
export const FEEDING_NO: Record<string, string> = { no_plan: "Make a feeding plan first. The amounts come from it." };
export const isFeedingNo = (code: unknown): code is string => typeof code === "string" && Object.hasOwn(FEEDING_NO, code);
