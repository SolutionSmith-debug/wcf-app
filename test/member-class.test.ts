// The member's class page: what Salesforce sends is re-shaped field by field, and only safe links get through.
import { describe, expect, it } from "vitest";
import { memberName, safeLink, shapeClass, shapeClassmates, shapeGraduates, timeRange, todayEt } from "../worker/member-data";

const raw = (cohort: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
  contactId: "003WK0000000AAAAAA",
  course: { weeks: [1, 2, 3, 4, 5, 6, 7].map((week) => ({ week, title: `Topic ${week}` })), workbookUrl: "https://warriorschoice.org/wp-content/uploads/2026/07/Workbook.pdf" },
  cohort, checkins: [], ...extra,
});
const sessions = (n: number, first = "2027-01-05") => Array.from({ length: n }, (_, i) => {
  const d = new Date(`${first}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * i);
  return { week: i + 1, date: d.toISOString().slice(0, 10) };
});
const cohort = (over: Record<string, unknown> = {}) => ({
  name: "Cohort 9", status: "Active", finished: false, startDate: "2027-01-05", endDate: "2027-02-16", startTime: "19:00", minutes: 90,
  sessions: sessions(7),
  joinUrl: "https://us06web.zoom.us/w/123?tk=ME", team: "Charlie", teamChatUrl: "https://chat.google.com/room/C", ...over,
});

describe("the meeting time", () => {
  it("reads like the reminder emails", () => {
    expect(timeRange("19:00", 90)).toBe("7:00 to 8:30 PM ET");
    expect(timeRange("11:30", 90)).toBe("11:30 AM to 1:00 PM ET");
    expect(timeRange("09:05", 60)).toBe("9:05 to 10:05 AM ET");
    expect(timeRange("12:00", 30)).toBe("12:00 to 12:30 PM ET");
    expect(timeRange("00:00", null)).toBe("12:00 to 1:00 AM ET");
  });
  it("gives nothing for anything odd", () => {
    for (const bad of [null, "", "7pm", "24:00", "19:60", "19:00:00", 1900]) expect(timeRange(bad, 90)).toBeNull();
    expect(timeRange("19:00", -5)).toBe("7:00 to 8:00 PM ET");
    expect(timeRange("19:00", 99999)).toBe("7:00 to 8:00 PM ET");
  });
});

describe("links", () => {
  it("lets through only https links on the expected hosts", () => {
    expect(safeLink("https://us06web.zoom.us/w/1?tk=A", ["zoom.us"])).toBe("https://us06web.zoom.us/w/1?tk=A");
    expect(safeLink("https://zoom.us/j/1", ["zoom.us"])).toBe("https://zoom.us/j/1");
    for (const bad of ["http://zoom.us/j/1", "javascript:alert(1)", "https://zoom.us.evil.example/j/1", "https://evilzoom.us/j/1", "https://user:pw@zoom.us/j/1",
      "https://zoom.us:8443/j/1", "//zoom.us/j/1", "data:text/html,x", 42, null, "https://zoom.us/" + "x".repeat(1200)]) {
      expect(safeLink(bad, ["zoom.us"]), String(bad).slice(0, 40)).toBeNull();
    }
  });
});

describe("the class, re-shaped", () => {
  it("places each session against today, with one 'next' when there's no class today", () => {
    const c = shapeClass(raw(cohort({ sessions: sessions(7) })), "2027-01-13")!.cohort!;
    expect(c.sessions.map((s) => s.when)).toEqual(["past", "past", "next", "later", "later", "later", "later"]);
    expect(c.sessions[2]).toEqual({ week: 3, title: "Topic 3", date: "2027-01-19", when: "next", rating: null, canRate: false });
    const today = shapeClass(raw(cohort({ sessions: sessions(7) })), "2027-01-19")!.cohort!;
    expect(today.sessions.map((s) => s.when)).toEqual(["past", "past", "today", "later", "later", "later", "later"]);
  });

  it("lets a session be rated once it has ended, for a week after, once per session", () => {
    const at = (today: string, clock: string | null, ratings: unknown = []) => shapeClass(raw(cohort({ sessions: sessions(7) }), { ratings }), today, clock).cohort!.sessions;
    // Jan 19 is week 3, 7:00 to 8:30 PM ET.
    // Week 1 (Jan 5) is two weeks back, so closed; week 2 (Jan 12) is exactly a week back, so open.
    expect(at("2027-01-19", "20:29").map((s) => s.canRate)).toEqual([false, true, false, false, false, false, false]);
    expect(at("2027-01-19", "20:30").map((s) => s.canRate)).toEqual([false, true, true, false, false, false, false]);
    expect(at("2027-01-19", null).map((s) => s.canRate)).toEqual([false, true, false, false, false, false, false]);
    // A week after: week 1 (Jan 5) closes on Jan 13, week 2 (Jan 12) is still open.
    expect(at("2027-01-12", "12:00").map((s) => s.canRate)).toEqual([true, false, false, false, false, false, false]);
    expect(at("2027-01-13", "12:00").map((s) => s.canRate)).toEqual([false, true, false, false, false, false, false]);
    // Their own ratings come back by week; anything odd is dropped.
    const rated = at("2027-01-19", "21:00", [{ week: 1, rating: 4 }, { week: 2, rating: 9 }, { week: 3, rating: "5" }, { week: 1, rating: 2 }, { week: "x", rating: 1 }]);
    expect(rated.map((s) => s.rating)).toEqual([4, null, null, null, null, null, null]);
  });

  it("keeps only the member's own team chat, and only a real Google Chat link", () => {
    expect(shapeClass(raw(cohort()), "2027-01-01").cohort).toMatchObject({ team: "Charlie", teamChatUrl: "https://chat.google.com/room/C" });
    expect(shapeClass(raw(cohort({ team: "Delta" })), "2027-01-01").cohort).toMatchObject({ team: null, teamChatUrl: null });
    expect(shapeClass(raw(cohort({ teamChatUrl: "https://evil.example/chat" })), "2027-01-01").cohort?.teamChatUrl).toBeNull();
    expect(shapeClass(raw(cohort({ joinUrl: "https://evil.example/zoom.us" })), "2027-01-01").cohort?.joinUrl).toBeNull();
  });

  it("states: planned, active and finished", () => {
    expect(shapeClass(raw(cohort({ status: "Planned" })), "2027-01-01").cohort?.state).toBe("planned");
    expect(shapeClass(raw(cohort({ status: "Completed" })), "2027-01-01").cohort?.state).toBe("finished");
    expect(shapeClass(raw(cohort({ finished: true })), "2027-01-01").cohort?.state).toBe("finished");
    expect(shapeClass(raw(cohort({ status: "Something" })), "2027-01-01").cohort?.state).toBe("planned");
  });

  it("drops bad sessions, unknown check-ins and odd values", () => {
    const c = shapeClass(raw(cohort({ sessions: [{ week: 1, date: "2027-01-05" }, { week: 0, date: "2027-01-12" }, { week: 2, date: "Jan 19" }, { week: "3", date: "2027-01-26" }, "x"] }), {
      checkins: [{ wave: "3-Month", due: "2027-05-01", state: "later" }, { wave: "Baseline", due: "2027-01-01", state: "done" }, { wave: "6-Month", due: "soon", state: "open" },
        { wave: "12-Month", due: "2028-01-01", state: "Lapsed" }],
    }), "2027-01-01");
    expect(c.cohort?.sessions.map((s) => s.week)).toEqual([1]);
    expect(c.checkins).toEqual([{ label: "3-month check-in", due: "2027-05-01", state: "later" }, { label: "6-month check-in", due: null, state: "open" }]);
  });

  it("no class, an unnamed class, and a workbook that isn't WCF's own PDF", () => {
    expect(shapeClass(raw(null), "2027-01-01").cohort).toBeNull();
    expect(shapeClass(raw(cohort({ name: "" })), "2027-01-01").cohort).toBeNull();
    expect(shapeClass(raw(null, { course: { weeks: [], workbookUrl: "https://warriorschoice.org/evil.html" } }), "2027-01-01").workbookUrl).toBeNull();
    expect(shapeClass(raw(null, { course: { weeks: [], workbookUrl: "https://elsewhere.example/w.pdf" } }), "2027-01-01").workbookUrl).toBeNull();
    expect(shapeClass({ contactId: "x" }, "2027-01-01")).toEqual({ cohort: null, checkins: [], workbookUrl: null });
  });

  it("today is Eastern time", () => {
    expect(todayEt(Date.parse("2027-01-06T03:30:00Z"))).toBe("2027-01-05");
    expect(todayEt(Date.parse("2027-01-06T05:30:00Z"))).toBe("2027-01-06");
  });
});

describe("other members", () => {
  it("are first name and last initial, and nothing that could be a link, markup or a number", () => {
    expect(memberName({ first: "Sam", initial: "R" })).toBe("Sam R.");
    expect(memberName({ first: "  Ana   María ", initial: "D" })).toBe("Ana María D.");
    expect(memberName({ first: "D'Andre", initial: "O" })).toBe("D'Andre O.");
    expect(memberName({ first: "Lee", initial: null })).toBe("Lee");
    expect(memberName({ first: "Lee", initial: "Smith" })).toBe("Lee");
    expect(memberName({ first: "Lee", initial: "s" })).toBe("Lee");
    for (const bad of ["", "  ", "<b>x</b>", "Cy 555", "x@y.org", "https://evil", "-dash", 7, null, undefined])
      expect(memberName({ first: bad, initial: "R" }), String(bad)).toBeNull();
    expect(memberName({ first: "A".repeat(60), initial: "B" })).toBe(`${"A".repeat(40)} B.`);
  });

  it("keep someone whose first name has the apostrophe a phone types", () => {
    // A phone turns the apostrophe in De'Andre into a curly one as it is typed, and that is how the name reaches Salesforce.
    expect(memberName({ first: "De\u2019Andre", initial: "W" })).toBe("De'Andre W.");
    expect(memberName({ first: "D\u00B4Angelo", initial: null })).toBe("D'Angelo");
    // They are on their classmates' list and the alumni list like everyone else.
    expect(shapeClassmates({ classmates: [{ first: "De\u2019Andre", initial: "W", team: "Alpha" }, { first: "Sam", initial: "R", team: null }] }).classmates.map((c) => c.name))
      .toEqual(["De'Andre W.", "Sam R."]);
    expect(shapeGraduates({ graduate: true, graduates: [{ first: "Ja\u2019Marr", initial: "C", classOf: "2026-11" }] }).graduates.map((g) => g.name)).toEqual(["Ja'Marr C."]);
    // Still nothing that could be a link, markup or a number.
    for (const bad of ["\u2019<b>", "x\u2019 555", "\u201Cquoted\u201D"]) expect(memberName({ first: bad, initial: "R" }), bad).toBeNull();
  });

  it("classmates keep a known team only, and drop everything else Salesforce sends", () => {
    expect(shapeClassmates({ classmates: [
      { first: "Bo", initial: "E", team: "Alpha", id: "003x", email: "bo@example.org", photo: "069WK0000000PHOTOA" },
      { first: "Cy", initial: "F", team: "alpha", photo: "003WK000000NOTAPHOTO" },
      { first: "", initial: "G", team: "Bravo", photo: "069WK0000000PHOTOB" },
      "junk",
    ] })).toEqual({ classmates: [{ name: "Bo E.", team: "Alpha", photo: "069WK0000000PHOTOA" }, { name: "Cy F.", team: null, photo: null }] });
    expect(shapeClassmates({})).toEqual({ classmates: [] });
    expect(shapeClassmates({ classmates: Array.from({ length: 300 }, () => ({ first: "Bo", initial: "E" })) }).classmates).toHaveLength(200);
  });

  it("graduates are listed only to a graduate, with a well-formed month", () => {
    const list = [{ first: "Bo", initial: "E", classOf: "2026-03", photo: "069WK0000000PHOTOA" }, { first: "Cy", initial: "F", classOf: "2026-13", photo: "<img>" }, { first: "Di", initial: "G", classOf: 2026 }];
    expect(shapeGraduates({ graduate: true, graduates: list })).toEqual({ graduate: true, graduates: [
      { name: "Bo E.", classOf: "2026-03", photo: "069WK0000000PHOTOA" }, { name: "Cy F.", classOf: null, photo: null }, { name: "Di G.", classOf: null, photo: null },
    ] });
    expect(shapeGraduates({ graduate: false, graduates: list })).toEqual({ graduate: false, graduates: [] });
    expect(shapeGraduates({ graduate: "true", graduates: list })).toEqual({ graduate: false, graduates: [] });
  });
});
