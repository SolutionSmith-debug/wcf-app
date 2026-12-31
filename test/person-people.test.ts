import { describe, expect, it } from "vitest";
import { mockPerson } from "../worker/mock";
import { cleanParticipants } from "../worker/participants";
import { OUTCOMES, isLate, mostUrgentFirst, outcomeEffect, reasonWords, statusWords } from "../src/lib/followups";
import { STAGES, narrowedIn, peoplePath, pick, recentList, rowWords, stepOf, withSteps, type Participant } from "../src/lib/participants";
import { classWords, standing, standingWords, stepsLine } from "../src/lib/standing";
import { OUTREACH_STATUSES, type OutreachEntry } from "../src/lib/types";

const NOW = Date.parse("2026-12-23T15:00:00Z"), TODAY = "2026-12-23";
const entry = (id: string, x: Partial<OutreachEntry> = {}): OutreachEntry => ({
  id, ref: id, reason: "New Interest", status: "Pending Outreach", openedOn: "2026-12-23T12:00:00Z", lastUpdateOn: null, lastUpdateBy: null,
  log: [], open: true, assignedToId: null, assignedToName: null, followUpOn: null, trying: null, withVolunteer: null, memberNote: null, ...x,
});

describe("follow-ups in plain words", () => {
  it("offers exactly what Salesforce can save", () => {
    expect(OUTCOMES.map((o) => o.value).sort()).toEqual([...OUTREACH_STATUSES].sort());
  });
  it("says what saving does: a high-risk follow-up stays open after reaching the person, and nobody drops off after not reaching them", () => {
    expect(outcomeEffect("Contacted", "High-Risk Result")).toContain("stays open");
    expect(outcomeEffect("Contacted", "New Interest")).toBe("This closes the follow-up.");
    for (const reason of ["High-Risk Result", "New Interest"]) expect(outcomeEffect("Unable to Reach", reason)).toContain("stays open");
  });
  it("words a status by whether the follow-up is still open, and leaves an unknown value readable", () => {
    expect(statusWords("Contacted", true)).toBe("contacted, not finished");
    expect(statusWords("Contacted", false)).toBe("reached them");
    expect(statusWords("Something New", true)).toBe("something new");
    expect(reasonWords("High-Risk Result")).toBe("High-risk result");
    expect(reasonWords("Something New")).toBe("Something New");
  });
  it("is late by Salesforce's rule", () => {
    const late = (x: Partial<OutreachEntry>) => isLate(entry("a", x), NOW, TODAY);
    expect(late({ openedOn: "2026-12-21T12:00:00Z" })).toBe(false);
    expect(late({ openedOn: "2026-12-20T12:00:00Z" })).toBe(true);
    expect(late({ openedOn: "2026-12-21T12:00:00Z", reason: "High-Risk Result" })).toBe(true);
    // A set date replaces the age rule, both ways.
    expect(late({ openedOn: "2026-12-01T12:00:00Z", followUpOn: TODAY })).toBe(false);
    expect(late({ followUpOn: "2026-12-22" })).toBe(true);
    expect(late({ followUpOn: "2026-12-22", open: false })).toBe(false);
    expect(late({ openedOn: "2026-12-01T12:00:00Z", status: "Contacted", reason: "High-Risk Result" })).toBe(false);
  });
  it("puts a high-risk result first, then what is late, then the oldest", () => {
    const list = [entry("new", { openedOn: "2999-01-02T00:00:00Z" }), entry("older", { openedOn: "2999-01-01T00:00:00Z" }), entry("late", { followUpOn: "2020-01-01" }), entry("risk", { reason: "High-Risk Result", openedOn: "2999-01-03T00:00:00Z" })];
    expect(mostUrgentFirst(list).map((o) => o.id)).toEqual(["risk", "late", "older", "new"]);
  });
});

