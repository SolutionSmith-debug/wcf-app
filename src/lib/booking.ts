// Booking a time with WCF, and the Calendar page in the Team Room (Seth, Dec 31 2026: "Add scheduler function for users and Google
// calendar for back office"). A member asks with the parts of the week that suit them, and staff set the day and time (Seth, same day:
// "request a booking with general times that work best for them, and then back office personnel can select if/when they're going to
// meet"). Shared by the pages and the Worker (worker/member-booking.ts, bookings.ts, google-calendar.ts), so all use the same rules. The
// same limits are in the Apex class WCF_Bookings. Everyone's hours and staff meetings are in schedule.ts.

import { addDays } from "./format";

export const BOOKING_LENGTHS = [15, 20, 30, 45, 60] as const;
/** Whose bookings they are: one team or several (Seth, Dec 31 2026: "Should be a checkbox selection so you can select multiple"). That decides who in the Team Room sees them. */
export const BOOKING_TRACKS = ["resiliency", "k9", "community", "leadership"] as const;
export type BookingTrack = (typeof BOOKING_TRACKS)[number];
export const BOOKING_TRACK_LABEL: Record<BookingTrack, string> = { resiliency: "Resiliency", k9: "Service dog", community: "Community relations", leadership: "Leadership" };
/** Who can ask for it, one or several. supporters: whoever is in no program. */
export const BOOKING_WHO = ["everyone", "program", "handlers", "supporters"] as const;
export type BookingWho = (typeof BOOKING_WHO)[number];
export const BOOKING_WHO_LABEL: Record<BookingWho, string> = { everyone: "Everyone with an account", program: "People in a program", handlers: "Dog handlers", supporters: "Volunteers and donors" };
/** Who is part of a wider one that is picked too: everyone covers the rest, and a dog handler is someone in a program. */
export const whoCovered = (w: BookingWho, picked: readonly BookingWho[]): boolean => w !== "everyone" && (picked.includes("everyone") || (w === "handlers" && picked.includes("program")));
export type BookingHow = "phone" | "zoom";
export const BOOKING_HOW_LABEL: Record<BookingHow, string> = { phone: "Phone call", zoom: "Zoom" };
export const BOOKING_MAX = { note: 500, name: 60, about: 200, reason: 80, windows: 28, open: 3, title: 120, place: 200, details: 2000 } as const;

export const isTrack = (x: unknown): x is BookingTrack => BOOKING_TRACKS.some((t) => t === x);
/** What someone picked from a list: each once and in the list's order. null when nothing is picked, or something isn't on the list. */
const pickedOf = <T extends string>(all: readonly T[]) => (x: unknown): T[] | null =>
  Array.isArray(x) && x.length > 0 && new Set(x).size === x.length && x.every((t) => all.some((a) => a === t)) ? all.filter((a) => x.includes(a)) : null;
export const tracksIn = pickedOf(BOOKING_TRACKS);
const whoPicked = pickedOf(BOOKING_WHO);
/** The same for who can ask, without the ones a wider one covers. */
export const whoIn = (x: unknown): BookingWho[] | null => whoPicked(x)?.filter((w, _, all) => !whoCovered(w, all)) ?? null;
/** Salesforce keeps what was picked as one text, "resiliency;k9". */
export const keptAs = (x: readonly string[]): string => x.join(";");
export const fromKept = (x: unknown): string[] => (typeof x === "string" ? x.split(";") : []);
export const tracksText = (t: readonly BookingTrack[]): string => joined(t.map((x) => BOOKING_TRACK_LABEL[x]));
export const isHow = (x: unknown): x is BookingHow => x === "phone" || x === "zoom";
/** A moment as both sides send it: to the minute, in UTC. */
export const isMoment = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/.test(x) && !Number.isNaN(Date.parse(x));

// ── the parts of a week ──────────────────────────────────────────────────────

