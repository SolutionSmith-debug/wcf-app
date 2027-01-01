// Made-up bookings for local development (DEV_MOCK=1, localhost only), in the shapes Salesforce answers with (WCF_MemberBookings and
// WCF_AppBookings). One list for both sides, so what the sample member asks for waits in the Team Room, and a time set there shows on
// the member's page. Nobody here is real.

import { BOOKING_TRACKS, dayOfMoment, fromKept, keptAs, tracksIn, weekdayOf, whoIn, type BookingHow, type BookingStatus, type BookingTrack, type BookingWho, type CalendarItem, type ClosedTime, type StaffKind } from "../src/lib/booking";
import { addDays, todayEt } from "../src/lib/format";
import { momentAt } from "../src/lib/schedule";
import { isSampleSupporter } from "./member-me";
import { SalesforceError } from "./salesforce";
import { scheduleKey } from "./schedule-people";
import { STAFF, sampleHosts } from "./schedule-sample";

type Raw = Record<string, unknown>;
type No = (code: string) => Error;
interface Row {
  id: string; contact: string; person: string; phone: string; kindId: string; startsAt: string | null; minutes: number; good: string[]; note: string | null; status: BookingStatus; cancelledBy: "Member" | "WCF" | null; askedOn: string;
  rev: string; host: string | null; hostLogin: string | null; link: string | null;
}

const PEOPLE: Record<string, [string, string]> = { "003SAMPLE0000001": ["Jordan Reyes", "(555) 010-2231"], "003SAMPLE0000005": ["Tom Okafor", "(555) 010-5567"], "003SAMPLE0000009": ["Riley Sample", "(555) 010-0199"] };
const MEET = "https://us06web.zoom.us/j/12345678901?pwd=sample.1";
let made = 9700;
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
const at = momentAt;
const refuse = (code: string): never => { throw new SalesforceError(code === "not_found" ? "not_found" : code === "forbidden" ? "forbidden" : "upstream", `sample ${code}`, code); };

let kinds: StaffKind[] | null = null, closed: ClosedTime[] | null = null;
function kindList(): StaffKind[] {
  const kind = (name: string, about: string, tracks: BookingTrack[], who: BookingWho[], how: BookingHow, minutes: number): StaffKind => ({ id: nextId(), rev: rev(), name, about, tracks, who, how, minutes, on: true });
  return (kinds ??= [
    kind("Resiliency Program call", "Questions about the program, class dates or what comes next.", ["resiliency"], ["program"], "phone", 30),
    kind("Service dog call", "Applying, training or your dog.", ["k9"], ["program"], "zoom", 30),
    kind("Volunteering call", "Events, skills and how to help.", ["community", "leadership"], ["everyone"], "phone", 20),
  ]);
}
const rev = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
/** Whoever takes a call is kept as Salesforce keeps it: the code and the login. */
const host = async (n: number) => ({ host: await scheduleKey(STAFF[n].id), hostLogin: STAFF[n].id });
let filling: Promise<Row[]> | null = null;
const rowList = (): Promise<Row[]> => (filling ??= (async () => {
  const [res, dog, vol] = kindList(), today = todayEt(), on = (weekday: number, from = today) => { let d = from; while (weekdayOf(d) !== weekday) d = addDays(d, 1); return d; }, back = (d: string) => (d >= today ? addDays(d, -7) : d);
  const [me, , trainer] = await Promise.all([host(0), host(1), host(2)]), none = { host: null, hostLogin: null };
  const row = (contact: string, k: StaffKind, startsAt: string | null, status: BookingStatus, good: string[], who: Pick<Row, "host" | "hostLogin">, note: string | null = null, asked = -9): Row => ({
    id: nextId(), contact, person: PEOPLE[contact][0], phone: PEOPLE[contact][1], kindId: k.id, startsAt, minutes: k.minutes, good, note, status, cancelledBy: null, askedOn: at(addDays(today, asked), "10:15"), rev: rev(), ...who, link: startsAt && k.how === "zoom" ? MEET : null,
  });
  return [
    row("003SAMPLE0000005", vol, at(today, "15:30"), "Booked", ["Tue PM", "Thu PM"], me, "I can help load the trailer."),
    row("003SAMPLE0000005", res, null, "Asked", ["Mon AM", "Wed AM", "Wed Eve"], none, "I start a new job next month. Does the evening class still have room?", -2),
    row("003SAMPLE0000001", vol, null, "Asked", ["Tue PM", "Thu PM", "Fri AM"], none, null, -1),
    row("003SAMPLE0000001", dog, at(on(5, addDays(today, 3)), "11:00"), "Booked", ["Mon AM", "Fri AM"], trainer),
    row("003SAMPLE0000005", dog, at(back(on(1)), "10:30"), "Booked", ["Mon AM"], me),
    row("003SAMPLE0000001", res, at(back(on(2)), "13:30"), "Done", ["Tue PM"], me),
    row("003SAMPLE0000005", vol, at(addDays(back(on(4)), -7), "14:00"), "Missed", ["Thu PM"], me),
  ];
})());
const closedList = (): ClosedTime[] => (closed ??= [{ id: nextId(), startsAt: at(addDays(todayEt(), 9), "00:00"), endsAt: at(addDays(todayEt(), 10), "00:00"), track: null, reason: "Office closed" }]);