describe("where someone stands", () => {
  const person = mockPerson("003SAMPLE0000003");
  it("comes from one place: the timeline's stages, and the checklists only when it can't be read", () => {
    const got = standing({ current: [{ label: "Service dog", value: "Interview" }, { label: "Resiliency", value: "Awaiting Cohort" }] }, person.tracks);
    expect(got).toEqual([{ label: "Service dog", value: "Interview", track: "k9" }, { label: "Resiliency", value: "Waiting for a class", track: "resiliency" }]);
    expect(standing(null, person.tracks).map((f) => f.label)).toEqual(["Service dog", "Resiliency"]);
    expect(standing(null, [])).toEqual([]);
  });
  it("says class, never cohort", () => {
    expect(classWords("Placed in a cohort")).toBe("Placed in a class");
    for (const s of ["Interested", "Intake Invited", "Assessed", "Awaiting Cohort", "Enrolled", "Completed", "In a cohort"]) expect(standingWords(s)).not.toMatch(/cohort/i);
    expect(standingWords("Declined")).toBe("Declined");
  });
  it("sums a checklist up in one line", () => {
    const step = (label: string, done: boolean) => ({ label, done, date: null, note: "" });
    expect(stepsLine({ steps: [step("Form", true), step("Placed in a cohort", false), step("Course completed", false)] })).toBe("1 of 3 steps, next: Placed in a class");
    expect(stepsLine({ steps: [step("Form", true)] })).toBe("All 1 steps done");
  });
});

const person = (personId: string, x: Partial<Participant> = {}): Participant => ({
  personId, name: `Person ${personId}`, status: null, formOn: null, intakeOn: null, possibleDuplicate: false, classes: [], dogProgram: false, dogStage: null, hasDog: false, account: "none", ...x,
});
const seat = (status: string, name = "Class 5", id = "a0YSAMPLE000005") => ({ id, name, status });
const everyone = { stage: null, account: null, cohort: null };

