// The Calendar page's own records (/api/bookings; Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for back
// office"): what members asked for, and the day and time someone in the Team Room sets for it ("back office personnel can select if/when
// they're going to meet"). WCF's Google calendar is google-calendar.ts, and everyone's hours and meetings are schedules.ts, so trouble
// with one never hides the others.
//
//   GET  /calendar/:from/:to   calls, class nights, WCF events, training sessions and closed times, 62 days at most
//   GET  /                     asked for, to come, to settle, and lately settled
//   GET  /setup                the kinds of call and the closed times
//   POST /kind {id, rev, …}    add or change a kind (admins)
//   POST /close {startsAt, endsAt, track, reason}   POST /reopen {id}
//   POST /:id/set {rev, startsAt, host, link}   /:id/settle {was, status}   /:id/cancel {rev}
//
// Runs as the signed-in staff member through WCF_AppBookings, which alone decides whose bookings they work with. The class facilitator
// track has none, and nobody gets their own. When a time is set, moved or called off, the person gets an email only while BOOKING_MAIL
// is "1": the page says what became of it, so staff know whether to call. That address never goes to the browser. Who takes a call is a
// code and a login in Salesforce, and a name here (schedule-people.ts). The activity log gets the record and the step: never a name, a
// time, a note or a reason. Never an agent tool, no export.

import { Hono } from "hono";
import {
  BOOKING_LENGTHS, BOOKING_MAX, BOOKING_STATUSES, CALENDAR_SOURCES, daysBetween, fromKept, isDayText, isHow, isMoment, isTrack, keptAs, tracksIn, whoIn,
  type BookingSetup, type BookingTold, type CalendarData, type CalendarItem, type ClosedSaved, type ClosedTime, type StaffBooking, type StaffBookings, type StaffBookingSaved, type StaffKind,
} from "../src/lib/booking";
import { zoomLink } from "../src/lib/training-sessions";
import { bookingNote, mailBooking, type BookingNews } from "./booking-mail";
import { sampleBookings, sampleCalendar, sampleSetup, sampleStep, sampleTracks } from "./booking-sample";
import { useMock } from "./data";
import { nudgeCalendar } from "./google-calendar";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { SalesforceError, apex } from "./salesforce";
import { SchedulePeople } from "./schedule-people";
import { goodOf } from "./schedule-read";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const bookings = new Hono<{ Bindings: Env; Variables: Vars }>();
bookings.use("*", requireSession, async (c, next) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  await next();
});

const PATH = "/bookings", RANGE_MAX = 62;
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["changed", "not_yet", "taken", "not_theirs", "bad_time", "bad_link", "same_name", "in_use"];
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const mock = (c: C) => useMock(c.env, c.req.url);
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x) || /^701SAMPLE\d{7}$/.test(x)) ? x : null);
const time = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);
const status = (x: unknown) => BOOKING_STATUSES.find((s) => s === x) ?? null;
const REV = /^[0-9a-f]{32}$/;
/** Who takes a call, by name. A login's name when the app doesn't know which person under it. */
type Hosts = { people: SchedulePeople; me: string };
const hosts = async (c: C): Promise<Hosts> => ({ people: await SchedulePeople.open(c.env), me: SchedulePeople.meOf(c.get("session")) });
async function hostOf(o: Raw, h: Hosts): Promise<{ host: string | null; hostName: string | null; mine: boolean }> {
  const login = line(o.hostName, 121) || null, p = await h.people.of(o.host, o.hostLogin, login);
  return { host: p?.id ?? null, hostName: p?.name ?? (o.host ? login : null), mine: !!p && p.id === h.me };
}
const unreadable = () => new SalesforceError("upstream", "could not read the bookings");
const tracksOf = (c: C) => sampleTracks(c.env.DEV_MOCK_TRACK);

// ── shaping Salesforce's answers ─────────────────────────────────────────────

