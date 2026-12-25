// The gray target weights on lifting programs (src/lib/lift-targets.ts) and what a week of the log opens on (lift-weeks.ts).
import { describe, expect, it } from "vitest";
import type { LoggedWorkout } from "../src/lib/fitness";
import { increaseOf, percentOf, poundsText, targetFor, type TargetProgram } from "../src/lib/lift-targets";
import { changeText, liftTrends, weekDetail, wentUp } from "../src/lib/lift-weeks";
import { readPlan, type Lift, type LiftSet } from "../src/lib/lifting";
import { STARTER_PROGRAMS } from "../worker/lifting-starter";

const ADD5 = ["When you get every rep in every set, add 5 pounds next time."], LITTLE = ["When you get every rep with good form, add a little weight next time."];
/** One exercise, one line a week. */
const program = (rows: string[], steps = ADD5, name = "Back squat"): TargetProgram =>
  ({ ref: "p", steps, weeks: readPlan(rows.map((r, k) => `Week ${k + 1}\nDay 1\n${name} | ${r}`).join("\n")).weeks });
const sets = (n: number, reps: number, pounds: number | null): LiftSet[] => Array.from({ length: n }, () => ({ reps, pounds }));
const did = (week: number, s: LiftSet[], more: Partial<Lift> = {}): Lift => ({ program: "p", now: true, week, day: 1, slot: 1, exercise: "Back squat", date: `2026-12-${String(week * 2).padStart(2, "0")}`, sets: s, ...more });
const TODAY = "2026-12-20";
const aim = (p: TargetProgram, lifts: Lift[], week: number, today = TODAY) => targetFor(p, lifts, week, 1, 1, today);

describe("a target weight", () => {
  it("adds what the program says once every rep was done", () => {
    const p = program(["3 | 8 | Stop 3 short", "3 | 8 | Stop 3 short"]);
    expect(aim(p, [did(1, sets(3, 8, 95))], 2)?.pounds).toEqual([100, 100, 100]);
    expect(aim(p, [did(1, [...sets(2, 8, 95), { reps: 7, pounds: 95 }])], 2)?.pounds).toEqual([95, 95, 95]);
    expect(aim(p, [did(1, sets(2, 8, 95))], 2)?.pounds).toEqual([95, 95, 95]);
    expect(aim(p, [did(1, [{ reps: 8, pounds: 45 }, { reps: 8, pounds: 95 }, { reps: 8, pounds: 135 }])], 2)?.pounds).toEqual([50, 100, 140]);
  });
  it("needs the top of a range of reps, and never adds a big jump", () => {
    const p = program(["2 | 8-10", "2 | 8-10"]);
    expect(aim(p, [did(1, sets(2, 9, 100))], 2)?.pounds).toEqual([100, 100]);
    expect(aim(p, [did(1, sets(2, 10, 100))], 2)?.pounds).toEqual([105, 105]);
    expect(aim(p, [did(1, sets(2, 10, 15))], 2)?.pounds).toEqual([15, 15]);
  });
  it("follows the program's percentages, to the nearest weight a bar can hold", () => {
    const p = program(["4 | 5 | 70%", "4 | 5 | 75%", "4 | 5 | 75%", "4 | 5 | 65%"], LITTLE), one = did(1, sets(4, 5, 140));
    expect(aim(p, [one], 2)?.pounds).toEqual([150, 150, 150, 150]);
    expect(aim(p, [one, did(2, sets(4, 4, 150))], 3)?.pounds).toEqual([150, 150, 150, 150]);
    expect(aim(p, [one], 4)?.pounds).toEqual([130, 130, 130, 130]);
    expect(aim(p, [did(1, sets(4, 4, 140))], 2)?.pounds).toEqual([140, 140, 140, 140]);
    expect([percentOf("75-80%, RPE 7.5"), percentOf("72.5%"), percentOf("RPE 8"), percentOf(null)]).toEqual([77.5, 72.5, null, null]);
  });
  it("doesn't drift when the percentages go up and down for weeks", () => {
    const hard = [70, 75, 77.5, 72.5, 80, 67.5, 82.5, 75, 85, 70, 77.5, 80], p = program(hard.map((x) => `3 | 5 | ${x}%`), LITTLE), lifts = [did(1, sets(3, 5, 140), { date: "2026-12-01" })];
    for (let w = 2; w <= hard.length; w++) {
      const got = aim(p, lifts, w, "2026-12-12")!.pounds![0]!;
      expect(Math.abs(got - 2 * hard[w - 1]!)).toBeLessThanOrEqual(5);
      lifts.push(did(w, sets(3, 5, got), { date: `2026-12-${String(w).padStart(2, "0")}` }));
    }
  });
  it("gives no number with nothing to go by, only what they did in this program this time through", () => {
    const p = program(["3 | 8", "3 | 8"]), l = sets(3, 8, 95);
    for (const lifts of [[], [did(1, l, { program: "other" })], [did(1, l, { now: false })], [did(2, l)], [did(1, l, { exercise: "Front squat" })]]) {
      const t = aim(p, lifts, 2);
      expect(t?.pounds).toBeNull();
      expect(t?.why).toContain("Pick a weight");
    }
    expect(aim(p, [], 1)?.pounds).toBeNull();
  });
  it("gives none for a test of someone's best", () => {
    const p = program(["4 | 5 | 85%", "1 | As many as you can | 85%", "1 | 1 | 100%", "3 | 2 | 95%", "1 | 1 | RPE 8"], LITTLE);
    for (const week of [2, 3, 4, 5]) expect(aim(p, [did(1, sets(4, 5, 200))], week)).toMatchObject({ pounds: null, why: expect.stringContaining("tests") });
  });
  it("goes no higher after a month away, or for more reps", () => {
    const p = program(["3 | 6 | 70%", "3 | 6 | 80%"], LITTLE), q = program(["3 | 6 | RPE 7", "3 | 8 | RPE 8", "3 | 15 | RPE 8"]);
    expect(aim(p, [did(1, sets(3, 6, 140))], 2, "2027-02-01")?.pounds).toEqual([140, 140, 140]);
    expect(aim(q, [did(1, sets(3, 6, 140))], 2)?.pounds).toEqual([140, 140, 140]);
    expect(aim(q, [did(1, sets(3, 6, 140))], 3)?.pounds).toBeNull();
  });
  it("is lighter in a light week, and starts from the hard weeks after it", () => {
    const p = program(["3 | 6 | Stop 2 short", "2 | 6 | Easy | 2 min | About two thirds of last week's weight", "2 | 6 | Easy", "3 | 6 | Stop 2 short"]);
    const lifts = [did(1, sets(3, 6, 150)), did(2, sets(2, 6, 100))];
    expect(aim(p, lifts, 2)?.pounds).toEqual([100, 100]);
    expect(aim(p, lifts, 3)?.pounds).toBeNull();
    expect(aim(p, lifts, 4)?.pounds).toEqual([155, 155, 155]);
  });
  it("stays out of the way where weight says nothing", () => {
    expect(aim(program(["3 | 8", "3 | 8"]), [did(1, sets(3, 8, null))], 2)).toBeNull();
    expect(aim(program(["3 | 8", "3 | 8"], ADD5, "Assisted dip"), [did(1, sets(3, 8, 50), { exercise: "Assisted dip" })], 2)).toBeNull();
  });
  it("keeps last time's weight when the program names no number", () => {
    expect(aim(program(["3 | 8 | RPE 7", "3 | 8 | RPE 7"], LITTLE), [did(1, sets(3, 8, 95))], 2)).toMatchObject({ pounds: [95, 95, 95], why: expect.stringContaining("add a little") });
    expect([increaseOf(ADD5), increaseOf(LITTLE), increaseOf(["Rest two days."]), increaseOf(["Add 2.5 lb when you get every rep."])]).toEqual([5, "some", null, 2.5]);
    expect(increaseOf(STARTER_PROGRAMS.find((x) => x.title === "Weekly Warrior")!.steps)).toBe(5);
  });
  it("reads short", () => {
    expect([poundsText([100, 100]), poundsText([45, 95.5]), poundsText([null, null]), poundsText(null)]).toEqual(["100\u00a0lb", "45, 95.5\u00a0lb", "", ""]);
  });
});

