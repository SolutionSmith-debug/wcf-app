// When each person in the Team Room works, is away, takes calls with members and meets with other staff (Seth, Dec 31 2026: "the ability
// for team room individuals to set their availability for front-end users And also set their work availability only visible to other
// backend users, and set their time for meetings, and set recurring meetings"). Shared by the Calendar page and the Worker
// (worker/schedules.ts). Salesforce keeps them (WCF_Schedules); every sum about days and free times is here.
//
// Everything is Eastern. A repeating meeting is kept as its first day and how it repeats: datesOf works out the days it falls on.

import { PARTS, WEEK, dayOfMoment, goodTime, minutesOfClock, timeOfMoment, weekdayOf, type BookingTrack, type CalendarItem, type Hours } from "./booking";
import { addDays, fromEtInput, longDay } from "./format";
import type { TrackKey } from "./tracks";

export const REPEATS = ["none", "week", "two_weeks", "month"] as const;
export type Repeats = (typeof REPEATS)[number];
export const SCHEDULE_MAX = { title: 100, place: 120, notes: 2000, away: 80, link: 255, minutes: 480, people: 80, ahead: 730 } as const;
export const MEETING_LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240] as const;

export interface StaffPerson {
  id: string;
  name: string;
  track: TrackKey | null;
  /** The working week. Empty: not filled in. */
  work: Hours[];
  /** When they take calls with members, and whose. */
  book: Hours[];
  takes: BookingTrack[];
  /** Their own link that joins a Zoom call. */
  link: string | null;
}
export interface Away { id: string; who: string; name: string; startsAt: string; endsAt: string; note: string | null; mine: boolean }
/** That someone can't then, for whoever looks for a time: never what it is. */
export interface Busy { who: string; startsAt: string; endsAt: string }
export type Says = "yes" | "no" | "-";
export interface Meeting {
  id: string;
  /** What this page last saw. */
  rev: string;
  title: string;
  /** The first day, and the start as "14:00". */
  day: string;
  start: string;
  minutes: number;
  repeats: Repeats;
  /** The last day it can fall on, or null. */
  until: string | null;
  place: string | null;
  link: string | null;
  notes: string | null;
  everyone: boolean;
  host: string | null;
  hostName: string | null;
  /** Whoever is asked and what they said. For a meeting of everyone, only the ones who answered. */
  people: { id: string; name: string; says: Says }[];
  /** Days it isn't held. */
  skips: string[];
  /** The person looking set it up, or is an admin. */
  canChange: boolean;
  /** What the person looking said. null: it is theirs, so there is nothing to answer. */
  says: Says | null;
}
/** The staff side of a stretch of days, as one person may see it: a meeting they aren't in is only "busy" for whoever is. */
export interface Schedules {
  today: string;
  from: string;
  to: string;
  /** The person looking, as people names them. */
  me: string;
  /** Whose calls with members they may take. None: they have no bookings. */
  tracks: BookingTrack[];
  people: StaffPerson[];
  away: Away[];
  busy: Busy[];
  closed: { startsAt: string; endsAt: string; track: BookingTrack | null }[];
  meetings: Meeting[];
}
export interface HoursForm { work: Hours[]; book: Hours[]; takes: BookingTrack[]; link: string }
/** until "": it goes on. people: who is asked, besides whoever sets it up. */
export interface MeetingForm { title: string; day: string; start: string; minutes: number; repeats: Repeats; until: string; place: string; link: string; notes: string; everyone: boolean; people: string[] }
/** One day of a repeating meeting, held at another time. */
export interface Instead { id: string; rev: string; day: string }

export const isRepeats = (x: unknown): x is Repeats => REPEATS.some((r) => r === x);
/** Whether someone takes calls of this kind: on one of its tracks, or on none. */
export const mayTakeCalls = (p: Pick<StaffPerson, "track">, tracks: readonly BookingTrack[]): boolean => !p.track || tracks.some((t) => t === p.track);

// ── the days a meeting falls on ──────────────────────────────────────────────

