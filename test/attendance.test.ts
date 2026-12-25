// Class attendance and make-ups on the staff Resiliency page.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanAttendance, mockAttendance } from "../worker/attendance";
import { soFar } from "../src/lib/attendance-summary";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const COHORT = "a1OWK0000000AAAAAA";
const VIDEO = "a1VWK0000000AAAAAA";
const PERSON = "003WK0000000AAAAAA";

const cell = (week: number, state: string, extra: Record<string, unknown> = {}) => ({ week, state, minutes: null, makeup: null, ...extra });

/** What WCF_AppAttendance answers, plus things it must never pass on. */
function answer(over: Record<string, unknown> = {}) {
  return {
    asOf: "2026-12-21T22:00:00Z", thresholdMinutes: 45,
    cohort: { id: COHORT, name: "2026-Cohort 4", status: "Active", zoomMeeting: "98631226603" },
    attendance: { available: true, lastZoomOn: "2026-12-14" },
    recordings: { available: true },
    sessions: [
      { week: 1, date: "2026-12-07", when: "past", recorded: true, present: 9, partial: 1, absent: 2, recording: "sent", videoUrl: "https://x/v.mp4" },
      { week: 2, date: "2026-12-14", when: "past", recorded: true, present: 10, partial: 0, absent: 2, recording: "waiting", video: { id: VIDEO, url: "https://x.example/watch", token: "PREVIEWTOKEN" } },
      { week: 7, date: "2027-01-18", when: "upcoming", recorded: false, present: 0, partial: 0, absent: 0, recording: "sent" },
      { week: 9, date: "2027-02-01", when: "upcoming", recorded: false, present: 0, partial: 0, absent: 0, recording: null },
    ],
    people: {
      available: true,
      rows: [{
        personId: PERSON, name: "Sam Sample", status: "Active", email: "sam@example.com", attended: 1, madeUp: 0, missed: 1, unknown: 0,
        cells: [
          cell(1, "present", { minutes: 88, zoomUuid: "abc" }),
          cell(2, "absent", { makeup: { state: "open", required: false, due: "2026-12-21T00:00:00Z", linkSent: true, watched: 140,
            completedOn: null, token: "abcdefabcdefabcdefabcdefabcdef12", worksheet: "PRIVATE ANSWER", outcome: "Moved to next cohort" } }),
          cell(3, "kidnapped"),
          cell(1, "absent"),
        ],
      }],
    },
    offSchedule: [{ date: "2026-12-10", present: 3 }, { date: "soon", present: 1 }],
    ...over,
  };
}

