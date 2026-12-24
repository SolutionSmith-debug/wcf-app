// Workouts members build (src/lib/member-workouts.ts): what can be saved, how a shared copy is read back, and where an address
// points. Whose workout it is, and who a copy reaches, are tested in member-isolation.test.ts and forum.test.ts.
import { describe, expect, it } from "vitest";
import {
  BUILT_MAX, asDay, builtHref, builtLiftOn, cleanWorkout, editHref, mineAddress, packRows, packShared, readRows, readShared, type BuiltLift, type BuiltRow,
} from "../src/lib/member-workouts";

const row = (over: Partial<BuiltRow> = {}): BuiltRow => ({ exercise: "Goblet squat", sets: 3, reps: "10", rest: "1 min", note: null, ...over });

describe("saving a workout", () => {
  it("keeps every part, and tidies what was typed", () => {
    expect(cleanWorkout("  Garage   day ", [row({ exercise: " Goblet  squat ", rest: "", note: "Heavy | slow" })])).toEqual({ title: "Garage day", rows: [row({ rest: null, note: "Heavy / slow" })] });
  });
  it("refuses what it can't save as it is", () => {
    for (const [title, rows] of [["", [row()]], ["!!!", [row()]], ["x".repeat(BUILT_MAX.title + 1), [row()]], ["A", []], ["A", Array(BUILT_MAX.rows + 1).fill(row())], ["A", "x"], ["A", [row({ sets: 0 })]], ["A", [row({ sets: 11 })]],
      ["A", [row({ sets: 2.5 })]], ["A", [row({ exercise: " " })]], ["A", [row({ reps: "" })]], ["A", [row({ note: "x".repeat(201) })]], ["A", [{ ...row(), member: "003" }]], ["A", [null]]] as const)
      expect(cleanWorkout(title, rows), JSON.stringify([title, rows]).slice(0, 80)).toBeNull();
  });
  it("reads back exactly what it kept, also after Salesforce's own line endings", () => {
    const w = { title: "Garage day", rows: [row(), row({ exercise: "Plank", reps: "30 sec", rest: null, note: "Breathe" })] };
    expect(readRows(w.title, packRows(w.rows))).toEqual(w);
    expect(readShared(packShared(w))).toEqual(w);
    expect(readShared(packShared(w).replace(/\n/g, "\r\n"))).toEqual(w);
    for (const bad of [null, "", "Only a name", "Name\nnot a plan", 7]) expect(readShared(bad)).toBeNull();
    expect(asDay(w).rows.map((r) => [r.exercise, r.pair, r.hard])).toEqual([["Goblet squat", null, null], ["Plank", null, null]]);
  });
});

describe("what was done on a day", () => {
  it("is that day's only, and not another exercise's that used to be on the line", () => {
    const l: BuiltLift = { workout: "w", slot: 1, exercise: "Goblet squat", date: "2026-12-20", sets: [{ reps: 10, pounds: 40 }] };
    expect(builtLiftOn([l], "w", 1, "goblet squat", "2026-12-20")).toBe(l);
    for (const [w, s, x, d] of [["v", 1, "Goblet squat", "2026-12-20"], ["w", 2, "Goblet squat", "2026-12-20"], ["w", 1, "Plank", "2026-12-20"], ["w", 1, "Goblet squat", "2026-12-21"]] as const) expect(builtLiftOn([l], w, s, x, d)).toBeUndefined();
  });
});

describe("addresses", () => {
  it("point at the list, one workout, one exercise in it, or the builder", () => {
    expect(mineAddress("/member/fitness/mine")).toEqual({});
    expect(mineAddress(builtHref("Garage Day!"))).toEqual({ workout: "garage-day" });
    expect(mineAddress(builtHref("Garage day", 2))).toEqual({ workout: "garage-day", slot: 2 });
    expect(mineAddress("/member/fitness/build")).toEqual({ build: true });
    expect(mineAddress(editHref("Garage day"))).toEqual({ workout: "garage-day", build: true });
    for (const p of ["/member/fitness", "/member/fitness/build/garage-day/1", "/member/fitness/mine/garage-day/0", "/member/fitness/mine/Garage"]) expect(mineAddress(p), p).toBeNull();
  });
});
