// The feeding tracker's sums, held against the numbers of WCF's own workbooks (Dec 30 and 31 2026) for the same made-up dog. The
// T numbers are the second one's test cases.
import { describe, expect, it } from "vitest";
import {
  ADULTS, BLANK_DAY, BLANK_PLAN, BLANK_PRODUCT, batchSums, bookSums, byNeed, dayFlag, dayKcal, dayShare, dayWhy, factorWords, foodRecalled, foodRef, gramsIn, handbookFactor, isAdult, libraryFood, mealWords, needs, nextMeal, noExtras, oz, planSums, recordFile, recordSpan,
  refOf, review, stateWords, stock, supplyLine, supplyTotals, trend, type FeedingDay, type FeedingPlan, type FeedingRow, type PlanState,
} from "../src/lib/feeding";
import { BLANK_LABEL, CLAIMS, covers, forMain, forTraining, fullName, notReady, type FoodItem } from "../src/lib/dog-foods";

// 66 pounds, times 1.6, main food at 1,532 kcal/kg in two meals, and 50 g of training food at 2,375 kcal/kg on top.
const PLAN: FeedingPlan = {
  ...BLANK_PLAN, stage: "Adult working dog", weightLb: 66, factor: 1.6, foodKind: "Cooked", complete: true, foodKcalKg: 1532, meals: 2,
  treatOneG: 50, treatOneKcalKg: 2375, treatOneInMain: false, rewardKcal: 0, supplementKcal: 0,
};
const day = (d: string, v: Partial<FeedingDay> = {}): FeedingDay => ({ day: d, ...BLANK_DAY, entries: [], open: false, targetKcal: 1433.426, foodKcalKg: 1532, ...v });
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
    for (const k of ["stage", "factor", "foodKind", "complete", "foodKcalKg", "meals"] as const) expect(planSums({ ...PLAN, [k]: null }), k).toMatchObject({ ...HELD, state: "incomplete" });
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

  it("from a tenth of the day on the amount still shows, and says what the handbook says (T06, changed by Seth)", () => {
    const p = { ...PLAN, treatOneG: null, vetKcal: 1000, rewardKcal: 120 };
    expect(planSums(p)).toMatchObject({ state: "ready", share: 0.12, mainKcal: 880 });
    const says = (rewardKcal: number) => stateWords(p, planSums({ ...p, rewardKcal }));
    expect([says(120), says(100)]).toEqual(["12%", "10%"].map((x) => `Extras are ${x} of the day\u2019s calories. WCF\u2019s handbook says to keep them under 10%.`));
    expect(says(99)).toBe("Everything needed is filled in.");
  });

  it("a newborn never gets an amount, and a nursing dog only from a vet's own number (T07)", () => {
    expect(planSums({ ...PLAN, stage: "Neonate" })).toMatchObject({ ...HELD, resting: null, target: null, state: "newborn" });
    expect(planSums({ ...PLAN, stage: "Neonate", vetKcal: 300 })).toMatchObject({ ...HELD, state: "newborn" });
    expect(planSums({ ...PLAN, stage: "Breeding or nursing" })).toMatchObject({ ...HELD, target: null, state: "nursing" });
    expect(planSums({ ...PLAN, stage: "Breeding or nursing", vetKcal: 2600 })).toMatchObject({ state: "ready", target: 2600 });
  });

  it("raw food and a food that isn't complete for the stage never get an amount (T16)", () => {
    for (const foodKind of ["Raw", "Freeze-dried raw"] as const) expect(planSums({ ...PLAN, foodKind, vetKcal: 1400 }), foodKind).toMatchObject({ ...HELD, state: "raw" });
    expect(planSums({ ...PLAN, complete: false })).toMatchObject({ ...HELD, state: "not_complete" });
  });

  it("how much a dog works is written down and never changes a number", () => {
    for (const workload of ["Rest", "Heavy"] as const) expect(planSums({ ...PLAN, workload })).toEqual(planSums(PLAN));
  });

  it("the energy factor comes from WCF's handbook where it gives one, and says so (Seth, Dec 31 2026: Yes, fill it in)", () => {
    const of = (stage: FeedingPlan["stage"], adult: FeedingPlan["adult"] = null) => handbookFactor({ stage, adult });
    expect([of("Puppy under 4 months"), of("Puppy 4 months or older"), of("Adolescent")]).toEqual([3, 2, 2]);
    for (const stage of ["Adult working dog", "Mature adult", "Senior"] as const) {
      expect(ADULTS.map((a) => of(stage, a)), stage).toEqual([1.6, 1.8, 1.4]);
      expect(of(stage), "nobody said which kind").toBeNull();
      expect(isAdult(stage)).toBe(true);
    }
    // The handbook gives none for these: the app never makes one up, whatever else was picked.
    for (const stage of [null, "Neonate", "Weaning", "Breeding or nursing"] as const) { expect(of(stage, "Spayed or neutered"), String(stage)).toBeNull(); expect(isAdult(stage)).toBe(false); }
    const dog = { stage: "Senior", adult: "Gains weight easily" } as const;
    expect(factorWords({ ...dog, factor: 1.4 })).toBe("1.4, from WCF\u2019s handbook for an adult that gains weight easily");
    expect(factorWords({ ...dog, factor: 1.5 })).toBe("1.5, typed in place of the handbook\u2019s 1.4 for an adult that gains weight easily");
    expect([factorWords({ ...dog, factor: null }), factorWords({ stage: "Weaning", adult: null, factor: 2.5 }), factorWords({ stage: "Senior", adult: null, factor: 1.6 })]).toEqual([null, "2.5", "1.6"]);
    // What is asked for is what is missing: the kind of adult dog, or a number where the handbook has none.
    const asks = (p: Partial<FeedingPlan>) => stateWords({ ...PLAN, factor: null, ...p }, planSums({ ...PLAN, factor: null, ...p }));
    expect(asks({})).toBe("Still to fill in: whether the dog is spayed or neutered.");
    expect(asks({ stage: "Weaning" })).toBe("Still to fill in: energy factor.");
  });

  it("every reason for no amount has its own words, and none of them is an amount", () => {
    const all: PlanState[] = ["food_recalled", "food_hold", "newborn", "nursing", "raw", "incomplete", "not_complete", "extras_blank", "treats", "extras_over", "rewards_over", "ready"];
    const words = all.map((state) => stateWords(BLANK_PLAN, { ...planSums(PLAN), state }));
    expect(new Set(words).size).toBe(all.length);
    expect(words.join(" ")).not.toMatch(/\d+ ?g\b|undefined|null/);
    expect(stateWords(BLANK_PLAN, planSums(BLANK_PLAN))).toMatch(/life stage, weight, what kind of food/);
    // Nobody is asked to check a plan with a vet (Seth, Dec 31 2026). A nursing dog's number is a vet's own, and a newborn that isn't nursing is urgent.
    all.forEach((state, i) => { if (state !== "nursing" && state !== "newborn") expect(words[i], state).not.toMatch(/\bvet/i); });
  });

  it("the next meal comes from the plan's own times", () => {
    const p = { ...PLAN, times: "07:00,17:30" };
    expect([nextMeal(p, "06:59"), nextMeal(p, "07:00"), nextMeal(p, "18:00"), nextMeal(PLAN, "18:00")]).toEqual([{ at: "07:00", n: 0, tomorrow: false }, { at: "17:30", n: 1, tomorrow: false }, { at: "07:00", n: 0, tomorrow: true }, null]);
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

describe("the lines over time", () => {
  const TO = "2026-12-31", on = (day: string, v: Partial<FeedingDay>): FeedingDay => ({ day, ...BLANK_DAY, entries: [], open: false, ...v });
  const fed = (day: string, share: number, v: Partial<FeedingDay> = {}) => on(day, { mainG: share * 100, extraKcal: 0, foodKcalKg: 1000, targetKcal: 100, ...v });
  it("has a place for every day, and a day nobody logged stays empty", () => {
    const t = trend([fed(TO, 1), fed("2026-12-29", 0.8, { weightLb: 60 }), fed("2026-12-24", 1)], TO, 7);
    expect(t.map((p) => p.to)).toEqual(["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", TO]);
    expect(t.map((p) => p.share)).toEqual([null, null, null, null, 0.8, null, 1]);
    expect(t.map((p) => p.weightLb)).toEqual([null, null, null, null, 60, null, null]);
  });
  it("goes by weeks over 90 days: the average of the days that say it, and the last weigh-in", () => {
    const t = trend([fed(TO, 1, { weightLb: 61 }), fed("2026-12-26", 0.8, { weightLb: 60 }), on("2026-12-27", { mainG: 100 }), fed("2026-10-02", 1), fed("2026-10-03", 1)], TO, 90);
    expect([t.length, t[0].from, t[0].to, t[0].counted, t.at(-1)!.from]).toEqual([13, "2026-10-03", "2026-10-08", 1, "2026-12-25"]);
    expect([t.at(-1)!.share!.toFixed(2), t.at(-1)!.counted, t.at(-1)!.weightLb]).toEqual(["0.90", 2, 61]);
  });
});

describe("feedings one at a time", () => {
  it("a day nobody finished is never held against the target, and still says what stands out", () => {
    const open = day("2026-12-01", { ...FULL, mainG: 200, open: true });
    expect([dayKcal(open), dayShare(open), dayFlag(open)]).toEqual([null, null, "part"]);
    expect(dayFlag({ ...open, appetite: "None" })).toBe("today");
    expect(dayFlag({ ...open, open: false })).toBe("trend");
  });
  it("seven, thirty or ninety days", () => {
    const days = [0, 6, 7, 29, 30, 89, 90].map((n) => day(new Date(Date.UTC(2026, 11, 30 - n)).toISOString().slice(0, 10), FULL));
    expect([7, 30, 90].map((n) => review(days, "2026-12-30", n).logged)).toEqual([2, 4, 6]);
  });
});

describe("the library of foods", () => {
  const food: FoodItem = { ...BLANK_LABEL, product: "Working Dog", brand: "Sample Kitchen", kcalKg: 1532, source: "The bag", checkedOn: "2026-12-01", ref: "FOOD-00012", version: 3, status: "Approved" };
  it("a plan names the food and the version it copied", () => {
    expect([foodRef(food), refOf("FOOD-00012/3"), refOf("FOOD-12/3"), refOf(null)]).toEqual(["FOOD-00012/3", { ref: "FOOD-00012", version: 3 }, null, null]);
    expect(libraryFood({ ...PLAN, foodRef: "FOOD-00012/1" }, [food])).toBe(food);
    expect([fullName(food), fullName({ product: "Sample Kitchen Rolls", brand: "Sample Kitchen" })]).toEqual(["Sample Kitchen Working Dog", "Sample Kitchen Rolls"]);
  });
  it("a newer label never touches a plan, and a recall or a hold takes its amount away (T17, T18)", () => {
    const b = { plan: { ...PLAN, foodRef: "FOOD-00012/1" } };
    expect(bookSums(b, [{ ...food, kcalKg: 5000 }])).toEqual(planSums(PLAN));
    for (const [status, state] of [["Recalled", "food_recalled"], ["On hold", "food_hold"]] as const) expect(bookSums(b, [{ ...food, status }])).toMatchObject({ mainG: null, mealsG: null, mainKcal: null, state });
    for (const status of ["Retired", "Not checked"] as const) expect(bookSums(b, [{ ...food, status }])!.state).toBe("ready");
    expect(bookSums({ plan: null }, [food])).toBeNull();
    expect([foodRecalled(b, [{ ...food, status: "Recalled" }]), foodRecalled(b, [{ ...food, status: "On hold" }]), foodRecalled({ plan: null }, [{ ...food, status: "Recalled" }])]).toEqual([true, false, false]);
  });
  it("approved needs its calories, where the label was read and the day; raw food never is", () => {
    expect(notReady(food)).toEqual({});
    expect(Object.keys(notReady({ ...food, kcalKg: null, source: null, checkedOn: null }))).toEqual(["kcalKg", "source", "checkedOn"]);
    expect(notReady({ ...food, kind: "Supplement or topper", kcalKg: null })).toEqual({});
    expect(Object.keys(notReady({ ...food, kind: "Raw" }))).toEqual(["kind"]);
    expect([forMain(food), forMain({ ...food, status: "Not checked" }), forMain({ ...food, claim: "Not complete" }), forMain({ ...food, kind: "Treat" }), forTraining({ ...food, kind: "Treat", claim: "Not complete" })]).toEqual([true, false, false, false, true]);
  });
  it("whether the label covers a dog's stage, or the person has to say", () => {
    const by = (stage: FeedingPlan["stage"]) => CLAIMS.map((c) => covers(c, stage));
    expect(by("Adult working dog")).toEqual([true, false, true, true, false]);
    expect(by("Puppy under 4 months")).toEqual([false, true, true, null, false]);
    expect(by(null)).toEqual([null, null, true, null, false]);
  });
});

describe("what staff see", () => {
  const row: FeedingRow = { dogId: "a", dog: "Luna", handlerId: "h", handler: "Ann", startsOn: "2026-10-01", amount: true, food: null, loggedOn: "2026-12-29", weighedOn: "2026-12-20" }, on = "2026-12-30";
  it("what each plan needs, the most pressing first", () => {
    expect(needs(row, on)).toEqual([]);
    expect(needs({ ...row, startsOn: null, amount: false, loggedOn: null, weighedOn: null }, on)).toEqual(["no_plan"]);
    expect(needs({ ...row, food: "Recalled", amount: false, loggedOn: "2026-12-16", weighedOn: null }, on)).toEqual(["recalled", "no_amount", "quiet", "weigh"]);
    expect(needs({ ...row, food: "On hold" }, on)).toEqual(["food_hold"]);
    expect(needs({ ...row, loggedOn: "2026-12-17", weighedOn: "2026-11-16" }, on)).toEqual([]);
    // A plan made this week hasn't had time to go quiet.
    expect(needs({ ...row, startsOn: "2026-12-26", loggedOn: null, weighedOn: null }, on)).toEqual([]);
    const quiet = (dog: string) => ({ ...row, dog, loggedOn: null });
    expect(byNeed([row, quiet("Sage"), quiet("Duke"), { ...row, dog: "Rex", food: "Recalled" }], on).map((r) => r.dog)).toEqual(["Rex", "Duke", "Sage", "Luna"]);
  });
  it("the record's file name says how many days, and no other name is a file", () => {
    expect([recordFile(30), recordSpan("WCF-feeding-90.pdf"), recordSpan("WCF-feeding-31.pdf")]).toEqual(["WCF-feeding-30.pdf", 90, null]);
  });
});

describe("food that spoils once opened", () => {
  const bag = (pack: number, openDays: number | null) => ({ pack, openDays, sealed: null, left: null, openedOn: null });
  it("gives the workbook's numbers (T12, T13)", () => {
    const a = stock(bag(680.388555, 7), 50, 30, "2026-12-01")!;
    expect([a.opened, a.buy, a.lasts]).toEqual([5, 5, null]);
    expect(a.waste).toBeCloseTo(1321.55, 1);
    expect(a.over).toBeCloseTo(580.39, 1);
    for (const [days, opened, waste] of [[14, 3, 2228.74], [7, 5, 5857.48]] as const) {
      const b = stock(bag(1814.36948, days), 50, 30, "2026-12-01")!;
      expect(b.opened).toBe(opened);
      expect([b.waste!.toFixed(2), b.over.toFixed(2)]).toEqual([waste.toFixed(2), "1714.37"]);
    }
  });
  it("what is at home is used first, and thrown away on the day its time is up", () => {
    // 200 g left in a bag opened 5 days before, and one more at home: 2 days of 50 g, then the rest is too old.
    const s = stock({ pack: 500, openDays: 7, sealed: 1, left: 200, openedOn: "2026-11-26" }, 50, 12, "2026-12-01")!;
    expect(s).toMatchObject({ opened: 2, buy: 1, lasts: 9 });
    expect(s.waste).toBe(100 + 150);
    expect(s.over).toBe(350);
    // Nobody typed how long it keeps: nobody can say what is thrown away.
    expect(stock(bag(500, null), 50, 12, "2026-12-01")).toMatchObject({ opened: 2, waste: null, over: 400 });
    expect(stock({ ...bag(500, 7), sealed: 3 }, 50, 12, "2026-12-01")).toMatchObject({ buy: 0, lasts: 12 });
    expect([stock(bag(0, 7), 50, 12, "2026-12-01"), stock({ ...bag(500, 7), pack: null }, 50, 12, "2026-12-01")]).toEqual([null, null]);
  });
});

describe("cost and supply", () => {
  const ONE = { dogs: 1, days: 30, countedOn: null };
  const MAIN = { ...BLANK_PRODUCT, source: "main", unit: "g", pack: 1000, price: 12 } as const, TREAT = { ...BLANK_PRODUCT, source: "treatOne", unit: "g", pack: 500, price: 10 } as const;
  it("gives the workbook's numbers: what is used, and whole packages to buy", () => {
    const lines = [MAIN, TREAT].map((x) => supplyLine(x, ONE, PLAN, null)), t = supplyTotals(lines);
    expect(t.dayCost).toBeCloseTo(11.298, 2);
    expect(t.weekCost).toBeCloseTo(79.084, 2);
    expect(t.monthCost).toBeCloseTo(338.93, 1);
    expect(lines.map((l) => l.monthPacks)).toEqual([26, 3]);
    expect(t.monthBuy).toBe(342);
    expect(t.missing).toBe(0);
  });

  it("two dogs, a week and a month, in whole bags (T08)", () => {
    const x = { ...BLANK_PRODUCT, unit: "g", pack: 10_000, price: 50, daily: 1000 } as const;
    expect(supplyLine(x, { ...ONE, dogs: 2 }, null, null)).toMatchObject({ week: 14_000, weekCost: 70, weekPacks: 2, weekBuy: 100, month: 60_000, monthCost: 300, monthPacks: 6, monthBuy: 300 });
  });

  it("main food and a reward on top, priced (T09)", () => {
    const t = supplyTotals([{ ...MAIN, pack: 10_000, price: 50 }, TREAT].map((x) => supplyLine(x, ONE, PLAN, null)));
    expect([t.dayCost, t.weekCost, t.monthCost].map((n) => n?.toFixed(2))).toEqual(["5.29", "37.04", "158.72"]);
  });

  it("a donated bag costs 0, and a blank price is missing, never free (T10, T11)", () => {
    const x = { ...BLANK_PRODUCT, unit: "g", pack: 1000, daily: 50 } as const, l = [{ ...x, price: 0 }, x].map((y) => supplyLine(y, ONE, null, null));
    expect(l.map((y) => [y.state, y.monthCost])).toEqual([["ready", 0], ["check", null]]);
    expect(supplyTotals(l)).toMatchObject({ monthCost: 0, missing: 1 });
    // Nobody knows the price of anything: the total isn't a zero.
    expect(supplyTotals(l.slice(1))).toMatchObject({ dayCost: null, monthCost: null, monthBuy: null, missing: 1 });
    expect(supplyLine({ ...MAIN, unit: "fl oz", pack: 32 }, ONE, PLAN, null)).toMatchObject({ state: "check", daily: null });
  });

  it("never counts food twice, never mixes units, and says what is missing", () => {
    expect(supplyLine(TREAT, ONE, { ...PLAN, treatOneInMain: true }, null).state).toBe("in_main");
    expect(supplyLine({ ...MAIN, unit: "mL" }, ONE, PLAN, null)).toMatchObject({ state: "check", daily: null });
    expect(supplyLine({ ...MAIN, unit: "lb wt", pack: 30 }, ONE, PLAN, null).daily).toBeCloseTo(858.14 / 453.59237, 3);
    expect(supplyLine({ ...MAIN, price: 0 }, ONE, PLAN, null)).toMatchObject({ state: "ready", dayCost: 0 });
    expect(supplyLine({ ...MAIN, daily: 100, pack: 100 }, { ...ONE, dogs: 2, days: 28 }, null, null)).toMatchObject({ month: 5600, monthPacks: 56 });
    expect(supplyLine(MAIN, { ...ONE, dogs: 3 }, PLAN, 3000)).toMatchObject({ used: 3000, usedCost: 36 });
    expect(gramsIn(100, "count")).toBeNull();
    expect(supplyTotals([supplyLine({ ...MAIN, price: null }, ONE, PLAN, null)]).missing).toBe(1);
  });
});
