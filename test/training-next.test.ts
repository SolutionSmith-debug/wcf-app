// A quiz whose reply was lost: is the newest try on the list the one that send saved?
import { describe, expect, it } from "vitest";
import { savedTry } from "../src/lib/training-next";
import type { TrainingTry } from "../src/lib/training-types";

const tryAt = (at: string | null, status: TrainingTry["status"] = "not-passed"): TrainingTry =>
  ({ at, status, written: 0, writtenMarked: false, points: 3, possible: 5, needed: 4, toReview: [] });
const days = (n: number) => Array.from({ length: n }, (_, i) => tryAt(`2026-12-${String(20 - i).padStart(2, "0")}T15:00:00Z`));

describe("a quiz sent when the reply was lost", () => {
  it("finds the new try while fewer than five are listed", () => {
    expect(savedTry(undefined, 0, [])).toBeNull();
    expect(savedTry(undefined, 0, days(1))).toEqual(days(1)[0]);
    expect(savedTry(days(2)[0], 2, days(2))).toBeNull();
    const now = [tryAt("2026-12-21T15:00:00Z", "passed"), ...days(2)];
    expect(savedTry(days(2)[0], 2, now)).toEqual(now[0]);
  });
  it("finds it when five were already listed: the list never gets longer than its latest five", () => {
    const before = days(5);
    const now = [tryAt("2026-12-21T15:00:00Z", "passed"), ...before.slice(0, 4)];
    expect(savedTry(before[0], 5, now)).toEqual(now[0]);
    // Nothing new was saved: the same five.
    expect(savedTry(before[0], 5, before)).toBeNull();
    // A trainer marked the newest one meanwhile: the same try, so still nothing new.
    expect(savedTry(before[0], 5, [{ ...before[0], status: "passed" }, ...before.slice(1)])).toBeNull();
    // The newest one was taken away in Salesforce: an older try is never this send's result.
    expect(savedTry(before[0], 5, [...before.slice(1), tryAt("2026-12-10T15:00:00Z")])).toBeNull();
    // A time that can't be read says nothing either way.
    expect(savedTry(before[0], 5, [tryAt(null), ...before.slice(0, 4)])).toBeNull();
  });
});
