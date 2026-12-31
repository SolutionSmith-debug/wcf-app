// The journey bar on My steps: the stops it shows and the line under it, for every stage Salesforce can send.
import { describe, expect, it } from "vitest";
import { DOG_STAGES, RES_STAGES, dogJourney, resiliencyJourney, type FollowUp, type Journey } from "../src/lib/journey";
import { shapeHome } from "../worker/member-data";

/** "Interest:done Intake:now Class:ahead ..." */
const bar = (j: Journey | null) => j?.stops.map((s) => `${s.label}:${s.state}`).join(" ");
const nowAt = (j: Journey | null) => j?.stops.filter((s) => s.state === "now").map((s) => s.label) ?? [];

describe("the Resiliency journey", () => {
  it("moves from interest to class, one stop marked now", () => {
    expect(bar(resiliencyJourney("interest", []))).toBe("Interest:done Intake:now Class:ahead Graduate:ahead 30 & 60 days:ahead");
    expect(resiliencyJourney("interest", [])!.link).toBeNull();
    expect(resiliencyJourney("invited", [])).toMatchObject({ now: "Next: your intake check-in.", link: { href: "/member/checkin" } });
    // An account from the interest form: the intake is open already, so nobody is told to wait for an invitation to it.
    expect(resiliencyJourney("interest", [], true)).toEqual(resiliencyJourney("invited", []));
    expect(resiliencyJourney("waiting", [], true)).toEqual(resiliencyJourney("waiting", []));
    expect(nowAt(resiliencyJourney("waiting", []))).toEqual(["Class"]);
    expect(resiliencyJourney("waiting", [])!.now).toContain("a place in a class");
    expect(resiliencyJourney("class", [])).toMatchObject({ now: "Now: your class.", link: { href: "/member/class" } });
  });

  it("after the course: the 30 and 60-day check-ins, then done", () => {
    const f = (a: FollowUp["state"], b: FollowUp["state"]): FollowUp[] => [{ wave: "30-Day", state: a }, { wave: "60-Day", state: b }];
    const open30 = resiliencyJourney("finished", f("open", "later"))!;
    expect(bar(open30)).toBe("Interest:done Intake:done Class:done Graduate:done 30 & 60 days:now");
    expect(open30).toMatchObject({ now: "Your 30-day check-in is open.", link: { href: "/member/checkin" } });
    expect(resiliencyJourney("finished", f("done", "open"))!.now).toBe("Your 60-day check-in is open.");
    expect(resiliencyJourney("finished", f("later", "later"))!.now).toBe("Next: your 30-day and 60-day check-ins. WCF emails you when each one opens.");
    expect(resiliencyJourney("finished", f("done", "later"))!.now).toBe("Next: your 60-day check-in. WCF emails you when it opens.");
    expect(resiliencyJourney("finished", f("closed", "later"))!.now).toBe("Next: your 60-day check-in. WCF emails you when it opens.");
    // Done or closed (missed): the bar is complete either way; a missed check-in is never called out.
    for (const done of [f("done", "done"), f("closed", "done"), f("closed", "closed")]) {
      const j = resiliencyJourney("finished", done)!;
      expect(j.stops.every((s) => s.state === "done")).toBe(true);
      expect(j.now).toBeNull();
    }
    // Classes from before the 30 and 60-day check-ins: the bar ends at Graduate.
    expect(bar(resiliencyJourney("finished", []))).toBe("Interest:done Intake:done Class:done Graduate:done");
  });

  it("shows nothing without a stage", () => {
    expect(resiliencyJourney(null, [])).toBeNull();
  });
});

describe("the service dog journey", () => {
  it("never says an interview is coming while WCF is reviewing (a decline reads the same)", () => {
    expect(bar(dogJourney("applying", null))).toBe("Applied:now In review:ahead Interview:ahead Decision:ahead");
    const review = dogJourney("review", null)!;
    expect(nowAt(review)).toEqual(["In review"]);
    expect(review.now).toBe("Now: WCF is reviewing your application.");
    expect(nowAt(dogJourney("interview", null))).toEqual(["Interview"]);
    expect(dogJourney("decision", null)!.stops.every((s) => s.state === "done")).toBe(true);
  });

  it("adds training for a handler, with modules done", () => {
    const t = dogJourney("decision", { done: 3, total: 8 })!;
    expect(bar(t)).toBe("Applied:done In review:done Interview:done Decision:done Training:now");
    expect(t).toMatchObject({ now: "Now: your training. 3 of 8 modules done.", link: { href: "/member/training" } });
    expect(dogJourney("decision", { done: 8, total: 8 })!.stops.every((s) => s.state === "done")).toBe(true);
    // No modules, or before the decision: no training stop.
    expect(dogJourney("decision", { done: 0, total: 0 })!.stops).toHaveLength(4);
    expect(dogJourney("review", { done: 0, total: 8 })!.stops.map((s) => s.label)).toContain("Training");
    expect(dogJourney(null, { done: 1, total: 8 })).toBeNull();
  });
});

describe("the open intake from Salesforce", () => {
  it("is a plain yes on the Resiliency track, and anything else is no", () => {
    const open = (key: string, intakeOpen?: unknown) => shapeHome({ tracks: [{ key, steps: [], stage: null, intakeOpen }] }).tracks[0].intakeOpen;
    expect(open("resiliency", true)).toBe(true);
    for (const x of [false, undefined, null, "true", 1]) expect(open("resiliency", x), String(x)).toBe(false);
    expect(open("k9", true)).toBe(false);
  });
});

describe("the stage from Salesforce", () => {
  it("keeps only stages the bar knows, per program", () => {
    const home = (key: string, stage: unknown, followUps: unknown = []) => shapeHome({ tracks: [{ key, label: "x", steps: [], stage, followUps }] }).tracks[0];
    for (const s of RES_STAGES) expect(home("resiliency", s).stage).toBe(s);
    for (const s of DOG_STAGES) expect(home("k9", s).stage).toBe(s);
    for (const bad of ["declined", "Class", "review", "", null, 3, { stage: "class" }]) expect(home("resiliency", bad).stage, String(bad)).toBeNull();
    for (const bad of ["declined", "disqualified", "class", "Interview"]) expect(home("k9", bad).stage).toBeNull();
    // Follow-ups: the 30 and 60-day only, known states only, each once; none on the dog track.
    expect(home("resiliency", "finished", [{ wave: "60-Day", state: "later" }, { wave: "3-Month", state: "open" }, { wave: "30-Day", state: "missed" }, { wave: "60-Day", state: "open" }, "x"]).followUps)
      .toEqual([{ wave: "60-Day", state: "later" }]);
    expect(home("k9", "review", [{ wave: "30-Day", state: "open" }]).followUps).toEqual([]);
  });
});
