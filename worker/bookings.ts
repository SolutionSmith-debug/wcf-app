// The Calendar page's own records (/api/bookings; Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for back
// office"): what members booked, and what can be booked when. WCF's Google calendar is google-calendar.ts, so trouble with one never
// hides the other.
//
//   GET  /calendar/:from/:to   bookings, class nights, WCF events, training sessions and closed times, 62 days at most
//   GET  /                     bookings to come, to settle, and lately settled
//   GET  /setup                the kinds of booking and the closed times
//   POST /kind {id, rev, …}    add or change a kind (admins)
//   POST /close {startsAt, endsAt, track, reason}   POST /reopen {id}
//   POST /:id/settle {was, status}   /:id/move {was, startsAt}   /:id/cancel {}
//
// Runs as the signed-in staff member through WCF_AppBookings, which alone decides whose bookings they work with. The class facilitator
// track has none, and nobody gets their own. When WCF moves or cancels one, the person gets an email only while BOOKING_MAIL is "1":
// the page says what became of it, so staff know whether to call. That address never goes to the browser. The activity log gets the
// record and the step: never a name, a time, a note or a reason. Never an agent tool, no export.

import { Hono } from "hono";
import {
  BOOKING_LENGTHS, BOOKING_MAX, BOOKING_STATUSES, CALENDAR_SOURCES, hoursProblem, isDayText, isHow, isMoment, isTrack, isWho, daysBetween,
  type BookingSetup, type BookingTold, type CalendarData, type CalendarItem, type ClosedSaved, type ClosedTime, type Hours, type StaffBooking, type StaffBookings, type StaffBookingSaved, type StaffKind,
} from "../src/lib/booking";
import { zoomLink } from "../src/lib/training-sessions";
import { bookingNote, mailBooking } from "./booking-mail";
import { sampleBookings, sampleCalendar, sampleSetup, sampleStep, sampleTracks } from "./booking-sample";
import { useMock } from "./data";
import { nudgeCalendar } from "./google-calendar";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const bookings = new Hono<{ Bindings: Env; Variables: Vars }>();
bookings.use("*", requireSession, async (c, next) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  await next();
});

const PATH = "/bookings", RANGE_MAX = 62;
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["changed", "not_yet", "taken", "bad_time", "bad_link", "bad_hours", "same_name"];
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const mock = (c: C) => useMock(c.env, c.req.url);
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x) || /^701SAMPLE\d{7}$/.test(x)) ? x : null);
const time = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);
const status = (x: unknown) => BOOKING_STATUSES.find((s) => s === x) ?? null;
const unreadable = () => new SalesforceError("upstream", "could not read the bookings");
const tracksOf = (c: C) => sampleTracks(c.env.DEV_MOCK_TRACK);

// ── shaping Salesforce's answers ─────────────────────────────────────────────