type Times = Pick<Meeting, "day" | "start" | "minutes" | "repeats" | "until" | "skips">;
const days = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
/** Which one of its weekday in the month a day is: 1 to 4, or 5 for one that not every month has. */
const placeOf = (day: string): number => Math.ceil(Number(day.slice(8)) / 7);
/** The same weekday in another month, "2027-02". A fifth one becomes the last. */
function sameWeekday(month: string, day: string): string {
  const first = `${month}-01`, d = addDays(first, ((weekdayOf(day) - weekdayOf(first) + 7) % 7) + 7 * (placeOf(day) - 1));
  return d.slice(0, 7) === month ? d : addDays(d, -7);
}
/** The days it falls on between two days, both in, without the ones it isn't held. */
export function datesOf(m: Times, from: string, to: string): string[] {
  const last = m.until && m.until < to ? m.until : to, out: string[] = [];
  const add = (d: string) => { if (d >= m.day && d >= from && d <= last && !m.skips.includes(d)) out.push(d); };
  if (m.repeats === "none") { if (m.day <= to) add(m.day); return out; }
  if (m.repeats === "month") {
    const start = m.day > from ? m.day : from;
    for (let y = Number(start.slice(0, 4)), n = Number(start.slice(5, 7)); ; n === 12 ? (y++, n = 1) : n++) {
      const month = `${y}-${String(n).padStart(2, "0")}`;
      if (`${month}-01` > last) return out;
      add(sameWeekday(month, m.day));
    }
  }
  const step = m.repeats === "week" ? 7 : 14, on = Math.max(0, Math.ceil(days(m.day, from) / step));
  for (let d = addDays(m.day, on * step); d <= last; d = addDays(d, step)) add(d);
  return out;
}
/** A day and a clock time in Eastern time, as both sides send a moment. */
export const momentAt = (day: string, hm: string): string => (fromEtInput(`${day}T${hm}`) ?? "").replace(/\.000Z$/, "Z");
const later = (iso: string, minutes: number): string => new Date(Date.parse(iso) + minutes * 60_000).toISOString().replace(/\.000Z$/, "Z");
export interface Held { day: string; startsAt: string; endsAt: string }
export const heldOn = (m: Times, day: string): Held => { const startsAt = momentAt(day, m.start); return { day, startsAt, endsAt: later(startsAt, m.minutes) }; };
/** The next time it is held, or null: it is over. */
export function nextHeld(m: Times, today: string, now = Date.now()): Held | null {
  for (let from = today, i = 0; i < 9; i++, from = addDays(from, 92)) {
    const h = datesOf(m, from, addDays(from, 91)).map((d) => heldOn(m, d)).find((x) => Date.parse(x.endsAt) > now);
    if (h) return h;
  }
  return null;
}
/** What the person looking was asked to and hasn't answered yet, soonest first. A meeting of everyone asks nobody. */
export const toAnswer = (d: Schedules, now = Date.now()): { m: Meeting; at: Held }[] =>
  d.meetings.filter((m) => !m.everyone && m.says === "-").flatMap((m) => { const at = nextHeld(m, d.today, now); return at ? [{ m, at }] : []; }).sort((a, b) => a.at.startsAt.localeCompare(b.at.startsAt));
const PLACE = ["first", "second", "third", "fourth", "last"];
/** "Every Tuesday until March 2, 2027", or "" for one that doesn't repeat. */
export function repeatText(m: Pick<Meeting, "day" | "repeats" | "until">): string {
  if (m.repeats === "none") return "";
  const w = WEEK[weekdayOf(m.day) - 1], how = m.repeats === "week" ? `Every ${w}` : m.repeats === "two_weeks" ? `Every other ${w}` : `The ${PLACE[placeOf(m.day) - 1]} ${w} of every month`;
  return m.until ? `${how} until ${longDay(m.until, true).replace(/^\w+, /, "")}` : how;
}
/** "2 PM to 3 PM". */
export const spanText = (a: string, b: string): string => `${short(timeOfMoment(a))} to ${short(timeOfMoment(b))}`;
const short = (t: string): string => t.replace(":00 ", " ");

