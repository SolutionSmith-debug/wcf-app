// Booking a time with WCF, and the Calendar page in the Team Room (Seth, Dec 31 2026: "Add scheduler function for users and Google
// calendar for back office"). Shared by the pages and the Worker (worker/member-booking.ts, bookings.ts, google-calendar.ts), so all use
// the same rules. The same limits are in the Apex class WCF_Bookings, which alone says which times are open.

import { addDays } from "./format";

export const BOOKING_LENGTHS = [15, 20, 30, 45, 60] as const;
/** Whose bookings they are. That decides who in the Team Room sees them, and which bookings can't be at the same time. */
export const BOOKING_TRACKS = ["resiliency", "k9", "community", "leadership"] as const;
export type BookingTrack = (typeof BOOKING_TRACKS)[number];
export const BOOKING_TRACK_LABEL: Record<BookingTrack, string> = { resiliency: "Resiliency", k9: "Service dog", community: "Community relations", leadership: "Leadership" };
export const BOOKING_WHO = ["everyone", "program", "handlers"] as const;
export type BookingWho = (typeof BOOKING_WHO)[number];
export const BOOKING_WHO_LABEL: Record<BookingWho, string> = { everyone: "Everyone with an account", program: "People in a program", handlers: "Dog handlers" };
export type BookingHow = "phone" | "zoom";
export const BOOKING_HOW_LABEL: Record<BookingHow, string> = { phone: "Phone call", zoom: "Zoom" };
export const BOOKING_MAX = { note: 500, name: 60, about: 200, reason: 80, windows: 28, ahead: 60, notice: 336, title: 120, place: 200, details: 2000 } as const;

export const isTrack = (x: unknown): x is BookingTrack => BOOKING_TRACKS.some((t) => t === x);
export const isWho = (x: unknown): x is BookingWho => BOOKING_WHO.some((t) => t === x);
export const isHow = (x: unknown): x is BookingHow => x === "phone" || x === "zoom";
/** A moment as both sides send it: to the minute, in UTC. */
export const isMoment = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/.test(x) && !Number.isNaN(Date.parse(x));

// ── the member's side ────────────────────────────────────────────────────────

export interface MemberKind { ref: string; name: string; about: string | null; how: BookingHow; minutes: number; /** They hold one of these already. */ booked: boolean }
export interface MemberBooking {
  ref: string;
  name: string;
  how: BookingHow;
  startsAt: string;
  minutes: number;
  /** WCF called it off. */
  off: boolean;
  joinUrl: string | null;
  note: string | null;
}
export interface MemberBookings { kinds: MemberKind[]; bookings: MemberBooking[] }
/** After a save. support: show the writer the crisis lines. mailed: an email with the day and time went to them. */
export interface MemberBookingSaved extends MemberBookings { support: boolean; mailed: boolean }
export interface BookingWant { kind: string; startsAt: string; note: string }

const ET = "America/New_York";
/** The day a moment falls on in Eastern time, as 2027-01-05. */
export const dayOfMoment = (iso: string): string => new Date(iso).toLocaleDateString("en-CA", { timeZone: ET });
/** "2:30 PM", Eastern. */
export const timeOfMoment = (iso: string): string => new Date(iso).toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
/** "Tuesday, January 5 at 2:30 PM Eastern time". */
export const momentText = (iso: string): string =>
  `${new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "long", month: "long", day: "numeric" })} at ${timeOfMoment(iso)} Eastern time`;
export const momentOver = (b: { startsAt: string; minutes: number }, at = Date.now()): boolean => Date.parse(b.startsAt) + b.minutes * 60_000 <= at;

/** The open times, each day's together, in order. */
export function byDay(times: string[]): { day: string; times: string[] }[] {
  const days = new Map<string, string[]>();
  for (const t of [...times].sort()) {
    const d = dayOfMoment(t);
    days.set(d, [...(days.get(d) ?? []), t]);
  }
  return [...days].map(([day, list]) => ({ day, times: list }));
}
/** The next one that stands and isn't over. */
export const nextBooking = <T extends { startsAt: string; minutes: number; off: boolean }>(list: T[], at = Date.now()): T | null =>
  list.filter((b) => !b.off && !momentOver(b, at)).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;

// ── the Team Room's side ─────────────────────────────────────────────────────

