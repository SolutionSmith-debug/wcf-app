// "Book a time" on the member side: /api/member/booking (Seth, Dec 31 2026: "Members should be able to request a booking with general
// times that work best for them, and then back office personnel can select if/when they're going to meet, and at that point the member
// will then see who they're booked with by the first name"). Everyone with an account. Data from the Apex class WCF_MemberBookings, run by
// the member service user.
//
//   GET  /                          what they can ask for, what waits and what is set
//   POST /            {kind, good, note}        (X-WCF-Save: the key of this press)
//   POST /:ref/again  {was, good, note}         other times for one of theirs
//   POST /:ref/cancel {}
//   GET  /:ref/wcf-booking.ics      one that is set, for their own calendar
//
// The member side's rules: the Contact comes only from the session, everything is named by a sealed ref made for this member, and every
// answer must name that same Contact. A member never learns who else asked, why no time works, anyone's hours, or who takes calls: only
// which parts of the week usually have someone, and the first name of whoever takes theirs once it is set. A watch phrase in the note
// only shows the writer the crisis lines. The log gets the step only: never the kind, the times or the note. Off unless MEMBER_BOOKING
// is "1". No email here: they get one when staff act (bookings.ts). Never an agent tool.

import { Hono } from "hono";
import { BOOKING_MAX, fromKept, goodIn, inTurn, isHow, isMoment, isTrack, tracksIn, type BookingHow, type MemberBooking, type MemberBookings, type MemberBookingSaved, type MemberBookingState, type MemberKind } from "../src/lib/booking";
import { usualParts } from "../src/lib/schedule";
import { zoomLink } from "../src/lib/training-sessions";
import { bookingOpen } from "./booking-open";
import { sampleAgain, sampleAsk, sampleCancel, sampleMine } from "./booking-sample";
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
import { SchedulePeople } from "./schedule-people";
import { goodOf, hoursOf } from "./schedule-read";
import type { Env, MemberVars } from "./types";

export const BOOKING_BASE = "/services/apexrest/wcfmemberbookings/v1";
const WRITES: Limit = { free: 20, capS: 900 };
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/, SAMPLE = /^a0XSAMPLE[0-9]{7}$/;
const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (ID.test(x) || (sample && SAMPLE.test(x)));
const minutes = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 5 && x <= 120 ? x : null);

interface Row { id: string; kindId: string; name: string; how: BookingHow; state: MemberBookingState; startsAt: string | null; minutes: number; good: string[]; link: string | null; note: string | null; raw: Record<string, unknown> }
const STATES: Record<string, MemberBookingState> = { Asked: "asked", Booked: "set", Cancelled: "off" };
function rowsOf(raw: Record<string, unknown>, sample: boolean): Row[] {
  return list(raw.bookings).slice(0, 50).flatMap((b) => {
    const name = line(b.name, BOOKING_MAX.name), long = minutes(b.minutes), state = STATES[String(b.status)], startsAt = isMoment(b.startsAt) ? b.startsAt : null;
    if (!idIn(b.id, sample) || !idIn(b.kindId, sample) || !name || !isHow(b.how) || !state || (state === "set" && !startsAt) || !long) return [];
    return [{ id: b.id, kindId: b.kindId, name, how: b.how, state, startsAt: state === "asked" ? null : startsAt, minutes: long, good: goodOf(b.good), link: state === "set" ? zoomLink(b.link) : null, note: details(b.note, BOOKING_MAX.note), raw: b }];
  });
}
async function shape(env: Env, contactId: string, raw: Record<string, unknown>, sample: boolean): Promise<MemberBookings> {
  if (!Array.isArray(raw.kinds) || !Array.isArray(raw.bookings) || !Array.isArray(raw.hosts)) throw new SalesforceError("upstream", "could not read the bookings");
  const rows = rowsOf(raw, sample), open = new Set(rows.filter((b) => b.state !== "off").map((b) => b.kindId)), people = await SchedulePeople.open(env);
  const hosts = list(raw.hosts).slice(0, 500).filter((h) => people.here(h.key)).map((h) => ({ takes: (Array.isArray(h.takes) ? h.takes : []).filter(isTrack), hours: hoursOf(h.hours) }));
  const kinds = await Promise.all(list(raw.kinds).slice(0, 50).flatMap((k) => {
    const name = line(k.name, BOOKING_MAX.name), long = minutes(k.minutes), tracks = tracksIn(fromKept(k.track)), { id, how } = k;
    if (!idIn(id, sample) || !name || !isHow(how) || !tracks || !long) return [];
    return [bookingKindRef(env, contactId, id).then((ref): MemberKind => ({ ref, name, about: line(k.about, BOOKING_MAX.about) || null, how, minutes: long, asked: open.has(id), usual: usualParts(hosts, tracks, long) }))];
  }));
  const bookings = await Promise.all(rows.map(async (b): Promise<MemberBooking> => ({
    ref: await bookingRef(env, contactId, b.id, b.kindId), name: b.name, how: b.how, state: b.state, startsAt: b.startsAt, minutes: b.minutes, good: b.good,
    who: b.state === "set" ? await people.first(b.raw.host, b.raw.hostLogin, line(b.raw.hostFirst, 40) || null) : null, joinUrl: b.link, note: b.note,
  })));
  return { kinds, bookings: bookings.sort(inTurn) };
}

