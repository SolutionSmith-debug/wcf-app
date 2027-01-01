// WCF's Google calendar in the Team Room (Seth, Dec 31 2026: "Google calendar for back office"; asked which account holds the calendar
// staff should see: "There isn't one yet"). So the app makes one, "WCF Team Room", in the WCF Google account an admin connects, and staff
// put it on their own phones from Google.
//
//   GET  /api/google-calendar/events/:from/:to    what people added to it, 62 days at most
//   POST /api/google-calendar/events              add something   (X-WCF-Save: the key of this press)
//   POST /api/google-calendar/events/:id          change it       {etag, …}
//   POST /api/google-calendar/events/:id/remove   take it off     {etag}
//   GET  /api/google-calendar/setup               is it connected (admins)
//   POST /api/google-calendar/setup/connect | /disconnect
//   GET  /auth/google-calendar                    Google sends an admin back here
//
// The app asks Google for one permission, calendar.app.created: it can use the calendars it made itself and can't see anyone's own. The
// connection's key is in D1, encrypted (app_state), with the calendar's address there. What the app puts on it (bookings, class nights, WCF
// events, training sessions, meetings of everyone, closed times) comes from Salesforce, WCF_Bookings.forGoogle: what and when, never who, because people outside
// the Team Room may have it on their phones. It goes one way: Google never opens or closes a time to book, and someone changing one of the
// app's own lines there finds it put right within the hour. Google emails nobody (sendUpdates=none).
//
// Everyone with the staff app but the class facilitator track; if Salesforce can't say who someone is, the answer is no. The activity log
// gets the step: never a title, a place or a note. Never an agent tool.

import { Hono } from "hono";
import { BOOKING_MAX, daysBetween, eventProblem, isDayText, type GoogleEvent, type GoogleEventForm, type GoogleEvents, type GoogleSetup, type GoogleState } from "../src/lib/booking";
import { addDays, fromEtInput } from "../src/lib/format";
import { b64ToBytes, open, randomToken, seal, sha256Hex } from "./crypto";
import { useMock } from "./data";
import { googleMail } from "./google-mail";
import { sampleAdd, sampleChange, sampleEvents, sampleRemove, sampleSetup } from "./google-calendar-sample";
import { handleSfError, jsonObject, needsProfile, requireAppWrite, requireSession, source, type C } from "./guard";
import { serviceFetch, serviceReady } from "./member-data";
import { details, line, list, ymd } from "./member-events";
import { cleanMyTrack, mockMyTrack } from "./my-track";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { meetingLines } from "./schedule-read";
import { audit, loadSession, now } from "./session";
import { inSandbox } from "./shared-account";
import type { Env, Vars } from "./types";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3/calendars";
const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const LINK = "google-calendar", CALENDAR = "google-calendar-id", ASKED = "google-calendar-asked:";
const ZONE = "America/New_York", OURS = "wcf", STAFF = "team";
const TIMEOUT_MS = 15_000, ASK_S = 600, RANGE_MAX = 62;
/** Changes in one run. What is left over goes in the next one, soonest first. */
const CHANGES_MAX = 40;

/** off: not connected, or the connection ended. gone: not on Google any more. down: no usable answer. */
class CalendarError extends Error {
  constructor(readonly code: "off" | "gone" | "changed" | "exists" | "down", message: string) {
    super(message);
  }
}
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});

// ── the connection ───────────────────────────────────────────────────────────

interface Link { refresh: string; account: string; lapsed: number }
interface Kept { id: string; syncedAt: number | null }
async function state<T>(env: Env, key: string): Promise<T | null> {
  const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(key).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}
const keep = (env: Env, key: string, value: unknown) => env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(key, JSON.stringify(value), now()).run();
export async function calendarState(env: Env): Promise<Exclude<GoogleState, "down">> {
  if (!googleMail(env)) return "off";
  const l = await state<Link>(env, LINK);
  return !l ? "ready" : l.lapsed ? "lapsed" : "ok";
}
/** Only this connection is marked, never a newer one. */
const lapse = (env: Env, l: Link) => env.DB.prepare("UPDATE app_state SET value = ?, updated_at = ? WHERE key = ? AND value = ?").bind(JSON.stringify({ ...l, lapsed: 1 }), now(), LINK, JSON.stringify(l)).run();

