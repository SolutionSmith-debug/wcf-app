// "opened today", "Since yesterday", "4 days ago" on Home, Everything waiting, a person's page and Summaries: counted in
// calendar days, as the words say. Times here have no zone, so they are read where the test runs, as a browser reads them.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ago } from "../src/lib/format";

const nowIs = (iso: string) => vi.spyOn(Date, "now").mockReturnValue(Date.parse(iso));
afterEach(() => vi.restoreAllMocks());

describe("how long ago", () => {
  it("says yesterday for yesterday afternoon, also first thing in the morning", () => {
    nowIs("2026-12-24T09:00:00");
    expect(ago("2026-12-23T15:00:00")).toBe("yesterday");   // 18 hours back
    expect(ago("2026-12-22T10:00:00")).toBe("2 days ago");   // 47 hours back
    expect(ago("2026-12-24T00:05:00")).toBe("today");
  });

  it("reads a row's day the same in the morning and the afternoon", () => {
    // Lists pass a calendar day as noon of that day: "New today", "Since yesterday", "Waiting 4 days" on Everything waiting.
    for (const now of ["2026-12-24T08:00:00", "2026-12-24T16:00:00"]) {
      nowIs(now);
      expect([ago("2026-12-24T12:00:00"), ago("2026-12-23T12:00:00"), ago("2026-12-20T12:00:00")], now).toEqual(["today", "yesterday", "4 days ago"]);
    }
  });

  it("keeps the rest: nothing without a date, today for a moment still to come, the date itself after 30 days", () => {
    nowIs("2026-12-24T09:00:00");
    expect([ago(null), ago("soon"), ago("2026-12-25T09:00:00"), ago("2026-11-25T23:00:00")]).toEqual(["", "", "today", "29 days ago"]);
    expect(ago("2026-11-24T09:00:00")).toMatch(/2026/);
  });
});