/** Meetings and time away as lines on the Calendar tab. */
export function scheduleItems(d: Schedules, from: string, to: string): CalendarItem[] {
  const none = { lastDay: null, time: null, personId: null, person: null, how: null, status: null, track: null, reason: null, hostName: null };
  return [
    ...d.meetings.flatMap((m) => datesOf(m, from, to).map((day): CalendarItem => ({ ...none, ...heldOn(m, day), key: `meeting.${m.id}.${day}`, source: "meeting", id: m.id, title: m.title, place: m.place }))),
    ...d.away.map((a): CalendarItem => {
      const first = dayOfMoment(a.startsAt), end = dayOfMoment(later(a.endsAt, -1)), whole = wholeDays(a);
      return { ...none, key: `away.${a.id}`, source: "away", id: a.id, title: `${a.name} is away`, day: first, startsAt: whole ? null : a.startsAt, endsAt: whole ? null : a.endsAt, lastDay: whole && end > first ? end : null, place: null };
    }),
  ];
}
/** From midnight to midnight, so it reads as days and not as times. */
export const wholeDays = (a: { startsAt: string; endsAt: string }): boolean => timeOfMoment(a.startsAt) === "12:00 AM" && timeOfMoment(a.endsAt) === "12:00 AM";
/** "Monday, January 4 to Friday, January 8", or with its times. */
export function awayText(a: { startsAt: string; endsAt: string }): string {
  const first = dayOfMoment(a.startsAt), end = dayOfMoment(later(a.endsAt, -1));
  if (wholeDays(a)) return first === end ? longDay(first) : `${longDay(first)} to ${longDay(end)}`;
  return first === end ? `${longDay(first)}, ${spanText(a.startsAt, a.endsAt)}` : `${longDay(first)}, ${short(timeOfMoment(a.startsAt))}, to ${longDay(end)}, ${short(timeOfMoment(a.endsAt))}`;
}

// ── who is free when ─────────────────────────────────────────────────────────

type Stretch = [number, number];
const ms = (x: { startsAt: string; endsAt: string }): Stretch => [Date.parse(x.startsAt), Date.parse(x.endsAt)];
/** Whether they are in it and didn't say no. */
export const isIn = (m: Pick<Meeting, "everyone" | "host" | "people">, who: string): boolean => m.host === who || (m.people.find((p) => p.id === who)?.says ?? (m.everyone ? "-" : "no")) !== "no";
/** Everything that keeps one person from something else in these days. */
export const takenBy = (d: Schedules, who: string): Stretch[] => [
  ...d.busy.filter((b) => b.who === who).map(ms), ...d.away.filter((a) => a.who === who).map(ms),
  ...d.meetings.filter((m) => isIn(m, who)).flatMap((m) => datesOf(m, d.from, d.to).map((day) => ms(heldOn(m, day)))),
];
const within = (hours: Hours[], weekday: number, a: number, b: number): boolean => hours.some((h) => h.day === weekday && minutesOfClock(h.from) <= a && minutesOfClock(h.to) >= b);
const NINE_TO_FIVE: Hours[] = [1, 2, 3, 4, 5].map((day) => ({ day, from: "09:00", to: "17:00" }));
const DAY_STARTS = 7 * 60, DAY_ENDS = 21 * 60;
const clock = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** How many days ahead a time is looked for. */
const LOOK_DAYS = 21;
export interface Want {
  who: string[];
  minutes: number;
  /** The first day to look at. Without it, today. */
  from?: string;
  /** A call with a member: the parts of the week that suit them, and the teams it is for. Without it, a meeting. */
  call?: { good: readonly string[]; tracks: readonly BookingTrack[] };
}
/**
 * The times that work for everyone named, half an hour apart, soonest first. For a call: inside the hours they take calls, else inside
 * their working week, else any time that suits the member. For a meeting: inside everyone's working week, nine to five where someone
 * hasn't filled theirs in. A suggestion, never a rule: staff can set any day and time.
 */
