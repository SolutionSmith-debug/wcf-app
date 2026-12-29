// Class attendance and make-ups: for staff (Resiliency page), and a member's own (My class). Mirrored in src/lib/attendance-types.ts.

/** One night for one person. "no_data" = nothing at all arrived from Zoom for that night, so nobody is marked missed. */
export const CELL_STATES = ["present", "partial", "absent", "today", "upcoming", "unscheduled", "no_data"] as const;
export type CellState = (typeof CELL_STATES)[number];

/**
 * Where a make-up stands (WCF_Makeup): waiting for the recording to be approved, link sent and open, done
 * (90% watched and the worksheet handed in), past due, or what the Week 1 rule did before Dec 29 2026, when it still moved people (moved to the next cohort,
 * dropped on a second missed cohort, kept by staff, or excused because the link went out late).
 */
export const MAKEUP_STATES = ["waiting", "open", "done", "overdue", "moved", "dropped", "kept", "excused", "closed"] as const;
export type MakeupState = (typeof MAKEUP_STATES)[number];

/** The week's recording for make-ups: not uploaded, waiting for a staff member to approve it, approved, links sent. */
export const RECORDING_STATES = ["none", "waiting", "approved", "sent"] as const;
export type RecordingState = (typeof RECORDING_STATES)[number];

export interface Makeup {
  state: MakeupState; required: boolean; due: string | null; linkSent: boolean; watched: number | null; completedOn: string | null;
}
export interface AttendanceCell { week: number; state: CellState; minutes: number | null; makeup: Makeup | null }
export interface AttendancePerson {
  personId: string; name: string; status: string; cells: AttendanceCell[];
  attended: number; madeUp: number; missed: number; unknown: number;
}
export interface AttendanceSession {
  week: number; date: string | null; when: "past" | "today" | "upcoming" | "unscheduled"; recorded: boolean;
  present: number; partial: number; absent: number; recording: RecordingState | null;
  /** For someone who may approve it, while the links haven't gone out: which record, and where to watch it (null: no safe address). */
  video: { id: string; url: string | null } | null;
}
export interface AttendanceData {
  asOf: string;
  thresholdMinutes: number;
  cohort: { id: string; name: string; status: string };
  attendance: { available: boolean; lastZoomOn: string | null };
  /** canApprove: may tick Approved on a Make-up Video in Salesforce (the Resiliency track, and leadership). */
  recordings: { available: boolean; canApprove: boolean };
  sessions: AttendanceSession[];
  people: { available: boolean; rows: AttendancePerson[] };
  offSchedule: { date: string; present: number }[];
}

// ── a member's own attendance (My class) ─────────────────────────────────────

/**
 * One past session for the member who is signed in. "unrecorded" = nothing arrived for anyone in the class that
 * night, so it is never shown as missed.
 */
export const MY_NIGHT_STATES = ["present", "partial", "missed", "unrecorded"] as const;
export type MyNightState = (typeof MY_NIGHT_STATES)[number];

/**
 * A member's own make-up: done, open (the link is out and it isn't due yet), coming (the recording isn't out yet) or
 * closed. Never why it closed: what the Week 1 rule or a staff member decided stays in Salesforce.
 */
export const MY_MAKEUP_STATES = ["done", "open", "coming", "closed"] as const;
export type MyMakeupState = (typeof MY_MAKEUP_STATES)[number];

export interface MyMakeup {
  state: MyMakeupState;
  /** When it is due, as a moment in time. Only while it is open or coming. */
  due: string | null;
  /** The Week 1 make-up: not finished in time, staff review it. Only while it is open or coming. */
  required: boolean;
  /** How much of the recording they have watched, 0 to 100. Only while it is open. */
  watched: number | null;
  /** They have watched enough for credit, so only the worksheet is left. */
  watchedEnough: boolean;
  /** The day they finished it. Only once done. */
  doneOn: string | null;
}
/** date: the session's day, so the page can match it to the class it is showing. Never minutes. */
export interface MyNight { week: number; date: string; state: MyNightState; makeup: MyMakeup | null }
/** Empty until anything at all has been recorded for their class. */
export interface MemberAttendance { nights: MyNight[] }
