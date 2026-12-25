// An amount someone types: commas only where they group thousands, so a slip is never saved as a hundred times more.
import { describe, expect, it } from "vitest";
import { readMoney } from "../src/lib/donor-pages";
import { typedAmount } from "../src/lib/format";

describe("an amount as typed", () => {
  it("reads dollars with or without the sign, cents and commas", () => {
    expect(["45", "$45.5", " 1,250.00 ", "$ 12,345,678", "1250", ".50", "0"].map(typedAmount)).toEqual([45, 45.5, 1250, 12345678, 1250, 0.5, 0]);
  });
  it("refuses a comma that isn't between thousands, and anything else", () => {
    for (const s of ["12,50", "1,2,3", "1,25.00", "12,5000", "", "$", ".", "-5", "1e3", "ten", "4.5.6"]) expect(typedAmount(s), s).toBeNaN();
  });
  it("a figure for donors has whole cents", () => {
    expect(readMoney("$330,858")).toBe(330858);
    expect(readMoney("12.505")).toBeNull();
    expect(readMoney("12,50")).toBeNull();
  });
});
