// Class records (Seth and A.J., Dec 29 2026): after each Resiliency class, whoever taught it files what happened: when it started,
// what was covered, how it went. Two other people then check it, one against attendance and one for the whole. Shared by the Worker
// (worker/class-records.ts) and the pages. Salesforce (WCF_AppClassRecords) decides who may do what and where a record stands.
//
// Every class has its own ID, such as 2027-Q1-C01-W03, or 2027-Q1-C01-W03-M01 for the class held in place of a missed one. A
// record is about the class, never about a person in it: counts only, and words that name someone in the class are refused.

/** cancelled: nobody taught. part: it ended early. Only "held" makes a week count as taught. */
export const HAPPENED = [
  { key: "held", label: "It was held", tag: "Held" },
  { key: "part", label: "It was cut short", tag: "Cut short" },
  { key: "cancelled", label: "It was cancelled", tag: "Cancelled" },
] as const;
export type Happened = (typeof HAPPENED)[number]["key"];
/** The color for how a class went (A.J., Dec 29 2026: "how you felt the class was"), so the seven weeks can be read at a glance. Always with its words. */
export const FEELS = [
  { key: "good", label: "Went well" },
  { key: "mixed", label: "Mixed" },
  { key: "hard", label: "Needs work" },
] as const;
export type Feel = (typeof FEELS)[number]["key"];
export const WAYS = [{ key: "zoom", label: "On Zoom" }, { key: "room", label: "In person" }, { key: "both", label: "Both" }] as const;
export type Way = (typeof WAYS)[number]["key"];

/**
 * Where one class night stands. later: hasn't happened. due, late: no record yet. old: before records started, so never late.
 * makeup: a class held in place of a missed one, not recorded yet. filed: attendance not checked. counted: not reviewed.
 * back: sent back for a fix. done: both checks made.
 */
export const STAGES = ["later", "due", "late", "old", "makeup", "filed", "counted", "back", "done"] as const;
export type Stage = (typeof STAGES)[number];

export const REC_MAX = { covered: 2000, materials: 255, assignment: 1000, went: 2000, off: 1000, taught: 80, name: 80, note: 500, fix: 500, why: 255, people: 500, minutes: 600 } as const;
/** A class can be held again this many times before someone has to sort it out in Salesforce. */
export const MOST_AGAIN = 3;

const isKey = <T extends string>(all: readonly { key: T }[]) => (x: unknown): x is T => all.some((o) => o.key === x);
export const isHappened = isKey(HAPPENED), isFeel = isKey(FEELS), isWay = isKey(WAYS);
export const isStage = (x: unknown): x is Stage => (STAGES as readonly unknown[]).includes(x);
/** Eastern time, as "19:05". */
export const isClock = (x: unknown): x is string => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const SESSION_ID = /^20\d{2}-Q[1-4]-C\d{2,3}-W0[1-7](-M0[1-3])?$/;
export const isSessionId = (x: unknown): x is string => typeof x === "string" && SESSION_ID.test(x);

/** One class night in the list. date, at: as planned. again: 0, or which class held in its place. */
export interface Night {
  week: number; again: number; sessionId: string; date: string | null; at: string | null; due: string | null; stage: Stage;
  /** The rest is null until there is a record. */
  id: string | null; happened: Happened | null; feel: Feel | null; heldOn: string | null; minutes: number | null;
}
export interface RecordsBoard {
  today: string; classes: { id: string; name: string; status: string }[]; cohort: { id: string; name: string; status: string } | null;
  nights: Night[];
}

