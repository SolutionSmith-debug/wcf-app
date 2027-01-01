// Where a line on a person's timeline leads (src/lib/timeline-links.ts): only to a page the staff member has.
import { describe, expect, it } from "vitest";
import { timelineHref } from "../src/lib/timeline-links";
import { NO_TRACK, type MyTrack } from "../src/lib/tracks";

const on = (track: MyTrack["track"]): MyTrack => ({ track, roles: [], flags: false });
const line = (page: "dog" | "application" | "session" | "event") => ({ cohortId: null, opens: { page, id: "a0XSAMPLE0000101" } });

describe("a timeline line's own page", () => {
  it("opens for leadership", () => {
    expect(timelineHref(line("dog"), NO_TRACK)).toBe("/service-dog/dogs/a0XSAMPLE0000101");
    expect(timelineHref(line("application"), NO_TRACK)).toBe("/service-dog/application/a0XSAMPLE0000101");
    expect(timelineHref(line("session"), NO_TRACK)).toBe("/training/one-on-one/a0XSAMPLE0000101");
    expect(timelineHref(line("event"), NO_TRACK)).toBe("/event-signups/a0XSAMPLE0000101");
    expect(timelineHref({ cohortId: "a0YSAMPLE000003", opens: null }, NO_TRACK)).toBe("/resiliency?cohort=a0YSAMPLE000003");
    expect(timelineHref({ cohortId: null, opens: null }, NO_TRACK)).toBeNull();
  });
  it("is plain text for a track without that page", () => {
    expect(timelineHref(line("dog"), on("community"))).toBeNull();
    expect(timelineHref(line("event"), on("community"))).not.toBeNull();
    expect(timelineHref(line("event"), on("k9"))).toBeNull();
    expect(timelineHref(line("dog"), on("k9"))).not.toBeNull();
    expect(timelineHref({ cohortId: "a0YSAMPLE000003", opens: null }, on("community"))).toBeNull();
  });
});
