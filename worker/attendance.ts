// Class attendance and make-ups for staff, on the Resiliency page.
//
//   GET /api/attendance/cohort/:id   one cohort: each night, who was there (from Zoom), who joined only part of it,
//                                     who missed it, and where each make-up stands
//   POST /api/attendance/recording   {id, approved}   approve a make-up recording, or take that back until its links are out
//
// Data from WCF_AppAttendance (Salesforce) as the signed-in staff user, so their own access applies. Re-shaped here
// field by field: states from fixed lists, numbers bounded, never the make-up worksheet answers, the personal
// make-up link or anything Zoom sent about a person. The recording's address goes only to someone who may approve it,
// to watch it first. Salesforce decides who that is, and its hourly job emails the links (WCF_Makeup).
// Members don't see attendance yet (Seth, Dec 21 2026: not until the Zoom feed works again).

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import {
  CELL_STATES, MAKEUP_STATES, RECORDING_STATES, type AttendanceCell, type AttendanceData, type AttendancePerson,
  type AttendanceSession, type CellState, type Makeup, type MakeupState, type RecordingState,
} from "./attendance-types";
import type { Env, Vars } from "./types";

const WEEKS = 7;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^(003|a0X)SAMPLE[0-9]{7}$/;
const SAMPLE_VIDEO = /^a0ZSAMPLE[0-9]{6}$/;
const WHEN = ["past", "today", "upcoming", "unscheduled"] as const;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);
const idOf = (x: unknown): string | null => (typeof x === "string" && (SF_ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
const count = (x: unknown, max: number): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max ? x : 0);
const oneOf = <T extends string>(all: readonly T[], x: unknown): T | null => (all as readonly unknown[]).includes(x) ? (x as T) : null;

function cleanMakeup(x: unknown): Makeup | null {
  const o = obj(x);
  const state = oneOf<MakeupState>(MAKEUP_STATES, o.state);
  if (!state) return null;
  const watched = typeof o.watched === "number" && Number.isFinite(o.watched) ? Math.min(100, Math.max(0, Math.round(o.watched))) : null;
  return { state, required: o.required === true, due: iso(o.due), linkSent: o.linkSent === true, watched, completedOn: ymd(o.completedOn) };
}

function cleanCells(x: unknown): AttendanceCell[] {
  const byWeek = new Map<number, AttendanceCell>();
  for (const c of list(x)) {
    const week = count(c.week, WEEKS);
    const state = oneOf<CellState>(CELL_STATES, c.state);
    if (week < 1 || !state || byWeek.has(week)) continue;
    const minutes = typeof c.minutes === "number" && Number.isInteger(c.minutes) && c.minutes >= 0 && c.minutes <= 600 ? c.minutes : null;
    byWeek.set(week, { week, state, minutes, makeup: cleanMakeup(c.makeup) });
  }
  // Always seven, in order: a week Salesforce didn't send reads as "no data", never as "missed".
  return Array.from({ length: WEEKS }, (_, i) => byWeek.get(i + 1) ?? { week: i + 1, state: "no_data" as const, minutes: null, makeup: null });
}

function cleanPerson(x: Record<string, unknown>): AttendancePerson | null {
  const personId = idOf(x.personId);
  if (!personId) return null;
  return {
    personId, name: line(x.name, 160) || "Unknown person", status: line(x.status, 40), cells: cleanCells(x.cells),
    attended: count(x.attended, WEEKS), madeUp: count(x.madeUp, WEEKS), missed: count(x.missed, WEEKS), unknown: count(x.unknown, WEEKS),
  };
}

/** An https address or nothing: it becomes a link staff press. */
function https(x: unknown): string | null {
  if (typeof x !== "string" || x.length > 2000) return null;
  try {
    const u = new URL(x);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
function cleanVideo(x: unknown, recording: RecordingState | null): AttendanceSession["video"] {
  const o = obj(x);
  const id = typeof o.id === "string" && (SF_ID.test(o.id) || SAMPLE_VIDEO.test(o.id)) ? o.id : null;
  return id && (recording === "waiting" || recording === "approved") ? { id, url: https(o.url) } : null;
}

function cleanSession(x: Record<string, unknown>, canApprove: boolean): AttendanceSession | null {
  const week = count(x.week, WEEKS);
  const when = oneOf(WHEN, x.when);
  if (week < 1 || !when) return null;
  const recording = week < WEEKS ? oneOf<RecordingState>(RECORDING_STATES, x.recording) : null;
  return {
    week, date: ymd(x.date), when, recorded: x.recorded === true,
    present: count(x.present, 500), partial: count(x.partial, 500), absent: count(x.absent, 500),
    recording, video: canApprove ? cleanVideo(x.video, recording) : null,
  };
}

export function cleanAttendance(x: unknown): AttendanceData {
  const o = obj(x), c = obj(o.cohort), a = obj(o.attendance), p = obj(o.people);
  const seen = new Set<number>();
  const canApprove = obj(o.recordings).canApprove === true;
  const sessions = list(o.sessions).map((s) => cleanSession(s, canApprove)).filter((s): s is AttendanceSession => s !== null && !seen.has(s.week) && !!seen.add(s.week))
    .sort((l, r) => l.week - r.week);
  const threshold = typeof o.thresholdMinutes === "number" && Number.isInteger(o.thresholdMinutes) && o.thresholdMinutes > 0 && o.thresholdMinutes <= 240 ? o.thresholdMinutes : 45;
  const available = p.available === true;
  return {
    asOf: line(o.asOf, 40), thresholdMinutes: threshold,
    cohort: { id: idOf(c.id) ?? "", name: line(c.name, 120), status: line(c.status, 40) },
    attendance: { available: a.available === true, lastZoomOn: ymd(a.lastZoomOn) },
    recordings: { available: obj(o.recordings).available === true, canApprove },
    sessions,
    people: { available, rows: available ? list(p.rows).slice(0, 300).map(cleanPerson).filter((r): r is AttendancePerson => r !== null) : [] },
    offSchedule: list(o.offSchedule).slice(0, 10).flatMap((r) => {
      const date = ymd(r.date);
      return date ? [{ date, present: count(r.present, 500) }] : [];
    }),
  };
}

// ── sample data (localhost only) ─────────────────────────────────────────────

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const at = (n: number) => new Date(Date.now() - n * DAY).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Sample recordings approved in this run, by the made-up record. */
const sampleSays = new Map<string, RecordingState>();
const sampleVideo = (cohortId: string, i: number) => `a0ZSAMPLE${cohortId.slice(-4)}0${i + 1}`;

type SampleNight = "P" | "A" | "T" | "-" | "?" | `p${number}`;
interface SamplePerson { id: string; name: string; status: string; nights: SampleNight[]; makeups?: Record<number, Record<string, unknown>> }

function sampleCohort(id: string, name: string, status: string, firstDaysAgo: number, people: SamplePerson[], recordings: (string | null)[], extra: { date: string; present: number }[] = []) {
  const dates = Array.from({ length: WEEKS }, (_, i) => firstDaysAgo - 7 * i);
  const when = (d: number) => (d > 0 ? "past" : d === 0 ? "today" : "upcoming");
  const rows = people.map((p) => {
    let attended = 0, madeUp = 0, missed = 0, unknown = 0;
    const cells = p.nights.map((n, i) => {
      const makeup = p.makeups?.[i + 1] ?? null;
      const state = n === "P" ? "present" : n === "A" ? "absent" : n === "T" ? "today" : n === "-" ? "upcoming" : n === "?" ? "no_data" : "partial";
      if (state === "present") attended++;
      else if (state === "absent" || state === "partial") (makeup?.state === "done" ? madeUp++ : missed++);
      else if (state === "no_data") unknown++;
      return { week: i + 1, state, minutes: state === "present" ? 85 : state === "partial" ? Number(n.slice(1)) : null, makeup };
    });
    return { personId: p.id, name: p.name, status: p.status, cells, attended, madeUp, missed, unknown };
  });
  const active = people.filter((p) => p.status !== "Withdrawn");
  const heard = (i: number) => people.some((p) => /^[PAp]/.test(p.nights[i]));
  const lastZoom = dates.filter((d, i) => d >= 0 && heard(i)).sort((l, r) => l - r)[0];
  return cleanAttendance({
    asOf: new Date().toISOString(), thresholdMinutes: 45, cohort: { id, name, status },
    attendance: { available: true, lastZoomOn: lastZoom === undefined ? null : daysAgo(lastZoom) },
    recordings: { available: true, canApprove: true },
    sessions: dates.map((d, i) => ({
      week: i + 1, date: daysAgo(d), when: when(d), recorded: heard(i),
      present: active.filter((p) => p.nights[i] === "P").length, partial: active.filter((p) => p.nights[i].startsWith("p")).length,
      absent: active.filter((p) => p.nights[i] === "A").length, recording: sampleSays.get(sampleVideo(id, i)) ?? recordings[i],
      video: { id: sampleVideo(id, i), url: "https://example.org/sample-recording" },
    })),
    people: { available: true, rows },
    offSchedule: extra,
  });
}

/** Fictional sample cohorts for DEV_MOCK, matching the sample Resiliency page. */
export function mockAttendance(cohortId: string): AttendanceData {
  const done = (n: number) => ({ state: "done", required: false, due: at(n), linkSent: true, watched: 96, completedOn: daysAgo(n + 1) });
  if (cohortId === "a0YSAMPLE000005") {
    return sampleCohort(cohortId, "Cohort 5 (sample, in progress)", "Active", 16, [
      { id: "003SAMPLE0000001", name: "Jordan Reyes", status: "Active", nights: ["P", "P", "P", "-", "-", "-", "-"] },
      { id: "003SAMPLE0000002", name: "Dana Whitfield", status: "Active", nights: ["A", "p25", "P", "-", "-", "-", "-"],
        makeups: { 1: { ...done(9), required: true }, 2: { state: "overdue", required: false, due: at(2), linkSent: true, watched: 60, completedOn: null } } },
      { id: "003SAMPLE0000003", name: "Marcus Bell", status: "Active", nights: ["P", "P", "A", "-", "-", "-", "-"],
        makeups: { 3: { state: "waiting", required: false, due: at(-5), linkSent: false, watched: null, completedOn: null } } },
      { id: "003SAMPLE0000005", name: "Tom Okafor", status: "Active", nights: ["P", "A", "p30", "-", "-", "-", "-"],
        makeups: { 2: done(3), 3: { state: "waiting", required: false, due: at(-5), linkSent: false, watched: null, completedOn: null } } },
      { id: "003SAMPLE0000004", name: "Alicia Moreno", status: "Withdrawn", nights: ["A", "A", "A", "-", "-", "-", "-"],
        makeups: { 1: { state: "moved", required: true, due: at(9), linkSent: true, watched: 10, completedOn: null } } },
    ], ["sent", "sent", "waiting", "none", "none", "none", null]);
  }
  if (cohortId === "a0YSAMPLE000003") {
    // A finished class whose last three nights never arrived from Zoom (what a silent feed looks like).
    return sampleCohort(cohortId, "Cohort 3", "Completed", 120, [
      { id: "003SAMPLE0000002", name: "Dana Whitfield", status: "Completed", nights: ["P", "P", "A", "P", "?", "?", "?"], makeups: { 3: done(104) } },
    ], ["sent", "none", "sent", "none", "none", "none", null], [{ date: daysAgo(97), present: 1 }]);
  }
  return sampleCohort(cohortId, "Sample cohort", "Planned", -25, [
    { id: "003SAMPLE0000001", name: "Jordan Reyes", status: "Enrolled", nights: ["-", "-", "-", "-", "-", "-", "-"] },
  ], ["none", "none", "none", "none", "none", "none", null]);
}

// ── route ─────────────────────────────────────────────────────────────────────

export const attendanceStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
attendanceStaff.use("*", requireSession);

/** The steps Salesforce can refuse, by its code (WCF_AppAttendance). */
const REFUSED = ["links_sent", "no_recording"] as const;

attendanceStaff.post("/recording", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const sample = useMock(c.env, c.req.url);
  if (!b || Object.keys(b).some((k) => k !== "id" && k !== "approved") || typeof b.approved !== "boolean" || typeof b.id !== "string"
    || !(SF_ID.test(b.id) || (sample && SAMPLE_VIDEO.test(b.id)))) return c.json({ error: "bad_request" }, 400);
  const { id, approved } = b as { id: string; approved: boolean };
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: approved ? "makeup.approve" : "makeup.unapprove", recordId: id, outcome, detail });
  if (sample) {
    sampleSays.set(id, approved ? "approved" : "waiting");
    await log("ok");
    return c.json({ ok: true, approved });
  }
  try {
    const r = obj(await apex<unknown>(c.env, s, "POST", "/attendance/recording", undefined, { id, approved }));
    if (r.ok !== true || r.approved !== approved) throw new SalesforceError("upstream", "recording not saved");
    await log("ok");
    return c.json({ ok: true, approved });
  } catch (e) {
    const no = e instanceof SalesforceError ? oneOf(REFUSED, e.apexCode) : null;
    await log(no || (e instanceof SalesforceError && e.code === "forbidden") ? "denied" : "error", no ?? (e instanceof SalesforceError ? e.code : "error"));
    return no ? c.json({ error: no }, 409) : handleSfError(c, e);
  }
});

attendanceStaff.get("/cohort/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id) || Object.keys(c.req.queries()).length > 0) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(mockAttendance(id));
  try {
    return c.json(cleanAttendance(await apex<unknown>(c.env, c.get("session"), "GET", "/attendance/cohort", { id })));
  } catch (e) {
    return handleSfError(c, e);
  }
});
