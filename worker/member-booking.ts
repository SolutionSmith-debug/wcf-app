// "Book a time" on the member side: /api/member/booking (Seth, Dec 31 2026: "Add scheduler function for users"). Everyone with an
// account. Data from the Apex class WCF_MemberBookings, run by the member service user; WCF_Bookings there says which times are open.
//
//   GET  /                          what they can book, and what they have booked
//   POST /times       {kind} or {booking}   the open times: for a new one, or to move one they have
//   POST /            {kind, startsAt, note}   (X-WCF-Save: the key of this press)
//   POST /:ref/move   {startsAt}
//   POST /:ref/cancel {}
//   GET  /:ref/wcf-booking.ics      one of theirs, for their own calendar
//
// The member side's rules: the Contact comes only from the session, everything is named by a sealed ref made for this member, and every
// answer must name that same Contact. A member never learns who else booked, why a time isn't open, or who at WCF will call. A watch
// phrase in the note only shows the writer the crisis lines. The log gets the step only: never the kind, the time or the note. Off
// unless MEMBER_BOOKING is "1". Emails only while BOOKING_MAIL is "1". Never an agent tool.

import { Hono } from "hono";
import { BOOKING_MAX, isHow, isMoment, type BookingHow, type MemberBooking, type MemberBookings, type MemberBookingSaved, type MemberKind } from "../src/lib/booking";
import { zoomLink } from "../src/lib/training-sessions";
import { bookingNote, mailBooking } from "./booking-mail";
import { bookingOpen } from "./booking-open";
import { sampleBook, sampleCancel, sampleMine, sampleMove, sampleTimes } from "./booking-sample";
import { useMock } from "./data";
import { nudgeCalendar } from "./google-calendar";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { bookingKindRef, bookingRef, openBookingKindRef, openBookingRef } from "./handler-data";
import { icsFile, icsStamp, icsText } from "./ics";
import { mac } from "./crypto";
import { log, noInput, origin, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch } from "./member-data";
import { details, line, list } from "./member-events";
import { memberKey, slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";

export const BOOKING_BASE = "/services/apexrest/wcfmemberbookings/v1";
/** Reading times is a call to Salesforce too, so both are slowed down when a page asks far more than a person would. */
const WRITES: Limit = { free: 20, capS: 900 }, READS: Limit = { free: 80, capS: 300 };
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/, SAMPLE = /^a0XSAMPLE[0-9]{7}$/;
const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (ID.test(x) || (sample && SAMPLE.test(x)));
const minutes = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 5 && x <= 120 ? x : null);

interface Row { id: string; kindId: string; name: string; how: BookingHow; startsAt: string; minutes: number; off: boolean; link: string | null; note: string | null }
function rowsOf(raw: Record<string, unknown>, sample: boolean): Row[] {
  return list(raw.bookings).slice(0, 50).flatMap((b) => {
    const name = line(b.name, BOOKING_MAX.name), long = minutes(b.minutes);
    if (!idIn(b.id, sample) || !idIn(b.kindId, sample) || !name || !isHow(b.how) || !isMoment(b.startsAt) || !long) return [];
    return [{ id: b.id, kindId: b.kindId, name, how: b.how, startsAt: b.startsAt, minutes: long, off: b.off === true, link: b.off === true ? null : zoomLink(b.link), note: details(b.note, BOOKING_MAX.note) }];
  });
}
async function shape(env: Env, contactId: string, raw: Record<string, unknown>, sample: boolean): Promise<MemberBookings> {
  if (!Array.isArray(raw.kinds) || !Array.isArray(raw.bookings)) throw new SalesforceError("upstream", "could not read the bookings");
  const rows = rowsOf(raw, sample), held = new Set(rows.filter((b) => !b.off).map((b) => b.kindId));
  const kinds = await Promise.all(list(raw.kinds).slice(0, 50).flatMap((k) => {
    const name = line(k.name, BOOKING_MAX.name), long = minutes(k.minutes), { id, how } = k;
    if (!idIn(id, sample) || !name || !isHow(how) || !long) return [];
    return [bookingKindRef(env, contactId, id).then((ref): MemberKind => ({ ref, name, about: line(k.about, BOOKING_MAX.about) || null, how, minutes: long, booked: held.has(id) }))];
  }));
  const bookings = await Promise.all(rows.map(async (b): Promise<MemberBooking> =>
    ({ ref: await bookingRef(env, contactId, b.id, b.kindId), name: b.name, how: b.how, startsAt: b.startsAt, minutes: b.minutes, off: b.off, joinUrl: b.link, note: b.note })));
  return { kinds, bookings };
}