describe("a week that opens", () => {
  const weeks = readPlan("Weeks 1-2\nDay 1: Lower\nBack squat | 3 | 8\nPlank | 1 | 30 sec").weeks, programs = [{ ref: "p", title: "Warrior", weeks }];
  const at = (date: string, s: LiftSet[], more: Partial<Lift> = {}) => did(1, s, { date, ...more });
  const lifts = [at("2026-12-22", sets(3, 8, 100), { week: 2 }), at("2026-12-22", sets(1, 40, null), { week: 2, slot: 2, exercise: "Plank" }), at("2026-12-15", sets(3, 8, 95)), at("2026-12-15", sets(1, 30, null), { slot: 2, exercise: "Plank" })];
  const walk: LoggedWorkout = { ref: "w", date: "2026-12-24", activity: "Walking", minutes: 30, effort: null, note: null, workout: null };

  it("lists its days, latest first, with every workout and how each lift changed", () => {
    const days = weekDetail("2026-12-21", [walk, { ...walk, ref: "x", date: "2026-12-20" }], lifts, programs);
    expect(days.map((d) => [d.date, d.workouts.length, d.sessions.length])).toEqual([["2026-12-24", 1, 0], ["2026-12-22", 0, 1]]);
    const s = days[1]!.sessions[0]!;
    expect([s.program, s.week, s.day]).toEqual(["Warrior", 2, 1]);
    expect(s.lifts.map((x) => [x.exercise, changeText(x.change, x.sec), wentUp(x)])).toEqual([["Back squat", "5 lb more", true], ["Plank", "10 seconds more", true]]);
    expect(weekDetail("2026-12-14", [], lifts, programs)[0]!.sessions[0]!.lifts.map((x) => changeText(x.change, x.sec))).toEqual(["First time", "First time"]);
    expect(weekDetail("2026-12-07", [], lifts, programs)).toEqual([]);
  });
  it("puts two lines of one exercise together, and names no program it can't find", () => {
    const d = weekDetail("2026-12-14", [], [at("2026-12-15", sets(1, 3, 150), { program: null }), at("2026-12-15", sets(2, 8, 120), { program: null, slot: 2 })], programs)[0]!;
    expect(d.sessions).toMatchObject([{ program: null, lifts: [{ exercise: "Back squat", sets: [{ reps: 3 }, { reps: 8 }, { reps: 8 }] }] }]);
  });
  it("shows each lift's heaviest set a week", () => {
    expect(liftTrends(lifts)).toEqual([{ exercise: "Back squat", first: 95, now: 100, weeks: [{ start: "2026-12-21", pounds: 100 }, { start: "2026-12-14", pounds: 95 }] }]);
    expect(liftTrends(lifts.slice(0, 2))).toEqual([]);
  });
});