let kept: { refresh: string; key: string; until: number } | null = null;
/** Tests, and a new or ended connection. */
export function forgetCalendarKey(): void {
  kept = null;
}
const ask = (form: Record<string, string>, url = TOKEN) => fetch(url, {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
  body: new URLSearchParams(form).toString(), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
});
async function accessKey(env: Env): Promise<string> {
  const l = googleMail(env) ? await state<Link>(env, LINK) : null;
  if (!l || l.lapsed) throw new CalendarError("off", "not connected");
  if (kept && kept.refresh === l.refresh && kept.until > now() + 60) return kept.key;
  let res: Response, refresh: string;
  try {
    refresh = await open(env.TOKEN_ENC_KEY, l.refresh);
  } catch {
    throw new CalendarError("off", "key unreadable");
  }
  try {
    res = await ask({ client_id: env.GOOGLE_MAIL_CLIENT_ID!, client_secret: env.GOOGLE_MAIL_CLIENT_SECRET!, grant_type: "refresh_token", refresh_token: refresh });
  } catch {
    throw new CalendarError("down", "sign-in, no answer");
  }
  const o = obj(await res.json().catch(() => null));
  if (res.status === 400 && o.error === "invalid_grant") {
    await lapse(env, l);
    throw new CalendarError("off", "connection ended");
  }
  if (!res.ok || typeof o.access_token !== "string") throw new CalendarError("down", `sign-in ${res.status}`);
  kept = { refresh: l.refresh, key: o.access_token, until: now() + (typeof o.expires_in === "number" ? Math.min(o.expires_in, 3600) : 600) };
  return kept.key;
}

/** One call to the calendar. path starts after /calendars. */
async function google(env: Env, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, opts: { query?: Record<string, string>; body?: unknown; etag?: string } = {}): Promise<Raw> {
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) u.searchParams.set(k, v);
  for (let again = false; ; again = true) {
    const key = await accessKey(env);
    let res: Response;
    try {
      res = await fetch(u, {
        method, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(opts.body === undefined ? {} : { "Content-Type": "application/json" }), ...(opts.etag ? { "If-Match": opts.etag } : {}) },
      });
    } catch {
      throw new CalendarError("down", "no answer");
    }
    if (res.ok) return res.status === 204 ? {} : obj(await res.json().catch(() => null));
    await res.body?.cancel();
    if (res.status === 401 && !again) { forgetCalendarKey(); continue; }
    throw new CalendarError(({ 404: "gone", 410: "gone", 409: "exists", 412: "changed" } as const)[res.status as 404] ?? "down", `${method} ${res.status}`);
  }
}
const eventsPath = (calendar: string, id?: string) => `/${encodeURIComponent(calendar)}/events${id ? `/${encodeURIComponent(id)}` : ""}`;

/** The app's other site keeps made-up people, so its calendar says so. */
const calendarName = (env: Env): string => `WCF Team Room${inSandbox(env.SF_MEMBER_URL) ? " (test site)" : ""}`;
/** The app's calendar: the one it made before if Google still has it, or a new one. */
async function makeCalendar(env: Env): Promise<Kept> {
  const had = await state<Kept>(env, CALENDAR);
  if (had) {
    try {
      await google(env, "GET", `/${encodeURIComponent(had.id)}`);
      return had;
    } catch (e) {
      // Made under another account, or deleted in Google.
      if (!(e instanceof CalendarError) || e.code !== "gone") throw e;
    }
  }
  const made = await google(env, "POST", "", { body: { summary: calendarName(env), description: "Bookings, classes, WCF events and what staff add in the Team Room. Lines marked \"From the Team Room\" are changed there.", timeZone: ZONE } });
  if (typeof made.id !== "string" || !made.id || made.id.length > 300) throw new CalendarError("down", "no calendar id");
  const next: Kept = { id: made.id, syncedAt: null };
  await keep(env, CALENDAR, next);
  return next;
}
async function theCalendar(env: Env): Promise<Kept> {
  const k = await state<Kept>(env, CALENDAR);
  if (!k) throw new CalendarError("off", "no calendar");
  return k;
}