/** What the form sends. Everything but happened, off and taught is null for a class that was cancelled. */
export interface RecordInput {
  happened: Happened; heldOn: string | null; start: string | null; end: string | null; minutes: number | null; way: Way | null;
  expected: number | null; present: number | null; covered: string | null; slides: boolean; materials: string | null; assignment: string | null;
  feel: Feel | null; went: string | null; off: string | null;
  /** Only that something from this class went to the safety lead: never who or what. */
  handoff: boolean;
  /** The typed name of whoever taught it, because a sign-in can be shared. */
  taught: string;
}
export interface Check { name: string; on: string; by: string | null; note: string | null }
export interface ClassRecord extends RecordInput {
  id: string; filedOn: string; filedBy: string | null; seen: string;
  /** The saved copy of the week's slides that was up to date that night. */
  deck: { number: string; title: string | null; on: string } | null;
  counted: Check | null; reviewed: Check | null; back: Check | null;
}
/** One thing that changed after a record was filed: what it said, what it says now, and why. */
export interface RecordChange { id: string; what: string; was: string | null; now: string | null; why: string | null; on: string; by: string | null }
/** What the app knows about that night. people: null when nothing was recorded, which is never "nobody came". */
export interface AppSays { on: string | null; expected: number; people: { present: number; part: number; absent: number } | null; start: string | null; end: string | null }
export interface RecordDetail {
  /** Who is signed in, when people have a name and PIN of their own under this login. null: the login is all that is known. */
  signer: string | null;
  today: string; cohort: { id: string; name: string }; night: Night; planned: { date: string | null; at: string | null; minutes: number | null };
  app: AppSays; deck: { number: string; title: string | null; on: string } | null; record: ClassRecord | null; changes: RecordChange[];
  /** What this person may do now. why: what stands in the way of checking it themselves. */
  can: { file: boolean; change: boolean; count: boolean; review: boolean; back: boolean; why: "yours" | "counted" | "role" | null };
}
/** One week in the summary at the end of a class. */
export interface SummaryNight extends Night { way: Way | null; expected: number | null; present: number | null; covered: string | null; went: string | null; off: string | null; taught: string | null }
export interface RecordsSummary { today: string; cohort: { id: string; name: string; status: string }; nights: SummaryNight[] }

/** For Home and Everything waiting: late to file, waiting for a check, or sent back to them. */
export const WAITING_FOR = ["late", "count", "review", "back"] as const;
export type WaitingFor = (typeof WAITING_FOR)[number];

// ── words ────────────────────────────────────────────────────────────────────

export const happenedTag = (h: Happened | null): string => HAPPENED.find((x) => x.key === h)?.tag ?? "";
export const feelLabel = (f: Feel | null): string => FEELS.find((x) => x.key === f)?.label ?? "";
export const wayLabel = (w: Way | null): string => WAYS.find((x) => x.key === w)?.label ?? "";
export const nightName = (n: Pick<Night, "week" | "again">): string => `Week ${n.week}${n.again === 0 ? "" : n.again === 1 ? ", held again" : `, held again (${n.again})`}`;
export const recordsHref = (cohort: string, view?: "summary"): string => `/resiliency/records?cohort=${encodeURIComponent(cohort)}${view ? `&view=${view}` : ""}`;
export const recordHref = (cohort: string, n: Pick<Night, "week" | "again">): string => `/resiliency/record?cohort=${encodeURIComponent(cohort)}&week=${n.week}${n.again ? `&again=${n.again}` : ""}`;

