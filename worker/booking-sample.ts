// Made-up bookings for local development (DEV_MOCK=1, localhost only), in the shapes Salesforce answers with (WCF_MemberBookings and
// WCF_AppBookings). One list for both sides, so what the sample member books shows in the Team Room. Nobody here is real.

import {
  BOOKING_TRACKS, dayOfMoment, minutesOfClock, weekdayOf, type BookingHow, type BookingStatus, type BookingTrack, type BookingWho, type CalendarItem, type ClosedTime, type Hours, type StaffKind,
} from "../src/lib/booking";
import { addDays, fromEtInput, todayEt } from "../src/lib/format";
import { isSampleSupporter } from "./member-me";
import { SalesforceError } from "./salesforce";

type Raw = Record<string, unknown>;
type No = (code: string) => Error;
interface Row { id: string; contact: string; person: string; phone: string; kindId: string; startsAt: string; minutes: number; note: string | null; status: BookingStatus; cancelledBy: "Member" | "WCF" | null; bookedOn: string }

const PEOPLE: Record<string, [string, string]> = { "003SAMPLE0000001": ["Jordan Reyes", "(555) 010-2231"], "003SAMPLE0000005": ["Tom Okafor", "(555) 010-5567"], "003SAMPLE0000009": ["Riley Sample", "(555) 010-0199"] };
const MEET = "https://us06web.zoom.us/j/12345678901?pwd=sample.1";
let made = 9700;
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
const at = (day: string, hm: string): string => new Date(fromEtInput(`${day}T${hm}`) ?? 0).toISOString().replace(".000Z", "Z");
const weekdays = (from: string, to: string, days = [1, 2, 3, 4, 5]): Hours[] => days.map((day) => ({ day, from, to }));
const refuse = (code: string): never => { throw new SalesforceError(code === "not_found" ? "not_found" : code === "forbidden" ? "forbidden" : "upstream", `sample ${code}`, code); };

let kinds: StaffKind[] | null = null, rows: Row[] | null = null, closed: ClosedTime[] | null = null;
function kindList(): StaffKind[] {
  const kind = (name: string, about: string, track: BookingTrack, who: BookingWho, how: BookingHow, minutes: number, hours: Hours[]): StaffKind =>
    ({ id: nextId(), rev: rev(), name, about, track, who, how, link: how === "zoom" ? MEET : "", minutes, hours, notice: 24, ahead: 21, on: true });
  return (kinds ??= [
    kind("Resiliency Program call", "Questions about the program, class dates or what comes next.", "resiliency", "program", "phone", 30, [...weekdays("09:00", "12:00"), ...weekdays("13:00", "16:00", [2, 4])]),
    kind("Service dog call", "Applying, training or your dog.", "k9", "program", "zoom", 30, weekdays("10:00", "14:00", [1, 3, 5])),
    kind("Volunteering call", "Events, skills and how to help.", "community", "everyone", "phone", 20, weekdays("13:00", "15:00", [2, 4])),
  ]);
}
const rev = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
function rowList(): Row[] {
  if (rows) return rows;
  const [res, dog, vol] = kindList(), today = todayEt(), on = (weekday: number, from = today) => { let d = from; while (weekdayOf(d) !== weekday) d = addDays(d, 1); return d; }, back = (d: string) => (d >= today ? addDays(d, -7) : d);
  const row = (contact: string, k: StaffKind, startsAt: string, status: BookingStatus, note: string | null = null, by: Row["cancelledBy"] = null): Row =>
    ({ id: nextId(), contact, person: PEOPLE[contact][0], phone: PEOPLE[contact][1], kindId: k.id, startsAt, minutes: k.minutes, note, status, cancelledBy: by, bookedOn: at(addDays(today, -9), "10:15") });
  return (rows = [
    row("003SAMPLE0000005", vol, at(today, "15:30"), "Booked", "I can help load the trailer."),
    row("003SAMPLE0000005", res, at(on(3, addDays(today, 2)), "09:30"), "Booked", "I start a new job next month. Does the evening class still have room?"),
    row("003SAMPLE0000001", dog, at(on(5, addDays(today, 3)), "11:00"), "Booked"),
    row("003SAMPLE0000005", dog, at(back(on(1)), "10:30"), "Booked"),
    row("003SAMPLE0000001", res, at(back(on(2)), "13:30"), "Done"),
    row("003SAMPLE0000005", vol, at(addDays(back(on(4)), -7), "14:00"), "Missed"),
  ]);
}
const closedList = (): ClosedTime[] => (closed ??= [{ id: nextId(), startsAt: at(addDays(todayEt(), 8), "00:00"), endsAt: at(addDays(todayEt(), 9), "00:00"), track: null, reason: "Office closed" }]);

