import { describe, expect, it } from "vitest";
import { cleanIntake } from "../worker/data";
import { mockIntake, mockPerson } from "../worker/mock";
import { backTo } from "../src/lib/back";
import { OUTCOMES, isLate, mostUrgentFirst, outcomeEffect, reasonWords, statusWords } from "../src/lib/followups";
import { recentList, stageList, stageOf } from "../src/lib/intake";
import { classWords, standing, standingWords, stepsLine } from "../src/lib/standing";
import { OUTREACH_STATUSES, type IntakeData, type OutreachEntry, type PersonRow } from "../src/lib/types";

const NOW = Date.parse("2026-12-23T15:00:00Z"), TODAY = "2026-12-23";
const entry = (id: string, x: Partial<OutreachEntry> = {}): OutreachEntry => ({
  id, ref: id, reason: "New Interest", status: "Pending Outreach", openedOn: "2026-12-23T12:00:00Z", lastUpdateOn: null, lastUpdateBy: null,
  log: [], open: true, assignedToId: null, assignedToName: null, followUpOn: null, trying: null, ...x,
});
const row = (personId: string, date: string | null, x: Partial<PersonRow> = {}): PersonRow => ({ personId, name: `Person ${personId}`, status: "", date, days: 1, ...x });
const block = (...rows: PersonRow[]) => ({ available: true, count: rows.length, rows });
const none = { available: false, count: 0, rows: [] };
const intake = (x: Partial<IntakeData>): IntakeData => ({ asOf: "", recentDays: 14, newInterest: block(), invited: block(), awaitingCohort: block(), newIntake: block(), ...x });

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

describe("the People list", () => {
  it("has each person once, the longest wait first, and someone with no date last", () => {
    const { rows, counts, closed } = stageList(intake({
      interested: block(row("a", "2026-12-20")), invited: block(row("b", "2026-11-01"), row("a", "2026-12-20")),
      assessed: block(row("c", null)), awaitingCohort: block(row("d", "2026-10-01")),
    }));
    expect(rows.map((r) => [r.personId, r.stage])).toEqual([["d", "waiting"], ["b", "invited"], ["a", "new"], ["c", "done"]]);
    expect(counts.map((c) => [c.key, c.count])).toEqual([["new", 1], ["invited", 1], ["done", 1], ["waiting", 1]]);
    expect(counts.reduce((n, c) => n + c.count, 0)).toBe(rows.length);
    expect(closed).toEqual([]);
  });
  it("names a step someone can't read, and stays quiet about one Salesforce doesn't send yet", () => {
    const { counts, closed } = stageList(intake({ invited: none }));
    expect(closed).toEqual(["Invited to intake"]);
    expect(counts.map((c) => c.key)).toEqual(["waiting"]);
  });
  it("joins a new form and a new intake into one line for one person", () => {
    expect(recentList(intake({ newInterest: block(row("a", "2026-12-20"), row("b", "2026-12-21")), newIntake: block(row("a", "2026-12-22")) })))
      .toEqual([{ personId: "a", name: "Person a", form: "2026-12-20", intake: "2026-12-22" }, { personId: "b", name: "Person b", form: "2026-12-21", intake: null }]);
  });
  it("takes only a step it knows from the address", () => {
    expect(stageOf("invited")).toBe("invited");
    for (const x of [null, "", "toString", "Invited"]) expect(stageOf(x)).toBeNull();
  });
  it("re-shapes the two new steps like the others, and leaves them out when Salesforce does", () => {
    const got = cleanIntake({ ...mockIntake(), assessed: { available: true, rows: [{ personId: "003SAMPLE000003", name: "A", status: "Assessed", date: "2026-12-01", days: 3, note: "never" }] } });
    expect(got.assessed?.rows).toEqual([{ personId: "003SAMPLE000003", name: "A", status: "Assessed", date: "2026-12-01", days: 3 }]);
    expect(cleanIntake({})).not.toHaveProperty("assessed");
    expect(cleanIntake({})).not.toHaveProperty("interested");
  });
});

describe("the back link", () => {
  it("goes to the page they came from, and to People when there is none", () => {
    expect(backTo({ from: "/people?stage=invited" })).toEqual({ href: "/people?stage=invited", label: "People" });
    expect(backTo({ from: "/" })).toEqual({ href: "/", label: "Home" });
    expect(backTo({ from: "/merge/x/y" })).toEqual({ href: "/merge/x/y", label: "Back" });
    for (const s of [null, undefined, {}, { from: 7 }, { from: "https://example.com" }, { from: "//example.com" }]) expect(backTo(s)).toEqual({ href: "/people", label: "People" });
  });
});