export function freeTimes(d: Schedules, w: Want, now = Date.now()): string[] {
  const people = w.who.flatMap((id) => d.people.find((p) => p.id === id) ?? []), call = w.call, out: string[] = [];
  const hours = people.map((p) => (call ? (call.tracks.some((t) => p.takes.includes(t)) && p.book.length ? p.book : p.work.length ? p.work : null) : p.work.length ? p.work : NINE_TO_FIVE));
  const taken = people.flatMap((p) => takenBy(d, p.id));
  // A team's closed time stops a call only when no team it is for is left open: for someone on a track, that is their own.
  const shut = (a: number, z: number) => !!call && people.some((p) => call.tracks.filter((t) => !p.track || p.track === t).every((t) => d.closed.some((c) => { const [x, y] = ms(c); return (!c.track || c.track === t) && x < z && y > a; })));
  const starts = new Set(hours.flatMap((h) => h ?? []).map((h) => minutesOfClock(h.from)));
  const first = [d.today, d.from, w.from ?? ""].sort()[2], last = addDays(first, LOOK_DAYS - 1);
  for (let day = first; day <= d.to && day <= last; day = addDays(day, 1)) {
    const on = weekdayOf(day);
    for (let m = DAY_STARTS; m + w.minutes <= DAY_ENDS; m += 15) {
      const end = m + w.minutes;
      if ((m % 30 !== 0 && !starts.has(m)) || !hours.every((h) => !h || within(h, on, m, end))) continue;
      if (call && !PARTS.some((p) => m >= p.from && end <= p.to && call.good.includes(goodTime(on, p.key)))) continue;
      const at = momentAt(day, clock(m)), a = Date.parse(at), z = a + w.minutes * 60_000;
      if (a > now + 30 * 60_000 && !taken.some(([x, y]) => x < z && y > a) && !shut(a, z)) out.push(at);
    }
  }
  return out;
}
/** A few of them to pick from: some on each of the first days, spread over the day. */
export function fewOf(times: string[], perDay = 4, most = 5): { day: string; times: string[] }[] {
  const by = new Map<string, string[]>();
  for (const t of times) by.set(dayOfMoment(t), [...(by.get(dayOfMoment(t)) ?? []), t]);
  return [...by].slice(0, most).map(([day, all]) => ({ day, times: all.length <= perDay ? all : Array.from({ length: perDay }, (_, i) => all[Math.round((i * (all.length - 1)) / (perDay - 1))]) }));
}
/** Who can't at a time, and why it matters: shown beside a time someone typed, and never a stop. */
export function clashes(d: Schedules, who: string[], startsAt: string, minutes: number): string[] {
  const a = Date.parse(startsAt), z = a + minutes * 60_000;
  return who.filter((id) => takenBy(d, id).some(([x, y]) => x < z && y > a)).flatMap((id) => d.people.find((p) => p.id === id)?.name ?? []);
}
/** The parts of the week when somebody usually takes these calls: what a member sees of everyone's hours. Never who, or how many. */
export function usualParts(hosts: { takes: readonly string[]; hours: Hours[] }[], tracks: readonly string[], minutes: number): string[] {
  const all = hosts.filter((h) => tracks.some((t) => h.takes.includes(t))).flatMap((h) => h.hours);
  return WEEK.flatMap((_, i) => PARTS.filter((p) => all.some((h) => h.day === i + 1 && Math.min(minutesOfClock(h.to), p.to) - Math.max(minutesOfClock(h.from), p.from) >= minutes)).map((p) => goodTime(i + 1, p.key)));
}

// ── what is wrong with a form ────────────────────────────────────────────────

const HM = /^([01]\d|2[0-3]):[0-5]\d$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
/** What is wrong with a meeting someone is setting, or null. */
export function meetingProblem(f: MeetingForm, now = Date.now()): string | null {
  if (!f.title.trim()) return "Give the meeting a name.";
  if (!DAY.test(f.day) || !HM.test(f.start)) return "Fill in the day and the time.";
  if (!Number.isInteger(f.minutes) || f.minutes < 5 || f.minutes > SCHEDULE_MAX.minutes) return "Say how long it is.";
  if (minutesOfClock(f.start) + f.minutes > 1440) return "It has to end by midnight.";
  if (f.repeats !== "none" && f.until && (!DAY.test(f.until) || f.until < f.day)) return "The last day is before the first.";
  if ((f.repeats === "none" || f.until) && Date.parse(heldOn({ ...f, until: null, skips: [] }, f.repeats === "none" ? f.day : f.until).endsAt) <= now) return "That day and time is over already.";
  if (!f.everyone && f.people.length === 0) return "Pick who comes, or make it for everyone.";
  return null;
}
export const NEW_MEETING = (day: string): MeetingForm => ({ title: "", day, start: "10:00", minutes: 30, repeats: "none", until: "", place: "", link: "", notes: "", everyone: false, people: [] });
/** A meeting that is there, as its form starts. */
export const formOf = (m: Meeting): MeetingForm =>
  ({ title: m.title, day: m.day, start: m.start, minutes: m.minutes, repeats: m.repeats, until: m.until ?? "", place: m.place ?? "", link: m.link ?? "", notes: m.notes ?? "", everyone: m.everyone, people: m.everyone ? [] : m.people.map((p) => p.id) });