const ends = (b: { startsAt: string; minutes: number }) => Date.parse(b.startsAt) + b.minutes * 60_000;
const over = (b: { startsAt: string; minutes: number }) => ends(b) <= Date.now();
const kindOf = (id: string): StaffKind => kindList().find((k) => k.id === id) ?? refuse("not_found");
const teamBusy = (track: BookingTrack, a: number, z: number, except: string | null) =>
  rowList().some((r) => r.status === "Booked" && r.id !== except && kindOf(r.kindId).track === track && Date.parse(r.startsAt) < z && ends(r) > a);

// ── the member's side ────────────────────────────────────────────────────────

const mayBook = (contact: string) => kindList().filter((k) => k.on && k.hours.length && (k.who === "everyone" || !isSampleSupporter(contact)));
function openTimes(k: StaffKind, except: string | null): string[] {
  const out: string[] = [], today = todayEt(), soonest = Date.now() + k.notice * 3_600_000;
  for (let i = 0; i <= k.ahead; i++) {
    const day = addDays(today, i);
    for (const h of k.hours.filter((x) => x.day === weekdayOf(day))) for (let m = minutesOfClock(h.from); m + k.minutes <= minutesOfClock(h.to); m += k.minutes) {
      const t = at(day, `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`), a = Date.parse(t), z = a + k.minutes * 60_000;
      if (a >= soonest && !teamBusy(k.track, a, z, except) && !closedList().some((c) => (!c.track || c.track === k.track) && Date.parse(c.startsAt) < z && Date.parse(c.endsAt) > a)) out.push(t);
    }
  }
  return out;
}
export function sampleMine(contact: string): Raw {
  return {
    contactId: contact, kinds: mayBook(contact).map((k) => ({ id: k.id, name: k.name, about: k.about, how: k.how, minutes: k.minutes })),
    bookings: rowList().filter((r) => r.contact === contact && !over(r) && (r.status === "Booked" || (r.status === "Cancelled" && r.cancelledBy === "WCF"))).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((r) => {
      const k = kindOf(r.kindId), off = r.status !== "Booked";
      return { id: r.id, kindId: k.id, name: k.name, how: k.how, startsAt: r.startsAt, minutes: r.minutes, off, link: !off && k.how === "zoom" ? k.link : null, note: r.note };
    }),
  };
}
const own = (contact: string, id: string): Row => rowList().find((r) => r.id === id && r.contact === contact) ?? refuse("not_found");
const bookable = (contact: string, kindId: string, no: No): StaffKind => { const k = mayBook(contact).find((x) => x.id === kindId); if (!k) throw no("closed"); return k; };
export function sampleTimes(contact: string, kindId: string, moving: string | null, no: No): Raw {
  if (moving) own(contact, moving);
  return { contactId: contact, times: openTimes(bookable(contact, kindId, no), moving) };
}
export function sampleBook(contact: string, kindId: string, startsAt: string, note: string | null, no: No): Raw {
  const k = bookable(contact, kindId, no), held = rowList().filter((r) => r.contact === contact && r.status === "Booked" && !over(r));
  if (held.some((r) => r.kindId === k.id)) throw no("already");
  if (held.length >= 3) throw no("enough");
  if (!openTimes(k, null).includes(startsAt)) throw no("taken");
  const [person, phone] = PEOPLE[contact] ?? ["Sample Member", "(555) 010-0100"], r: Row = { id: nextId(), contact, person, phone, kindId: k.id, startsAt, minutes: k.minutes, note, status: "Booked", cancelledBy: null, bookedOn: new Date().toISOString() };
  rowList().push(r);
  return { ...sampleMine(contact), saved: r.id, support: /sample watch phrase/i.test(note ?? "") };
}
export function sampleMove(contact: string, id: string, startsAt: string, no: No): Raw {
  const r = own(contact, id);
  if (r.status !== "Booked") throw no("changed");
  if (r.startsAt !== startsAt) {
    if (Date.parse(r.startsAt) <= Date.now()) throw no("started");
    if (!openTimes(bookable(contact, r.kindId, no), r.id).includes(startsAt)) throw no("taken");
    r.startsAt = startsAt;
  }
  return { ...sampleMine(contact), saved: r.id };
}
export function sampleCancel(contact: string, id: string, no: No): Raw {
  const r = own(contact, id);
  if (r.status !== "Cancelled") {
    if (r.status !== "Booked") throw no("changed");
    if (Date.parse(r.startsAt) <= Date.now()) throw no("started");
    Object.assign(r, { status: "Cancelled", cancelledBy: "Member" });
  }
  return { ...sampleMine(contact), saved: r.id };
}

