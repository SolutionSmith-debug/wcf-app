// The To do list on My steps: what goes on it, and in which order.
import { describe, expect, it } from "vitest";
import { lessonGroups } from "../src/lib/dog-lessons";
import { BLANK_LABEL } from "../src/lib/dog-foods";
import { BLANK_PLAN, NO_REVIEW, type PlanReview } from "../src/lib/feeding";
import { newRecordLabel } from "../src/lib/handler";
import { recentSkills } from "../src/lib/practice";
import { memberSteps, opensWithFinish, type StepsFrom } from "../src/lib/steps";
import { nextModule } from "../src/lib/training-next";
import type { TrainingCard, TrainingTry } from "../src/lib/training-types";

const TODAY = "2026-12-24";
const record = (dog: string, what: string, dueOn: string, days: number) => ({ dog, what, category: "Vaccination record", dueFor: what, dueOn, days });
const makeup = (week: number, due: string | null, state = "open") => ({ week, makeup: { state, due, required: false, watchedEnough: false } });
const checks = (over: Partial<NonNullable<StepsFrom["checks"]>> = {}) => ({
  inClass: true, finished: false, required: true,
  weeks: [{ week: 1, open: true, done: true }, { week: 2, open: true, done: false }, { week: 3, open: true, done: false }, { week: 4, open: false, done: false }], ...over,
});
const kinds = (from: StepsFrom) => memberSteps(from, TODAY).map((s) => s.kind);