describe("the Participants list", () => {
  it("has a step for everyone: Salesforce's status first, then what an older record holds", () => {
    const steps: [Partial<Participant>, string][] = [
      [{ status: "Interested" }, "new"], [{ status: "Intake Invited" }, "invited"], [{ status: "Assessed" }, "done"], [{ status: "Awaiting Cohort" }, "waiting"],
      [{ status: "Enrolled" }, "class"], [{ status: "Completed" }, "finished"], [{ status: "Unresponsive" }, "quiet"],
      [{ status: "Declined" }, "left"], [{ status: "Disqualified" }, "left"], [{ status: "Removed" }, "left"],
      // A status wins over a class: someone waiting again after an earlier class is waiting.
      [{ status: "Awaiting Cohort", classes: [seat("Completed")] }, "waiting"],
      [{ classes: [seat("Active"), seat("Completed")] }, "class"], [{ classes: [seat("Completed"), seat("Withdrawn")] }, "finished"], [{ classes: [seat("Withdrawn")], intakeOn: TODAY }, "left"],
      [{ classes: [seat("Interested")], intakeOn: TODAY }, "done"], [{ formOn: TODAY }, "new"], [{ dogProgram: true }, "dog"], [{}, "other"],
      [{ status: "Something New" }, "other"], [{ status: "toString" }, "other"],
    ];
    for (const [x, want] of steps) expect(stepOf(person("a", x)), JSON.stringify(x)).toBe(want);
    expect(new Set(steps.map(([, s]) => s))).toEqual(new Set(STAGES.map((s) => s.key)));
  });
  it("lists everyone by name, and one waiting step with the longest wait first and someone with no date last", () => {
    const rows = withSteps([person("a", { status: "Intake Invited", formOn: "2026-12-20" }), person("b", { status: "Completed", formOn: "2026-01-02" }), person("c", { status: "Intake Invited" }), person("d", { status: "Intake Invited", formOn: "2026-11-01" })], TODAY);
    expect(pick(rows, everyone).map((r) => [r.personId, r.days])).toEqual([["a", 3], ["b", null], ["c", null], ["d", 52]]);
    expect(pick(rows, { ...everyone, stage: "invited" }).map((r) => r.personId)).toEqual(["d", "a", "c"]);
  });
  it("narrows to where an app account stands and to the people with a seat in one class", () => {
    const rows = withSteps([person("a", { account: "active", classes: [seat("Active")] }), person("b", { account: "codeOut", classes: [seat("Withdrawn")] }), person("c", { classes: [seat("Completed", "Class 3", "a0YSAMPLE000003"), seat("Enrolled")] }), person("d", { account: "invited" })], TODAY);
    const who = (x: Partial<typeof everyone> | object) => pick(rows, { ...everyone, ...x }).map((r) => r.personId);
    expect(who({ account: "invited" })).toEqual(["b", "d"]);   // a code that ran out is still an invitation
    expect(who({ account: "none" })).toEqual(["c"]);
    expect(who({ cohort: "a0YSAMPLE000005AAA" })).toEqual(["a", "c"]);
    expect(who({ cohort: "a0YSAMPLE000005", account: "none" })).toEqual(["c"]);
  });
  it("says where someone stands in one line", () => {
    const say = (x: Partial<Participant>) => rowWords(withSteps([person("a", x)], TODAY)[0]);
    expect(say({ status: "Enrolled", classes: [seat("Active")] })).toBe("In a class: Class 5.");
    expect(say({ status: "Completed", dogProgram: true, dogStage: "Approved/Placed", hasDog: true })).toBe("Finished the course. Has a WCF dog.");
    expect(say({ dogProgram: true, dogStage: "Interview" })).toBe("Service dog program only. Service dog: Interview.");
    expect(say({ status: "Declined" })).toBe("Declined.");
    expect(say({ classes: [seat("Withdrawn")] })).toBe("Left their class.");
    expect(say({ status: "Something New" })).toBe("Something New.");
  });
  it("joins a new form and a new intake into one line for one person, without who has left", () => {
    const rows = withSteps([person("a", { status: "Assessed", formOn: "2026-12-20", intakeOn: "2026-12-22" }), person("b", { status: "Intake Invited", formOn: "2026-12-21" }), person("c", { status: "Removed", formOn: "2026-12-21" }), person("d", { status: "Completed", formOn: "2026-12-08" })], TODAY);
    expect(recentList(rows, TODAY)).toEqual([{ personId: "a", name: "Person a", form: "2026-12-20", intake: "2026-12-22" }, { personId: "b", name: "Person b", form: "2026-12-21", intake: null }]);
  });
  it("takes only what it knows from the address", () => {
    const at = (search: string) => narrowedIn(new URLSearchParams(search));
    expect(at("?stage=invited&account=none&class=a0YSAMPLE000005")).toEqual({ stage: "invited", account: "none", cohort: "a0YSAMPLE000005" });
    for (const x of ["", "?stage=toString&account=codeOut&class=1", "?stage=Invited&account=&class=../x"]) expect(at(x)).toEqual(everyone);
    expect(peoplePath({ stage: "invited", account: "none", cohort: "a0YSAMPLE000005" })).toBe("/people?stage=invited&account=none&class=a0YSAMPLE000005");
    expect(peoplePath(everyone)).toBe("/people");
  });
  it("re-shapes Salesforce's answer field by field", () => {
    const row = { personId: "003000000000001AAA", name: "A\u0000 B", status: "Enrolled", formOn: "2026-12-01", intakeOn: "soon", classes: [{ id: "a0Y000000000001AAA", name: "Class 5", status: "Active", note: "never" }], dogProgram: true, dogStage: "Interview", hasDog: "yes", score: 41, account: "active" };
    const got = cleanParticipants({ asOf: "x", closed: ["dogs", "secrets"], people: [row, { name: "No Id" }, null] });
    expect(got).toEqual({ asOf: "x", closed: ["dogs"], more: false, people: [{
      personId: "003000000000001AAA", name: "A B", status: "Enrolled", formOn: "2026-12-01", intakeOn: null, possibleDuplicate: false,
      classes: [{ id: "a0Y000000000001AAA", name: "Class 5", status: "Active" }], dogProgram: true, dogStage: "Interview", hasDog: false, account: "none",
    }] });
    // An answer without the list is an error, never "no participants".
    expect(() => cleanParticipants({ closed: [] })).toThrow();
  });
});