async function shapeItem(o: Raw, h: Hosts): Promise<CalendarItem | null> {
  const source = CALENDAR_SOURCES.find((s) => s === o.source), id = rid(o.id), day = ymd(o.day), title = line(o.title, 200), key = line(o.key, 60);
  if (!source || ["google", "meeting", "away"].includes(source) || !id || !day || !title || !key) return null;
  const startsAt = time(o.startsAt), personId = rid(o.personId), lastDay = ymd(o.lastDay);
  return {
    key, source, id, title, startsAt, endsAt: startsAt ? time(o.endsAt) : null, day, lastDay: lastDay && lastDay > day ? lastDay : null, time: line(o.time, 120) || null, place: line(o.place, 200) || null,
    personId, person: personId ? line(o.person, 121) || null : null, how: isHow(o.how) ? o.how : null, status: status(o.status), track: isTrack(o.track) ? o.track : null, reason: line(o.reason, BOOKING_MAX.reason) || null,
    hostName: source === "booking" ? (await hostOf(o, h)).hostName : null,
  };
}
const some = async <T>(rows: Raw[], shape: (o: Raw) => Promise<T | null>): Promise<T[]> => (await Promise.all(rows.map(shape))).flatMap((x) => (x === null ? [] : [x as T]));
export async function shapeCalendar(raw: unknown, h: Hosts): Promise<CalendarData> {
  const o = obj(raw), today = ymd(o.today), from = ymd(o.from), to = ymd(o.to);
  if (!today || !from || !to || !Array.isArray(o.items)) throw unreadable();
  return { today, from, to, admin: o.admin === true, items: await some(list(o.items).slice(0, 2000), (i) => shapeItem(i, h)) };
}
async function shapeBooking(o: Raw, h: Hosts): Promise<StaffBooking | null> {
  const id = rid(o.id), kind = line(o.kind, BOOKING_MAX.name), startsAt = time(o.startsAt), s = status(o.status), minutes = o.minutes, personId = rid(o.personId), tracks = tracksIn(fromKept(o.track));
  if (!id || !kind || !s || (!startsAt && s !== "Asked" && s !== "Cancelled") || !tracks || !isHow(o.how) || typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 240 || typeof o.rev !== "string" || !REV.test(o.rev)) return null;
  return {
    id, rev: o.rev, personId, person: personId ? line(o.person, 121) || null : null, phone: personId ? line(o.phone, 40) || null : null, kind, tracks, how: o.how, link: zoomLink(o.link), startsAt, minutes,
    note: details(o.note, BOOKING_MAX.note), good: goodOf(o.good), status: s, cancelledBy: o.cancelledBy === "Member" || o.cancelledBy === "WCF" ? o.cancelledBy : null, askedOn: time(o.askedOn), ...(await hostOf(o, h)),
  };
}
export async function shapeBookings(raw: unknown, h: Hosts): Promise<StaffBookings> {
  const o = obj(raw);
  if (!Array.isArray(o.bookings)) throw unreadable();
  return { bookings: await some(list(o.bookings).slice(0, 1000), (b) => shapeBooking(b, h)) };
}
const whole = (x: unknown, least: number, most: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= least && x <= most ? x : null);
function shapeKind(o: Raw): StaffKind | null {
  const id = rid(o.id), name = line(o.name, BOOKING_MAX.name), minutes = whole(o.minutes, 5, 120), tracks = tracksIn(fromKept(o.track)), who = whoIn(fromKept(o.who));
  if (!id || !name || !minutes || !tracks || !who || !isHow(o.how) || typeof o.rev !== "string" || !REV.test(o.rev)) return null;
  return { id, rev: o.rev, name, about: line(o.about, BOOKING_MAX.about), tracks, who, how: o.how, minutes, on: o.on === true };
}
export function shapeSetup(raw: unknown): BookingSetup {
  const o = obj(raw);
  if (!Array.isArray(o.kinds) || !Array.isArray(o.closed) || !Array.isArray(o.tracks)) throw unreadable();
  return {
    admin: o.admin === true, tracks: o.tracks.filter(isTrack), kinds: list(o.kinds).slice(0, 100).flatMap((k) => shapeKind(k) ?? []),
    closed: list(o.closed).slice(0, 200).flatMap((x): ClosedTime[] => {
      const id = rid(x.id), startsAt = time(x.startsAt), endsAt = time(x.endsAt);
      return id && startsAt && endsAt ? [{ id, startsAt, endsAt, track: isTrack(x.track) ? x.track : null, reason: line(x.reason, BOOKING_MAX.reason) || null }] : [];
    }),
  };
}

// ── reading ──────────────────────────────────────────────────────────────────