type Set_ = Row & { startsAt: string };
const isSet = (r: Row): r is Set_ => r.startsAt !== null;
const ends = (b: { startsAt: string; minutes: number }) => Date.parse(b.startsAt) + b.minutes * 60_000;
const over = (r: Row) => isSet(r) && ends(r) <= Date.now();
const kindOf = (id: string): StaffKind => kindList().find((k) => k.id === id) ?? refuse("not_found");
const change = (r: Row, x: Partial<Row>) => Object.assign(r, x, { rev: rev() });

// ── the member's side ────────────────────────────────────────────────────────

const mayAsk = (contact: string) => kindList().filter((k) => k.on && k.who.some((w) => w === "everyone" || (w === "supporters") === isSampleSupporter(contact)));
export async function sampleMine(contact: string): Promise<Raw> {
  const mine = (await rowList()).filter((r) => r.contact === contact && !over(r)), open = new Set(mine.filter((r) => r.status === "Asked" || r.status === "Booked").map((r) => r.kindId));
  return {
    contactId: contact, kinds: mayAsk(contact).map((k) => ({ id: k.id, name: k.name, about: k.about, how: k.how, minutes: k.minutes, track: keptAs(k.tracks) })),
    bookings: mine.filter((r) => r.status === "Asked" || r.status === "Booked" || (r.status === "Cancelled" && r.cancelledBy === "WCF" && !open.has(r.kindId))).map((r) => {
      const k = kindOf(r.kindId);
      return { id: r.id, kindId: k.id, name: k.name, how: k.how, status: r.status, startsAt: r.startsAt, minutes: r.minutes, good: r.good, note: r.note, ...(r.status === "Booked" ? { link: r.link, host: r.host, hostLogin: r.hostLogin, hostFirst: "Sam" } : {}) };
    }),
    hosts: await sampleHosts(),
  };
}
const own = async (contact: string, id: string): Promise<Row> => (await rowList()).find((r) => r.id === id && r.contact === contact) ?? refuse("not_found");
const saved = async (contact: string, r: Row, note?: string | null): Promise<Raw> => ({ ...(await sampleMine(contact)), saved: r.id, ...(note === undefined ? {} : { support: /sample watch phrase/i.test(note ?? "") }) });
export async function sampleAsk(contact: string, kindId: string, good: string[], note: string | null, no: No): Promise<Raw> {
  const k = mayAsk(contact).find((x) => x.id === kindId), held = (await rowList()).filter((r) => r.contact === contact && (r.status === "Booked" || r.status === "Asked") && !over(r));
  if (!k) throw no("closed");
  if (held.some((r) => r.kindId === k.id)) throw no("already");
  if (held.length >= 3) throw no("enough");
  const [person, phone] = PEOPLE[contact] ?? ["Sample Member", "(555) 010-0100"];
  const r: Row = { id: nextId(), contact, person, phone, kindId: k.id, startsAt: null, minutes: k.minutes, good, note, status: "Asked", cancelledBy: null, askedOn: new Date().toISOString().replace(/\.\d+Z$/, "Z"), rev: rev(), host: null, hostLogin: null, link: null };
  (await rowList()).push(r);
  return saved(contact, r, note);
}
export async function sampleAgain(contact: string, id: string, was: string | null, good: string[], note: string | null, no: No): Promise<Raw> {
  const r = await own(contact, id);
  if ((r.status !== "Asked" && r.status !== "Booked") || r.startsAt !== was) throw no("changed");
  if (isSet(r) && Date.parse(r.startsAt) <= Date.now()) throw no("started");
  change(r, { status: "Asked", good, note, startsAt: null, link: null });
  return saved(contact, r, note);
}
export async function sampleCancel(contact: string, id: string, no: No): Promise<Raw> {
  const r = await own(contact, id);
  if (r.status !== "Cancelled") {
    if (r.status !== "Booked" && r.status !== "Asked") throw no("changed");
    if (isSet(r) && Date.parse(r.startsAt) <= Date.now()) throw no("started");
    change(r, { status: "Cancelled", cancelledBy: "Member" });
  }
  return saved(contact, r);
}