/** Salesforce said no for a reason the member can act on. */
class No extends Error { constructor(public code: string) { super(code); } }
const no = (code: string): Error => new No(code);
const REASONS = ["closed", "no_phone", "already", "enough", "taken", "changed", "started"];

async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.ok) return mustBeFor(await res.json(), contactId);
  const code = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
  if (res.status === 409 && typeof code === "string" && REASONS.includes(code)) throw new No(code);
  throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : "upstream", `booking ${res.status}`);
}
const ask = async (env: Env, contactId: string, path: string, query: Record<string, string> = {}) =>
  answer(await serviceFetch(env, `/${path}`, { base: BOOKING_BASE, query: { contact: contactId, ...query } }), contactId);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof No) return c.json({ error: `booking_${e.code}` }, 409);
  if (e instanceof SalesforceError && e.code === "not_found") return c.json({ error: "not_found" }, 404);
  console.error(`member_booking_${what}_failed`, sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

export const memberBooking = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberBooking.use("*", requireMember, noInput, async (c, next) => {
  if (!bookingOpen(c.env, c.req.url)) return c.json({ error: "not_open" }, 404);
  await next();
});
const mock = (c: MC) => useMock(c.env, c.req.url);
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();

memberBooking.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shape(c.env, id, mock(c) ? sampleMine(id) : await ask(c.env, id, "mine"), mock(c)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

memberBooking.post("/times", requireAppWrite, async (c) => {
  const m = c.get("member"), b = await jsonObject(c);
  if (!only(b, ["kind"]) && !only(b, ["booking"])) return c.json({ error: "bad_request" }, 400);
  const held = "booking" in b ? await openBookingRef(c.env, m.contactId, b.booking) : null, kindId = held ? held.kindId : (await openBookingKindRef(c.env, m.contactId, b.kind))?.id;
  if (!kindId) return c.json({ error: "not_found" }, 404);
  const w = mock(c) ? 0 : await slowDown(c.env, "booking-times", m.memberId, READS);
  if (w) return wait(c, w);
  try {
    const raw = mock(c) ? sampleTimes(m.contactId, kindId, held?.id ?? null, no) : await ask(c.env, m.contactId, "times", { kind: kindId, ...(held ? { moving: held.id } : {}) });
    if (!Array.isArray(raw.times)) throw new SalesforceError("upstream", "could not read the times");
    return c.json({ times: raw.times.filter(isMoment).slice(0, 5000) });
  } catch (e) {
    return trouble(c, "times", e);
  }
});

/** One change: slowed down, sent, logged by its step, and then an email if WCF has those on. */
async function change(c: MC, step: "book" | "move" | "cancel", body: Record<string, unknown>, sample: (contactId: string) => Record<string, unknown>) {
  const m = c.get("member"), w = mock(c) ? 0 : await slowDown(c.env, "booking", m.memberId, WRITES);
  if (w) return wait(c, w);
  let raw: Record<string, unknown>, now: MemberBookings;
  try {
    raw = mock(c) ? sample(m.contactId) : await answer(await serviceFetch(c.env, `/${step}`, { base: BOOKING_BASE, body: { contact: m.contactId, ...body } }), m.contactId);
    now = await shape(c.env, m.contactId, raw, mock(c));
  } catch (e) {
    if (e instanceof No) await log(c, `member.booking.${step}`, m.contactId, "denied", e.code);
    return trouble(c, step, e);
  }
  await log(c, `member.booking.${step}`, m.contactId, "ok");
  const saved = rowsOf(raw, mock(c)).find((b) => b.id === raw.saved && !b.off);
  const told = saved && step !== "cancel" ? await mailBooking(c.env, raw.email, bookingNote(step === "book" ? "booked" : "moved", saved, origin(c))) : null;
  if (!mock(c)) c.executionCtx.waitUntil(nudgeCalendar(c.env));
  return c.json({ ...now, support: raw.support === true, mailed: told === "sent" } satisfies MemberBookingSaved);
}

memberBooking.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c), key = saveKey(c), m = c.get("member");
  if (!only(b, ["kind", "startsAt", "note"]) || !key || !isMoment(b.startsAt) || typeof b.note !== "string" || b.note.length > BOOKING_MAX.note) return c.json({ error: "bad_request" }, 400);
  const kind = await openBookingKindRef(c.env, m.contactId, b.kind);
  if (!kind) return c.json({ error: "not_found" }, 404);
  const { startsAt } = b, note = details(b.note, BOOKING_MAX.note);
  return change(c, "book", { kind: kind.id, startsAt, note, saveKey: key }, (id) => sampleOnce(`booking:${id}`, key, () => sampleBook(id, kind.id, startsAt, note, no)));
});
memberBooking.post("/:ref/:step{move|cancel}", requireAppWrite, async (c) => {
  const step = c.req.param("step") as "move" | "cancel", b = await jsonObject(c), m = c.get("member");
  if (!only(b, step === "move" ? ["startsAt"] : [])) return c.json({ error: "bad_request" }, 400);
  const at = b.startsAt;
  if (step === "move" && !isMoment(at)) return c.json({ error: "bad_request" }, 400);
  const held = await openBookingRef(c.env, m.contactId, c.req.param("ref"));
  if (!held) return c.json({ error: "not_found" }, 404);
  return step === "move" ? change(c, step, { id: held.id, startsAt: at }, (id) => sampleMove(id, held.id, at as string, no)) : change(c, step, { id: held.id }, (id) => sampleCancel(id, held.id, no));
});

