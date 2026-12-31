// The feeding tracker's sums, held against the numbers of WCF's own workbooks (Dec 30 and 31 2026) for the same made-up dog. The
// T numbers are the second one's test cases.
import { describe, expect, it } from "vitest";
import {
  BLANK_DAY, BLANK_PLAN, BLANK_PRODUCT, batchSums, dayFlag, dayKcal, dayShare, dayWhy, gramsIn, mealWords, noExtras, oz, planSums, review, supplyLine, supplyTotals,
  type FeedingDay, type FeedingPlan,
} from "../src/lib/feeding";

// 66 pounds, times 1.6, main food at 1,532 kcal/kg in two meals, and 50 g of training food at 2,375 kcal/kg on top.
const PLAN: FeedingPlan = {
  ...BLANK_PLAN, stage: "Adult working dog", weightLb: 66, factor: 1.6, foodKcalKg: 1532, meals: 2,
  treatOneG: 50, treatOneKcalKg: 2375, treatOneInMain: false, rewardKcal: 0, supplementKcal: 0,
};
const day = (d: string, v: Partial<FeedingDay> = {}): FeedingDay => ({ day: d, ...BLANK_DAY, targetKcal: 1433.426, foodKcalKg: 1532, ...v });
const FULL = { mainG: 858, extraKcal: 118.75, water: true, stool: 2, appetite: "Normal", activityMin: 60, recovery: "Normal" } as const;

describe("a feeding plan", () => {
  it("gives the workbooks' numbers for the same dog (T01, T02)", () => {
    const s = planSums(PLAN);
    expect(s.resting).toBeCloseTo(895.891, 2);
    expect(s.target).toBeCloseTo(1433.426, 2);
    expect(s.treats).toBeCloseTo(118.75, 6);
    expect(s.share).toBeCloseTo(0.0828, 4);
    expect(s.mainKcal).toBeCloseTo(1314.676, 2);
    expect(s.mainG).toBeCloseTo(858.14, 1);
    expect(oz(s.mainG!)).toBeCloseTo(30.27, 2);
    expect(s.mealsG).toEqual([429, 429]);
    expect(s.state).toBe("ready");
  });

  it("goes by the vet's weight and calories when they are there", () => {
    expect(planSums({ ...PLAN, vetKcal: 1200 }).target).toBe(1200);
    expect(planSums({ ...PLAN, vetWeightLb: 60 }).target!).toBeLessThan(planSums(PLAN).target!);
    expect(planSums({ ...PLAN, otherKcalKg: 3064 }).otherG).toBeCloseTo(planSums(PLAN).mainG! / 2, 6);
  });

  const HELD = { mainKcal: null, mainG: null, mealsG: null, otherG: null };
  it("says what is missing, and never guesses a number", () => {
    expect(planSums(BLANK_PLAN)).toEqual({ ...HELD, resting: null, target: null, treats: null, extras: null, share: null, rewardsG: 0, state: "incomplete" });
    for (const k of ["stage", "factor", "foodKcalKg", "meals"] as const) expect(planSums({ ...PLAN, [k]: null }), k).toMatchObject({ ...HELD, state: "incomplete" });
  });

  it("what else is fed is said in so many words, or there is no amount: a blank is never none (T04)", () => {
    for (const k of ["supplementKcal", "rewardKcal"] as const) expect(planSums({ ...PLAN, [k]: null }), k).toMatchObject({ ...HELD, extras: null, state: "extras_blank" });
    for (const v of [{ treatOneKcalKg: null }, { treatOneInMain: null }, { treatTwoG: 20, treatTwoInMain: false }]) expect(planSums({ ...PLAN, ...v }), JSON.stringify(v)).toMatchObject({ ...HELD, extras: null, state: "treats" });
    const none = { ...PLAN, treatOneG: null, treatOneKcalKg: null, treatOneInMain: null };
    expect([noExtras(none), noExtras(PLAN), noExtras({ ...none, rewardKcal: null })]).toEqual([true, false, false]);
    expect(planSums(none)).toMatchObject({ state: "ready", extras: 0 });
  });

  it("rewards out of the main food come off the meals, not the day (T03)", () => {
    const s = planSums({ ...PLAN, treatTwoG: 100, treatTwoInMain: true });
    expect(s).toMatchObject({ state: "ready", treats: 118.75, rewardsG: 100, mealsG: [379, 379] });
    expect(s.mainG).toBeCloseTo(858.1436, 3);
    expect(planSums({ ...PLAN, treatTwoG: 900, treatTwoInMain: true })).toMatchObject({ ...HELD, state: "rewards_over" });
  });

  it("the meals add up to the day in whole grams, whatever is left over at the last one", () => {
    for (const meals of [1, 2, 3, 5, 12]) for (const vetKcal of [180, 1001, 1433]) {
      const s = planSums({ ...PLAN, treatOneG: 7, treatOneInMain: true, meals, vetKcal });
      expect(s.mealsG).toHaveLength(meals);
      expect(s.mealsG!.reduce((a, b) => a + b, 0)).toBe(Math.round(s.mainG! - 7));
      expect(Math.min(...s.mealsG!)).toBeGreaterThanOrEqual(0);
    }
    expect([mealWords([379, 379]), mealWords([166, 166, 168]), mealWords([1200])]).toEqual(["379 g", "166 g, and 168 g at the last", "1,200 g"]);
  });

  it("extras that reach the whole day leave no amount, never 0 (T05)", () => {
    for (const rewardKcal of [1000, 1200]) expect(planSums({ ...PLAN, treatOneG: null, vetKcal: 1000, rewardKcal })).toMatchObject({ ...HELD, state: "extras_over" });
  });

  it("from a tenth of the day on, extras wait for a vet's look (T06)", () => {
    const p = { ...PLAN, treatOneG: null, vetKcal: 1000, rewardKcal: 120 };
    expect(planSums(p)).toMatchObject({ ...HELD, state: "extras_share", share: 0.12 });
    expect(planSums({ ...p, rewardKcal: 100 }).state).toBe("extras_share");
    expect(planSums({ ...p, rewardKcal: 99 }).state).toBe("ready");
    expect(planSums({ ...p, vetOn: "2026-12-20" })).toMatchObject({ state: "ready", mainKcal: 880 });
  });

  it("a newborn never gets an amount, and a nursing dog only from a vet's own number (T07)", () => {
    expect(planSums({ ...PLAN, stage: "Neonate" })).toMatchObject({ ...HELD, resting: null, target: null, state: "newborn" });
    expect(planSums({ ...PLAN, stage: "Neonate", vetKcal: 300, vetOn: "2026-12-20" })).toMatchObject({ ...HELD, state: "newborn" });
    expect(planSums({ ...PLAN, stage: "Breeding or nursing" })).toMatchObject({ ...HELD, target: null, state: "nursing" });
    expect(planSums({ ...PLAN, stage: "Breeding or nursing", vetKcal: 2600 })).toMatchObject({ state: "ready", target: 2600 });
  });

  it("a cooked batch lasts whole days only", () => {
    const main = planSums(PLAN).mainKcal;
    expect(batchSums({ grams: 3600, kcal: null, kcalKg: 1532 }, main)).toMatchObject({ days: 4, kcalKg: 1532 });
    expect(batchSums({ grams: 3600, kcal: 3600, kcalKg: 1532 }, main).kcalKg).toBe(1000);
    expect(batchSums({ grams: 3600, kcal: null, kcalKg: null }, main).days).toBeNull();
  });
});

