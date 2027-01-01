// Everyone's hours, time away and staff meetings, on the Calendar page (/api/schedules; Seth, Dec 31 2026: "the ability for team room
// individuals to set their availability for front-end users And also set their work availability only visible to other backend users, and
// set their time for meetings, and set recurring meetings"). Apex WCF_AppSchedules; the sums about days are in src/lib/schedule.ts.
//
//   GET  /:from/:to         everything between two days, 400 at most
//   POST /hours   {work, book, takes, link}      one's own week
//   POST /away    {startsAt, endsAt, note}       POST /back {id}
//   POST /meeting {id, rev, …, instead}          (X-WCF-Save for a new one)
//   POST /skip    {id, rev, day}   /drop {id, rev}   /answer {id, says}
//
// For everyone with the staff app, class facilitators too. Whose something is comes from who signed in, never from the page
// (schedule-people.ts). A meeting's name, place, link and notes go only to whoever is in it, and to everyone for a meeting of everyone:
// anyone else learns that someone is busy then. Members get none of it but the parts of the week when calls are usually taken, and a
// first name once a time is set (member-booking.ts). No emails, no export, never an agent tool. The activity log gets the record and
// the step: never an hour, a title, a note or who is asked.

import { Hono } from "hono";
import { BOOKING_TRACKS, daysBetween, hoursProblem, isDayText, isMoment, isTrack } from "../src/lib/booking";
import { addDays } from "../src/lib/format";
import { SCHEDULE_MAX, datesOf, heldOn, isRepeats, meetingProblem, type Away, type Busy, type Instead, type Meeting, type MeetingForm, type Says, type Schedules } from "../src/lib/schedule";
import { isTrackKey } from "../src/lib/tracks";
import { zoomLink } from "../src/lib/training-sessions";
import { useMock } from "./data";
import { nudgeCalendar } from "./google-calendar";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { SalesforceError, apex } from "./salesforce";
import { SchedulePeople, scheduleKey, type Login } from "./schedule-people";
import { CLOCK, hoursOf, meetingTimes } from "./schedule-read";
import { sampleSchedules, sampleScheduleStep } from "./schedule-sample";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const schedules = new Hono<{ Bindings: Env; Variables: Vars }>();
schedules.use("*", requireSession, async (c, next) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  await next();
});

/** BUSY: how far ahead a meeting someone isn't in is worked out for whoever looks for a time. */
const PATH = "/schedules", RANGE_MAX = 400, BUSY_DAYS = 92, REV = /^[0-9a-f]{32}$/;
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["changed", "bad_time", "bad_link", "bad_hours", "bad_takes"];
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const mock = (c: C) => useMock(c.env, c.req.url);
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const time = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);

const says = (x: unknown): Says => (x === "yes" || x === "no" ? x : "-");

