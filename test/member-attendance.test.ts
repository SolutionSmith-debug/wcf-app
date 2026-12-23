// A member's own attendance on My class: what Salesforce sends is re-shaped field by field, a night with no record is
// never "missed", and the sample data lines up with the sample class.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { Browser, outside } from "./member-helpers";
import { sampleAttendance, shapeAttendance } from "../worker/member-attendance";
import { mockMemberClass } from "../worker/mock";
import { shapeClass, todayEt } from "../worker/member-data";
import { askRating } from "../src/lib/rating";
import type { MemberAttendance } from "../worker/attendance-types";

const ME = "003WK0000000AAAAAA";
const TODAY = "2027-01-19";
const DUE = "2027-01-20T00:00:00Z";
const raw = (sessions: unknown, over: Record<string, unknown> = {}) => ({ contactId: ME, inClass: true, sessions, ...over });
const night = (week: number, date: string, state: unknown, makeup: unknown = null) => ({ week, date, state, makeup });
const one = (makeup: unknown, state = "absent", week = 2) => shapeAttendance(raw([night(1, "2027-01-05", "present"), night(week, "2027-01-12", state, makeup)]), TODAY).nights[1];

describe("asking how a session was", () => {
  it("doesn't ask someone who missed it, until their make-up is done", () => {
    const over = { canRate: true };
    expect(askRating(over, one(null, "absent"))).toBe(false);
    expect(askRating(over, one({ state: "open", due: DUE }))).toBe(false);
    expect(askRating(over, one({ state: "done", completedOn: "2027-01-14" }))).toBe(true);
    expect(askRating(over, one(null, "present"))).toBe(true);
    expect(askRating(over, one(null, "partial"))).toBe(true);
    // No record for the night, or attendance couldn't be read: ask as before.
    expect(askRating(over, one(null, "no_data"))).toBe(true);
    expect(askRating(over)).toBe(true);
    expect(askRating({ canRate: false }, one(null, "present"))).toBe(false);
  });
});

describe("a member's nights, re-shaped", () => {
  it("puts Salesforce's four states in the member's words, in week order", () => {
    const a = shapeAttendance(raw([night(3, "2027-01-19", "present"), night(2, "2027-01-12", "partial"), night(1, "2027-01-05", "absent"), night(4, "2027-01-18", "no_data")]), TODAY);
    expect(a.nights.map((n) => [n.week, n.state])).toEqual([[1, "missed"], [2, "partial"], [3, "present"], [4, "unrecorded"]]);
    for (const n of a.nights) expect(Object.keys(n).sort()).toEqual(["date", "makeup", "state", "week"]);
  });

  it("never turns a night with no record into a missed one", () => {
    const a = shapeAttendance(raw([night(1, "2027-01-05", "present"), night(2, "2027-01-12", "no_data", { state: "open", due: DUE })]), TODAY);
    expect(a.nights[1]).toEqual({ week: 2, date: "2027-01-12", state: "unrecorded", makeup: null });
    // Anything the app doesn't know is dropped, not guessed at.
    for (const state of ["", "missed", "ABSENT", "today", "upcoming", "constructor", "__proto__", "toString", null, 1, {}])
      expect(shapeAttendance(raw([night(1, "2027-01-05", "present"), night(2, "2027-01-12", state)]), TODAY).nights.map((n) => n.week), String(state)).toEqual([1]);
  });

  it("shows nothing for a class with no record on any night, or for someone not in a class", () => {
    expect(shapeAttendance(raw([night(1, "2027-01-05", "no_data"), night(2, "2027-01-12", "no_data")]), TODAY)).toEqual({ nights: [] });
    expect(shapeAttendance(raw([]), TODAY)).toEqual({ nights: [] });
    for (const sessions of [null, "x", 7, {}, [null, "x", 7, []]]) expect(shapeAttendance(raw(sessions), TODAY)).toEqual({ nights: [] });
    for (const inClass of [false, "true", 1, null, undefined])
      expect(shapeAttendance(raw([night(1, "2027-01-05", "present")], { inClass }), TODAY), String(inClass)).toEqual({ nights: [] });
  });

  it("drops a session still to come, a week shown twice, and weeks or dates that aren't", () => {
    const a = shapeAttendance(raw([
      night(1, "2027-01-05", "present"), night(1, "2027-01-05", "absent"), night(2, "2027-01-20", "absent"), night(0, "2027-01-04", "present"), night(8, "2027-01-04", "present"),
      night(2.5, "2027-01-04", "present"), { week: "3", date: "2027-01-04", state: "present" }, night(4, "2027-13-45", "present"), night(5, "01/04/2027", "present"), night(6, "", "present"),
    ]), TODAY);
    expect(a).toEqual({ nights: [{ week: 1, date: "2027-01-05", state: "present", makeup: null }] });
    // Today's session can show once they are marked there.
    expect(shapeAttendance(raw([night(3, TODAY, "present")]), TODAY).nights).toHaveLength(1);
  });
});

