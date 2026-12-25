// The day and time of a WCF event: what a calendar can hold of the time staff typed, how soon it is, and each event's own address.
import { describe, expect, it } from "vitest";
import { EVENT_KEY, costsMoney, eventHours, eventKeys, howSoon, nextEvents } from "../src/lib/member-events";
import { icsClock, icsFile, icsText } from "../worker/ics";

describe("an event's hours, from what staff typed", () => {
  const h = (a: number, b = 0) => a * 60 + b;
  it("reads the ways people write them", () => {
    for (const [typed, start, end] of [
      ["1 to 4 PM", h(13), h(16)], ["9:00 AM to 1:00 PM", h(9), h(13)], ["9:30 AM - 1 PM", h(9, 30), h(13)], ["6\u20139 pm", h(18), h(21)], ["11 to 1 PM", h(11), h(13)], ["11 AM to 2 PM", h(11), h(14)],
      ["Noon to 4 PM", h(12), h(16)], ["10 a.m. until noon", h(10), h(12)], ["7 PM to midnight", h(19), h(24)], ["12 to 3 PM", h(12), h(15)], ["12:30 AM", h(0, 30), null], ["6 PM", h(18), null], ["6pm", h(18), null],
    ] as const) expect(eventHours(typed), typed).toEqual({ start, end });
  });
  it("never guesses", () => {
    for (const typed of [null, "", "Doors open at dusk", "6", "1 to 4", "13 to 14 PM", "4 PM to 1 PM", "9:75 AM", "9 AM to 1 PM, then 2 to 4 PM", "All day", "9 AM ET"]) expect(eventHours(typed), String(typed)).toBeNull();
  });
});

describe("how soon", () => {
  it("in words a person would use", () => {
    const from = "2026-12-23";
    for (const [start, end, say] of [
      ["2026-12-23", null, "Today"], ["2026-12-24", null, "Tomorrow"], ["2026-12-25", null, "In 2 days"], ["2027-01-05", null, "In 13 days"], ["2027-01-06", null, "In 2 weeks"], ["2027-02-20", null, "In 8 weeks"],
      ["2027-02-21", null, "In 2 months"], ["2027-06-23", null, "In 6 months"], ["2026-12-22", "2026-12-24", "On now"], ["2026-12-22", "2026-12-22", null], [null, null, null],
    ] as const) expect(howSoon(start, end, from), String(start)).toBe(say);
  });
});

describe("whether an event costs money", () => {
  it("only when people would have to pay to come", () => {
    for (const t of ["$75 a seat", "$0.50", "$1,200 a table", "Free for veterans, $20 for guests", "75 dollars"]) expect(costsMoney(t), t).toBe(true);
    for (const t of ["", null, "Free", "free!", "No charge", "No cost to you", "$0", "0", "$0.00", "Donations welcome"]) expect(costsMoney(t), String(t)).toBe(false);
  });
});

describe("an event's own address", () => {
  it("is its day, with a number for a second one that day, and nothing about the event", () => {
    const keys = eventKeys([{ ref: "a", start: "2027-01-09" }, { ref: "b", start: "2027-01-09" }, { ref: "c", start: "2027-01-16" }, { ref: "d", start: null }]);
    expect([...keys]).toEqual([["a", "2027-01-09"], ["b", "2027-01-09-2"], ["c", "2027-01-16"], ["d", "undated"]]);
    for (const k of keys.values()) expect(k).toMatch(EVENT_KEY);
    for (const bad of ["2027-1-9", "sample-dinner", "2027-01-09-", "2027-01-09-123", "undatedx"]) expect(bad).not.toMatch(EVENT_KEY);
  });
});

describe("your next events, on the Volunteer page", () => {
  const ev = (ref: string, start: string, going: boolean, kind = "volunteer") => ({ ref, start, going, kind });
  it("keeps an event they cancel there in view, so it can be put back, though every answer seals it a new ref", () => {
    const first = nextEvents([ev("r1", "2027-01-09", true), ev("r2", "2027-01-16", false), ev("r3", "2027-01-20", true, "event")], new Set());
    expect(first.mine.map((e) => e.ref)).toEqual(["r1"]);
    // They cancel: the answer is the same event, not going any more, under a ref made for that answer.
    const cancelled = nextEvents([ev("r1-again", "2027-01-09", false), ev("r2", "2027-01-16", false), ev("r3", "2027-01-20", true, "event")], first.seen);
    expect(cancelled.mine.map((e) => e.ref)).toEqual(["r1-again"]);
    // And they put it back.
    const back = nextEvents([ev("r1-third", "2027-01-09", true), ev("r2", "2027-01-16", false), ev("r3", "2027-01-20", true, "event")], cancelled.seen);
    expect(back.mine.map((e) => e.ref)).toEqual(["r1-third"]);
  });
  it("never lists one they didn't sign up to help at", () => {
    expect(nextEvents([ev("r2", "2027-01-16", false), ev("r3", "2027-01-20", true, "event")], new Set()).mine).toEqual([]);
  });
});

describe("calendar files", () => {
  it("escape what people type and fold long lines without cutting a character", () => {
    expect(icsText("Dinner, music; more\\\nBEGIN:VEVENT")).toBe("Dinner\\, music\\; more\\\\ BEGIN:VEVENT");
    expect(icsClock(9 * 60 + 5)).toBe("090500");
    const summary = `SUMMARY:${"\u00e9\u2019".repeat(60)}`;
    const file = icsFile([summary]);
    for (const l of file.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(file.replace(/\r\n /g, "")).toContain(summary);
  });
});