// ── putting WCF's own lines on it ────────────────────────────────────────────

const etMidnight = (day: string): string => fromEtInput(`${day}T00:00`) ?? `${day}T05:00:00.000Z`;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SOURCES = ["booking", "meeting", "class", "event", "session", "closed"];
interface Line { id: string; mark: string; starts: string; body: Raw }

/** One line from Salesforce as Google keeps it. The same thing always gets the same id, so it is changed there and never doubled. */
export async function lineFor(o: Raw): Promise<Line | null> {
  const title = line(o.title, 200), day = ymd(o.day), key = line(o.key, 60), startsAt = typeof o.startsAt === "string" && MOMENT.test(o.startsAt) ? o.startsAt : null, endsAt = typeof o.endsAt === "string" && MOMENT.test(o.endsAt) ? o.endsAt : null;
  if (!title || !day || !key || !SOURCES.includes(String(o.source))) return null;
  const timed = startsAt && endsAt && endsAt > startsAt, last = ymd(o.lastDay), place = line(o.place, 200), typed = line(o.time, 120);
  const what = {
    summary: title, ...(place ? { location: place } : {}), description: `${typed ? `${typed}. ` : ""}From the Team Room. Change it there.`,
    start: timed ? { dateTime: startsAt, timeZone: ZONE } : { date: day }, end: timed ? { dateTime: endsAt, timeZone: ZONE } : { date: addDays(last && last > day ? last : day, 1) },
  };
  // Google takes ids of the letters a to v and digits. A hash in hex is made of those.
  const mark = (await sha256Hex(JSON.stringify(what))).slice(0, 32);
  return { id: `b${(await sha256Hex(`wcf-calendar\n${key}`)).slice(0, 40)}`, mark, starts: startsAt ?? etMidnight(day), body: { ...what, status: "confirmed", reminders: { useDefault: false }, extendedProperties: { private: { app: OURS, source: String(o.source), mark } } } };
}
const priv = (e: Raw): Raw => obj(obj(e.extendedProperties).private);
const startOf = (e: Raw): string => { const s = obj(e.start); return typeof s.dateTime === "string" ? new Date(s.dateTime).toISOString() : typeof s.date === "string" ? etMidnight(s.date) : ""; };

async function listed(env: Env, calendar: string, query: Record<string, string>, pages: number): Promise<Raw[]> {
  const out: Raw[] = [];
  let next: string | undefined;
  for (let i = 0; i < pages; i++) {
    const o = await google(env, "GET", eventsPath(calendar), { query: { singleEvents: "true", maxResults: "2500", ...query, ...(next ? { pageToken: next } : {}) } });
    out.push(...list(o.items));
    next = typeof o.nextPageToken === "string" ? o.nextPageToken : undefined;
    if (!next) break;
  }
  return out;
}

