import { describe, expect, it } from "vitest";
import { cleanSeen, slidesOpen, startSlide } from "../src/lib/slides-seen";

// A module's quiz opens after its last slide, and a module goes on where the handler stopped.
describe("training slides seen", () => {
  it("opens the slides one by one, and all of them once a quiz was sent", () => {
    expect(slidesOpen(8, 0, false)).toBe(1);
    expect(slidesOpen(8, 3, false)).toBe(3);
    expect(slidesOpen(8, 0, true)).toBe(8);
    // The module got shorter since.
    expect(slidesOpen(4, 7, false)).toBe(4);
  });

  it("never lets the address skip ahead", () => {
    expect(startSlide(8, 3, 8)).toBe(2);
    expect(startSlide(8, 3, 2)).toBe(1);
  });

  it("goes on where they stopped, and starts over once every slide was seen", () => {
    expect(startSlide(8, 3, 0)).toBe(2);
    expect(startSlide(8, 1, NaN)).toBe(0);
    expect(startSlide(8, 8, 0)).toBe(0);
  });

  it("throws away anything it didn't write", () => {
    expect(cleanSeen({ 1: 5, 2: -1, 3: "4", x: 2, 4: 1.5, 5: 9999 })).toEqual({ 1: 5 });
    expect(cleanSeen([3])).toEqual({});
    expect(cleanSeen(null)).toEqual({});
  });
});