/** "19:05" as "7:05 PM". */
export function clockText(t: string | null): string {
  if (!isClock(t)) return "";
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? "AM" : "PM"}`;
}
export function clockMinutes(start: string | null, end: string | null): number | null {
  if (!isClock(start) || !isClock(end)) return null;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return m(end) - m(start);
}
/** What each part of a record is called, on the page and in its history. */
export const PART_LABEL: Record<string, string> = {
  happened: "What happened", heldOn: "Day it was held", start: "Started", end: "Ended", minutes: "Minutes of teaching", way: "Where", expected: "People expected", present: "People there",
  covered: "What was covered", slides: "Slides in the app", materials: "Other materials", assignment: "What they were asked to do next", feel: "How it went", went: "Notes on how it went",
  off: "Anything out of the ordinary", handoff: "Handed to the safety lead", taught: "Taught by", checks: "Checks taken off", back: "Sent back", same: "Filed again as it was",
};
/** A value from the history, in words. */
export function partText(what: string, v: string | null): string {
  if (v === null || v === "") return "nothing";
  if (what === "happened" && isHappened(v)) return happenedTag(v);
  if (what === "feel" && isFeel(v)) return feelLabel(v);
  if (what === "way" && isWay(v)) return wayLabel(v);
  if (what === "start" || what === "end") return clockText(v) || v;
  if (what === "slides" || what === "handoff") return v === "true" ? "Yes" : "No";
  return v;
}

// ── rules both sides share ───────────────────────────────────────────────────

/** The first thing missing from the form, by the field it is about, or null. Salesforce checks the same. */
export function missing(r: RecordInput, plannedOn: string | null, today: string): { field: keyof RecordInput; text: string } | null {
  const no = (field: keyof RecordInput, text: string) => ({ field, text });
  if (r.happened !== "cancelled") {
    if (!r.heldOn) return no("heldOn", "Give the day the class was held.");
    if (r.heldOn > today) return no("heldOn", "The day it was held can't be in the future.");
    const long = clockMinutes(r.start, r.end);
    if (long === null) return no(isClock(r.start) ? "end" : "start", "Give the time it started and the time it ended.");
    if (long <= 0) return no("end", "The class has to end after it started.");
    if (!r.minutes || r.minutes < 1) return no("minutes", "Give the minutes of teaching.");
    if (r.minutes > REC_MAX.minutes) return no(long > REC_MAX.minutes ? "end" : "minutes", `The teaching can't be longer than ${REC_MAX.minutes / 60} hours. Check AM and PM on the start and the end.`);
    if (r.minutes > long) return no("minutes", `There were ${long} minutes between the start and the end, so the teaching can't be longer than that.`);
    if (!r.way) return no("way", "Say where the class was held.");
    if (r.expected === null) return no("expected", "Give how many people were expected.");
    if (r.present === null) return no("present", "Give how many people were there.");
    if (r.present > r.expected) return no("present", "More people were there than were expected. Check both numbers.");
    if (!r.covered) return no("covered", "Say what was covered.");
    if (!r.feel) return no("feel", "Say how the class went.");
    if (!r.went) return no("went", "Add a few words on how the class went.");
    if (!r.off && r.happened === "part") return no("off", "Say why the class was cut short.");
    if (!r.off && plannedOn && r.heldOn !== plannedOn) return no("off", "It was held on another day than planned. Say why.");
  } else if (!r.off) return no("off", "Say why the class was cancelled.");
  if (!/\p{L}.*\p{L}/u.test(r.taught)) return no("taught", "Type your own first and last name.");
  return null;
}
/** Everyone who came, for part of the class too: what "People there" means on a record. */
export const cameOf = (people: NonNullable<AppSays["people"]>): number => people.present + people.part;
/** Whether the numbers on the record are the app's own. False with nothing recorded: then someone counted by hand. */
export const sameCount = (r: Pick<RecordInput, "expected" | "present">, a: AppSays): boolean => a.people !== null && r.present === cameOf(a.people) && r.expected === a.expected;

/** When a record is due: the next weekday, so Friday, Saturday and Sunday nights are due on Monday. Salesforce works out the same (nextWeekday). */
export function nextWeekday(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** The weeks that have been taught in full, once each: the planned class, or the one held in its place. */
export const taughtWeeks = (nights: Pick<Night, "week" | "happened">[]): number => new Set(nights.filter((n) => n.happened === "held").map((n) => n.week)).size;
export const totalMinutes = (nights: Pick<Night, "minutes">[]): number => nights.reduce((n, x) => n + (x.minutes ?? 0), 0);
/** What whoever teaches has to do now. */
export const toFile = (nights: Night[]): Night[] => nights.filter((n) => n.stage === "due" || n.stage === "late" || n.stage === "back");