describe("attendance: re-shaping Salesforce's answer", () => {
  it("keeps only the known fields, from fixed lists, and never a worksheet, link or address", () => {
    const d = cleanAttendance(answer());
    const text = JSON.stringify(d);
    for (const never of ["PRIVATE ANSWER", "abcdefabcdefabcdefabcdefabcdef12", "Moved to next cohort", "sam@example.com", "98631226603", "x/v.mp4", "zoomUuid"])
      expect(text).not.toContain(never);
    expect(d.cohort).toEqual({ id: COHORT, name: "2026-Cohort 4", status: "Active" });
    expect(d.sessions.map((s) => s.week)).toEqual([1, 2, 7]);
    expect(d.sessions.find((s) => s.week === 7)?.recording).toBeNull();
    const p = d.people.rows[0];
    expect(p.cells).toHaveLength(7);
    expect(p.cells[0]).toEqual({ week: 1, state: "present", minutes: 88, makeup: null });
    expect(p.cells[1].makeup).toEqual({ state: "open", required: false, due: "2026-12-21T00:00:00Z", linkSent: true, watched: 100, completedOn: null });
    expect(p.cells[2].state).toBe("no_data");
    expect(p.cells.slice(3).every((c) => c.state === "no_data")).toBe(true);
    expect(d.offSchedule).toEqual([{ date: "2026-12-10", present: 3 }]);
  });

  it("shows no one when Salesforce says the list isn't readable, and bounds odd numbers", () => {
    const d = cleanAttendance(answer({ people: { available: false, rows: answer().people.rows }, thresholdMinutes: -5 }));
    expect(d.people).toEqual({ available: false, rows: [] });
    expect(d.thresholdMinutes).toBe(45);
    const odd = cleanAttendance({ ...answer(), sessions: [{ week: 1, when: "past", present: 1e9, partial: -1, absent: 2.5 }] });
    expect(odd.sessions[0]).toMatchObject({ present: 0, partial: 0, absent: 0, date: null, recording: null });
    expect(cleanAttendance("nonsense").people.rows).toEqual([]);
  });

  it("tells only someone who may approve a recording where to watch it, and only as a safe link", () => {
    const week2 = (over: Record<string, unknown>, video?: unknown) => {
      const a = answer(over);
      if (video !== undefined) (a.sessions[1] as Record<string, unknown>).video = video;
      return cleanAttendance(a).sessions[1].video;
    };
    const may = { recordings: { available: true, canApprove: true } };
    expect(week2({})).toBeNull();
    expect(week2(may)).toEqual({ id: VIDEO, url: "https://x.example/watch" });
    for (const url of ["javascript:alert(1)", "http://x.example/v", "https://user:pw@x.example/", 7]) expect(week2(may, { id: VIDEO, url })).toEqual({ id: VIDEO, url: null });
    expect(week2(may, { id: "nope", url: "https://x.example/" })).toBeNull();
    // Once the links are out there is nothing left to approve.
    const sent = answer(may);
    Object.assign(sent.sessions[1], { recording: "sent" });
    expect(cleanAttendance(sent).sessions[1].video).toBeNull();
  });

  it("sample data covers each state the page can show", () => {
    const d = mockAttendance("a0YSAMPLE000005");
    const states = new Set(d.people.rows.flatMap((p) => p.cells.map((c) => c.state)));
    for (const s of ["present", "partial", "absent", "upcoming"]) expect(states.has(s as never)).toBe(true);
    const makeups = new Set(d.people.rows.flatMap((p) => p.cells.flatMap((c) => (c.makeup ? [c.makeup.state] : []))));
    for (const s of ["done", "overdue", "waiting", "moved"]) expect(makeups.has(s as never)).toBe(true);
    expect(mockAttendance("a0YSAMPLE000003").sessions.filter((s) => s.when === "past" && !s.recorded)).toHaveLength(3);
  });
});

describe("attendance: the So far column", () => {
  const night = (week: number, state: "present" | "absent" | "partial", makeup: string | null = null) =>
    cell(week, state, { makeup: makeup && { state: makeup, required: false, due: "2026-12-14T23:00:00Z", linkSent: makeup !== "waiting", watched: 0, completedOn: null } });
  /** One person as Salesforce counts them: a night missed or joined in part is "missed" unless its make-up is done. */
  const person = (cells: ReturnType<typeof night>[], counts: { attended: number; madeUp: number; missed: number }) =>
    cleanAttendance(answer({ people: { available: true, rows: [{ personId: PERSON, name: "Sam Sample", status: "Active", unknown: 0, ...counts, cells }] } })).people.rows[0];

  it("says 'still to make up' only for a make-up that can still be done", () => {
    // Waiting for the recording, or open and not yet due: they can still do it.
    expect(soFar(person([night(1, "present"), night(2, "absent", "waiting"), night(3, "partial", "open")], { attended: 1, madeUp: 0, missed: 2 })))
      .toBe("1 attended · 2 still to make up");
    // Week 7 has no make-up at all.
    expect(soFar(person([1, 2, 3, 4, 5, 6].map((w) => night(w, "present")).concat(night(7, "absent")), { attended: 6, madeUp: 0, missed: 1 })))
      .toBe("6 attended · 1 not made up");
    // Past due, the member's make-up page is closed. Excused, kept and closed are settled too.
    expect(soFar(person([night(1, "absent", "done"), night(2, "partial", "overdue"), night(3, "absent", "excused"), night(4, "absent", "open")], { attended: 0, madeUp: 1, missed: 3 })))
      .toBe("0 attended · 1 made up · 1 still to make up · 2 not made up");
  });

  it("reads the same as before for the rest", () => {
    const rows = mockAttendance("a0YSAMPLE000005").people.rows;
    expect(soFar(rows.find((p) => p.name === "Jordan Reyes")!)).toBe("3 attended");
    expect(soFar(rows.find((p) => p.name === "Marcus Bell")!)).toBe("2 attended · 1 still to make up");
    expect(soFar(rows.find((p) => p.name === "Alicia Moreno")!)).toBe("Left the class after attending 0");
    expect(soFar(mockAttendance("a0YSAMPLE000003").people.rows[0])).toBe("3 attended · 1 made up · 3 no data");
  });
});