export const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
/** Each part of a day someone can say suits them: its hours, Eastern, in minutes after midnight. */
export const PARTS = [{ key: "AM", label: "Morning", hours: "8 AM to noon", from: 480, to: 720 }, { key: "PM", label: "Afternoon", hours: "Noon to 5 PM", from: 720, to: 1020 }, { key: "Eve", label: "Evening", hours: "5 PM to 9 PM", from: 1020, to: 1260 }] as const;
/** "Tue AM": one part of one day of the week, as Salesforce keeps it. In the week's order. */
export const GOOD_TIMES: readonly string[] = WEEK.flatMap((d) => PARTS.map((p) => `${d.slice(0, 3)} ${p.key}`));
/** weekday: 1 is Monday. */
export const goodTime = (weekday: number, part: (typeof PARTS)[number]["key"]): string => `${WEEK[weekday - 1].slice(0, 3)} ${part}`;
/** Which part of a week a moment falls in, or null when it is in none (very early or late). */
export function partOf(iso: string): string | null {
  const day = dayOfMoment(iso), at = minutesOfMoment(iso), p = PARTS.find((x) => at >= x.from && at < x.to);
  return p ? goodTime(weekdayOf(day), p.key) : null;
}
/** What someone picked: each once, in order, and nothing else. null when something in it isn't a part of the week, or nothing is. */
export function goodIn(x: unknown): string[] | null {
  if (!Array.isArray(x) || x.length === 0 || new Set(x).size !== x.length || !x.every((t) => GOOD_TIMES.includes(t as string))) return null;
  return GOOD_TIMES.filter((t) => x.includes(t));
}
export const joined = (w: string[]): string => (w.length < 3 ? w.join(" and ") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);
/** In the order of the week. */
export const inWeek = (h: Hours[]): Hours[] => [...h].sort((a, b) => a.day - b.day || a.from.localeCompare(b.from));
/** "Monday and Wednesday: morning. Friday: any time." for the parts someone picked. */
export function goodText(good: readonly string[]): string {
  if (good.length === GOOD_TIMES.length) return "Any time.";
  const by = new Map<string, string[]>();
  for (const [i, d] of WEEK.entries()) {
    const parts = PARTS.filter((p) => good.includes(goodTime(i + 1, p.key))).map((p) => p.label.toLowerCase());
    if (parts.length) { const k = parts.length === PARTS.length ? "any time" : joined(parts); by.set(k, [...(by.get(k) ?? []), d]); }
  }
  return [...by].map(([parts, days]) => `${joined(days)}: ${parts}.`).join(" ");
}

// ── the member's side ────────────────────────────────────────────────────────

/** asked: they have one of these open already, asked for or set. usual: the parts of the week when WCF usually has someone, never who. */
export interface MemberKind { ref: string; name: string; about: string | null; how: BookingHow; minutes: number; asked: boolean; usual: string[] }
/** asked: it waits for WCF. set: it has a day and time. off: WCF called it off, or had no time that works. */
export type MemberBookingState = "asked" | "set" | "off";
export interface MemberBooking {
  ref: string;
  name: string;
  how: BookingHow;
  state: MemberBookingState;
  /** null until WCF sets it, and when WCF had no time that works. */
  startsAt: string | null;
  minutes: number;
  /** The parts of the week they said suit them. */
  good: string[];
  /** Once it is set, the first name of whoever they talk with (Seth, Dec 31 2026). null when the app doesn't know it. */
  who: string | null;
  joinUrl: string | null;
  note: string | null;
}
export interface MemberBookings { kinds: MemberKind[]; bookings: MemberBooking[] }
/** After a save. support: show the writer the crisis lines. */
export interface MemberBookingSaved extends MemberBookings { support: boolean }
export interface BookingWant { kind: string; good: string[]; note: string }
/** Other times for one they have. was: the time their page showed. */
export interface BookingAgain { was: string | null; good: string[]; note: string }

const ET = "America/New_York";
/** The day a moment falls on in Eastern time, as 2027-01-05. */
export const dayOfMoment = (iso: string): string => new Date(iso).toLocaleDateString("en-CA", { timeZone: ET });
/** Minutes after midnight, Eastern. */
export const minutesOfMoment = (iso: string): number => { const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { timeZone: ET, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":").map(Number); return h * 60 + m; };
/** "2:30 PM", Eastern. */
export const timeOfMoment = (iso: string): string => new Date(iso).toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
/** "Tuesday, January 5 at 2:30 PM Eastern time". */
export const momentText = (iso: string): string =>
  `${new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "long", month: "long", day: "numeric" })} at ${timeOfMoment(iso)} Eastern time`;
export const momentOver = (b: { startsAt: string; minutes: number }, at = Date.now()): boolean => Date.parse(b.startsAt) + b.minutes * 60_000 <= at;