/** Brings the calendar in step with Salesforce: adds what is missing, changes what moved, takes off what is gone. Never touches what people added. */
export async function syncCalendar(env: Env): Promise<{ changed: number; left: number } | null> {
  if ((await calendarState(env)) !== "ok" || !serviceReady(env)) return null;
  const link = await state<Link>(env, LINK), cal = await theCalendar(env);
  const res = await serviceFetch(env, "/google", { base: "/services/apexrest/wcfmemberbookings/v1" });
  if (!res.ok) throw new SalesforceError("upstream", `calendar ${res.status}`);
  const raw = obj(await res.json()), from = ymd(raw.from), to = ymd(raw.to);
  if (!from || !to || !Array.isArray(raw.items)) throw new SalesforceError("upstream", "could not read the calendar");
  const want = new Map<string, Line>();
  for (const i of [...list(raw.items), ...meetingLines(raw.meetings, from, to)]) { const l = await lineFor(i); if (l) want.set(l.id, l); }
  const from0 = etMidnight(from);
  let there: Raw[];
  try {
    there = await listed(env, cal.id, { timeMin: from0, timeMax: etMidnight(addDays(to, 1)), privateExtendedProperty: `app=${OURS}` }, 4);
  } catch (e) {
    // Someone deleted the calendar in Google. A new one is made when an admin connects again, not behind everyone's back.
    if (e instanceof CalendarError && e.code === "gone" && link) await lapse(env, link);
    throw e;
  }
  const has = new Map(there.map((e) => [String(e.id), e])), todo: { starts: string; run: () => Promise<unknown> }[] = [];
  const quiet = { sendUpdates: "none" };
  for (const l of want.values()) {
    const e = has.get(l.id), body = l.body, same = e && priv(e).mark === l.mark && e.summary === body.summary && startOf(e) === new Date(l.starts).toISOString();
    if (same) continue;
    const put = () => google(env, "PUT", eventsPath(cal.id, l.id), { query: quiet, body });
    // An id Google has seen before, even on a line taken off since, is put back by changing it.
    todo.push({ starts: l.starts, run: e ? put : () => google(env, "POST", eventsPath(cal.id), { query: quiet, body: { id: l.id, ...body } }).catch((x: unknown) => { if (x instanceof CalendarError && x.code === "exists") return put(); throw x; }) });
  }
  for (const [id, e] of has) {
    // Something from before these days isn't in Salesforce's answer because it is over. It stays where it was.
    if (want.has(id) || (startOf(e) < from0 && !["closed", "event"].includes(String(priv(e).source)))) continue;
    todo.push({ starts: startOf(e), run: () => google(env, "DELETE", eventsPath(cal.id, id), { query: quiet }).catch((x: unknown) => { if (!(x instanceof CalendarError && x.code === "gone")) throw x; }) });
  }
  todo.sort((a, b) => a.starts.localeCompare(b.starts));
  for (const t of todo.slice(0, CHANGES_MAX)) await t.run();
  await env.DB.prepare("UPDATE app_state SET value = ?, updated_at = ? WHERE key = ?").bind(JSON.stringify({ id: cal.id, syncedAt: now() } satisfies Kept), now(), CALENDAR).run();
  return { changed: Math.min(todo.length, CHANGES_MAX), left: Math.max(0, todo.length - CHANGES_MAX) };
}
/** After a booking or a closed time changed. The hourly run puts right whatever this misses, so trouble here is only noted. */
export async function nudgeCalendar(env: Env): Promise<void> {
  try {
    await syncCalendar(env);
  } catch (e) {
    console.error("google_calendar", "sync", e instanceof CalendarError || e instanceof SalesforceError ? e.message : "error");
  }
}

// ── what people added, for the Team Room ─────────────────────────────────────

const ETAG = /^"[A-Za-z0-9_+/=-]{1,80}"$/, EVENT_ID = /^[A-Za-z0-9_]{5,200}$/;
function shapeEvent(e: Raw): GoogleEvent | null {
  if (priv(e).app === OURS || e.status === "cancelled" || typeof e.id !== "string" || !EVENT_ID.test(e.id) || typeof e.etag !== "string" || !ETAG.test(e.etag)) return null;
  const a = obj(e.start), b = obj(e.end), t = (x: unknown) => (typeof x === "string" && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString().replace(/\.\d{3}Z$/, "Z") : null), startsAt = t(a.dateTime), endsAt = t(b.dateTime);
  const day = startsAt ? new Date(startsAt).toLocaleDateString("en-CA", { timeZone: ZONE }) : ymd(a.date), until = ymd(b.date), lastDay = !startsAt && until && day && addDays(until, -1) > day ? addDays(until, -1) : null;
  if (!day) return null;
  const url = typeof e.htmlLink === "string" && /^https:\/\/(www\.google\.com\/calendar|calendar\.google\.com)\/[^\s"<>]+$/.test(e.htmlLink) ? e.htmlLink : null;
  // Google keeps a description as HTML when someone typed it there: only its words come here.
  const notes = typeof e.description === "string" ? details(e.description.replace(/<br\s*\/?>|<\/(p|li|div)>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"), BOOKING_MAX.details) : null;
  return { id: e.id, etag: e.etag, title: line(e.summary, 200) || "No title", startsAt, endsAt: startsAt ? endsAt : null, day, lastDay, place: line(e.location, 300) || null, notes, repeats: typeof e.recurringEventId === "string", url };
}

export const googleCalendar = new Hono<{ Bindings: Env; Variables: Vars }>();
googleCalendar.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  await next();
});
const mock = (c: C) => useMock(c.env, c.req.url);
const log = (c: C, what: string, outcome: "ok" | "denied" | "error", detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `calendar.${what}`, outcome, detail });
};