/** As one person may see it: other people's meetings are only the times those people are busy. */
export async function shapeSchedules(raw: unknown, people: SchedulePeople, me: string): Promise<Schedules> {
  const o = obj(raw), today = ymd(o.today), from = ymd(o.from), to = ymd(o.to);
  if (!today || !from || !to || !Array.isArray(o.staff) || !Array.isArray(o.schedules) || !Array.isArray(o.meetings)) throw new SalesforceError("upstream", "could not read the schedules");
  const logins = list(o.staff).slice(0, 500).flatMap((s): Login[] => { const id = rid(s.id), name = line(s.name, 121); return id && name ? [{ id, name, track: isTrackKey(s.track) ? s.track : null }] : []; });
  const all = people.everyone(logins), names = new Map(logins.map((l) => [l.id, l.name])), byKey = new Map(await Promise.all(all.map(async (p) => [await scheduleKey(p.id), p] as const)));
  const who = (key: unknown) => (typeof key === "string" ? byKey.get(key) : undefined);
  const kept = new Map(list(o.schedules).map((s) => [s.key, s]));
  const stretch = (x: Raw) => { const startsAt = time(x.startsAt), endsAt = time(x.endsAt); return startsAt && endsAt ? { startsAt, endsAt } : null; };
  const busy: Busy[] = [...list(o.busy).flatMap((x) => { const p = who(x.key), s = stretch(x); return p && s ? [{ who: p.id, ...s }] : []; }),
    // Salesforce knows a training session's login only: it is somebody's own while they are alone on it.
    ...list(o.sessions).flatMap((x) => { const on = all.filter((p) => p.login === x.login), s = stretch(x); return on.length === 1 && s ? [{ who: on[0].id, ...s }] : []; })];
  const until = addDays(from, BUSY_DAYS) < to ? addDays(from, BUSY_DAYS) : to, meetings: Meeting[] = [];
  for (const m of list(o.meetings).slice(0, 1000)) {
    const t = meetingTimes(m);
    if (!t || typeof m.rev !== "string" || !REV.test(m.rev)) continue;
    const host = await people.of(m.host, m.hostLogin, names.get(String(m.hostLogin)) ?? null), everyone = m.everyone === true, mine = host?.id === me;
    const asked = list(m.people).slice(0, 100).flatMap((x) => { const p = who(x.key); return p && p.id !== host?.id ? [{ id: p.id, name: p.name, says: says(x.says) }] : []; }), my = asked.find((p) => p.id === me);
    if (!mine && !everyone && !my) {
      const held = datesOf(t, from, until).map((d) => heldOn(t, d));
      for (const id of [host?.id, ...asked.filter((p) => p.says !== "no").map((p) => p.id)]) if (id) busy.push(...held.map((h) => ({ who: id, startsAt: h.startsAt, endsAt: h.endsAt })));
      continue;
    }
    meetings.push({
      ...t, rev: m.rev, link: zoomLink(m.link), notes: details(m.notes, SCHEDULE_MAX.notes), everyone, host: host?.id ?? null, hostName: host?.name ?? null, people: asked.sort((a, b) => a.name.localeCompare(b.name)),
      canChange: mine || o.admin === true, says: mine ? null : my?.says ?? "-",
    });
  }
  return {
    today, from, to, me, tracks: BOOKING_TRACKS.filter((t) => Array.isArray(o.tracks) && o.tracks.includes(t)),
    people: await Promise.all(all.map(async (p) => {
      const s = obj(kept.get(await scheduleKey(p.id)));
      return { id: p.id, name: p.name, track: p.track, work: hoursOf(s.work), book: hoursOf(s.book), takes: (Array.isArray(s.takes) ? s.takes : []).filter(isTrack), link: zoomLink(s.link) };
    })),
    away: list(o.away).slice(0, 1000).flatMap((x): Away[] => { const p = who(x.key), s = stretch(x), id = rid(x.id); return p && s && id ? [{ id, who: p.id, name: p.name, ...s, note: line(x.note, SCHEDULE_MAX.away) || null, mine: p.id === me }] : []; }),
    busy, closed: list(o.closed).slice(0, 200).flatMap((x) => { const s = stretch(x); return s ? [{ ...s, track: isTrack(x.track) ? x.track : null }] : []; }), meetings,
  };
}

schedules.get("/:from/:to", async (c) => {
  const from = c.req.param("from"), to = c.req.param("to"), s = c.get("session");
  if (!isDayText(from) || !isDayText(to) || to < from || daysBetween(from, to) >= RANGE_MAX) return c.json({ error: "bad_request" }, 400);
  try {
    const raw = mock(c) ? await sampleSchedules(c.env, SchedulePeople.meOf(s), from, to) : await apex<unknown>(c.env, s, "GET", `${PATH}/all`, { from, to });
    return c.json(await shapeSchedules(raw, await SchedulePeople.open(c.env), SchedulePeople.meOf(s)));
  } catch (e) {
    return handleSfError(c, e);
  }
});

// ── changing ─────────────────────────────────────────────────────────────────

type Step = "hours" | "away" | "back" | "meeting" | "skip" | "drop" | "answer";
/** One change, for whoever signed in. The page reads everything again after it. google: it may show on WCF's Google calendar. */
async function save(c: C, step: Step, id: string | null, body: Raw, google = false, once: string | null = null) {
  const s = c.get("session"), me = SchedulePeople.meOf(s), key = await scheduleKey(me);
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `schedule.${step}`, recordId, outcome, detail });
  try {
    const go = () => sampleScheduleStep(c.env, me, step, { key, ...body });
    const raw = obj(mock(c) ? await (once ? sampleOnce(`meeting:${me}`, once, go) : go()) : await apex<unknown>(c.env, s, "POST", `${PATH}/${step}`, undefined, { key, ...body }));
    if (raw.ok !== true) throw new SalesforceError("upstream", "could not read the answer");
    await log("ok", rid(raw.id) ?? id);
    if (google && !mock(c)) c.executionCtx.waitUntil(nudgeCalendar(c.env));
    return c.json({ ok: true });
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error";
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", id, code);
    return REASONS.includes(code) ? c.json({ error: code }, 409) : handleSfError(c, e);
  }
}
const only = (b: Raw | null, keys: string[]): b is Raw => !!b && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));
const bad = (c: C, error = "bad_request") => c.json({ error }, 400);
const typed = (x: unknown, most: number): string | null => (typeof x === "string" && x.length <= most ? x : null);

