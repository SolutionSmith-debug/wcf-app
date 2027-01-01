// Made-up hours, time away and staff meetings for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with
// (WCF_AppSchedules). Nobody here is real.

import { BOOKING_TRACKS, dayOfMoment, weekdayOf, type BookingTrack, type Hours } from "../src/lib/booking";
import { addDays, todayEt } from "../src/lib/format";
import { momentAt, type Instead, type MeetingForm, type Says } from "../src/lib/schedule";
import { SalesforceError } from "./salesforce";
import { scheduleKey } from "./schedule-people";
import type { Env } from "./types";

type Raw = Record<string, unknown>;
interface Asked { key: string; login: string; says: Says }
interface Row extends Omit<MeetingForm, "people" | "until" | "place" | "link" | "notes"> { id: string; rev: string; until: string | null; place: string | null; link: string | null; notes: string | null; host: string; hostLogin: string; people: Asked[]; skips: string[] }
interface Week { key: string; login: string; work: Hours[]; book: Hours[]; takes: BookingTrack[]; link: string | null }

export const STAFF = [
  { id: "005SAMPLE000000001", name: "Sample Staff", track: null }, { id: "005SAMPLE000000002", name: "Sample Coordinator", track: null }, { id: "005SAMPLE000000003", name: "Sample Trainer", track: "k9" as const },
];
const [ME, COORDINATOR, TRAINER] = STAFF.map((s) => s.id);
const LINK = "https://us06web.zoom.us/j/12345678901?pwd=sample.1";
let made = 9800;
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
const rev = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
const weekdays = (from: string, to: string, days = [1, 2, 3, 4, 5]): Hours[] => days.map((day) => ({ day, from, to }));
const refuse = (code: string): never => { throw new SalesforceError(code === "not_found" ? "not_found" : code === "forbidden" ? "forbidden" : "upstream", `sample ${code}`, code); };

interface Store { weeks: Week[]; away: { id: string; key: string; login: string; startsAt: string; endsAt: string; note: string | null }[]; meetings: Row[] }
let store: Promise<Store> | null = null;
/** Whose the sample sign-in is: the profile picked, or the login itself. */
const open = (me: string): Promise<Store> => (store ??= (async () => {
  const [mine, coordinator, trainer] = await Promise.all([me, COORDINATOR, TRAINER].map(scheduleKey)), t = todayEt(), on = (weekday: number) => { let d = t; while (weekdayOf(d) !== weekday) d = addDays(d, 1); return d; };
  const row = (title: string, day: string, start: string, more: Partial<Row>): Row =>
    ({ id: nextId(), rev: rev(), title, day, start, minutes: 30, repeats: "none", until: null, place: null, link: null, notes: null, everyone: false, host: coordinator, hostLogin: COORDINATOR, people: [], skips: [], ...more });
  return {
    weeks: [
      { key: mine, login: ME, work: weekdays("09:00", "17:00"), book: [...weekdays("10:00", "12:00", [2, 4]), { day: 2, from: "14:00", to: "16:00" }], takes: ["resiliency", "community"], link: LINK },
      { key: coordinator, login: COORDINATOR, work: weekdays("08:00", "14:00", [1, 2, 3, 4]), book: [], takes: [], link: null },
      { key: trainer, login: TRAINER, work: weekdays("10:00", "18:00", [1, 3, 5, 6]), book: weekdays("10:00", "14:00", [1, 3, 5]), takes: ["k9"], link: LINK },
    ],
    away: [
      { id: nextId(), key: coordinator, login: COORDINATOR, startsAt: momentAt(addDays(t, 4), "00:00"), endsAt: momentAt(addDays(t, 7), "00:00"), note: "Out of town" },
      { id: nextId(), key: mine, login: ME, startsAt: momentAt(addDays(t, 11), "13:00"), endsAt: momentAt(addDays(t, 11), "17:00"), note: null },
    ],
    meetings: [
      row("Weekly team meeting", addDays(on(1), -21), "10:00", { minutes: 60, repeats: "week", everyone: true, link: LINK, notes: "Bring what you're stuck on.", people: [{ key: trainer, login: TRAINER, says: "yes" }] }),
      row("January class plan", addDays(t, 2), "13:00", { place: "Office", people: [{ key: mine, login: ME, says: "-" }, { key: trainer, login: TRAINER, says: "yes" }] }),
      row("Dog program check-in", on(3), "11:00", { repeats: "two_weeks", host: mine, hostLogin: ME, people: [{ key: trainer, login: TRAINER, says: "yes" }] }),
      row("Trainer and coordinator", addDays(on(5), -7), "12:00", { repeats: "week", people: [{ key: trainer, login: TRAINER, says: "yes" }] }),
    ],
  };
})());