/** Salesforce says who this is, for this request. No answer means no. */
googleCalendar.use("/events/*", async (c, next) => {
  try {
    const m = mock(c) ? mockMyTrack(c.env) : cleanMyTrack(await apex<unknown>(c.env, c.get("session"), "GET", "/me"));
    if (m.track === "facilitator") return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  await next();
});
function trouble(c: C, e: unknown) {
  if (!(e instanceof CalendarError)) throw e;
  if (e.code === "changed" || e.code === "gone") return c.json({ error: e.code === "gone" ? "event_gone" : "changed" }, 409);
  console.error("google_calendar", e.message);
  return c.json({ error: e.code === "off" ? "calendar_off" : "calendar_down" }, e.code === "off" ? 409 : 502);
}

googleCalendar.get("/events/:from/:to", async (c) => {
  const from = c.req.param("from"), to = c.req.param("to");
  if (!isDayText(from) || !isDayText(to) || to < from || daysBetween(from, to) >= RANGE_MAX) return c.json({ error: "bad_request" }, 400);
  if (mock(c)) return c.json((sampleSetup().state === "ok" ? { state: "ok", events: sampleEvents() } : { state: "ready", events: [] }) satisfies GoogleEvents);
  const at = await calendarState(c.env);
  if (at !== "ok") return c.json({ state: at, events: [] } satisfies GoogleEvents);
  try {
    const all = await listed(c.env, (await theCalendar(c.env)).id, { orderBy: "startTime", timeMin: etMidnight(from), timeMax: etMidnight(addDays(to, 1)) }, 2);
    return c.json({ state: "ok", events: all.flatMap((e) => shapeEvent(e) ?? []) } satisfies GoogleEvents);
  } catch (e) {
    if (!(e instanceof CalendarError)) throw e;
    console.error("google_calendar", "read", e.message);
    return c.json({ state: e.code === "off" || e.code === "gone" ? "lapsed" : "down", events: [] } satisfies GoogleEvents);
  }
});

const FORM = ["title", "allDay", "day", "lastDay", "startsAt", "endsAt", "place", "notes"];
/** What the form may send, or null: every part there, nothing else, and nothing too long. */
function formIn(b: Raw | null, extra: string[] = []): GoogleEventForm | null {
  const keys = [...FORM, ...extra];
  if (!b || Object.keys(b).length !== keys.length || !keys.every((k) => Object.hasOwn(b, k)) || typeof b.allDay !== "boolean") return null;
  const max: Record<string, number> = { title: BOOKING_MAX.title, place: BOOKING_MAX.place, notes: BOOKING_MAX.details, day: 10, lastDay: 10, startsAt: 20, endsAt: 20 };
  if (!Object.entries(max).every(([k, n]) => typeof b[k] === "string" && (b[k] as string).length <= n)) return null;
  const f = { ...b, title: line(b.title, BOOKING_MAX.title), place: line(b.place, BOOKING_MAX.place), notes: details(b.notes, BOOKING_MAX.details) ?? "" } as unknown as GoogleEventForm;
  return eventProblem(f) ? null : f;
}
/** For a change, the kind of time it no longer has is emptied, because Google keeps what it isn't told about. */
const bodyFor = (f: GoogleEventForm, change: boolean): Raw => {
  const empty = change ? { date: null, dateTime: null, timeZone: null } : {};
  return {
    summary: f.title, location: f.place, description: f.notes, start: { ...empty, ...(f.allDay ? { date: f.day } : { dateTime: f.startsAt, timeZone: ZONE }) },
    end: { ...empty, ...(f.allDay ? { date: addDays(f.lastDay, 1) } : { dateTime: f.endsAt, timeZone: ZONE }) },
  };
};
async function done(c: C, step: "add" | "change" | "remove", run: () => Promise<GoogleEvent | null>) {
  try {
    const event = await run();
    await log(c, `event.${step}`, "ok");
    return c.json({ event });
  } catch (e) {
    await log(c, `event.${step}`, "error", e instanceof CalendarError ? e.code : "error");
    return trouble(c, e);
  }
}
const no = (code: "gone" | "changed"): Error => new CalendarError(code, `sample ${code}`);

googleCalendar.post("/events/add", requireAppWrite, async (c) => {
  const f = formIn(await jsonObject(c)), key = saveKey(c);
  if (!f || !key) return c.json({ error: "bad_request" }, 400);
  return done(c, "add", async () => {
    // The same press makes the same id, so an answer lost on the way never makes a second event.
    const id = `t${(await sha256Hex(`${c.get("session").sfUserId}\n${key}`)).slice(0, 40)}`;
    if (mock(c)) return sampleAdd(id, f);
    const cal = await theCalendar(c.env), body = { id, ...bodyFor(f, false), extendedProperties: { private: { app: STAFF } } };
    return shapeEvent(await google(c.env, "POST", eventsPath(cal.id), { query: { sendUpdates: "none" }, body }).catch((e: unknown) => {
      if (e instanceof CalendarError && e.code === "exists") return google(c.env, "GET", eventsPath(cal.id, id));
      throw e;
    }));
  });
});
/** Something people added, once, and as the page last saw it. The app's own lines are changed where they come from, a repeating one in Google. */
async function theirs(env: Env, calendar: string, id: string): Promise<GoogleEvent> {
  const e = shapeEvent(await google(env, "GET", eventsPath(calendar, id)));
  if (!e || e.repeats) throw new CalendarError("gone", "not one to change here");
  return e;
}
googleCalendar.post("/events/:id/:step{change|remove}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), step = c.req.param("step") as "change" | "remove", b = await jsonObject(c), f = step === "change" ? formIn(b, ["etag"]) : null, etag = b?.etag;
  if (!EVENT_ID.test(id) || typeof etag !== "string" || !ETAG.test(etag) || (step === "change" ? !f : Object.keys(b!).length !== 1)) return c.json({ error: "bad_request" }, 400);
  return done(c, step, async () => {
    if (mock(c)) return f ? sampleChange(id, etag, f, no) : sampleRemove(id, etag, no);
    const cal = await theCalendar(c.env), query = { sendUpdates: "none" };
    if (!f) {
      try {
        await theirs(c.env, cal.id, id);
        await google(c.env, "DELETE", eventsPath(cal.id, id), { query, etag });
      } catch (e) {
        if (!(e instanceof CalendarError) || e.code !== "gone") throw e;   // gone already is what was asked for
      }
      return null;
    }
    await theirs(c.env, cal.id, id);
    return shapeEvent(await google(c.env, "PATCH", eventsPath(cal.id, id), { query, etag, body: bodyFor(f, true) }));
  });
});