/** Salesforce said no for a reason the member can act on. */
class No extends Error { constructor(public code: string) { super(code); } }
const no = (code: string): Error => new No(code);
const REASONS = ["closed", "no_phone", "already", "enough", "changed", "started"];

async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.ok) return mustBeFor(await res.json(), contactId);
  const code = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
  if (res.status === 409 && typeof code === "string" && REASONS.includes(code)) throw new No(code);
  throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : "upstream", `booking ${res.status}`);
}
const mine = async (env: Env, contactId: string) => answer(await serviceFetch(env, "/mine", { base: BOOKING_BASE, query: { contact: contactId } }), contactId);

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
    return c.json(await shape(c.env, id, await (mock(c) ? sampleMine(id) : mine(c.env, id)), mock(c)));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

/** One change: slowed down, sent, and logged by its step. The calendar only changes with one that was set. */
async function change(c: MC, step: "ask" | "again" | "cancel", body: Record<string, unknown>, sample: (contactId: string) => Promise<Record<string, unknown>>) {
  const m = c.get("member"), w = mock(c) ? 0 : await slowDown(c.env, "booking", m.memberId, WRITES);
  if (w) return wait(c, w);
  let raw: Record<string, unknown>, now: MemberBookings;
  try {
    raw = mock(c) ? await sample(m.contactId) : await answer(await serviceFetch(c.env, `/${step}`, { base: BOOKING_BASE, body: { contact: m.contactId, ...body } }), m.contactId);
    now = await shape(c.env, m.contactId, raw, mock(c));
  } catch (e) {
    if (e instanceof No) await log(c, `member.booking.${step}`, m.contactId, "denied", e.code);
    return trouble(c, step, e);
  }
  await log(c, `member.booking.${step}`, m.contactId, "ok");
  if (!mock(c) && step !== "ask") c.executionCtx.waitUntil(nudgeCalendar(c.env));
  return c.json({ ...now, support: raw.support === true } satisfies MemberBookingSaved);
}
/** What they picked and wrote, or null. */
function said(b: Record<string, unknown>): { good: string[]; note: string | null } | null {
  const good = goodIn(b.good);
  return good && typeof b.note === "string" && b.note.length <= BOOKING_MAX.note ? { good, note: details(b.note, BOOKING_MAX.note) } : null;
}

memberBooking.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c), key = saveKey(c), m = c.get("member"), what = only(b, ["kind", "good", "note"]) ? said(b) : null;
  if (!b || !key || !what) return c.json({ error: "bad_request" }, 400);
  const kind = await openBookingKindRef(c.env, m.contactId, b.kind);
  if (!kind) return c.json({ error: "not_found" }, 404);
  return change(c, "ask", { kind: kind.id, ...what, saveKey: key }, (id) => sampleOnce(`booking:${id}`, key, () => sampleAsk(id, kind.id, what.good, what.note, no)));
});
memberBooking.post("/:ref/:step{again|cancel}", requireAppWrite, async (c) => {
  const again = c.req.param("step") === "again", b = await jsonObject(c), m = c.get("member"), what = again && only(b, ["was", "good", "note"]) ? said(b) : null;
  if (again ? !what || (b!.was !== null && !isMoment(b!.was)) : !only(b, [])) return c.json({ error: "bad_request" }, 400);
  const held = await openBookingRef(c.env, m.contactId, c.req.param("ref"));
  if (!held) return c.json({ error: "not_found" }, 404);
  if (!what) return change(c, "cancel", { id: held.id }, (id) => sampleCancel(id, held.id, no));
  const was = b!.was as string | null;
  return change(c, "again", { id: held.id, was, ...what }, (id) => sampleAgain(id, held.id, was, what.good, what.note, no));
});

/** Neutral words: the file may land on a calendar other people see. */
memberBooking.get("/:ref/wcf-booking.ics", async (c) => {
  const m = c.get("member"), held = await openBookingRef(c.env, m.contactId, c.req.param("ref"));
  if (!held) return c.json({ error: "not_found" }, 404);
  try {
    const b = rowsOf(await (mock(c) ? sampleMine(m.contactId) : mine(c.env, m.contactId)), mock(c)).find((x) => x.id === held.id && x.state === "set");
    if (!b?.startsAt) return c.json({ error: "not_found" }, 404);
    // The same booking keeps the same id, so adding the file again after a move changes it instead of doubling it.
    const uid = (await mac(memberKey(c.env), "calendar", `${m.contactId}\nbooking\n${b.id}`)).slice(0, 32), page = `${origin(c)}/member/book`, stamp = icsStamp(Date.now());
    const ics = icsFile(["BEGIN:VEVENT", `UID:${uid}@wcf-app`, `DTSTAMP:${stamp}`, `DTSTART:${icsStamp(Date.parse(b.startsAt))}`, `DURATION:PT${b.minutes}M`, "SUMMARY:Call with WCF",
      `DESCRIPTION:${icsText(`Warriors Choice Foundation. ${b.how === "zoom" ? "On Zoom. The link is on this page" : "WCF calls you. For another time, or to cancel"}: ${page}`)}`, `URL:${page}`, "END:VEVENT"]);
    return c.body(ics, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="wcf-booking.ics"' });
  } catch (e) {
    return trouble(c, "calendar", e);
  }
});