describe("attendance: the staff route", () => {
  const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
  let approve: () => Response = () => json({ ok: true, approved: true });
  function salesforce() {
    return outside((u) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname === "/services/apexrest/wcfapp/v1/attendance/cohort") return json(answer());
      if (u.pathname === "/services/apexrest/wcfapp/v1/attendance/recording") return approve();
      return undefined;
    });
  }
  async function staff(): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks Salesforce about that one cohort, as the signed-in user", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const r = await call(e, `${APP}/api/attendance/cohort/${COHORT}`, { cookie });
    expect(r.status).toBe(200);
    const d = await r.json<{ people: { rows: { cells: unknown[] }[] } }>();
    expect(d.people.rows[0].cells).toHaveLength(7);
    const asked = seen.find((s) => s.url.includes("/attendance/cohort"))!;
    expect(asked.auth).toBe("Bearer access-1");
    expect([...new URL(asked.url).searchParams.entries()]).toEqual([["id", COHORT]]);
  });

  it("refuses a bad id, anything extra, and anyone not signed in", async () => {
    const seen = salesforce();
    const cookie = await staff();
    expect((await call(e, `${APP}/api/attendance/cohort/not-an-id`, { cookie })).status).toBe(400);
    expect((await call(e, `${APP}/api/attendance/cohort/${COHORT}?contact=${PERSON}`, { cookie })).status).toBe(400);
    expect((await call(e, `${APP}/api/attendance/cohort`, { cookie })).status).toBe(404);
    expect((await call(e, `${APP}/api/attendance/cohort/${COHORT}`, { cookie, method: "POST", write: true, body: "{}" })).status).toBe(404);
    expect(seen.filter((s) => s.url.includes("/attendance/"))).toEqual([]);
    expect((await call(e, `${APP}/api/attendance/cohort/${COHORT}`)).status).toBe(401);
  });

  it("approves a make-up recording as the signed-in person, and says who did", async () => {
    const seen = salesforce();
    const cookie = await staff();
    const post = (body: unknown, write = true) => call(e, `${APP}/api/attendance/recording`, { cookie, method: "POST", write, body: JSON.stringify(body) });
    for (const bad of [{}, { id: VIDEO }, { id: VIDEO, approved: "yes" }, { id: "x", approved: true }, { id: VIDEO, approved: true, cohort: COHORT }])
      expect((await post(bad)).status).toBe(400);
    expect((await post({ id: VIDEO, approved: true }, false)).status).toBe(403);
    expect(seen.filter((s) => s.url.includes("/recording"))).toEqual([]);

    const r = await post({ id: VIDEO, approved: true });
    expect([r.status, await r.json()]).toEqual([200, { ok: true, approved: true }]);
    expect(JSON.parse(seen.find((s) => s.url.includes("/recording"))!.body!)).toEqual({ id: VIDEO, approved: true });
    approve = () => json({ error: "links_sent" }, 409);
    const late = await post({ id: VIDEO, approved: false });
    expect([late.status, await late.json()]).toEqual([409, { error: "links_sent" }]);
    approve = () => json({ error: "forbidden" }, 403);
    expect((await post({ id: VIDEO, approved: true })).status).toBe(403);
    // Salesforce saying something else happened is never reported as approved.
    approve = () => json({ ok: true, approved: false });
    expect((await post({ id: VIDEO, approved: true })).status).toBe(502);
    const rows = (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'makeup.%' ORDER BY id").all()).results;
    expect(rows).toEqual([
      { action: "makeup.approve", record_id: VIDEO, outcome: "ok", detail: null }, { action: "makeup.unapprove", record_id: VIDEO, outcome: "denied", detail: "links_sent" },
      { action: "makeup.approve", record_id: VIDEO, outcome: "denied", detail: "forbidden" }, { action: "makeup.approve", record_id: VIDEO, outcome: "error", detail: "upstream" },
    ]);
  });

  it("serves sample data on localhost", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const d = await (await call(m, `${LOCAL}/api/attendance/cohort/a0YSAMPLE000005`, { cookie })).json<{ cohort: { name: string } }>();
    expect(d.cohort.name).toContain("in progress");
  });
});
