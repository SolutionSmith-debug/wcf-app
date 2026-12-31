// The feeding tracker's sums, held against the numbers WCF's own tracker workbook gives for the same made-up dog.
import { describe, expect, it } from "vitest";
import {
  BLANK_DAY, BLANK_PLAN, BLANK_PRODUCT, batchSums, dayFlag, dayKcal, dayShare, dayWhy, gramsIn, oz, planSums, review, supplyLine, supplyTotals,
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
  it("gives the workbook's numbers for the same dog", () => {
    const s = planSums(PLAN);
    expect(s.resting).toBeCloseTo(895.891, 2);
    expect(s.target).toBeCloseTo(1433.426, 2);
    expect(s.treats).toBeCloseTo(118.75, 6);
    expect(s.share).toBeCloseTo(0.0828, 4);
    expect(s.mainKcal).toBeCloseTo(1314.676, 2);
    expect(s.mainG).toBeCloseTo(858.14, 1);
    expect(oz(s.mainG!)).toBeCloseTo(30.27, 2);
    expect(s.mealG).toBeCloseTo(429.07, 1);
    expect(s.state).toBe("ready");
  });

  it("goes by the vet's weight and calories when they are there", () => {
    expect(planSums({ ...PLAN, vetKcal: 1200 }).target).toBe(1200);
    expect(planSums({ ...PLAN, vetWeightLb: 60 }).target!).toBeLessThan(planSums(PLAN).target!);
    expect(planSums({ ...PLAN, otherKcalKg: 3064 }).otherG).toBeCloseTo(planSums(PLAN).mainG! / 2, 6);
  });

  it("says what is missing or worth a look, and never guesses a number", () => {
    expect(planSums(BLANK_PLAN)).toEqual({ resting: null, target: null, treats: null, extras: null, share: null, mainKcal: null, mainG: null, mealG: null, otherG: null, state: "incomplete" });
    expect(planSums({ ...PLAN, treatOneInMain: null })).toMatchObject({ state: "treats", treats: null, mainG: null });
    expect(planSums({ ...PLAN, treatOneInMain: true })).toMatchObject({ state: "ready", treats: 0 });
    expect(planSums({ ...PLAN, supplementKcal: 30 }).state).toBe("extras_share");
    expect(planSums({ ...PLAN, supplementKcal: 2000 })).toMatchObject({ state: "extras_over", mainKcal: null, mainG: null });
    expect(planSums({ ...PLAN, stage: "Breeding or nursing" }).state).toBe("special");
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
