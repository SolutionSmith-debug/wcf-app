// Setting up a Resiliency class, staff side (Seth, Dec 31 2026: "Full cohort set up in app"): its name, seven dates, time,
// teacher and seats, when it offers seats and when its emails go out. Shared by the Worker (worker/class-setup.ts) and the
// page. WCF_AppClassSetup in Salesforce makes the same checks and has the last word.
import { addDays } from "./format";

export const NIGHTS = 7, SETUP_NAME_MAX = 60, SEATS_MAX = 60, SPAN_DAYS = 183, MIN_MINUTES = 30, MAX_MINUTES = 480;
/** What a new class starts out with, whatever the last one was (Seth, Jan 1 2027: 1 hour a class, not 90 minutes). Staff can pick another length. */
export const CLASS_MINUTES = 60;
export const CLASS_TYPES = ["Veteran", "Mixed", "Corporate"] as const;
export type ClassType = (typeof CLASS_TYPES)[number];
export const TYPE_LABEL: Record<ClassType, string> = { Veteran: "Veterans", Mixed: "Veterans and others together", Corporate: "A company’s own group" };

export interface Teacher { id: string; name: string }
/** offer: open seats go to whoever has waited longest. auto: the old way, which enrolls people without asking them first. */
export type SeatMode = "offer" | "closed" | "auto";
export interface SetupRow {
  id: string; name: string; status: string; type: ClassType | null; capacity: number;
  /** Seven, null where a week has no date. time: "19:00", Eastern. */
  dates: (string | null)[]; time: string | null; minutes: number | null; dayTime: string | null;
  teacher: Teacher | null; seats: SeatMode; emails: boolean; zoom: boolean;
  /** people: in the class. held: those and everyone offered a place who hasn't answered. */
  people: number; held: number;
}
export interface SetupClass extends SetupRow {
  /** The class as this page shows it. A change says it, so nobody saves over someone else's. */
  stamp: string;
  /** People with their own Zoom link. */
  linked: number;
  /** Mailchimp has a list for it. */
  list: boolean;
  /** When the email about a new schedule goes out. */
  notice: string | null;
  /** People waiting whose dates fit, who would be offered a seat. */
  waiting: number;
  canRemove: boolean;
}
export interface ClassSetup {
  asOf: string; today: string; classes: SetupRow[]; teachers: Teacher[]; cohort: SetupClass | null;
  /** What the last class used. Not its length: CLASS_MINUTES. */
  usual: { time: string | null; capacity: number | null; teacher: string | null };
  /** The notices before a first class (7 days before and that morning) really go out: Salesforce's daily job for them is running. */
  firstNotices: boolean;
}

/** Nobody hears about a class earlier than this many days before it (Seth, Dec 31 2026). WCF_CohortStartNotices.FIRST_WORD_DAYS is the same. */
export const FIRST_WORD_DAYS = 7;
/** The first day people can be put in it, or offered a seat. */
export const inviteDay = (c: SetupRow): string | null => c.dates[0] && addDays(c.dates[0], -FIRST_WORD_DAYS);
/** Who "Put everyone in the class" would put in, longest wait first, and how many more are waiting. */
/** others: waiting, but the seats run out or their dates don’t fit. noEmail: waiting with no email address on their record, so nobody can put them in a class yet. */
export interface ClassWaiting { people: { id: string; name: string; since: string | null }[]; others: number; noEmail: number }
/** What Salesforce says about one person only. After anything else the rest wouldn't fit either, so the page stops there. */
export const ONE_PERSON = ["not_waiting", "own_record", "not_found"];

export interface ClassAbout { name: string; type: ClassType; capacity: number; teacher: string | null }
export interface ClassTimes { dates: string[]; time: string; minutes: number }