describe("the daily log", () => {
  it("counts a day's calories only when all of it is there", () => {
    expect(dayKcal(day("2026-12-01", FULL))).toBeCloseTo(858 * 1.532 + 118.75, 6);
    expect(dayShare(day("2026-12-01", FULL))).toBeCloseTo(1, 2);
    expect(dayKcal(day("2026-12-01", { ...FULL, extraKcal: null }))).toBeNull();
    expect(dayShare(day("2026-12-01", { ...FULL, targetKcal: null }))).toBeNull();
  });

  it("flags what the workbook flags", () => {
    const flag = (v: Partial<FeedingDay>) => dayFlag(day("2026-12-01", { ...FULL, ...v }));
    expect(flag({})).toBe("done");
    expect(dayFlag(day("2026-12-01"))).toBeNull();
    expect(dayFlag(day("2026-12-01", { weightLb: 66 }))).toBeNull();
    for (const v of [{ water: false }, { stool: 7 }, { appetite: "None" }, { recovery: "Poor" }] as Partial<FeedingDay>[]) expect(flag(v), JSON.stringify(v)).toBe("today");
    for (const v of [{ stool: 1 }, { stool: 5 }, { stool: 6 }, { appetite: "Reduced" }, { recovery: "Slow" }, { mainG: 700 }, { mainG: 1000 }] as Partial<FeedingDay>[]) expect(flag(v), JSON.stringify(v)).toBe("trend");
    expect(flag({ stool: 4 })).toBe("done");
    expect(flag({ appetite: "Increased" })).toBe("done");
    expect(flag({ activityMin: null })).toBe("part");
    expect(dayWhy(day("2026-12-01", { ...FULL, stool: 5, mainG: 700 }))).toEqual(["stool 5", "83% of the target"]);
  });

  it("thirty days: a day nobody logged is left out, never counted as zero", () => {
    const r = review([
      day("2026-12-30", FULL), day("2026-12-29", { ...FULL, mainG: 700 }), day("2026-12-28", { ...FULL, water: false, weightLb: 65 }), day("2026-12-20", { weightLb: 66, body: 5 }),
      day("2026-12-01", FULL), day("2026-11-30", FULL),
    ], "2026-12-30");
    expect(r).toMatchObject({ from: "2026-12-01", to: "2026-12-30", fed: 4, counted: 4, onTarget: { yes: 3, of: 4 }, water: { yes: 3, of: 4 }, stool: { yes: 4, of: 4 }, today: 1, trend: 1, done: 2, mainG: 3274, meanActivity: 60 });
    expect(r.weighIns.map((w) => [w.day, w.change === null ? null : Math.round(w.change * 1000)])).toEqual([["2026-12-20", null], ["2026-12-28", -15]]);
    // T14: 20 of 30 days logged, 18 of them close to the target.
    const twenty = Array.from({ length: 20 }, (_, i) => day(`2026-12-${String(i + 5).padStart(2, "0")}`, { ...FULL, mainG: i < 18 ? 858 : 400 }));
    expect(review(twenty, "2026-12-30")).toMatchObject({ fed: 20, counted: 20, onTarget: { yes: 18, of: 20 } });
    expect(review([], "2026-12-30")).toMatchObject({ fed: 0, meanKcal: null, meanShare: null, meanActivity: null, weighIns: [] });
  });
});

