// Class attendance and make-ups for staff (Resiliency page). Mirrored in src/lib/attendance-types.ts.

/** One night for one person. "no_data" = nothing at all arrived from Zoom for that night, so nobody is marked missed. */
export const CELL_STATES = ["present", "partial", "absent", "today", "upcoming", "unscheduled", "no_data"] as const;
export type CellState = (typeof CELL_STATES)[number];

/**
 * Where a make-up stands (WCF_Makeup): waiting for the recording to be approved, link sent and open, done
 * (90% watched and the worksheet handed in), past due, or what the Week 1 rule did (moved to the next cohort,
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
}
export interface AttendanceData {
  asOf: string;
  thresholdMinutes: number;
  cohort: { id: string; name: string; status: string };
  attendance: { available: boolean; lastZoomOn: string | null };
  recordings: { available: boolean };
  sessions: AttendanceSession[];
  people: { available: boolean; rows: AttendancePerson[] };
  offSchedule: { date: string; present: number }[];
}
