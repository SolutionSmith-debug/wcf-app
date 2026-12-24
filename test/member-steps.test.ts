// The To do list on My steps: what goes on it, and in which order.
import { describe, expect, it } from "vitest";
import { recentSkills } from "../src/lib/practice";
import { memberSteps, opensWithFinish, type StepsFrom } from "../src/lib/steps";

const TODAY = "2026-12-24";
const record = (dog: string, what: string, dueOn: string, days: number) => ({ dog, what, dueOn, days });
const makeup = (week: number, due: string | null, state = "open") => ({ week, makeup: { state, due, required: false, watchedEnough: false } });
const checks = (over: Partial<NonNullable<StepsFrom["checks"]>> = {}) => ({
  inClass: true, finished: false, required: true,
  weeks: [{ week: 1, open: true, done: true }, { week: 2, open: true, done: false }, { week: 3, open: true, done: false }, { week: 4, open: false, done: false }], ...over,
});
const kinds = (from: StepsFrom) => memberSteps(from, TODAY).map((s) => s.kind);

describe("the To do list on My steps", () => {
  it("puts late and soon first by day, then what has no date, then what is due later, and the photo last", () => {
    const steps = memberSteps({
      needsPhoto: true,
      rate: { week: 2, title: null },
      checks: checks(),
      reminders: [record("Ranger", "Rabies", "2027-01-12", 19), record("Ranger", "County license", "2026-12-20", -4)],
      nights: [makeup(2, "2026-12-31T03:00:00Z")],
      checkins: [{ label: "30-day check-in", due: "2026-12-26", state: "open" }],
    }, TODAY);
    expect(steps.map((s) => `${s.kind}:${s.due}`)).toEqual([
      "record:2026-12-20", "checkin:2026-12-26", "makeup:2026-12-30", "quiz:null", "rate:null", "record:2027-01-12", "photo:null",
    ]);
  });

  it("opens with a message from WCF nobody has read, even before something late", () => {
    expect(kinds({ unread: 2, reminders: [record("Ranger", "Rabies", "2026-12-01", -23)] })).toEqual(["message", "record"]);
    expect(kinds({ unread: 0 })).toEqual([]);
  });

  it("a make-up's day is the Eastern one, and one without a due time is still listed", () => {
    expect(memberSteps({ nights: [makeup(1, "2026-12-26T04:59:00Z")] }, TODAY)).toMatchObject([{ due: "2026-12-25", week: 1 }]);
    expect(memberSteps({ nights: [makeup(1, null), makeup(3, "not a time")] }, TODAY)).toMatchObject([{ due: null, week: 1 }, { due: null, week: 3 }]);
  });

  it("lists only what is open", () => {
    expect(kinds({
      nights: [makeup(1, null, "done"), makeup(2, null, "coming"), makeup(3, null, "closed"), { week: 4, makeup: null }],
      checkins: [{ label: "Intake", due: null, state: "done" }, { label: "60-day check-in", due: null, state: "later" }],
      checks: checks({ weeks: [{ week: 1, open: true, done: true }, { week: 2, open: false, done: false }] }),
      needsPhoto: false, needsZoom: false,
    })).toEqual([]);
    expect(kinds({ checks: checks({ inClass: false }) })).toEqual([]);
    expect(kinds({ checks: null })).toEqual([]);
  });

  it("shows the next quiz and how many wait behind it, and says so when the certificate waits on them", () => {
    expect(memberSteps({ checks: checks() }, TODAY)).toEqual([{ kind: "quiz", due: null, week: 2, more: 1, needed: false }]);
    expect(memberSteps({ checks: checks({ finished: true }) }, TODAY)).toMatchObject([{ needed: true }]);
    expect(memberSteps({ checks: checks({ finished: true, required: false }) }, TODAY)).toMatchObject([{ needed: false }]);
  });
});

describe("the skills offered first when logging practice", () => {
  const skills = ["Focus and name", "Sit", "Down", "Stay", "Heel"];
  it("starts with the ones worked on last, once each, and fills up from the list", () => {
    expect(recentSkills(skills, [{ skills: ["Stay", "Sit"] }, { skills: ["Sit", "Heel"] }], 4)).toEqual(["Stay", "Sit", "Heel", "Focus and name"]);
    expect(recentSkills(skills, [], 2)).toEqual(["Focus and name", "Sit"]);
  });
  it("never offers a skill WCF has taken off the list", () => {
    expect(recentSkills(skills, [{ skills: ["Old skill", "Down"] }], 2)).toEqual(["Down", "Focus and name"]);
  });
});

describe("the finish at the top of My steps", () => {
  it("is for someone who finished, not one in a class again, and not a dog handler", () => {
    const who = { finished: true, inClass: false, handler: false };
    expect(opensWithFinish(who)).toBe(true);
    expect(opensWithFinish({ ...who, finished: false })).toBe(false);
    expect(opensWithFinish({ ...who, inClass: true })).toBe(false);
    expect(opensWithFinish({ ...who, handler: true })).toBe(false);
  });
});