const wide = (track: string | undefined): BookingTrack[] => (track === "facilitator" ? [] : BOOKING_TRACKS.filter((t) => t === track).length ? BOOKING_TRACKS.filter((t) => t === track) : [...BOOKING_TRACKS]);
const admin = (track: string | undefined): boolean => wide(track).length > 1;
export async function sampleSchedules(env: Env, me: string, from: string, to: string): Promise<Raw> {
  const s = await open(me), t = todayEt(), trainer = await scheduleKey(TRAINER);
  return structuredClone({
    today: t, from, to, admin: admin(env.DEV_MOCK_TRACK), tracks: wide(env.DEV_MOCK_TRACK), staff: STAFF.map((p) => ({ ...p, me: p.id === ME, responder: false, role: null, track: p.id === ME ? env.DEV_MOCK_TRACK ?? null : p.track })), schedules: s.weeks,
    away: s.away.filter((a) => dayOfMoment(a.startsAt) <= to && dayOfMoment(a.endsAt) >= from), busy: [{ key: trainer, startsAt: momentAt(addDays(t, 1), "11:00"), endsAt: momentAt(addDays(t, 1), "11:30") }],
    sessions: [{ login: TRAINER, startsAt: momentAt(addDays(t, 1), "17:00"), endsAt: momentAt(addDays(t, 1), "17:45") }],
    closed: [{ startsAt: momentAt(addDays(t, 8), "00:00"), endsAt: momentAt(addDays(t, 9), "00:00"), track: null }], meetings: s.meetings.filter((m) => m.day <= to && (!m.until || m.until >= from)),
  });
}
/** When the sample staff take calls, for the member's side (WCF_Schedules.hosts). */
export const sampleHosts = async (): Promise<Raw[]> => (await open(ME)).weeks.filter((w) => w.takes.length).map((w) => ({ key: w.key, login: w.login, takes: w.takes, hours: w.book }));
/** What waits for the sample person's yes or no (WCF_Schedules.waiting). */
export async function sampleAskedTo(me: string): Promise<Raw[]> {
  const key = await scheduleKey(me);
  return (await open(me)).meetings.filter((m) => !m.everyone && m.people.some((p) => p.key === key && p.says === "-")).map(({ id, title, day, start, minutes, repeats, until, place, skips }) => ({ id, title, day, start, minutes, repeats, until, place, skips, key }));
}

export async function sampleScheduleStep(env: Env, me: string, step: string, b: Raw): Promise<Raw> {
  const s = await open(me), key = String(b.key), ok = (id: string | null = null): Raw => ({ ok: true, id });
  if (step === "hours") {
    if (!(b.takes as BookingTrack[]).every((t) => wide(env.DEV_MOCK_TRACK).includes(t))) refuse("forbidden");
    s.weeks = [...s.weeks.filter((w) => w.key !== key), { key, login: ME, work: b.work, book: b.book, takes: b.takes, link: b.link } as Week];
    return ok();
  }
  if (step === "away") { s.away.push({ id: nextId(), key, login: ME, startsAt: String(b.startsAt), endsAt: String(b.endsAt), note: b.note as string | null }); return ok(); }
  if (step === "back") { s.away = s.away.filter((a) => a.id !== b.id || a.key !== key); return ok(); }
  const find = (id: unknown): Row => s.meetings.find((m) => m.id === id) ?? refuse("not_found");
  const mine = (id: unknown): Row => { const m = find(id); return m.host === key || admin(env.DEV_MOCK_TRACK) ? m : refuse("forbidden"); };
  const leaveOut = (m: Row, r: unknown, day: unknown) => { if (m.rev !== r) refuse("changed"); m.skips = [...new Set([...m.skips, String(day)])].sort(); m.rev = rev(); };
  if (step === "skip") { const m = mine(b.id); leaveOut(m, b.rev, b.day); return ok(m.id); }
  if (step === "drop") { const m = mine(b.id); if (m.rev !== b.rev) refuse("changed"); s.meetings = s.meetings.filter((x) => x !== m); return ok(m.id); }
  if (step === "answer") {
    const m = find(b.id), p = m.people.find((x) => x.key === key), says = b.says as Says;
    if (p) p.says = says; else if (m.everyone && m.host !== key) m.people.push({ key, login: ME, says }); else refuse("not_found");
    return ok(m.id);
  }
  const { key: _k, id, rev: seen, instead, saveKey: _s, people, ...f } = b, asked = (people as Omit<Asked, "says">[]).filter((p) => p.key !== key), had = id ? mine(id) : null;
  if (had && had.rev !== seen) refuse("changed");
  let host = { host: key, hostLogin: ME };
  if (instead) { const i = instead as Instead, was = mine(i.id); leaveOut(was, i.rev, i.day); host = { host: was.host, hostLogin: was.hostLogin }; }
  const moved = !had || had.day !== f.day || had.start !== f.start || had.repeats !== f.repeats, before = new Map(moved ? [] : had.people.map((p) => [p.key, p.says]));
  const next = { ...f, rev: rev(), people: f.everyone ? (moved ? [] : had.people) : asked.map((p) => ({ ...p, says: before.get(p.key) ?? "-" })) } as unknown as Row;
  if (had) { Object.assign(had, next, moved ? { skips: [] } : {}); return ok(had.id); }
  const m = { ...next, ...host, id: nextId(), skips: [] };
  s.meetings.push(m);
  return ok(m.id);
}