describe("a member's make-up, re-shaped", () => {
  it("open: the due time, how much is watched and whether only the worksheet is left", () => {
    expect(one({ state: "open", due: DUE, required: false, watched: 40, needed: 90, completedOn: null }))
      .toEqual({ week: 2, date: "2027-01-12", state: "missed", makeup: { state: "open", due: DUE, required: false, watched: 40, watchedEnough: false, doneOn: null } });
    expect(one({ state: "open", due: DUE, required: true, watched: 90, needed: 90 }).makeup).toMatchObject({ required: true, watched: 90, watchedEnough: true });
    // Without Salesforce's line, 90 is the line; odd numbers are kept inside 0 to 100.
    expect(one({ state: "open", watched: 89.6 }).makeup).toMatchObject({ watched: 90, watchedEnough: true, due: null });
    expect(one({ state: "open", watched: 250, needed: 400 }).makeup).toMatchObject({ watched: 100, watchedEnough: true });
    expect(one({ state: "open", watched: -3 }).makeup).toMatchObject({ watched: 0, watchedEnough: false });
    expect(one({ state: "open", watched: "95" }).makeup).toMatchObject({ watched: null, watchedEnough: false });
  });

  it("coming, done and closed carry only what each may show", () => {
    expect(one({ state: "coming", due: DUE, required: true, watched: 50, completedOn: "2027-01-10" }).makeup)
      .toEqual({ state: "coming", due: DUE, required: true, watched: null, watchedEnough: false, doneOn: null });
    expect(one({ state: "done", due: DUE, required: true, watched: 95, completedOn: "2027-01-14" }).makeup)
      .toEqual({ state: "done", due: null, required: false, watched: null, watchedEnough: false, doneOn: "2027-01-14" });
    // Closed says nothing about why: not the reason, not what staff decided, not how far they got.
    const closed = one({ state: "closed", due: DUE, required: true, watched: 80, completedOn: "2027-01-14", outcome: "Dropped: second missed cohort", reason: "kept" });
    expect(closed.makeup).toEqual({ state: "closed", due: null, required: false, watched: null, watchedEnough: false, doneOn: null });
    expect(JSON.stringify(closed)).not.toMatch(/Dropped|kept|outcome|reason/);
  });

  it("drops a make-up in a state the app doesn't know, one beside a session they were at, and any in the last week", () => {
    for (const state of ["overdue", "moved", "dropped", "kept", "excused", "waiting", "", null, 3, "constructor"]) expect(one({ state, due: DUE }).makeup, String(state)).toBeNull();
    for (const m of [null, "open", [], 5]) expect(one(m).makeup).toBeNull();
    expect(one({ state: "open", due: DUE }, "present").makeup).toBeNull();
    expect(one({ state: "open", due: DUE }, "partial").makeup).not.toBeNull();
    expect(one({ state: "open", due: DUE }, "absent", 6).makeup).not.toBeNull();
    expect(one({ state: "open", due: DUE }, "absent", 7).makeup).toBeNull();
  });

  it("takes a due time only as a moment in time, and a finished day only as a day", () => {
    for (const due of ["2027-01-20", "tomorrow", "2027-01-20T00:00:00", "2027-01-20T00:00:00+00:00", "2027-13-45T00:00:00Z", 1800000000, null, "<b>soon</b>"])
      expect(one({ state: "open", due }).makeup!.due, String(due)).toBeNull();
    for (const completedOn of ["2027-01-14T10:00:00Z", "Jan 14", "2027-02-31x", 20270114, null]) expect(one({ state: "done", completedOn }).makeup!.doneOn, String(completedOn)).toBeNull();
  });
});

describe("sample data (localhost only)", () => {
  beforeEach(async () => {
    for (const t of ["members", "member_sessions", "member_devices", "throttle", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  });
  afterEach(() => vi.restoreAllMocks());

  it("lines up with the sample class: there for Week 1, a make-up open for Week 2, nothing yet for tonight", () => {
    const today = todayEt(), at = Date.now();
    const a = shapeAttendance(sampleAttendance(ME, today, at), today);
    const k = shapeClass(mockMemberClass(ME, today), today).cohort!;
    expect(a.nights.map((n) => [n.week, n.state, n.makeup?.state ?? null])).toEqual([[1, "present", null], [2, "missed", "open"]]);
    for (const n of a.nights) expect(k.sessions.find((s) => s.week === n.week)!.date, `week ${n.week}`).toBe(n.date);
    expect(k.sessions.find((s) => s.when === "today")!.week).toBe(3);
    const due = Date.parse(a.nights[1].makeup!.due!);
    expect(due).toBeGreaterThan(at);
    expect(due - at).toBeLessThanOrEqual(4 * 3_600_000);
    // The second sample person isn't in a class.
    expect(shapeAttendance(sampleAttendance("003SAMPLE000000002", today), today)).toEqual({ nights: [] });
  });

  it("is served on localhost without asking anyone, and never on a real host", async () => {
    const seen = outside();
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    expect((await m.go("/api/member/sample")).status).toBe(302);
    const r = await m.go("/api/member/attendance");
    expect(r.status).toBe(200);
    expect((await r.json<MemberAttendance>()).nights.map((n) => n.state)).toEqual(["present", "missed"]);
    expect((await m.go("/api/member/attendance?contact=003WK0000000BBBBBB")).status).toBe(400);
    expect(seen).toEqual([]);
    const real = new Browser(makeEnv({ DEV_MOCK: "1" }));
    expect((await real.go("/api/member/sample")).status).toBe(404);
    expect((await real.go("/api/member/attendance")).status).toBe(401);
  });
});