// ── connecting it (admins) ───────────────────────────────────────────────────

googleCalendar.use("/setup/*", async (c, next) => {
  try {
    if (!(await source(c).systems()).admin) return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  await next();
});
const callbackUrl = (c: C) => new URL("/auth/google-calendar", c.req.url).toString();

googleCalendar.get("/setup/state", async (c) => {
  if (mock(c)) return c.json(sampleSetup());
  const l = await state<Link>(c.env, LINK), k = l ? await state<Kept>(c.env, CALENDAR) : null;
  return c.json({
    state: await calendarState(c.env), account: l ? await open(c.env.TOKEN_ENC_KEY, l.account).catch(() => null) : null, syncedAt: k?.syncedAt ? new Date(k.syncedAt * 1000).toISOString() : null,
    url: l && k ? "https://calendar.google.com/calendar/r" : null,
  } satisfies GoogleSetup);
});
googleCalendar.post("/setup/connect", requireAppWrite, async (c) => {
  if (mock(c)) { sampleSetup(true); return c.json({ url: "/calendar?tab=google&google=connected" }); }
  if (!googleMail(c.env)) return c.json({ error: "not_set_up" }, 409);
  const once = randomToken(), s = c.get("session");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM app_state WHERE key LIKE ? AND (value = ? OR updated_at < ?)").bind(`${ASKED}%`, s.idHash, now() - ASK_S),
    c.env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(ASKED + (await sha256Hex(once)), s.idHash, now()),
  ]);
  const u = new URL(AUTHORIZE);
  // offline + consent: Google gives a lasting key only when it is asked for and agreed to.
  u.search = new URLSearchParams({ client_id: c.env.GOOGLE_MAIL_CLIENT_ID!, response_type: "code", scope: `openid email ${SCOPE}`, redirect_uri: callbackUrl(c), state: once, access_type: "offline", prompt: "consent", hd: "warriorschoice.org" }).toString();
  return c.json({ url: u.href });
});

