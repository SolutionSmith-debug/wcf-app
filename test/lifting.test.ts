// Lifting programs (src/lib/lifting.ts): how a plan is read, how sets are kept, where an address points, and that WCF's
// starting programs and exercise pages (worker/lifting-starter.ts) can be saved as they are. The member's own-record tests are in
// member-isolation.test.ts, and the staff side's in fitness.test.ts.
import { describe, expect, it } from "vitest";
import STAFF_APEX from "../salesforce/classes/WCF_AppFitness.cls?raw";
import { EXERCISE_AREAS, areaOf, itemProblems } from "../src/lib/fitness";
import {
  PLAN_HELP, findExercise, liftAddress, liftAt, liftsOf, nextDay, packSets, programHref, readPlan, setsOk, setsText, slugOf, tidyPlan, timed, unpackSets, videoOf, withoutPage, type Lift,
} from "../src/lib/lifting";
import { STARTER_EXERCISES, STARTER_PROGRAMS } from "../worker/lifting-starter";

const PLAN = "Weeks 1-2\nDay 1: Lower\nBack squat | 3 | 5 | RPE 7 | 3 min | Slow down\nA1: Leg curl | 2 | 12\nA2. Plank | 2 | 30 sec\nDay 2\nBench press\t3\t8\t70%\nWeek 3\nDay 1: Test\nDeadlift | 1 | 1";
const lift = (p: Partial<Lift>): Lift => ({ program: "p", now: true, week: 1, day: 1, slot: 1, exercise: "Back squat", date: "2026-12-01", sets: [{ reps: 5, pounds: 100 }], ...p });

describe("reading a plan", () => {
  it("reads weeks, days, back-to-back pairs and rows pasted from a spreadsheet", () => {
    const { weeks, problems } = readPlan(PLAN);
    expect(problems).toEqual([]);
    expect(weeks.map((w) => w.days.map((d) => d.name))).toEqual([["Lower", "Day 2"], ["Lower", "Day 2"], ["Test"]]);
    expect(weeks[1]!.days[0]!.rows).toEqual([
      { pair: null, exercise: "Back squat", sets: 3, reps: "5", hard: "RPE 7", rest: "3 min", note: "Slow down" },
      { pair: "A1", exercise: "Leg curl", sets: 2, reps: "12", hard: null, rest: null, note: null },
      { pair: "A2", exercise: "Plank", sets: 2, reps: "30 sec", hard: null, rest: null, note: null },
    ]);
    expect(weeks[0]!.days[1]!.rows[0]).toMatchObject({ exercise: "Bench press", hard: "70%" });
    expect(readPlan(PLAN_HELP).problems).toEqual([]);
  });

  it("says which line it can't read, and why", () => {
    for (const [text, why] of [
      ["", "Write the plan"], ["Back squat | 3 | 5", "put a day line first"], ["Day 1: A", "put a week line first"], ["Week 2", "the next week should be week 1"],
      ["Week 1\nDay 2: B", "the next day should be day 1"], ["Week 1\nDay 1\nSquat | lots | 5", "Line 3: after the name, put how many sets"], ["Week 1\nDay 1\nSquat | 3", "put the reps"],
      ["Week 1\nDay 1", "a day with no exercises"], ["Weeks 1-17", "keep it to 16 weeks"], ["Week 1", "Week 1 has no days"],
    ]) expect(readPlan(text!).problems.join(" ")).toContain(why);
  });

  it("tidies a plan without changing what it says", () => {
    const tidy = tidyPlan(`${PLAN.replace(/ \| /g, "|")}\t\t\n\n\n`);
    expect(tidy).toContain("Bench press | 3 | 8 | 70%");
    expect(readPlan(tidy)).toEqual(readPlan(PLAN));
    expect(tidyPlan(tidy)).toBe(tidy);
  });

  it("finds an exercise's page under any of its names", () => {
    const pages = [{ title: "Lying leg curl", also: ["Leg curl"] }, { title: "Plank", also: [] }];
    expect(findExercise(pages, " LEG  curl ")?.title).toBe("Lying leg curl");
    expect(withoutPage(readPlan(PLAN).weeks, pages)).toEqual(["Back squat", "Bench press", "Deadlift"]);
  });
});