describe("cost and supply", () => {
  const MAIN = { ...BLANK_PRODUCT, source: "main", unit: "g", pack: 1000, price: 12 } as const, TREAT = { ...BLANK_PRODUCT, source: "treatOne", unit: "g", pack: 500, price: 10 } as const;
  it("gives the workbook's numbers: what is used, and whole packages to buy", () => {
    const lines = [MAIN, TREAT].map((x) => supplyLine(x, { dogs: 1, days: 30 }, PLAN, null)), t = supplyTotals(lines);
    expect(t.dayCost).toBeCloseTo(11.298, 2);
    expect(t.weekCost).toBeCloseTo(79.084, 2);
    expect(t.monthCost).toBeCloseTo(338.93, 1);
    expect(lines.map((l) => l.monthPacks)).toEqual([26, 3]);
    expect(t.monthBuy).toBe(342);
    expect(t.missing).toBe(0);
  });

  it("two dogs, a week and a month, in whole bags (T08)", () => {
    const x = { ...BLANK_PRODUCT, unit: "g", pack: 10_000, price: 50, daily: 1000 } as const;
    expect(supplyLine(x, { dogs: 2, days: 30 }, null, null)).toMatchObject({ week: 14_000, weekCost: 70, weekPacks: 2, weekBuy: 100, month: 60_000, monthCost: 300, monthPacks: 6, monthBuy: 300 });
  });

  it("main food and a reward on top, priced (T09)", () => {
    const t = supplyTotals([{ ...MAIN, pack: 10_000, price: 50 }, TREAT].map((x) => supplyLine(x, { dogs: 1, days: 30 }, PLAN, null)));
    expect([t.dayCost, t.weekCost, t.monthCost].map((n) => n.toFixed(2))).toEqual(["5.29", "37.04", "158.72"]);
  });

  it("a donated bag costs 0, and a blank price is missing, never free (T10, T11)", () => {
    const x = { ...BLANK_PRODUCT, unit: "g", pack: 1000, daily: 50 } as const, l = [{ ...x, price: 0 }, x].map((y) => supplyLine(y, { dogs: 1, days: 30 }, null, null));
    expect(l.map((y) => [y.state, y.monthCost])).toEqual([["ready", 0], ["check", null]]);
    expect(supplyTotals(l)).toMatchObject({ monthCost: 0, missing: 1 });
    expect(supplyLine({ ...MAIN, unit: "fl oz", pack: 32 }, { dogs: 1, days: 30 }, PLAN, null)).toMatchObject({ state: "check", daily: null });
  });

  it("never counts food twice, never mixes units, and says what is missing", () => {
    expect(supplyLine(TREAT, { dogs: 1, days: 30 }, { ...PLAN, treatOneInMain: true }, null).state).toBe("in_main");
    expect(supplyLine({ ...MAIN, unit: "mL" }, { dogs: 1, days: 30 }, PLAN, null)).toMatchObject({ state: "check", daily: null });
    expect(supplyLine({ ...MAIN, unit: "lb wt", pack: 30 }, { dogs: 1, days: 30 }, PLAN, null).daily).toBeCloseTo(858.14 / 453.59237, 3);
    expect(supplyLine({ ...MAIN, price: 0 }, { dogs: 1, days: 30 }, PLAN, null)).toMatchObject({ state: "ready", dayCost: 0 });
    expect(supplyLine({ ...MAIN, daily: 100, pack: 100 }, { dogs: 2, days: 28 }, null, null)).toMatchObject({ month: 5600, monthPacks: 56 });
    expect(supplyLine(MAIN, { dogs: 3, days: 30 }, PLAN, 3000)).toMatchObject({ used: 3000, usedCost: 36 });
    expect(gramsIn(100, "count")).toBeNull();
    expect(supplyTotals([supplyLine({ ...MAIN, price: null }, { dogs: 1, days: 30 }, PLAN, null)]).missing).toBe(1);
  });
});