export type BookingStatus = "Booked" | "Done" | "Missed" | "Cancelled";
export const BOOKING_STATUSES: readonly BookingStatus[] = ["Booked", "Done", "Missed", "Cancelled"];
export interface StaffBooking {
  id: string;
  /** null: the person's record is gone. */
  personId: string | null;
  person: string | null;
  phone: string | null;
  kind: string;
  track: BookingTrack;
  how: BookingHow;
  link: string | null;
  startsAt: string;
  minutes: number;
  note: string | null;
  status: BookingStatus;
  cancelledBy: "Member" | "WCF" | null;
  bookedOn: string | null;
}
export interface StaffBookings { bookings: StaffBooking[] }
/** What became of the email that tells the person. null: none was due. "off": the app's booking emails are off. "none": WCF has no address it may write to. */
export type BookingTold = "sent" | "held" | "failed" | "none" | "off" | null;
export interface StaffBookingSaved { booking: StaffBooking; told: BookingTold }

/** Day 1 is Monday. Times are Eastern, "09:00". */
export interface Hours { day: number; from: string; to: string }
export const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export interface KindForm { name: string; about: string; track: BookingTrack; who: BookingWho; how: BookingHow; link: string; minutes: number; hours: Hours[]; notice: number; ahead: number; on: boolean }
export interface StaffKind extends KindForm { id: string; /** What this page last saw, so nobody writes over someone else's change. */ rev: string }
export interface ClosedTime { id: string; startsAt: string; endsAt: string; /** null: nobody can be booked. */ track: BookingTrack | null; reason: string | null }
export interface BookingSetup { admin: boolean; tracks: BookingTrack[]; kinds: StaffKind[]; closed: ClosedTime[] }
/** booked: how many bookings are still standing inside it. */
export interface ClosedSaved extends BookingSetup { booked: number }

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
export const minutesOfClock = (hm: string): number => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
/** "9:30 AM" for "09:30". */
export const clockText = (hm: string): string => { const m = minutesOfClock(hm), h = Math.floor(m / 60); return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };
/** What is wrong with the week's open hours, or null. Two on one day may touch and never cross, and each has room for one booking. */
export function hoursProblem(hours: Hours[], minutes: number): string | null {
  if (hours.length > BOOKING_MAX.windows) return `Use ${BOOKING_MAX.windows} rows or fewer.`;
  for (const h of hours) {
    if (!Number.isInteger(h.day) || h.day < 1 || h.day > 7 || !CLOCK.test(h.from) || !CLOCK.test(h.to)) return "Fill in the day, the start and the end on every row.";
    if (minutesOfClock(h.to) - minutesOfClock(h.from) < minutes) return `${WEEK[h.day - 1]}, ${clockText(h.from)} to ${clockText(h.to)}, has no room for ${minutes} minutes.`;
  }
  const sorted = [...hours].sort((a, b) => a.day - b.day || a.from.localeCompare(b.from));
  for (let i = 1; i < sorted.length; i++) if (sorted[i].day === sorted[i - 1].day && sorted[i].from < sorted[i - 1].to) return `Two rows on ${WEEK[sorted[i].day - 1]} cross each other.`;
  return null;
}
/** "Monday 9 AM to 12 PM and 1 PM to 4 PM. Wednesday 9 AM to 10 AM." */
export function hoursText(hours: Hours[]): string {
  const by = new Map<number, string[]>();
  for (const h of [...hours].sort((a, b) => a.day - b.day || a.from.localeCompare(b.from))) by.set(h.day, [...(by.get(h.day) ?? []), `${clockText(h.from)} to ${clockText(h.to)}`]);
  return [...by].map(([d, list]) => `${WEEK[d - 1]} ${list.join(" and ")}.`).join(" ");
}

// ── the calendar ─────────────────────────────────────────────────────────────

export const CALENDAR_TABS = ["calendar", "bookings", "setup", "google"] as const;
export type CalendarTab = (typeof CALENDAR_TABS)[number];
export type CalendarView = "week" | "month";
/** Where a line on the calendar comes from. "google": someone added it to WCF's Google calendar. */
export const CALENDAR_SOURCES = ["booking", "class", "event", "session", "closed", "google"] as const;
export type CalendarSource = (typeof CALENDAR_SOURCES)[number];
export const SOURCE_LABEL: Record<CalendarSource, string> = { booking: "Bookings", class: "Classes", event: "WCF events", session: "Training sessions", closed: "No bookings", google: "Google Calendar" };

