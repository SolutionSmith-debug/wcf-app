// WCF's workouts and programs among a member's own (src/lib/my-plans.ts): the weekdays, the week worked out from them and from
// what was logged, and how far along someone is. Who may reach what is in member-isolation.test.ts.
import { describe, expect, it } from "vitest";
import { readPlan, type Lift } from "../src/lib/lifting";
import { cleanDays, daysFor, daysText, myWeek, packDays, programDone, thenAndNow, unpackDays, weekdayOf } from "../src/lib/my-plans";
import type { LoggedWorkout } from "../src/lib/fitness";

const weeks = readPlan("Weeks 1-2\nDay 1: Lower\nBack squat | 3 | 5\nPlank | 2 | 30 sec\nDay 2: Upper\nBench press | 3 | 5\nDay 3: Pull\nRow | 3 | 8").weeks;
const p = { ref: "p", title: "Warrior", days: [1, 3, 5], weeks };
const lift = (week: number, day: number, date: string, more: Partial<Lift> = {}): Lift =>
  ({ program: "p", now: true, week, day, slot: 1, exercise: weeks[week - 1]!.days[day - 1]!.rows[0]!.exercise, date, sets: [{ reps: 5, pounds: 100 }], ...more });
const MON = "2026-12-21", TUE = "2026-12-22", WED = "2026-12-23", FRI = "2026-12-25", SUN = "2026-12-27";
/** "2026-12-23 1/2 done": what the week says, in short. */
const said = (lifts: Lift[], today: string, days = p.days) => {
  const { sessions, next } = myWeek([{ ...p, days }], [], lifts, [], today);
  return { week: sessions.map((s) => `${s.date} ${s.at!.week}/${s.at!.day}${s.done ? " done" : ""}`), next: next && `${next.date} ${next.at!.week}/${next.at!.day}` };
};

describe("the days of the week", () => {
  it("are kept in order, once each, and read back the same", () => {
    expect(cleanDays([5, 1, 3])).toEqual([1, 3, 5]);
    expect(unpackDays(packDays([1, 3, 5]))).toEqual([1, 3, 5]);
    for (const bad of [null, "", "0", "18", "11", 135]) expect(unpackDays(bad)).toBeNull();
    for (const bad of [null, "135", [0], [8], [2, 2], [1.5], ["1"]]) expect(cleanDays(bad)).toBeNull();
    expect([MON, SUN].map(weekdayOf)).toEqual([1, 7]);
  });
  it("start from as many as the program has, and are said in words", () => {
    expect(daysFor(weeks)).toEqual([1, 3, 5]);
    expect(daysFor(null)).toEqual([1, 4]);
    expect([daysText([2]), daysText([1, 3, 5]), daysText([1, 2, 3, 4, 5, 6, 7])]).toEqual(["Tuesday", "Monday, Wednesday and Friday", "Every day"]);
  });
});

describe("the week", () => {
  it("puts the next days of the program on their weekdays", () => {
    expect(said([], MON)).toEqual({ week: [`${MON} 1/1`, `${WED} 1/2`, `${FRI} 1/3`], next: "2026-12-28 2/1" });
  });
  it("keeps what was done on the day it was done, and carries on from there", () => {
    expect(said([lift(1, 1, MON)], MON)).toEqual({ week: [`${MON} 1/1 done`, `${WED} 1/2`, `${FRI} 1/3`], next: "2026-12-28 2/1" });
    expect(said([lift(1, 1, TUE)], TUE).week).toEqual([`${TUE} 1/1 done`, `${WED} 1/2`, `${FRI} 1/3`]);
  });
  it("waits when a day goes by: nothing is skipped and nothing says it was missed", () => {
    expect(said([], WED)).toEqual({ week: [`${WED} 1/1`, `${FRI} 1/2`], next: "2026-12-28 1/3" });
    expect(said([], SUN)).toEqual({ week: [], next: "2026-12-28 1/1" });
  });
  it("runs out at the end of the program", () => {
    expect(said([lift(2, 2, MON)], TUE)).toEqual({ week: [`${MON} 2/2 done`, `${WED} 2/3`], next: null });
    expect(said([lift(2, 3, MON)], TUE)).toEqual({ week: [`${MON} 2/3 done`], next: null });
  });
  it("starts from week 1 again after starting over", () => {
    expect(said([lift(2, 3, MON, { now: false })], TUE).week).toEqual([`${WED} 1/1`, `${FRI} 1/2`]);
  });
  it("says how much of a day is logged", () => {
    const s = myWeek([p], [], [lift(1, 1, MON)], [], MON).sessions[0]!;
    expect(s.at).toMatchObject({ logged: 1, exercises: ["Back squat", "Plank"] });
  });
  it("repeats a single workout on its days, and counts it done from the log", () => {
    const w = { ref: "w", title: "Twenty", days: [2, 5] }, log = [{ date: MON, workout: "Twenty" }, { date: MON, workout: "Other" }] as LoggedWorkout[];
    const { sessions, next } = myWeek([], [w], [], log, TUE);
    expect(sessions.map((s) => [s.date, s.done])).toEqual([[MON, true], [TUE, false], [FRI, false]]);
    expect(next?.date).toBe("2026-12-29");
  });
  it("leaves out what isn't among their own", () => {
    expect(myWeek([{ ...p, days: null }], [{ ref: "w", title: "Twenty", days: null }], [], [], MON)).toEqual({ sessions: [], next: null });
  });
});

describe("progress", () => {
  it("counts days of the program with something logged, this time through", () => {
    expect(programDone(p, [lift(1, 1, MON), lift(1, 2, WED), lift(1, 3, MON, { now: false }), lift(2, 1, MON, { program: "other" })])).toEqual({ done: 2, all: 6 });
  });
  it("sets the first time beside the latest, only for an exercise done on two days", () => {
    const last = lift(2, 1, WED, { sets: [{ reps: 5, pounds: 110 }] });
    expect(thenAndNow(p, [last, lift(1, 1, MON), lift(1, 2, WED)])).toEqual([{ exercise: "Back squat", sec: false, first: { date: MON, sets: [{ reps: 5, pounds: 100 }] }, last: { date: WED, sets: last.sets } }]);
  });
});