const get = (c: C, path: string, query?: Record<string, string>) => apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/${path}`, query);
/** A stretch of days a page may ask for, or null. */
export const rangeIn = (from: string, to: string): { from: string; to: string } | null => (isDayText(from) && isDayText(to) && to >= from && daysBetween(from, to) < RANGE_MAX ? { from, to } : null);

bookings.get("/calendar/:from/:to", async (c) => {
  const r = rangeIn(c.req.param("from"), c.req.param("to"));
  if (!r) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await shapeCalendar(await (mock(c) ? sampleCalendar(tracksOf(c), r.from, r.to) : get(c, "calendar", r)), await hosts(c)));
  } catch (e) {
    return handleSfError(c, e);
  }
});
bookings.get("/", async (c) => {
  try {
    return c.json(await shapeBookings(await (mock(c) ? sampleBookings(tracksOf(c)) : get(c, "list")), await hosts(c)));
  } catch (e) {
    return handleSfError(c, e);
  }
});
bookings.get("/setup", async (c) => {
  try {
    return c.json(shapeSetup(mock(c) ? sampleSetup(tracksOf(c)) : await get(c, "setup")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

// ── changing ─────────────────────────────────────────────────────────────────

type Step = "kind" | "close" | "reopen" | "set" | "settle" | "cancel";
/** One change: sent, logged by its step, and put on WCF's Google calendar when it is something that shows there. */
async function save<T>(c: C, step: Step, id: string | null, body: Raw, shape: (raw: Raw) => T | Promise<T>): Promise<{ raw: Raw; now: T } | Response> {
  const s = c.get("session"), log = (outcome: "ok" | "denied" | "error", detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `booking.${step}`, recordId: id, outcome, detail });
  try {
    const raw = obj(await (mock(c) ? sampleStep(tracksOf(c), step, body) : apex<unknown>(c.env, s, "POST", `${PATH}/${step}`, undefined, body))), now = await shape(raw);
    await log("ok", step === "settle" ? String(body.status) : undefined);
    if (!mock(c) && step !== "kind" && step !== "settle") c.executionCtx.waitUntil(nudgeCalendar(c.env));
    return { raw, now };
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error";
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", code);
    return REASONS.includes(code) ? c.json({ error: code }, 409) : handleSfError(c, e);
  }
}
const only = (b: Raw | null, keys: string[]): b is Raw => !!b && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));
const bad = (c: C, error = "bad_request") => c.json({ error }, 400);

bookings.post("/kind", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["id", "rev", "name", "about", "tracks", "who", "how", "minutes", "on"])) return bad(c);
  const { id, rev, how, on } = b, tracks = tracksIn(b.tracks), who = whoIn(b.who), name = line(b.name, 1000), about = line(b.about, 1000), minutes = BOOKING_LENGTHS.find((m) => m === b.minutes);
  if ((id !== null && (typeof id !== "string" || !validId(c, id) || typeof rev !== "string" || !REV.test(rev))) || (id === null && rev !== null) || !name || name.length > BOOKING_MAX.name || about.length > BOOKING_MAX.about
    || !tracks || !who || !isHow(how) || typeof on !== "boolean" || !minutes) return bad(c);
  const r = await save(c, "kind", id, { id, rev, name, about: about || null, track: keptAs(tracks), who: keptAs(who), how, minutes, on }, shapeSetup);
  return r instanceof Response ? r : c.json(r.now);
});
bookings.post("/close", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["startsAt", "endsAt", "track", "reason"]) || !isMoment(b.startsAt) || !isMoment(b.endsAt) || (b.track !== null && !isTrack(b.track)) || typeof b.reason !== "string" || b.reason.length > BOOKING_MAX.reason) return bad(c);
  if (b.endsAt <= b.startsAt || Date.parse(b.endsAt) <= Date.now()) return bad(c, "bad_time");
  const r = await save(c, "close", null, { startsAt: b.startsAt, endsAt: b.endsAt, track: b.track, reason: line(b.reason, BOOKING_MAX.reason) || null }, shapeSetup);
  return r instanceof Response ? r : c.json({ ...r.now, booked: whole(r.raw.booked, 0, 5000) ?? 0 } satisfies ClosedSaved);
});
bookings.post("/reopen", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["id"]) || typeof b.id !== "string" || !validId(c, b.id)) return bad(c);
  const r = await save(c, "reopen", b.id, { id: b.id }, shapeSetup);
  return r instanceof Response ? r : c.json(r.now);
});

const NEWS: readonly BookingNews[] = ["set", "moved", "cancelled", "none"];
bookings.post("/:id/:step{set|settle|cancel}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), step = c.req.param("step") as "set" | "settle" | "cancel", b = await jsonObject(c);
  if (!validId(c, id) || !only(b, { set: ["rev", "startsAt", "host", "link"], settle: ["was", "status"], cancel: ["rev"] }[step]) || (step !== "settle" && (typeof b.rev !== "string" || !REV.test(b.rev)))) return bad(c);
  if (step === "settle" && (!status(b.was) || (b.status !== "Done" && b.status !== "Missed"))) return bad(c);
  const h = await hosts(c);
  let body: Raw = { id, ...b };
  if (step === "set") {
    if (!isMoment(b.startsAt) || typeof b.host !== "string" || !validId(c, b.host) || typeof b.link !== "string") return bad(c);
    if (Date.parse(b.startsAt) <= Date.now()) return bad(c, "bad_time");
    const who = await h.people.pick(b.host), link = zoomLink(b.link);
    if (!who) return bad(c, "not_theirs");
    if (b.link.trim() && !link) return bad(c, "bad_link");
    body = { id, rev: b.rev, startsAt: b.startsAt, host: who.key, login: who.login, link };
  }
  const r = await save(c, step, id, body, async (raw) => { const x = await shapeBooking(obj(raw.booking), h); if (!x) throw unreadable(); return x; });
  if (r instanceof Response) return r;
  const origin = mock(c) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN, news = NEWS.find((n) => n === r.raw.tell);
  const told: BookingTold = news ? await mailBooking(c.env, r.raw.email, bookingNote(news, r.now, origin)) : null;
  return c.json({ booking: r.now, told } satisfies StaffBookingSaved);
});