// ── the Team Room's side ─────────────────────────────────────────────────────

/** Whose bookings the sample staff member works with: everyone's, or the track named in DEV_MOCK_TRACK. */
export function sampleTracks(track: string | undefined): BookingTrack[] {
  if (track === "facilitator") return refuse("forbidden");
  const one = BOOKING_TRACKS.find((t) => t === track);
  return one ? [one] : [...BOOKING_TRACKS];
}
const seen = (tracks: BookingTrack[]) => rowList().filter((r) => tracks.includes(kindOf(r.kindId).track));
const told = (r: Row): Raw => {
  const k = kindOf(r.kindId);
  return { id: r.id, personId: r.contact, person: r.person, phone: r.phone, kind: k.name, track: k.track, how: k.how, link: k.how === "zoom" ? k.link : null, startsAt: r.startsAt, minutes: r.minutes, note: r.note,
    status: r.status, cancelledBy: r.cancelledBy, bookedOn: r.bookedOn };
};
const item = (source: CalendarItem["source"], id: string, title: string, startsAt: string | null, endsAt: string | null, day: string, more: Raw = {}): Raw =>
  ({ key: `${source}.${id}`, source, id, title, startsAt, endsAt, day, lastDay: null, ...more });
const z = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
export function sampleCalendar(tracks: BookingTrack[], from: string, to: string): Raw {
  const today = todayEt(), items: Raw[] = [];
  for (const r of seen(tracks)) if (r.status !== "Cancelled") { const k = kindOf(r.kindId); items.push(item("booking", r.id, k.name, r.startsAt, z(ends(r)), dayOfMoment(r.startsAt), { personId: r.contact, person: r.person, how: k.how, status: r.status })); }
  for (const c of closedList()) if (!c.track || tracks.includes(c.track)) items.push(item("closed", c.id, "No bookings", c.startsAt, c.endsAt, dayOfMoment(c.startsAt), { track: c.track, reason: c.reason }));
  for (let w = 1, d = addDays(today, ((3 - weekdayOf(today) + 7) % 7) - 14); w <= 7; w++, d = addDays(d, 7)) items.push(item("class", "a0YSAMPLE000005", `Class: Cohort 5 (sample, in progress), week ${w}`, at(d, "19:00"), at(d, "20:30"), d, { key: `class.a0YSAMPLE000005.${w}` }));
  if (tracks.includes("k9")) items.push(item("session", "a0XSAMPLE0009001", "One-on-one training session", at(addDays(today, 1), "17:00"), at(addDays(today, 1), "17:45"), addDays(today, 1), { personId: "003SAMPLE0000001", person: "Jordan Reyes" }));
  items.push(item("event", "701SAMPLE000006AAA", "Sample pantry day", null, null, addDays(today, 5), { time: "9 AM to noon", place: "Sample Park" }));
  return { today, from, to, admin: tracks.length > 1, items: items.filter((i) => String(i.day) <= to && dayOfMoment(String(i.endsAt ?? at(String(i.day), "12:00"))) >= from) };
}
export const sampleBookings = (tracks: BookingTrack[]): Raw => ({ bookings: seen(tracks).sort((a, b) => b.startsAt.localeCompare(a.startsAt)).map(told) });
export const sampleSetup = (tracks: BookingTrack[]): Raw => ({
  admin: tracks.length > 1, tracks, kinds: kindList().filter((k) => tracks.includes(k.track)).sort((a, b) => a.name.localeCompare(b.name)).map((k) => ({ ...k })),
  closed: closedList().filter((c) => (!c.track || tracks.includes(c.track)) && Date.parse(c.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
});
export function sampleStep(tracks: BookingTrack[], step: string, b: Raw): Raw {
  if (step === "kind") {
    if (tracks.length < 2) refuse("forbidden");
    const had = b.id ? kindList().find((k) => k.id === b.id) ?? refuse("not_found") : null;
    if (had && had.rev !== b.rev) refuse("changed");
    if (kindList().some((k) => k.name === b.name && k !== had)) refuse("same_name");
    const next = { ...b, about: b.about ?? "", link: b.link ?? "", id: had?.id ?? nextId(), rev: rev() } as unknown as StaffKind;
    if (had) Object.assign(had, next); else kindList().push(next);
    return sampleSetup(tracks);
  }
  if (step === "close") {
    const track = b.track as BookingTrack | null;
    if (track ? !tracks.includes(track) : tracks.length < 2) refuse("forbidden");
    if (!closedList().some((c) => c.startsAt === b.startsAt && c.endsAt === b.endsAt && c.track === track)) closedList().push({ id: nextId(), startsAt: String(b.startsAt), endsAt: String(b.endsAt), track, reason: (b.reason as string | null) ?? null });
    const booked = rowList().filter((r) => r.status === "Booked" && (!track || kindOf(r.kindId).track === track) && Date.parse(r.startsAt) < Date.parse(String(b.endsAt)) && ends(r) > Date.parse(String(b.startsAt))).length;
    return { ...sampleSetup(tracks), booked };
  }
  if (step === "reopen") { closed = closedList().filter((c) => c.id !== b.id); return sampleSetup(tracks); }
  const r = seen(tracks).find((x) => x.id === b.id) ?? refuse("not_found");
  let tell = false;
  if (step === "settle") {
    if (r.status !== b.was) refuse("changed");
    if (Date.parse(r.startsAt) > Date.now()) refuse("not_yet");
    r.status = b.status as BookingStatus;
  } else if (step === "cancel") {
    if (r.status !== "Booked" && r.status !== "Cancelled") refuse("changed");
    tell = r.status === "Booked" && !over(r);
    if (r.status === "Booked") Object.assign(r, { status: "Cancelled", cancelledBy: "WCF" });
  } else {
    const to = String(b.startsAt), a = Date.parse(to);
    if (r.status !== "Booked" || (r.startsAt !== to && r.startsAt !== b.was)) refuse("changed");
    if (teamBusy(kindOf(r.kindId).track, a, a + r.minutes * 60_000, r.id)) refuse("taken");
    tell = r.startsAt !== to;
    r.startsAt = to;
  }
  return { booking: told(r), tell, email: null };
}
/** For the sample "Everything waiting" (worker/todo.ts). */
export const sampleWaiting = (track: string | null): Raw[] => track === "facilitator" ? [] : seen(sampleTracks(track ?? undefined)).filter((r) => r.status === "Booked" && dayOfMoment(r.startsAt) <= todayEt()).map((r) => ({ id: r.id, who: r.person, kind: kindOf(r.kindId).name, startsAt: r.startsAt, over: over(r) }));