export interface CalendarItem {
  key: string;
  source: CalendarSource;
  id: string;
  title: string;
  /** null: all day, or no time is known. */
  startsAt: string | null;
  endsAt: string | null;
  /** The first day, Eastern, and the last one when it runs over several. */
  day: string;
  lastDay: string | null;
  /** The time as staff typed it, on a WCF event. */
  time: string | null;
  place: string | null;
  personId: string | null;
  person: string | null;
  how: BookingHow | null;
  status: BookingStatus | null;
  track: BookingTrack | null;
  reason: string | null;
}
export interface CalendarData { today: string; from: string; to: string; admin: boolean; items: CalendarItem[] }

/** off: the Google keys aren't in. ready: nobody has connected it. lapsed: the connection ended. down: Google didn't answer. */
export type GoogleState = "off" | "ready" | "ok" | "lapsed" | "down";
export interface GoogleEvent {
  id: string;
  /** Google's mark of this version, sent back with a change so nobody writes over someone else's. */
  etag: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  day: string;
  lastDay: string | null;
  place: string | null;
  notes: string | null;
  /** One day of something that repeats: changed in Google Calendar. */
  repeats: boolean;
  /** Google's own page for it. */
  url: string | null;
}
export interface GoogleEvents { state: GoogleState; events: GoogleEvent[] }
/** All day: day and lastDay. Otherwise startsAt and endsAt. */
export interface GoogleEventForm { title: string; allDay: boolean; day: string; lastDay: string; startsAt: string; endsAt: string; place: string; notes: string }
export interface GoogleSetup { state: Exclude<GoogleState, "down">; /** The WCF account that connected it. */ account: string | null; /** When the calendar was last brought in step. */ syncedAt: string | null; url: string | null }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDayText = (x: unknown): x is string => {
  if (typeof x !== "string" || !DAY.test(x)) return false;
  const t = Date.parse(`${x}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === x;
};
/** What is wrong with an event someone is adding, or null. */
export function eventProblem(e: GoogleEventForm): string | null {
  if (!e.title.trim()) return "Give it a name.";
  if (e.allDay) return !isDayText(e.day) || !isDayText(e.lastDay) ? "Pick the day." : e.lastDay < e.day ? "The last day is before the first." : daysBetween(e.day, e.lastDay) > 60 ? "Use 60 days or fewer." : null;
  if (!isMoment(e.startsAt) || !isMoment(e.endsAt)) return "Fill in when it starts and ends.";
  const long = Date.parse(e.endsAt) - Date.parse(e.startsAt);
  return long <= 0 ? "It ends before it starts." : long > 14 * 86_400_000 ? "Use 14 days or fewer, or make it all day." : null;
}
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** 1 is Monday. */
export const weekdayOf = (day: string): number => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** The days a week or a month shows: whole weeks from Sunday, as WCF's printed calendars run. */
export function daysShown(view: CalendarView, day: string): string[] {
  const sunday = (d: string) => addDays(d, -(weekdayOf(d) % 7));
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(sunday(day), i));
  const first = `${day.slice(0, 7)}-01`, start = sunday(first), next = addDays(first, 32).slice(0, 7), out: string[] = [];
  for (let d = start; d.slice(0, 7) < next; d = addDays(d, 1)) out.push(d);
  while (out.length % 7) out.push(addDays(out[out.length - 1], 1));
  return out;
}
/** The same day a week or a month on or back. The 31st becomes the last day of a shorter month. */
export function shiftDay(view: CalendarView, day: string, by: number): string {
  if (view === "week") return addDays(day, 7 * by);
  const [y, m, d] = day.split("-").map(Number), at = new Date(Date.UTC(y, m - 1 + by, 1)), last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  return `${at.toISOString().slice(0, 8)}${String(Math.min(d, last)).padStart(2, "0")}`;
}
/** Which of these days something is on. Something that ends at midnight isn't on the next day. */
export function onDays(i: { day: string; lastDay: string | null; startsAt: string | null; endsAt: string | null }, days: string[]): string[] {
  const last = i.lastDay ?? (i.startsAt && i.endsAt && i.endsAt > i.startsAt ? dayOfMoment(new Date(Date.parse(i.endsAt) - 1).toISOString()) : i.day);
  return days.filter((d) => d >= i.day && d <= last);
}
/** Google's events as lines on the same calendar. */
export const googleItem = (e: GoogleEvent): CalendarItem => ({
  key: `google.${e.id}`, source: "google", id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, day: e.day, lastDay: e.lastDay, time: null, place: e.place,
  personId: null, person: null, how: null, status: null, track: null, reason: null,
});
/** All-day things first, then by time, then by name. */
export const inOrder = (a: CalendarItem, b: CalendarItem): number =>
  Number(a.startsAt !== null) - Number(b.startsAt !== null) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.title.localeCompare(b.title);