describe("the To do list on My steps", () => {
  it("says at the top when WCF wrote about a feeding plan or its food was recalled, until they ask again", () => {
    const book = (review: Partial<PlanReview>, foodRef: string | null = null) => ({ ref: "r", name: "Ranger", plan: { ...BLANK_PLAN, foodRef }, copy: null, review: { ...NO_REVIEW, ...review }, earlier: [], days: [], supplies: null });
    const told = (b: ReturnType<typeof book>, status: "Approved" | "Recalled" = "Approved") => memberSteps({ rate: { week: 2, title: null }, feeding: { dogs: [b], foods: [{ ...BLANK_LABEL, product: "x", ref: "FOOD-00001", version: 2, status }] } }, TODAY)[0];
    expect(told(book({ state: "Changes needed" }))).toEqual({ kind: "feeding", due: null, dog: "Ranger", told: "changes" });
    expect(told(book({ state: "On hold" }))).toMatchObject({ told: "held" });
    expect(told(book({ state: "Reviewed" }, "FOOD-00001/1"), "Recalled")).toMatchObject({ told: "recalled" });
    for (const b of [book({}), book({ state: "Reviewed" }), book({ state: "Changes needed", askedOn: "2026-12-23T15:00:00.000Z" }), { ...book({}), plan: null }]) expect(told(b as ReturnType<typeof book>)).toMatchObject({ kind: "rate" });
  });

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

  it("has the battle buddy call once a week, by Sunday, until they have talked", () => {
    const buddy = { people: [{ name: "Alex P.", photo: null, phone: null }, { name: "Casey N.", photo: null, phone: null }], week: "2026-12-21", talked: false, byMe: false, due: true, lesson: 2, phone: null };
    expect(memberSteps({ buddy, rate: { week: 2, title: null } }, TODAY)).toMatchObject([{ kind: "buddy", due: "2026-12-27", who: "Alex P. and Casey N." }, { kind: "rate" }]);
    expect(kinds({ buddy: { ...buddy, talked: true } })).toEqual([]);
    expect(kinds({ buddy: { ...buddy, due: false } })).toEqual([]);
    expect(kinds({ buddy: null })).toEqual([]);
  });

  it("asks for an answer about a place held in a class, before anything due", () => {
    const held = { state: "offered" as const, start: "2027-01-12", dayTime: "Tuesdays at 7 PM" };
    expect(memberSteps({ dates: held, checkins: [{ label: "Intake", due: "2026-12-20", state: "open" }] }, TODAY))
      .toMatchObject([{ kind: "place", start: "2027-01-12", dayTime: "Tuesdays at 7 PM" }, { kind: "checkin" }]);
    expect(kinds({ dates: { ...held, state: "booked" } })).toEqual([]);
    expect(kinds({ dates: { state: "waiting", start: null, dayTime: null } })).toEqual([]);
  });

  it("has the intake check-in for someone invited to it, before the other things with no date", () => {
    expect(memberSteps({ intakeOpen: true, needsZoom: true, needsPhoto: true }, TODAY))
      .toMatchObject([{ kind: "checkin", due: null, label: "Intake check-in" }, { kind: "zoom" }, { kind: "photo" }]);
    expect(kinds({ intakeOpen: false })).toEqual([]);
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

const missed: TrainingTry = { at: null, status: "not-passed", written: 0, writtenMarked: false, points: 3, possible: 5, needed: 4, toReview: [] };
const card = (number: number, over: Partial<TrainingCard> = {}): TrainingCard => ({
  number, title: `Title ${number}`, summary: null, state: "open", lockedBy: null, passed: false, ackNeeded: false, ackSigned: false,
  passMark: 80, minutes: null, questions: 4, points: 5, lastTry: null, retakeAt: null, ...over,
});

describe("a dog handler's next module", () => {
  const done = card(0, { state: "done", passed: true }), locked = card(2, { state: "locked", lockedBy: 1 });
  const line = (...modules: TrainingCard[]) => memberSteps({ modules }, TODAY);

  it("is on the list once, with what there is to do in it", () => {
    expect(line(done, card(1), locked)).toEqual([{ kind: "module", due: null, n: 1, title: "Title 1", todo: "start" }]);
    expect(line(done, card(1, { lastTry: missed }), locked)).toMatchObject([{ n: 1, todo: "again" }]);
    expect(line(card(0, { passed: true, ackNeeded: true }), card(1, { state: "locked", lockedBy: 0 }))).toMatchObject([{ n: 0, todo: "sign" }]);
  });

  it("isn't on the list while the next try or a trainer's marking is awaited, or when every module is done", () => {
    const later = card(1, { lastTry: missed, retakeAt: "2026-12-25T15:00:00Z" });
    expect(line(done, later, locked)).toEqual([]);
    expect(line(card(0, { state: "waiting" }), locked)).toEqual([]);
    expect(line(done)).toEqual([]);
    // Training still shows which one it is, and a module a trainer opened early comes before one that has to wait.
    expect(nextModule([done, later, locked])?.number).toBe(1);
    expect(nextModule([done, later, card(3)])?.number).toBe(3);
    expect(nextModule([done])).toBeNull();
  });
});

describe("dog records that are due", () => {
  it("each says which one it is on My dog, whatever order the list is in", () => {
    const steps = memberSteps({ reminders: [record("Ranger", "Rabies", "2027-01-12", 19), record("Ranger", "County license", "2026-12-20", -4)] }, TODAY);
    expect(steps).toMatchObject([{ record: { what: "County license" }, place: 2 }, { record: { what: "Rabies" }, place: 1 }]);
  });
  it("the button names the record", () => {
    expect(["County license", "Vaccination record", "DHPP booster"].map(newRecordLabel)).toEqual([
      "Add the new county license record", "Add the new vaccination record", "Add the new DHPP booster record"]);
  });
});

describe("the 3D dog lessons' groups", () => {
  it("first aid, then know your dog, and one the app doesn't know is never lost", () => {
    const l = (id: string) => ({ id, title: id, steps: [] });
    expect(lessonGroups([l("vitals"), l("new-one"), l("cpr"), l("gdv")]).map((g) => [g.title, g.lessons.map((x) => x.id)])).toEqual([
      ["First aid", ["gdv", "cpr"]], ["Know your dog", ["vitals"]], ["More lessons", ["new-one"]]]);
    expect(lessonGroups([])).toEqual([]);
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
