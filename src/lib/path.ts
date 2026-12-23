// Where people drop off: how many go from the interest form to a finished class, and how long each step takes, with
// follow-up speed, class seats, later check-ins and service dog applications (Seth, Dec 23 2026). Shared by the Worker
// (worker/path.ts) and the page. Salesforce (WCF_AppPath) works out every number and leaves out any group under
// MIN_GROUP people; the Worker checks again. Counts and days only: no names, no scores, no reasons.

import type { PointKey } from "./progress";

/** Nothing is worked out for a group of fewer people than this. The same line as Participant progress. */
export const MIN_GROUP = 5;

/** The time spans to pick from. */
export const WINDOWS = [
  { key: "all", label: "All time", during: "since records began" },
  { key: "y1", label: "Last 12 months", during: "in the last 12 months" },
  { key: "h1", label: "Last 6 months", during: "in the last 6 months" },
  { key: "d90", label: "Last 90 days", during: "in the last 90 days" },
] as const;
export type WindowKey = (typeof WINDOWS)[number]["key"];

/**
 * name: the step, as a row's heading. at: who got there ("14 of 61 people invited to the intake stopped before doing it").
 * waiting and stopped: those who got no further. short: over a narrow column.
 */
export interface StepInfo { key: string; name: string; at: string; waiting: string; stopped: string; short: string }
export const PATH_STEPS = [
  { key: "interest", name: "Sent the interest form", at: "who sent the interest form", waiting: "waiting for an invitation", stopped: "stopped before an invitation", short: "Asked" },
  { key: "invited", name: "Invited to the intake", at: "invited to the intake", waiting: "haven't done it yet", stopped: "stopped before doing it", short: "Invited" },
  { key: "intake", name: "Did the intake", at: "who did the intake", waiting: "waiting for a class", stopped: "stopped before a class", short: "Intake" },
  { key: "class", name: "Got a place in a class", at: "with a place in a class", waiting: "in class now or starting soon", stopped: "left before the end", short: "Class" },
  { key: "finished", name: "Finished the class", at: "who finished the class", waiting: "", stopped: "", short: "Finished" },
] as const satisfies readonly StepInfo[];
export const DOG_STEPS = [
  { key: "started", name: "Started an application", at: "started", waiting: "still filling it in", stopped: "stopped before sending it in", short: "Started" },
  { key: "submitted", name: "Sent it in", at: "sent in", waiting: "waiting for an interview", stopped: "stopped before an interview", short: "Sent in" },
  { key: "interview", name: "Interview", at: "at the interview", waiting: "at the interview now", stopped: "stopped after the interview", short: "Interview" },
  { key: "board", name: "Board review", at: "at board review", waiting: "with the board now", stopped: "stopped at board review", short: "Board" },
  { key: "placed", name: "Approved and placed", at: "approved", waiting: "", stopped: "", short: "Placed" },
] as const satisfies readonly StepInfo[];

/** Lengths of time, in the order shown. */
export const PATH_LEGS = [
  { key: "invited", label: "Interest form to invitation" },
  { key: "intake", label: "Interest form to intake" },
  { key: "class", label: "Intake to first class night" },
  { key: "finished", label: "First class night to the end" },
  { key: "whole", label: "Interest form to first class night" },
] as const;
export const DOG_LEGS = [
  { key: "submitted", label: "Started to sent in" },
  { key: "placed", label: "Sent in to placed" },
] as const;

/** The kinds of request staff answer, as Salesforce names them. Never the high-risk or check-in follow-ups. */
export const KINDS = [
  { key: "New Interest", label: "New interest in the program" },
  { key: "Service Dog Application", label: "Service dog applications" },
  { key: "Call Request", label: "Asked for a call" },
  { key: "Website Inquiry", label: "Website questions" },
  { key: "Partnership Inquiry", label: "Partnership questions" },
  { key: "Volunteer Application", label: "Volunteer applications" },
] as const;
export type KindKey = (typeof KINDS)[number]["key"];
/** How long until staff first tried, in order; the last one is still waiting. */
export const SPEEDS = ["Within a day", "2 to 3 days", "4 to 7 days", "Over a week", "Not yet"] as const;