/** A member's own that still says something: asked for, set and not over, or called off. */
export const bookingStands = (b: Pick<MemberBooking, "startsAt" | "minutes">, at = Date.now()): boolean => !b.startsAt || !momentOver({ startsAt: b.startsAt, minutes: b.minutes }, at);
/** The ones with a time first, soonest first, then the ones that wait, then what WCF called off. */
export const inTurn = (a: MemberBooking, b: MemberBooking): number => { const n = { set: 0, asked: 1, off: 2 }; return n[a.state] - n[b.state] || (a.startsAt ?? "").localeCompare(b.startsAt ?? ""); };

// ── the Team Room's side ─────────────────────────────────────────────────────

/** Asked: nobody has set a day and time yet. */
export type BookingStatus = "Asked" | "Booked" | "Done" | "Missed" | "Cancelled";
export const BOOKING_STATUSES: readonly BookingStatus[] = ["Asked", "Booked", "Done", "Missed", "Cancelled"];
export interface StaffBooking {
  id: string;
  /** null: the person's record is gone. */
  personId: string | null;
  person: string | null;
  phone: string | null;
  kind: string;
  /** The teams it is for. */
  tracks: BookingTrack[];
  how: BookingHow;
  link: string | null;
  /** null until someone sets it. */
  startsAt: string | null;
  minutes: number;
  note: string | null;
  /** The parts of the week they said suit them. */
  good: string[];
  status: BookingStatus;
  cancelledBy: "Member" | "WCF" | null;
  askedOn: string | null;
  /** What this page last saw, so nobody sets a time over what the person changed since. */
  rev: string;
  /** Whoever takes it, as the staff lists name them (schedule.ts). */
  host: string | null;
  hostName: string | null;
  /** The person looking takes it. */
  mine: boolean;
}
export interface StaffBookings { bookings: StaffBooking[] }
/** What became of the email that tells the person. null: none was due. "off": the app's booking emails are off. "none": WCF has no address it may write to. */
export type BookingTold = "sent" | "held" | "failed" | "none" | "off" | null;
export interface StaffBookingSaved { booking: StaffBooking; told: BookingTold }
/** The day and time, who takes it, and on Zoom the link they join with. */
export interface BookingSet { rev: string; startsAt: string; host: string; link: string }

/** Day 1 is Monday. Times are Eastern, "09:00". */
export interface Hours { day: number; from: string; to: string }
export interface KindForm { name: string; about: string; tracks: BookingTrack[]; who: BookingWho[]; how: BookingHow; minutes: number; on: boolean }
export interface StaffKind extends KindForm { id: string; /** What this page last saw, so nobody writes over someone else's change. */ rev: string }
export interface ClosedTime { id: string; startsAt: string; endsAt: string; /** null: nobody can be booked. */ track: BookingTrack | null; reason: string | null }
export interface BookingSetup { admin: boolean; tracks: BookingTrack[]; kinds: StaffKind[]; closed: ClosedTime[] }
/** booked: how many bookings are still standing inside it. */
export interface ClosedSaved extends BookingSetup { booked: number }

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
export const minutesOfClock = (hm: string): number => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
/** "9:30 AM" for "09:30". */
export const clockText = (hm: string): string => { const m = minutesOfClock(hm), h = Math.floor(m / 60); return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };
/** What is wrong with a week's hours, or null. Two on one day may touch and never cross, and each is that many minutes or more. */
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

export const CALENDAR_TABS = ["calendar", "bookings", "meetings", "hours", "team", "setup", "google"] as const;
export type CalendarTab = (typeof CALENDAR_TABS)[number];
/** The ones about staff alone: also for the class facilitator track, who has no bookings. */
export const STAFF_TABS: readonly CalendarTab[] = ["meetings", "hours", "team"];
export type CalendarView = "week" | "month";
/** Where a line on the calendar comes from. "meeting" and "away": staff's own (schedule.ts). "google": someone added it to WCF's Google calendar. */
export const CALENDAR_SOURCES = ["booking", "meeting", "class", "event", "session", "away", "closed", "google"] as const;
export type CalendarSource = (typeof CALENDAR_SOURCES)[number];
export const SOURCE_LABEL: Record<CalendarSource, string> = { booking: "Bookings", meeting: "Meetings", class: "Classes", event: "WCF events", session: "Training sessions", away: "Away", closed: "No bookings", google: "Google Calendar" };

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
  /** Who at WCF takes a booking. */
  hostName: string | null;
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
  personId: null, person: null, how: null, status: null, track: null, reason: null, hostName: null,
});
/** All-day things first, then by time, then by name. */
export const inOrder = (a: CalendarItem, b: CalendarItem): number =>
  Number(a.startsAt !== null) - Number(b.startsAt !== null) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.title.localeCompare(b.title);