/**
 * Disconnecting only forgets the key here. Giving it back to Google would end everything that account allowed this app: its email, and
 * the same calendar on the app's other site. The calendar and what is on it stay in Google.
 */
googleCalendar.post("/setup/disconnect", requireAppWrite, async (c) => {
  if (mock(c)) { sampleSetup(false); return c.json({ ok: true }); }
  const l = await state<Link>(c.env, LINK);
  await c.env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(LINK).run();
  forgetCalendarKey();
  if (l) await log(c, "disconnect", "ok");
  return c.json({ ok: true });
});

/** Whose account said yes. The answer came straight from Google over its own connection, so its signature needn't be checked. */
function whose(token: unknown, client: string): string | null {
  try {
    const p = JSON.parse(new TextDecoder().decode(b64ToBytes(String(token).split(".")[1]))) as Raw;
    return p.aud === client && p.email_verified === true && typeof p.email === "string" ? p.email.toLowerCase() : null;
  } catch {
    return null;
  }
}
/** Google's answer: the same signed-in browser that asked, the one-time value, an admin still, and a WCF account. */
export async function googleCalendarCallback(c: C): Promise<Response> {
  const back = (said: string) => c.redirect(`/calendar?tab=google&google=${said}`, 302);
  const signedIn = await loadSession(c);
  if (!signedIn.ok || needsProfile(c.env, signedIn.session)) return c.redirect("/login?error=expired", 302);
  c.set("session", signedIn.session);
  const q = (k: string) => c.req.query(k) ?? "", once = q("state"), code = q("code");
  if (mock(c) || !googleMail(c.env)) return back("failed");
  const asked = once && once.length <= 100
    ? await c.env.DB.prepare("DELETE FROM app_state WHERE key = ? RETURNING value, updated_at").bind(ASKED + (await sha256Hex(once))).first<{ value: string; updated_at: number }>() : null;
  if (!asked || asked.value !== signedIn.session.idHash || now() - asked.updated_at > ASK_S) return back("expired");
  if (q("error")) return back("cancelled");
  if (!code || code.length > 2000) return back("failed");
  try {
    if (!(await source(c).systems()).admin) {
      await log(c, "connect", "denied");
      return back("failed");
    }
    const res = await ask({ client_id: c.env.GOOGLE_MAIL_CLIENT_ID!, client_secret: c.env.GOOGLE_MAIL_CLIENT_SECRET!, grant_type: "authorization_code", code, redirect_uri: callbackUrl(c) });
    const o = obj(await res.json().catch(() => null));
    if (!res.ok || typeof o.refresh_token !== "string") throw new CalendarError("down", `connect ${res.status}`);
    const account = whose(o.id_token, c.env.GOOGLE_MAIL_CLIENT_ID!), wrong = !account?.endsWith("@warriorschoice.org") ? "wrong_account" : !String(o.scope).split(" ").includes(SCOPE) ? "not_allowed" : null;
    if (wrong) {
      // An account that isn't WCF's gets its yes back at once. A WCF one may hold the app's email too.
      if (wrong === "wrong_account") await ask({ token: o.refresh_token }, REVOKE).then((r) => r.body?.cancel()).catch(() => console.error("google_calendar", "revoke"));
      await log(c, "connect", "denied", wrong);
      return back(wrong);
    }
    await keep(c.env, LINK, { refresh: await seal(c.env.TOKEN_ENC_KEY, o.refresh_token), account: await seal(c.env.TOKEN_ENC_KEY, account!), lapsed: 0 } satisfies Link);
    forgetCalendarKey();
    await makeCalendar(c.env);
    await log(c, "connect", "ok");
    c.executionCtx.waitUntil(nudgeCalendar(c.env));
    return back("connected");
  } catch (e) {
    console.error("google_calendar", "connect", e instanceof CalendarError ? e.message : "error");
    await log(c, "connect", "error");
    return back("failed");
  }
}