function shapeItem(o: Raw): CalendarItem | null {
  const source = CALENDAR_SOURCES.find((s) => s === o.source), id = rid(o.id), day = ymd(o.day), title = line(o.title, 200), key = line(o.key, 60);
  if (!source || source === "google" || !id || !day || !title || !key) return null;
  const startsAt = time(o.startsAt), personId = rid(o.personId), lastDay = ymd(o.lastDay);
  return {
    key, source, id, title, startsAt, endsAt: startsAt ? time(o.endsAt) : null, day, lastDay: lastDay && lastDay > day ? lastDay : null, time: line(o.time, 120) || null, place: line(o.place, 200) || null,
    personId, person: personId ? line(o.person, 121) || null : null, how: isHow(o.how) ? o.how : null, status: status(o.status), track: isTrack(o.track) ? o.track : null, reason: line(o.reason, BOOKING_MAX.reason) || null,
  };
}
export function shapeCalendar(raw: unknown): CalendarData {
  const o = obj(raw), today = ymd(o.today), from = ymd(o.from), to = ymd(o.to);
  if (!today || !from || !to || !Array.isArray(o.items)) throw unreadable();
  return { today, from, to, admin: o.admin === true, items: list(o.items).slice(0, 2000).flatMap((i) => shapeItem(i) ?? []) };
}
function shapeBooking(o: Raw): StaffBooking | null {
  const id = rid(o.id), kind = line(o.kind, BOOKING_MAX.name), startsAt = time(o.startsAt), s = status(o.status), minutes = o.minutes, personId = rid(o.personId);
  if (!id || !kind || !startsAt || !s || !isTrack(o.track) || !isHow(o.how) || typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 240) return null;
  return {
    id, personId, person: personId ? line(o.person, 121) || null : null, phone: personId ? line(o.phone, 40) || null : null, kind, track: o.track, how: o.how, link: zoomLink(o.link), startsAt, minutes,
    note: details(o.note, BOOKING_MAX.note), status: s, cancelledBy: o.cancelledBy === "Member" || o.cancelledBy === "WCF" ? o.cancelledBy : null, bookedOn: time(o.bookedOn),
  };
}
export function shapeBookings(raw: unknown): StaffBookings {
  const o = obj(raw);
  if (!Array.isArray(o.bookings)) throw unreadable();
  return { bookings: list(o.bookings).slice(0, 1000).flatMap((b) => shapeBooking(b) ?? []) };
}
const hoursOf = (x: unknown): Hours[] => list(x).slice(0, BOOKING_MAX.windows).flatMap((h) => {
  const { day, from, to } = h;
  return typeof day === "number" && day >= 1 && day <= 7 && typeof from === "string" && typeof to === "string" && /^\d{2}:\d{2}$/.test(from) && /^\d{2}:\d{2}$/.test(to) ? [{ day, from, to }] : [];
});
const whole = (x: unknown, least: number, most: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= least && x <= most ? x : null);
function shapeKind(o: Raw): StaffKind | null {
  const id = rid(o.id), name = line(o.name, BOOKING_MAX.name), minutes = whole(o.minutes, 5, 120);
  if (!id || !name || !minutes || !isTrack(o.track) || !isWho(o.who) || !isHow(o.how) || typeof o.rev !== "string" || !/^[0-9a-f]{32}$/.test(o.rev)) return null;
  return { id, rev: o.rev, name, about: line(o.about, BOOKING_MAX.about), track: o.track, who: o.who, how: o.how, link: zoomLink(o.link) ?? "", minutes, hours: hoursOf(o.hours), notice: whole(o.notice, 0, BOOKING_MAX.notice) ?? 24, ahead: whole(o.ahead, 1, BOOKING_MAX.ahead) ?? 14, on: o.on === true };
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
    return c.json(shapeCalendar(mock(c) ? sampleCalendar(tracksOf(c), r.from, r.to) : await get(c, "calendar", r)));
  } catch (e) {
    return handleSfError(c, e);
  }
});
bookings.get("/", async (c) => {
  try {
    return c.json(shapeBookings(mock(c) ? sampleBookings(tracksOf(c)) : await get(c, "list")));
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

type Step = "kind" | "close" | "reopen" | "settle" | "cancel" | "move";
/** One change: sent, logged by its step, and put on WCF's Google calendar when it is something that shows there. */
async function save<T>(c: C, step: Step, id: string | null, body: Raw, shape: (raw: Raw) => T): Promise<{ raw: Raw; now: T } | Response> {
  const s = c.get("session"), log = (outcome: "ok" | "denied" | "error", detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `booking.${step}`, recordId: id, outcome, detail });
  try {
    const raw = obj(mock(c) ? sampleStep(tracksOf(c), step, body) : await apex<unknown>(c.env, s, "POST", `${PATH}/${step}`, undefined, body)), now = shape(raw);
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
  if (!only(b, ["id", "rev", "name", "about", "track", "who", "how", "link", "minutes", "hours", "notice", "ahead", "on"])) return bad(c);
  const { id, rev, track, who, how, on } = b, name = line(b.name, 1000), about = line(b.about, 1000), minutes = BOOKING_LENGTHS.find((m) => m === b.minutes), notice = whole(b.notice, 0, BOOKING_MAX.notice), ahead = whole(b.ahead, 1, BOOKING_MAX.ahead);
  if ((id !== null && (typeof id !== "string" || !validId(c, id) || typeof rev !== "string" || !/^[0-9a-f]{32}$/.test(rev))) || (id === null && rev !== null) || !name || name.length > BOOKING_MAX.name || about.length > BOOKING_MAX.about
    || !isTrack(track) || !isWho(who) || !isHow(how) || typeof on !== "boolean" || !minutes || notice === null || !ahead || !Array.isArray(b.hours)) return bad(c);
  const hours = hoursOf(b.hours);
  if (hours.length !== b.hours.length || hoursProblem(hours, minutes) || (on && !hours.length)) return bad(c, "bad_hours");
  const link = how === "zoom" ? zoomLink(b.link) : null;
  if (how === "zoom" && !link) return bad(c, "bad_link");
  const r = await save(c, "kind", id, { id, rev, name, about: about || null, track, who, how, link, minutes, hours, notice, ahead, on }, shapeSetup);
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

const saved = (raw: Raw): StaffBooking => { const b = shapeBooking(obj(raw.booking)); if (!b) throw unreadable(); return b; };
bookings.post("/:id/:step{settle|cancel|move}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), step = c.req.param("step") as "settle" | "cancel" | "move", b = await jsonObject(c);
  if (!validId(c, id) || !only(b, { settle: ["was", "status"], cancel: [], move: ["was", "startsAt"] }[step])) return bad(c);
  if (step === "settle" && (!status(b.was) || (b.status !== "Done" && b.status !== "Missed"))) return bad(c);
  if (step === "move" && (!isMoment(b.was) || !isMoment(b.startsAt) || Date.parse(b.startsAt) <= Date.now())) return bad(c, "bad_time");
  const r = await save(c, step, id, { id, ...b }, saved);
  if (r instanceof Response) return r;
  const origin = mock(c) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN;
  const told: BookingTold = r.raw.tell === true ? await mailBooking(c.env, r.raw.email, bookingNote(step === "move" ? "wcf_moved" : "wcf_cancelled", r.now, origin)) : null;
  return c.json({ booking: r.now, told } satisfies StaffBookingSaved);
});