/** Why a class can't be saved like this, by the box it belongs to. */
export type SetupProblem = "bad_name" | "bad_seats" | "bad_time" | "bad_length" | "bad_dates" | "past_date" | "date_order" | "weekday" | "too_long";
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,&'()/-]*$/u, TIME = /^(0[6-9]|1\d|2[0-2]):[0-5][05]$/;
/** A real calendar day, as YYYY-MM-DD. */
export const isDay = (x: unknown): x is string => typeof x === "string" && /^20\d\d-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`)) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;

export const tidyName = (s: string): string => s.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
export const nameOk = (s: string): boolean => s.length >= 3 && s.length <= SETUP_NAME_MAX && NAME.test(s);
export const seatsOk = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= SEATS_MAX;

export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * was: the dates it has now, so a night that is over isn't called a mistake. anyDay: Zoom already has the series, so one
 * night can move to another weekday. (Zoom makes a series on one weekday only.)
 */
export function timesProblem(t: ClassTimes, today: string, was: (string | null)[] = [], anyDay = false): SetupProblem | null {
  if (!TIME.test(t.time)) return "bad_time";
  const [h, m] = t.time.split(":").map(Number);
  if (!Number.isInteger(t.minutes) || t.minutes < MIN_MINUTES || t.minutes > MAX_MINUTES || h * 60 + m + t.minutes > 1440) return "bad_length";
  if (t.dates.length !== NIGHTS || !t.dates.every(isDay)) return "bad_dates";
  if (t.dates.some((d, i) => d < today && d !== was[i])) return "past_date";
  if (t.dates.some((d, i) => i > 0 && d <= t.dates[i - 1])) return "date_order";
  if (!anyDay && t.dates.some((d) => daysBetween(t.dates[0], d) % 7 !== 0)) return "weekday";
  return daysBetween(t.dates[0], t.dates[NIGHTS - 1]) > SPAN_DAYS ? "too_long" : null;
}

// ── the seven dates ──────────────────────────────────────────────────────────

/** Seven nights a week apart. */
export const weeklyFrom = (first: string): string[] => Array.from({ length: NIGHTS }, (_, i) => addDays(first, 7 * i));
/** No class in this week: it and every later one move a week on. */
export const skipWeek = (dates: string[], at: number): string[] => dates.map((d, i) => (i >= at && isDay(d) ? addDays(d, 7) : d));

const nth = (y: number, m: number, weekday: number, n: number): string => {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return new Date(Date.UTC(y, m - 1, 1 + ((weekday - first + 7) % 7) + 7 * (n - 1))).toISOString().slice(0, 10);
};
const last = (y: number, m: number, weekday: number): string => { const d = nth(y, m, weekday, 5); return d.slice(5, 7) === String(m).padStart(2, "0") ? d : nth(y, m, weekday, 4); };
/** The federal holiday on a day, so staff can choose. WCF often meets on them all the same (A.J., Dec 29 2026), so nothing moves by itself. */
export function holiday(ymd: string): string | null {
  const y = Number(ymd.slice(0, 4)), md = ymd.slice(5);
  const fixed: Record<string, string> = { "01-01": "New Year’s Day", "06-19": "Juneteenth", "07-04": "Independence Day", "11-11": "Veterans Day", "12-24": "Christmas Eve", "12-25": "Christmas Day", "12-31": "New Year’s Eve" };
  if (fixed[md]) return fixed[md];
  const moving: [string, string][] = [
    [nth(y, 1, 1, 3), "Martin Luther King Jr. Day"], [nth(y, 2, 1, 3), "Presidents’ Day"], [last(y, 5, 1), "Memorial Day"], [nth(y, 9, 1, 1), "Labor Day"], [nth(y, 10, 1, 2), "Columbus Day"], [nth(y, 11, 4, 4), "Thanksgiving"],
  ];
  return moving.find(([d]) => d === ymd)?.[1] ?? null;
}

/** "19:00" as "7:00 PM". */
export function clockWords(time: string | null): string {
  if (!time || !/^\d\d:\d\d$/.test(time)) return "";
  const h = Number(time.slice(0, 2));
  return `${h % 12 || 12}:${time.slice(3)} ${h < 12 ? "AM" : "PM"}`;
}
const at = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Another class on at the same time on one of these nights. All classes use the one Zoom host. */
export function clash(t: ClassTimes, others: SetupRow[], me: string | null): { name: string; date: string } | null {
  if (!TIME.test(t.time)) return null;
  const from = at(t.time), to = from + t.minutes;
  for (const o of others) {
    if (o.id === me || !o.time || !o.minutes) continue;
    const a = at(o.time), b = a + o.minutes, date = t.dates.find((d) => o.dates.includes(d));
    if (date && from < b && a < to) return { name: o.name, date };
  }
  return null;
}

/** "Cohort 2027-01", the way WCF names them, with a letter when a class already has that name. */
export function nameFor(first: string, taken: string[]): string {
  const base = `Cohort ${first.slice(0, 7)}`, has = (n: string) => taken.some((t) => t.toLowerCase() === n.toLowerCase());
  return ["", "b", "c", "d", "e"].map((x) => base + x).find((n) => !has(n)) ?? base;
}

// ── where a class stands ─────────────────────────────────────────────────────

export const datesSet = (c: SetupRow): boolean => c.dates.every((d) => d !== null) && !!c.time && !!c.minutes;
export const classOver = (c: SetupRow, today: string): boolean => c.status !== "Planned" && c.status !== "Active" || (c.dates[6] !== null && c.dates[6] < today);
/** When the reminder for a class day goes out, and a class starts by itself: one flow in Salesforce (WCF_Session_Reminder), at this time for every class. My class says the hour in words too (ClassPage.tsx). */
export const REMINDER_AT = "17:00";
/** A class at 5 PM or earlier has begun by the time its reminder goes out. */
export const reminderLate = (c: SetupRow): boolean => c.time !== null && c.time <= REMINDER_AT;
export const openSeats = (c: SetupRow): number => Math.max(0, c.capacity - c.held);

export interface SetupStep { key: "dates" | "teacher" | "seats" | "zoom" | "slides" | "emails"; label: string; done: boolean; says: string }
/** weeks: how many of the seven weeks have slides. Null while that isn't known. */
export function setupSteps(c: SetupClass, weeks: number | null): SetupStep[] {
  const gone = c.status !== "Planned", full = openSeats(c) === 0;
  return [
    { key: "dates", label: "Dates and time", done: datesSet(c), says: datesSet(c) ? c.dayTime ?? "All seven are set" : "Not all set yet" },
    { key: "teacher", label: "Teacher", done: !!c.teacher, says: c.teacher?.name ?? "Nobody named yet" },
    { key: "zoom", label: "Zoom", done: c.zoom && c.linked >= c.people, says: !c.zoom ? "Not set up yet" : c.linked >= c.people ? "Ready" : `${c.people - c.linked} without a link` },
    { key: "seats", label: "People", done: gone || full || c.seats !== "closed" || (c.people > 0 && c.waiting === 0), says: `${c.people} in the class${c.held > c.people ? `, ${c.held - c.people} held a place` : ""}, ${openSeats(c)} of ${c.capacity} open` },
    ...(weeks === null ? [] : [{ key: "slides" as const, label: "Slides", done: weeks >= NIGHTS, says: `${weeks} of ${NIGHTS} weeks have slides` }]),
    { key: "emails", label: "Class emails", done: c.emails, says: c.emails ? "On" : "Off" },
  ];
}

// ── what to say ──────────────────────────────────────────────────────────────

export const SETUP_PROBLEM: Record<SetupProblem, string> = {
  bad_name: "Give the class a name of 3 to 60 letters and numbers. Spaces, commas, dashes and brackets are fine too.",
  bad_seats: "Type how many seats the class has, from 1 to 60.",
  bad_time: "Pick a start time between 6:00 AM and 10:55 PM, on a five-minute mark.",
  bad_length: "Pick a length between 30 minutes and 8 hours that ends by midnight.",
  bad_dates: "Pick a date for each of the seven classes.",
  past_date: "One of the dates has already gone by. Pick a later one.",
  date_order: "Each class has to be on a later date than the one before it.",
  weekday: "All seven classes have to be on the same day of the week, because Zoom sets them up as one weekly meeting. Once Zoom is set up, a single class can move to another day.",
  too_long: "The seven classes have to fit inside six months.",
};

/** What to say when Salesforce turns a step down. */
const REFUSED_WORDS: Record<string, string> = {
  changed: "Someone changed this class since you opened it, so nothing was saved. Refresh the page and try again.",
  name_taken: "Another class already has that name. Zoom finds a class by its name, so give this one its own.",
  seats_taken: "More people than that already have a place. Take someone out on Next class first, or pick a higher number.",
  needs_teacher: "Name a teacher first. Class emails can’t be on without one.",
  tell_people: "People joined this class since you opened the page. Refresh it, so you can see who gets the new schedule.",
  no_notice: "That email has already gone out, or it was already stopped.",
  started: "This class has already started, so that can’t change now.",
  not_ready: "The class needs all seven dates, a start time and a length first, and its dates can’t have gone by.",
  too_early: "Nobody hears about a class earlier than 7 days before it, so this can be done from that day on.",
  not_waiting: "They aren’t waiting for this class any more, or its seats are full.",
  own_record: "This is your own record. A colleague has to do this.",
  not_yet: "The class can be started from its first class day.",
  in_use: "This class can’t be taken away: someone has had a place in it, it has Zoom or emails on, or a colleague made it.",
  class_over: "This class is finished, so it can’t be changed here.",
  begun: "Classes that already took place keep their dates, and the time and length stay as they are once the class has begun.",
  forbidden: "This page is for staff who plan classes (the \"Class planning\" role). A super admin can give it to you on Staff access.",
  not_found: "That isn’t there any more, or you don’t have access to it in Salesforce.",
};
/** The words for a code, or null for one that is no part of setting up a class. */
export const setupWords = (code: string): string | null => { const all: Record<string, string> = { ...REFUSED_WORDS, ...SETUP_PROBLEM }; return Object.hasOwn(all, code) ? all[code] : null; };