// ── the Team Room's side ─────────────────────────────────────────────────────

/** Whose bookings the sample staff member works with: everyone's, or the track named in DEV_MOCK_TRACK. */
export function sampleTracks(track: string | undefined): BookingTrack[] {
  if (track === "facilitator") return refuse("forbidden");
  const one = BOOKING_TRACKS.find((t) => t === track);
  return one ? [one] : [...BOOKING_TRACKS];
}
const seen = async (tracks: BookingTrack[]) => (await rowList()).filter((r) => kindOf(r.kindId).tracks.some((t) => tracks.includes(t)));
const nameOf = (login: string | null): string | null => STAFF.find((x) => x.id === login)?.name ?? null;
const told = (r: Row): Raw => {
  const k = kindOf(r.kindId);
  return { id: r.id, personId: r.contact, person: r.person, phone: r.phone, kind: k.name, track: keptAs(k.tracks), how: k.how, link: r.link, startsAt: r.startsAt, minutes: r.minutes, note: r.note, good: r.good,
    status: r.status, cancelledBy: r.cancelledBy, askedOn: r.askedOn, rev: r.rev, host: r.host, hostLogin: r.hostLogin, hostName: nameOf(r.hostLogin) };
};
const item = (source: CalendarItem["source"], id: string, title: string, startsAt: string | null, endsAt: string | null, day: string, more: Raw = {}): Raw =>
  ({ key: `${source}.${id}`, source, id, title, startsAt, endsAt, day, lastDay: null, ...more });