/** Neutral words: the file may land on a calendar other people see. */
memberBooking.get("/:ref/wcf-booking.ics", async (c) => {
  const m = c.get("member"), held = await openBookingRef(c.env, m.contactId, c.req.param("ref"));
  if (!held) return c.json({ error: "not_found" }, 404);
  try {
    const b = rowsOf(mock(c) ? sampleMine(m.contactId) : await ask(c.env, m.contactId, "mine"), mock(c)).find((x) => x.id === held.id && !x.off);
    if (!b) return c.json({ error: "not_found" }, 404);
    // The same booking keeps the same id, so adding the file again after a move changes it instead of doubling it.
    const uid = (await mac(memberKey(c.env), "calendar", `${m.contactId}\nbooking\n${b.id}`)).slice(0, 32), page = `${origin(c)}/member/book`, stamp = icsStamp(Date.now());
    const ics = icsFile(["BEGIN:VEVENT", `UID:${uid}@wcf-app`, `DTSTAMP:${stamp}`, `DTSTART:${icsStamp(Date.parse(b.startsAt))}`, `DURATION:PT${b.minutes}M`, "SUMMARY:Call with WCF",
      `DESCRIPTION:${icsText(`Warriors Choice Foundation. ${b.how === "zoom" ? "On Zoom. The link is on this page" : "WCF calls you. To move or cancel"}: ${page}`)}`, `URL:${page}`, "END:VEVENT"]);
    return c.body(ics, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="wcf-booking.ics"' });
  } catch (e) {
    return trouble(c, "calendar", e);
  }
});