export interface Step {
  key: string;
  /** Everyone who got this far or further. Of those who got no further: still on the way, or stopped. */
  reached: number;
  waiting: number;
  stopped: number;
  /** Half of those waiting have waited this many days or more, and how many over 30. Null under 5 people, or no date. */
  waitDays: number | null;
  overMonth: number | null;
}
/** Days between two steps: the middle one, and the middle half (low to high). n null: 1 to 4 people, so no days. */
export interface Leg { key: string; n: number | null; low: number | null; median: number | null; high: number | null }
/** total null: 1 to 4 people, so no steps. */
export interface PathWindow { window: WindowKey; total: number | null; steps: Step[]; legs: Leg[] }
export interface Quarter { starts: string; n: number | null; reached: number[] }

export interface Speed {
  kind: KindKey;
  n: number | null;
  /** As many figures as SPEEDS. Empty under 5. */
  buckets: number[];
  /** Hours by which half of all of them had been tried; null while fewer than half have. */
  halfHours: number | null;
}
export interface CheckIn { point: Exclude<PointKey, "latest">; asked: number | null; done: number; lapsed: number; days: number | null }
export interface ClassSeats {
  name: string;
  starts: string | null;
  state: "planned" | "running" | "finished";
  /** Null: no number set in Salesforce. */
  capacity: number | null;
  /** Null: 1 to 4 people. Then finished and left are null too. */
  filled: number | null;
  finished: number | null;
  left: number | null;
}
/** A part is null when the signed-in person's Salesforce access doesn't include it. */
export interface PathData {
  asOf: string;
  minGroup: number;
  /** A sandbox: made-up test people are counted, so the figures mean nothing. */
  testPeople: boolean;
  /** Made-up figures to show the page with. Only ever sent from a sandbox. */
  sample?: PathData;
  /** noForm: people in the program with no interest form on file; null when 1 to 4. */
  path: { windows: PathWindow[]; quarters: Quarter[]; noForm: number | null } | null;
  followUps: { windows: { window: WindowKey; kinds: Speed[] }[] } | null;
  checkIns: { windows: { window: WindowKey; points: CheckIn[] }[] } | null;
  /** openSeats: in classes that haven't begun; null when it would give away a small class. waiting: done the intake, no class yet. */
  seats: { classes: ClassSeats[]; openSeats: number | null; waiting: number | null } | null;
  /** unknownStage: closed applications with no record of how far they got; null when 1 to 4. */
  dogs: { windows: PathWindow[]; unknownStage: number | null } | null;
}

// ── reading the numbers ──────────────────────────────────────────────────────

/** The step where most people stopped: the one thing to notice. Null when nobody has, or when two steps tie. */
export function biggestStop(steps: Step[]): Step | null {
  const most = Math.max(0, ...steps.map((s) => s.stopped)), at = steps.filter((s) => s.stopped === most);
  return most > 0 && at.length === 1 ? at[0] : null;
}
/** "the same day", "18 days", "about 5 weeks", "about 4 months". */
export function daysText(d: number): string {
  if (d === 0) return "the same day";
  if (d >= 90) return `about ${Math.round(d / 30.4)} months`;
  return d >= 35 ? `about ${Math.round(d / 7)} weeks` : `${d} ${d === 1 ? "day" : "days"}`;
}
/** "under an hour", "5 hours", "3 days". */
export function hoursText(h: number): string {
  if (h < 1) return "under an hour";
  return h < 48 ? `${h} ${h === 1 ? "hour" : "hours"}` : daysText(Math.round(h / 24));
}
export const pct = (n: number, of: number): string => `${of ? Math.round((n / of) * 100) : 0}%`;
/** "Jul to Sep 2026" from the quarter's first day. */
export function quarterName(starts: string): string {
  const y = Number(starts.slice(0, 4)), m = Number(starts.slice(5, 7)) - 1;
  const mon = (i: number) => ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][i];
  return `${mon(m)} to ${mon(m + 2)} ${y}`;
}