const z = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
export async function sampleCalendar(tracks: BookingTrack[], from: string, to: string): Promise<Raw> {
  const today = todayEt(), items: Raw[] = [];
  for (const r of await seen(tracks)) if (isSet(r) && r.status !== "Cancelled") { const k = kindOf(r.kindId); items.push(item("booking", r.id, k.name, r.startsAt, z(ends(r)), dayOfMoment(r.startsAt), { personId: r.contact, person: r.person, how: k.how, status: r.status, host: r.host, hostLogin: r.hostLogin, hostName: nameOf(r.hostLogin) })); }
  for (const c of closedList()) if (!c.track || tracks.includes(c.track)) items.push(item("closed", c.id, "No bookings", c.startsAt, c.endsAt, dayOfMoment(c.startsAt), { track: c.track, reason: c.reason }));
  for (let w = 1, d = addDays(today, ((3 - weekdayOf(today) + 7) % 7) - 14); w <= 7; w++, d = addDays(d, 7)) items.push(item("class", "a0YSAMPLE000005", `Class: Cohort 5 (sample, in progress), week ${w}`, at(d, "19:00"), at(d, "20:30"), d, { key: `class.a0YSAMPLE000005.${w}` }));
  if (tracks.includes("k9")) items.push(item("session", "a0XSAMPLE0009001", "One-on-one training session", at(addDays(today, 1), "17:00"), at(addDays(today, 1), "17:45"), addDays(today, 1), { personId: "003SAMPLE0000001", person: "Jordan Reyes" }));
  items.push(item("event", "701SAMPLE000006AAA", "Sample pantry day", null, null, addDays(today, 5), { time: "9 AM to noon", place: "Sample Park" }));
  return { today, from, to, admin: tracks.length > 1, items: items.filter((i) => String(i.day) <= to && dayOfMoment(String(i.endsAt ?? at(String(i.day), "12:00"))) >= from) };
}
export const sampleBookings = async (tracks: BookingTrack[]): Promise<Raw> => ({ bookings: (await seen(tracks)).sort((a, b) => (b.startsAt ?? "9").localeCompare(a.startsAt ?? "9")).map(told) });
export const sampleSetup = (tracks: BookingTrack[]): Raw => ({
  admin: tracks.length > 1, tracks, kinds: kindList().filter((k) => k.tracks.some((t) => tracks.includes(t))).sort((a, b) => a.name.localeCompare(b.name)).map(({ tracks: theirs, who, ...k }) => ({ ...k, track: keptAs(theirs), who: keptAs(who) })),
  closed: closedList().filter((c) => (!c.track || tracks.includes(c.track)) && Date.parse(c.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
});
export async function sampleStep(tracks: BookingTrack[], step: string, b: Raw): Promise<Raw> {
  if (step === "kind") {
    if (tracks.length < 2) refuse("forbidden");
    const had = b.id ? kindList().find((k) => k.id === b.id) ?? refuse("not_found") : null;
    if (had && had.rev !== b.rev) refuse("changed");
    if (kindList().some((k) => k.name === b.name && k !== had)) refuse("same_name");
    const { track, who, ...rest } = b, theirs = tracksIn(fromKept(track)) ?? refuse("bad_details");
    if (had?.tracks.some((t) => !theirs.includes(t)) && (await rowList()).some((r) => r.kindId === had.id && (r.status === "Asked" || r.status === "Booked"))) refuse("in_use");
    const next = { ...rest, tracks: theirs, who: whoIn(fromKept(who)) ?? refuse("bad_details"), about: b.about ?? "", id: had?.id ?? nextId(), rev: rev() } as unknown as StaffKind;
    if (had) Object.assign(had, next); else kindList().push(next);
    return sampleSetup(tracks);
  }
  if (step === "close") {
    const track = b.track as BookingTrack | null;
    if (track ? !tracks.includes(track) : tracks.length < 2) refuse("forbidden");
    if (!closedList().some((c) => c.startsAt === b.startsAt && c.endsAt === b.endsAt && c.track === track)) closedList().push({ id: nextId(), startsAt: String(b.startsAt), endsAt: String(b.endsAt), track, reason: (b.reason as string | null) ?? null });
    const booked = (await rowList()).filter(isSet).filter((r) => r.status === "Booked" && (!track || kindOf(r.kindId).tracks.includes(track)) && Date.parse(r.startsAt) < Date.parse(String(b.endsAt)) && ends(r) > Date.parse(String(b.startsAt))).length;
    return { ...sampleSetup(tracks), booked };
  }
  if (step === "reopen") { closed = closedList().filter((c) => c.id !== b.id); return sampleSetup(tracks); }
  const r = (await seen(tracks)).find((x) => x.id === b.id) ?? refuse("not_found"), asked = r.status === "Asked";
  let tell: string | null = null;
  if (step === "settle") {
    if (r.status !== b.was) refuse("changed");
    if (isSet(r) && Date.parse(r.startsAt) > Date.now()) refuse("not_yet");
    change(r, { status: b.status as BookingStatus, ...(asked ? { startsAt: z(Math.floor(Date.now() / 1000) * 1000) } : {}) });
  } else if (step === "cancel") {
    if (r.status !== "Cancelled") {
      if ((!asked && r.status !== "Booked") || r.rev !== b.rev) refuse("changed");
      tell = asked ? "none" : over(r) ? null : "cancelled";
      change(r, { status: "Cancelled", cancelledBy: "WCF" });
    }
  } else {
    const to = String(b.startsAt), a = Date.parse(to), link = kindOf(r.kindId).how === "zoom" ? String(b.link) : null;
    if ((!asked && r.status !== "Booked") || r.rev !== b.rev) refuse("changed");
    const who = STAFF.find((x) => x.id === b.login);
    if (who?.track && !kindOf(r.kindId).tracks.some((t) => t === who.track)) refuse("not_theirs");
    if ((await rowList()).filter(isSet).some((x) => x !== r && x.status === "Booked" && x.host === b.host && Date.parse(x.startsAt) < a + r.minutes * 60_000 && ends(x) > a)) refuse("taken");
    tell = asked ? "set" : r.startsAt !== to ? "moved" : null;
    change(r, { status: "Booked", startsAt: to, host: String(b.host), hostLogin: String(b.login), link });
  }
  return { booking: told(r), tell, email: null };
}
/** For the sample "Everything waiting" (worker/todo.ts). */
export const sampleWaiting = async (track: string | null): Promise<Raw[]> => track === "facilitator" ? [] : (await seen(sampleTracks(track ?? undefined))).filter((r) => r.status === "Asked" || (r.status === "Booked" && isSet(r) && dayOfMoment(r.startsAt) <= todayEt()))
  .map((r) => ({ id: r.id, who: r.person, kind: kindOf(r.kindId).name, asked: r.status === "Asked", startsAt: r.startsAt, over: over(r), host: r.host, since: r.askedOn }));