schedules.post("/hours", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["work", "book", "takes", "link"]) || !Array.isArray(b.work) || !Array.isArray(b.book) || !Array.isArray(b.takes) || !b.takes.every(isTrack) || new Set(b.takes).size !== b.takes.length || typedLink(b.link) === undefined) return bad(c);
  const work = hoursOf(b.work), book = hoursOf(b.book), link = typedLink(b.link);
  if (work.length !== b.work.length || book.length !== b.book.length || hoursProblem(work, 15) || hoursProblem(book, 15)) return bad(c, "bad_hours");
  if (link === null && b.link !== "") return bad(c, "bad_link");
  if ((book.length > 0) !== b.takes.length > 0) return bad(c, "bad_takes");
  return save(c, "hours", null, { work, book, takes: b.takes, link });
});
/** undefined: not even text. null: nothing typed, or not a link that joins a call. */
function typedLink(x: unknown): string | null | undefined { return typeof x !== "string" ? undefined : x.trim() ? zoomLink(x.trim()) : null; }

schedules.post("/away", requireAppWrite, async (c) => {
  const b = await jsonObject(c), note = typed(b?.note, SCHEDULE_MAX.away);
  if (!only(b, ["startsAt", "endsAt", "note"]) || !isMoment(b.startsAt) || !isMoment(b.endsAt) || note === null) return bad(c);
  if (b.endsAt <= b.startsAt || Date.parse(b.endsAt) <= Date.now()) return bad(c, "bad_time");
  return save(c, "away", null, { startsAt: b.startsAt, endsAt: b.endsAt, note: line(note, SCHEDULE_MAX.away) || null });
});
schedules.post("/back", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  return only(b, ["id"]) && typeof b.id === "string" && validId(c, b.id) ? save(c, "back", b.id, { id: b.id }) : bad(c);
});

schedules.post("/meeting", requireAppWrite, async (c) => {
  const b = await jsonObject(c), press = saveKey(c), instead = obj(b?.instead);
  if (!only(b, ["id", "rev", "title", "day", "start", "minutes", "repeats", "until", "place", "link", "notes", "everyone", "people", "instead"])) return bad(c);
  const fresh = b.id === null && b.rev === null && !!press, change = typeof b.id === "string" && validId(c, b.id) && typeof b.rev === "string" && REV.test(b.rev) && b.instead === null;
  const title = typed(b.title, SCHEDULE_MAX.title), place = typed(b.place, SCHEDULE_MAX.place), notes = typed(b.notes, SCHEDULE_MAX.notes), link = typedLink(b.link), { day, start, minutes, repeats, until, everyone } = b;
  const who = Array.isArray(b.people) && b.people.length <= SCHEDULE_MAX.people && b.people.every((p): p is string => typeof p === "string" && p.length <= 40) ? [...new Set(b.people)] : null;
  if ((!fresh && !change) || title === null || place === null || notes === null || link === undefined || !who || !isDayText(day) || typeof start !== "string" || !CLOCK.test(start) || typeof minutes !== "number" || !isRepeats(repeats) || (until !== "" && !isDayText(until)) || typeof everyone !== "boolean"
    || (b.instead !== null && !(only(instead, ["id", "rev", "day"]) && typeof instead.id === "string" && validId(c, instead.id) && typeof instead.rev === "string" && REV.test(instead.rev) && isDayText(instead.day)))) return bad(c);
  if (link === null && b.link !== "") return bad(c, "bad_link");
  const form: MeetingForm = { title: line(title, SCHEDULE_MAX.title), day, start, minutes, repeats, until: until as string, place, link: link ?? "", notes, everyone, people: who };
  if (meetingProblem(form)) return bad(c, "bad_time");
  const people = await SchedulePeople.open(c.env), asked = everyone ? [] : await Promise.all(who.map((id) => (validId(c, id) ? people.pick(id) : null)));
  if (asked.includes(null)) return bad(c);
  return save(c, "meeting", (b.id as string | null) ?? null, {
    id: b.id, rev: b.rev, title: form.title, day, start, minutes, repeats, until: repeats === "none" || !until ? null : until, place: line(place, SCHEDULE_MAX.place) || null, link, notes: details(notes, SCHEDULE_MAX.notes), everyone,
    people: asked, instead: b.instead === null ? null : (instead as unknown as Instead), saveKey: fresh ? press : null,
  }, true, fresh ? press : null);
});
schedules.post("/:step{skip|drop|answer}", requireAppWrite, async (c) => {
  const step = c.req.param("step") as "skip" | "drop" | "answer", b = await jsonObject(c);
  if (!only(b, { skip: ["id", "rev", "day"], drop: ["id", "rev"], answer: ["id", "says"] }[step]) || typeof b.id !== "string" || !validId(c, b.id)) return bad(c);
  if (step === "answer" ? b.says !== "yes" && b.says !== "no" : typeof b.rev !== "string" || !REV.test(b.rev) || (step === "skip" && !isDayText(b.day))) return bad(c);
  return save(c, step, b.id, b, step !== "answer");
});