describe("sets", () => {
  it("are kept short, read back the same, and shown in words", () => {
    const sets = [{ reps: 8, pounds: 95 }, { reps: 7, pounds: 97.5 }, { reps: 12, pounds: null }];
    expect(packSets(sets)).toBe("8x95,7x97.5,12x");
    expect(unpackSets("8x95,7x97.5,12x")).toEqual(sets);
    const shown = (x: Parameters<typeof setsText>[0], sec: boolean) => setsText(x, sec).replaceAll("\u00a0", " ");
    expect(shown(sets, false)).toBe("8 × 95, 7 × 97.5, 12 lb");
    expect(shown([{ reps: 30, pounds: null }], true)).toBe("30 sec");
    for (const bad of ["", "8", "0x5", "8x0", "8x1501", "8x95;", null, Array(11).fill("8x5").join()]) expect(unpackSets(bad)).toBeNull();
    expect(setsOk([{ reps: 8, pounds: 95.25 }])).toBe(false);
    expect([timed("30 sec"), timed("40 seconds each"), timed("8-10")]).toEqual([true, true, false]);
  });

  it("belong to one line of the plan, this time through, and to an exercise's whole history", () => {
    const old = lift({ now: false, date: "2026-10-01" }), all = [old, lift({}), lift({ slot: 2, exercise: "Low-bar back squat", date: "2026-12-03" })];
    expect(liftAt(all, "p", 1, 1, 1, "back squat")).toBe(all[1]);
    expect(liftAt(all, "p", 1, 1, 1, "Front squat")).toBeUndefined();
    expect(liftsOf(all, { title: "Back squat", also: ["Low-bar back squat"] }).map((l) => l.date)).toEqual(["2026-12-03", "2026-12-01", "2026-10-01"]);
  });

  it("move someone on to the day after the last one they logged", () => {
    const p = { ref: "p", weeks: readPlan(PLAN).weeks };
    expect(nextDay(p, [])).toEqual({ week: 1, day: 1 });
    expect(nextDay(p, [lift({ week: 2, day: 1 }), lift({})])).toEqual({ week: 2, day: 2 });
    expect(nextDay(p, [lift({ week: 3 })])).toBeNull();
    expect(nextDay(p, [lift({ week: 3, now: false })])).toEqual({ week: 1, day: 1 });
  });
});

describe("addresses", () => {
  it("point at a program, a day, or one exercise in it", () => {
    expect(programHref("Weekly Warrior", 2, 1, 3)).toBe("/member/fitness/programs/weekly-warrior/2/1/3");
    expect(liftAddress("/member/fitness/programs/weekly-warrior/2/1/3")).toEqual({ at: { program: "weekly-warrior", week: 2, day: 1, slot: 3 } });
    expect(liftAddress("/member/fitness/programs/weekly-warrior")).toEqual({ at: { program: "weekly-warrior" } });
    expect(liftAddress("/member/fitness/exercises/dip")).toEqual({ exercise: "dip" });
    expect(liftAddress("/member/fitness/exercises")).toEqual({ exercise: "" });
    for (const no of ["/member/fitness", "/member/fitness/programs/a/1", "/member/fitness/programs/a/0/1", "/member/fitness/programs/a/1/8", "/member/fitness/exercises/A b"]) expect(liftAddress(no)).toBeNull();
  });

  it("take a YouTube address in any of its shapes, and nothing else", () => {
    for (const ok of ["https://www.youtube.com/watch?v=gCESNsDsbqk&t=9s", "youtu.be/gCESNsDsbqk?si=x", "https://m.youtube.com/shorts/gCESNsDsbqk", "gCESNsDsbqk"]) expect(videoOf(ok)).toBe("gCESNsDsbqk");
    for (const no of ["", "https://example.org/watch?v=gCESNsDsbqk", "https://youtube.com.example.org/watch?v=gCESNsDsbqk", "https://www.youtube.com/@someone", "javascript:alert(1)"]) expect(videoOf(no)).toBeNull();
  });
});

describe("WCF's starting programs and exercise pages", () => {
  it("can all be saved as they are, and every exercise in them has a page with a video", () => {
    for (const i of [...STARTER_PROGRAMS, ...STARTER_EXERCISES]) expect([i.title, itemProblems(i)]).toEqual([i.title, []]);
    for (const p of STARTER_PROGRAMS) expect([p.title, withoutPage(readPlan(p.plan!).weeks, STARTER_EXERCISES)]).toEqual([p.title, []]);
    for (const x of STARTER_EXERCISES) expect([x.title, x.video !== null && x.watch.length > 0 && x.steps.length >= 3]).toEqual([x.title, true]);
  });

  it("have no name or address twice", () => {
    const names = STARTER_EXERCISES.flatMap((x) => [x.title, ...x.also].map((n) => n.toLowerCase())), slugs = STARTER_EXERCISES.map((x) => slugOf(x.title));
    expect(names.filter((n, k) => names.indexOf(n) !== k)).toEqual([]);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("have something for each part of Stretch and bands, and Salesforce takes the same parts", () => {
    for (const a of EXERCISE_AREAS) expect(STARTER_EXERCISES.filter((x) => x.activity === a).length, a).toBeGreaterThanOrEqual(9);
    expect(STARTER_EXERCISES.every((x) => x.activity === null || areaOf(x.activity) !== null)).toBe(true);
    expect([...STAFF_APEX.match(/AREAS = new Set<String>\{([^}]*)\}/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...EXERCISE_AREAS]);
  });
});
