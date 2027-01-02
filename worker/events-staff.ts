// Event check-in and volunteer hours for staff: /api/events/* and /api/volunteers/*.
//
// Runs as the signed-in staff user through the Apex class WCF_AppEvents ("with sharing", USER_MODE), so only people
// whose Salesforce access covers Volunteers for Salesforce (the WCF_Volunteer_Staff permission set) see or change
// anything. Built for a staff phone at the event door: tap a name, scan a volunteer pass, or add a walk-in.
//
// Every answer from Salesforce is re-shaped field by field: names, sign-up status, times and hours only. No email or
// phone number ever comes back, and a walk-in's email or phone goes only to Salesforce, never to the activity log.
// For the skills map Salesforce also says roughly where a volunteer is; volunteer-map.ts turns that into a wide area and,
// from a ZIP code, a county here, and the ZIP code or area code goes no further.

import { Hono } from "hono";
import { useMock } from "./data";
import { readPass } from "./event-pass";
import {
  mockAddHours, mockAddPerson, mockEvent, mockEventWrite, mockEvents, mockHoursAll, mockLog, mockMap, mockPeople, mockWalkIn, type MockAnswer,
} from "./events-mock";
import { CHECKIN_METHODS, type AddAnswer, type InviteEnd, type SamePerson, type CheckInMethod, type EventDetail, type EventInfo, type EventPerson, type EventsList, type EventSummary, type HoursLog, type VolunteerMap, type VolunteerMatches, type VolunteerOptions } from "../src/lib/events-types";
import { NO_COUNTY, fipsOf, inArea, isAreaId, isCountyAsk } from "../src/lib/volunteer-areas";
import { addsPeople } from "../src/lib/tracks";
import { invitePerson } from "./accounts";
import { canReach } from "./mail";
import { cleanEmail, emailMac } from "./member-store";
import { onlyFor } from "./my-track";
import { inSandbox } from "./shared-account";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { line } from "./member-events";
import { factsOf } from "./event-signups";
import { countyName } from "./county-names";
import { countAreas, namesOf, placedIn } from "./volunteer-map";

const BASE = "/services/apexrest/wcfevents/v1";

// ── checking what comes in ───────────────────────────────────────────────────

const MOCK_ID = /^(003SAMPLE[0-9]{7}|701SAMPLE[0-9]{6}AAA)$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
/** Skill, group and availability names: letters, digits and the punctuation the Salesforce values use. */
const CHOICE = /^[A-Za-z0-9 &,.'()/+-]{1,80}$/;

const mock = (c: C) => useMock(c.env, c.req.url);
/** A Salesforce Id of the right kind (701 = Campaign, 003 = Contact), or a made-up one in sample-data mode. */
export function okId(c: C, id: unknown, prefix: "003" | "701"): id is string {
  if (typeof id !== "string" || !id.startsWith(prefix)) return false;
  return isSfId(id) || (mock(c) && MOCK_ID.test(id));
}

/** Hours as staff enter them: 0.25 to max, in quarter hours. */
export function okHours(x: unknown, max = 24): x is number {
  return typeof x === "number" && Number.isFinite(x) && x >= 0.25 && x <= max && Number.isInteger(x * 4);
}

/** A real calendar date, YYYY-MM-DD. Salesforce checks the window (the last year, not the future). */
export function okDay(d: unknown): d is string {
  if (typeof d !== "string" || !YMD.test(d)) return false;
  const t = Date.parse(`${d}T12:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) return false;
  // Hours are added for a day in the last 12 months (Eastern time, as Salesforce counts it), never ahead.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  return d <= today && d >= from;
}

/** A name as typed at the door: control characters out, spaces squeezed, 1 to max characters. */
export function cleanText(x: unknown, max: number): string | null {
  if (typeof x !== "string") return null;
  const s = x.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return s.length >= 1 && s.length <= max ? s : null;
}

/** US phone numbers as digits: 10 digits, or 11 starting with 1 (the 1 dropped). Anything else 10-15 digits is kept as is. */
export function cleanPhone(x: unknown): string | null | false {
  if (x === undefined || x === null || x === "") return null;
  if (typeof x !== "string" || x.length > 30) return false;
  let d = x.replace(/[\s().+-]/g, "");
  if (!/^\d+$/.test(d)) return false;
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d.length >= 10 && d.length <= 15 ? d : false;
}

/** Skills, groups or free times picked on the page: up to 40 plain names. Null when anything else was sent. */
export function picked(raw: unknown): string[] | null {
  if (raw === undefined) return [];
  return Array.isArray(raw) && raw.length <= 40 && raw.every((s): s is string => typeof s === "string" && CHOICE.test(s)) ? raw : null;
}
const optional = (x: unknown) => x === undefined || x === null || typeof x === "string";

// ── shaping what comes back ──────────────────────────────────────────────────

const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const num = (x: unknown, max = 1e7): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? x : null);
const int = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
const sid = (x: unknown): string | null => (typeof x === "string" && (ID.test(x) || MOCK_ID.test(x) || /^a1HSAMPLE[0-9]{7}$/.test(x)) ? x : null);
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);
const strs = (x: unknown, max: number): string[] => (Array.isArray(x) ? x.slice(0, max).flatMap((s) => (str(s, 80) ? [str(s, 80)!] : [])) : []);
const method = (x: unknown): CheckInMethod | null => CHECKIN_METHODS.find((m) => m === x) ?? null;

function shapeSummary(e: Record<string, unknown>): EventSummary | null {
  const id = sid(e.id), name = str(e.name, 120);
  if (!id || !name) return null;
  return {
    id, name, start: ymd(e.start), end: ymd(e.end), active: e.active === true, open: e.open === true,
    signedUp: int(e.signedUp), checkedIn: int(e.checkedIn), hours: num(e.hours) ?? 0, hoursToFill: int(e.hoursToFill),
  };
}

export function shapeEvents(raw: unknown): EventsList {
  const o = obj(raw) ?? {};
  return { asOf: iso(o.asOf), today: ymd(o.today), events: list(o.events, 60).flatMap((e) => (shapeSummary(e) ? [shapeSummary(e)!] : [])) };
}

function shapePerson(p: Record<string, unknown> | null): EventPerson | null {
  if (!p) return null;
  const contactId = sid(p.contactId);
  if (!contactId) return null;
  return {
    contactId, name: str(p.name, 121) ?? "Unknown", signup: str(p.signup, 40), came: p.came === true,
    checkedInAt: iso(p.checkedInAt), checkedOutAt: iso(p.checkedOutAt), hours: num(p.hours, 24), method: method(p.method), own: p.own === true,
    agreed: typeof p.agreed === "boolean" ? p.agreed : null,
  };
}

export function shapeDetail(raw: unknown): EventDetail {
  const o = obj(raw) ?? {};
  const e = obj(o.event) ?? {};
  const base = shapeSummary(e);
  if (!base) throw new SalesforceError("upstream", "event answer without an event");
  const event: EventInfo = { ...base, about: str(e.about, 500), skills: strs(e.skills, 40), shiftHours: num(e.shiftHours, 24) };
  const out: EventDetail = {
    asOf: iso(o.asOf), today: ymd(o.today), event,
    people: list(o.people, 1000).flatMap((p) => (shapePerson(p) ? [shapePerson(p)!] : [])),
    last: shapePerson(obj(o.last)),
  };
  if (typeof o.updated === "number") out.updated = int(o.updated);
  return out;
}

export function shapeLog(raw: unknown): HoursLog {
  const o = obj(raw) ?? {};
  const t = obj(o.totals) ?? {};
  return {
    asOf: iso(o.asOf), today: ymd(o.today),
    totals: { hoursYear: num(t.hoursYear) ?? 0, hoursMonth: num(t.hoursMonth) ?? 0, volunteersYear: int(t.volunteersYear), hoursToFill: int(t.hoursToFill) },
    top: list(o.top, 10).flatMap((r) => { const id = sid(r.personId); return id ? [{ personId: id, name: str(r.name, 121), hours: num(r.hours) ?? 0 }] : []; }),
    rows: list(o.rows, 500).flatMap((r) => {
      const id = sid(r.id);
      return id ? [{ id, personId: sid(r.personId), name: str(r.name, 121), eventId: sid(r.eventId), event: str(r.event, 120), day: ymd(r.day), hours: num(r.hours, 24), method: method(r.method) }] : [];
    }),
    events: list(o.events, 100).flatMap((e) => { const id = sid(e.id), name = str(e.name, 120); return id && name ? [{ id, name, start: ymd(e.start) }] : []; }),
  };
}

/** Volunteers Salesforce sends at once, and how many of the matches go on the page. */
const ROSTER = 2000, SHOWN = 200;

function shapeOptions(x: unknown): VolunteerOptions {
  const o = obj(x) ?? {};
  return {
    skills: list(o.skills, 100).flatMap((s) => (str(s.skill, 80) ? [{ skill: str(s.skill, 80)!, group: str(s.group, 80) }] : [])),
    groups: strs(o.groups, 20), availability: strs(o.availability, 20),
  };
}

/** `area`: only the people in that area or county. Everyone's rough place becomes both here, and only those go on. */
export function shapePeople(raw: unknown, area: string | null = null): VolunteerMatches {
  const o = obj(raw) ?? {};
  /** Each one's county, or that there is none: not on the row, where null says both "no ZIP code" and "Salesforce didn't say". */
  const countyAt = new Map<string, string>();
  const found = list(o.people, ROSTER * 2).flatMap((p) => {
    const id = sid(p.id), name = str(p.name, 121), at = placedIn(p.place);
    if (id && at) countyAt.set(id, at.county);
    return id && name ? [{
      id, name, skills: strs(p.skills, 40), groups: strs(p.groups, 10), availability: strs(p.availability, 10), status: str(p.status, 40),
      hours: num(p.hours) ?? 0, lastDay: ymd(p.lastDay), matched: int(p.matched), matchedGroups: int(p.matchedGroups),
      area: at?.area ?? null, areaBy: at?.by ?? null, county: at && at.county.startsWith("county-") ? at.county : null,
      events: int(p.events), came: int(p.came), lastEvent: str(p.lastEvent, 120), lastEventDay: ymd(p.lastEventDay), own: p.own === true, ...factsOf(p),
    }] : [];
  });
  const tally = (ids: (string | null | undefined)[]) => {
    const at = new Map<string, number>();
    for (const id of ids) if (id) at.set(id, (at.get(id) ?? 0) + 1);
    return [...at].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
  };
  const counties = tally(found.map((p) => countyAt.get(p.id)));
  const here = !area ? found : isCountyAsk(area) ? found.filter((p) => countyAt.get(p.id) === area) : found.filter((p) => p.area !== null && inArea(p.area, area));
  const people = here.slice(0, SHOWN);
  return {
    asOf: iso(o.asOf), total: here.length, shown: people.length, more: o.more === true || here.length > people.length, people, types: strs(o.types, 50),
    options: shapeOptions(o.options), areas: tally(found.map((p) => p.area)), counties, names: namesOf([...counties.map((x) => x.id), ...(area ? [area] : [])]),
  };
}

/** The skills map: how many volunteers, and how many with each skill, in each area. Nothing about any one of them. */
export function shapeMap(raw: unknown): VolunteerMap {
  const o = obj(raw) ?? {};
  const rows = list(o.rows, ROSTER).map((r) => ({ place: placedIn(r.place), skills: strs(r.skills, 40), groups: strs(r.groups, 10) }));
  const counties = countAreas(rows.map((r) => ({ ...r, place: { area: r.place?.county ?? NO_COUNTY, by: "address" as const } })));
  return {
    asOf: iso(o.asOf), total: rows.length, more: o.more === true, options: shapeOptions(o.options),
    areas: countAreas(rows), counties, names: namesOf(counties.map((a) => a.id)), oddZip: rows.filter((r) => r.place?.oddZip).length,
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

const sf = <T,>(c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) =>
  apex<T>(c.env, c.get("session"), method, path, query, body, BASE);
const noQuery = (c: C) => new URL(c.req.url).search === "";
const isAnswer = (x: MockAnswer): x is { status: 400 | 404; error: string } => "error" in x;

function log(c: C, action: string, recordId: string | null, outcome: "ok" | "error" | "denied", detail?: string) {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
}

/** Run one change at the event, write the activity log line (the event, never the person's details), answer the event. */
async function change(c: C, action: string, eventId: string, detail: string, work: () => Promise<EventDetail | MockAnswer>) {
  try {
    const r = await work();
    if ("error" in r && isAnswer(r as MockAnswer)) {
      const a = r as { status: 400 | 404; error: string };
      await log(c, action, eventId, "denied", a.error);
      return c.json({ error: a.error }, a.status);
    }
    await log(c, action, eventId, "ok", detail);
    return c.json(r);
  } catch (e) {
    const why = reason(e);
    if (why) {
      await log(c, action, eventId, "denied", why);
      return c.json({ error: why }, 400);
    }
    const code = e instanceof SalesforceError ? (e.message === "own_record" ? "own_record" : e.code) : "error";
    await log(c, action, eventId, code === "own_record" || code === "forbidden" ? "denied" : "error", code);
    return handleSfError(c, e);
  }
}

/** Reasons WCF_AppEvents gives for saying no that staff can act on. Anything else stays "rejected". */
const REASONS = new Set(["not_open", "cannot_undo", "not_checked_in", "bad_hours", "bad_day", "bad_name", "bad_email", "bad_phone", "need_contact", "ambiguous", "bad_method"]);
function reason(e: unknown): string | null {
  return e instanceof SalesforceError && e.code === "bad_request" && e.apexCode !== null && REASONS.has(e.apexCode) ? e.apexCode : null;
}

export const eventsStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
eventsStaff.use("*", requireSession);

/** Volunteer events from two weeks ago to two months ahead, with sign-ups, check-ins and hours. */
eventsStaff.get("/", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeEvents(mock(c) ? mockEvents() : await sf(c, "GET", "/events")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One event: everyone signed up or checked in, sorted by last name. */
eventsStaff.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!okId(c, id, "701") || !noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    if (mock(c)) {
      const d = mockEvent(id);
      return d ? c.json(shapeDetail(d)) : c.json({ error: "not_found" }, 404);
    }
    return c.json(shapeDetail(await sf(c, "GET", "/event", { id })));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Tap a name on the list, or add someone found by search as a walk-in. */
eventsStaff.post("/:id/checkin", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const b = await jsonObject(c);
  const how = b?.method === undefined ? "Tap" : b.method;
  if (!okId(c, id, "701") || !okId(c, b?.contactId, "003") || (how !== "Tap" && how !== "Walk-in")) return c.json({ error: "bad_request" }, 400);
  const contactId = b!.contactId as string;
  return change(c, "event.checkin", id, how.toLowerCase(), async () =>
    mock(c) ? mockEventWrite("checkin", id, contactId, { method: how }) : shapeDetail(await sf(c, "POST", "/checkin", undefined, { eventId: id, contactId, method: how })));
});

/** A scanned volunteer pass. The pass names the person; it is opened here and never sent on. */
eventsStaff.post("/:id/scan", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const b = await jsonObject(c);
  if (!okId(c, id, "701") || typeof b?.code !== "string") return c.json({ error: "bad_request" }, 400);
  const contactId = await readPass(c.env.TOKEN_ENC_KEY, b.code);
  if (!contactId) {
    await log(c, "event.checkin", id, "denied", "not_a_pass");
    return c.json({ error: "not_a_pass" }, 400);
  }
  return change(c, "event.checkin", id, "scan", async () =>
    mock(c) ? mockEventWrite("checkin", id, contactId, { method: "Scan" }) : shapeDetail(await sf(c, "POST", "/checkin", undefined, { eventId: id, contactId, method: "Scan" })));
});

for (const kind of ["undo", "checkout"] as const) {
  eventsStaff.post(`/:id/${kind}`, requireAppWrite, async (c) => {
    const id = c.req.param("id");
    const b = await jsonObject(c);
    if (!okId(c, id, "701") || !okId(c, b?.contactId, "003")) return c.json({ error: "bad_request" }, 400);
    const contactId = b!.contactId as string;
    return change(c, `event.${kind}`, id, kind, async () =>
      mock(c) ? mockEventWrite(kind, id, contactId) : shapeDetail(await sf(c, "POST", `/${kind}`, undefined, { eventId: id, contactId })));
  });
}

/** Correct one person's hours. */
eventsStaff.post("/:id/hours", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const b = await jsonObject(c);
  if (!okId(c, id, "701") || !okId(c, b?.contactId, "003")) return c.json({ error: "bad_request" }, 400);
  if (!okHours(b!.hours)) return c.json({ error: "bad_hours" }, 400);
  const contactId = b!.contactId as string, hours = b!.hours as number;
  return change(c, "event.hours", id, "set", async () =>
    mock(c) ? mockEventWrite("hours", id, contactId, { hours }) : shapeDetail(await sf(c, "POST", "/hours", undefined, { eventId: id, contactId, hours })));
});

/** The same hours for everyone checked in whose hours aren't filled in (a set shift). */
eventsStaff.post("/:id/hours-all", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const b = await jsonObject(c);
  if (!okId(c, id, "701")) return c.json({ error: "bad_request" }, 400);
  if (!okHours(b?.hours, 16)) return c.json({ error: "bad_hours" }, 400);
  const hours = b!.hours as number;
  return change(c, "event.hours_all", id, "set", async () =>
    mock(c) ? mockHoursAll(id, hours) : shapeDetail(await sf(c, "POST", "/hoursall", undefined, { eventId: id, hours })));
});

/** Someone who didn't sign up and isn't found by search: name plus an email or mobile number. */
eventsStaff.post("/:id/walkin", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const b = await jsonObject(c);
  if (!okId(c, id, "701") || !b) return c.json({ error: "bad_request" }, 400);
  const firstName = cleanText(b.firstName, 40), lastName = cleanText(b.lastName, 80);
  if (!firstName || !lastName) return c.json({ error: "bad_name" }, 400);
  const rawEmail = typeof b.email === "string" ? b.email.trim().toLowerCase() : b.email ?? null;
  const email = rawEmail === "" ? null : rawEmail;
  if (email !== null && (typeof email !== "string" || email.length > 80 || !EMAIL.test(email))) return c.json({ error: "bad_email" }, 400);
  const phone = cleanPhone(b.phone);
  if (phone === false) return c.json({ error: "bad_phone" }, 400);
  if (!email && !phone) return c.json({ error: "need_contact" }, 400);
  const w = { firstName, lastName, email: email as string | null, phone };
  return change(c, "event.walkin", id, "walk-in", async () =>
    mock(c) ? mockWalkIn(id, w) : shapeDetail(await sf(c, "POST", "/walkin", undefined, { eventId: id, ...w })));
});

export const volunteersStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
volunteersStaff.use("*", requireSession);

/** The skills map: volunteers and their skills by area. Counts only. */
volunteersStaff.get("/map", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeMap(mock(c) ? mockMap() : await sf(c, "GET", "/map")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

const ASK = ["q", "type", "skills", "groups", "availability", "area"];
/**
 * Who to ask: volunteers and everyone who signed up for an event, by name, skill, free time, area and what staff noted to ask
 * them first for. No contact details and no note text. A POST so that a name someone searched for is never in a web address.
 */
volunteersStaff.post("/people", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => !ASK.includes(k)) || !optional(b.q) || !optional(b.type) || !optional(b.area)) return c.json({ error: "bad_request" }, 400);
  const skills = picked(b.skills), groups = picked(b.groups), availability = picked(b.availability), area = (b.area as string | null | undefined) || null;
  if (!skills || !groups || !availability || (area !== null && !(isAreaId(area) && (!fipsOf(area) || countyName(fipsOf(area)!))))) return c.json({ error: "bad_request" }, 400);
  const ask = { q: line(b.q, 60) || null, type: line(b.type, 80) || null, skills, groups, availability };
  try {
    return c.json(shapePeople(mock(c) ? mockPeople(ask) : await sf(c, "POST", "/people", undefined, ask), area));
  } catch (e) {
    return handleSfError(c, e);
  }
});

const ADD = ["firstName", "lastName", "email", "phone", "volunteer", "invite", "seen"];
/**
 * Add a volunteer or donor, and invite them to the app (Seth, Jan 2 2027: "Community relations should be able to create new volunteer or donor
 * contacts and issue the donor account sign-up links to their emails"). Anyone WCF may already have comes back instead, and nobody is added.
 * The invitation is the same one a person's page sends. Salesforce decides who may (WCF_AppEvents.adds); it is asked here first because whether
 * an address has an account is the app's own to know. The activity log gets the record and the step only.
 */
volunteersStaff.post("/add", requireAppWrite, onlyFor(addsPeople), async (c) => {
  const b = await jsonObject(c);
  if (!b || Object.keys(b).length !== ADD.length || Object.keys(b).some((k) => !ADD.includes(k)) || typeof b.volunteer !== "boolean" || typeof b.invite !== "boolean"
    || !Array.isArray(b.seen) || b.seen.length > 60 || !b.seen.every((x) => okId(c, x, "003"))) return c.json({ error: "bad_request" }, 400);
  const firstName = cleanText(b.firstName, 40), lastName = cleanText(b.lastName, 80);
  if (!firstName || !lastName) return c.json({ error: "bad_name" }, 400);
  const typed = b.email === null || b.email === "" ? null : b.email, email = typed === null ? null : cleanEmail(typed);
  if (typed !== null && (!email || email.length > 80)) return c.json({ error: "bad_email" }, 400);
  const phone = cleanPhone(b.phone);
  if (phone === false) return c.json({ error: "bad_phone" }, 400);
  if (b.invite && !email) return c.json({ error: "need_email" }, 400);
  if (!email && !phone) return c.json({ error: "need_contact" }, 400);
  if (b.invite && !c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  const who = { firstName, lastName, email, phone, volunteer: b.volunteer, not: b.seen as string[] };
  let added: string;
  try {
    // Before anyone is added: the invitation would be refused, and the record would be a second one for that account.
    if (b.invite && await c.env.DB.prepare("SELECT 1 FROM members WHERE email_mac = ?").bind(await emailMac(c.env, email!)).first()) return c.json({ error: "email_in_use" }, 409);
    const raw = (mock(c) ? mockAddPerson(who) : await sf<Record<string, unknown>>(c, "POST", "/addperson", undefined, who)) as Record<string, unknown> | null;
    if (Array.isArray(raw?.same)) return c.json({ same: raw.same.flatMap((x) => shapeSame(c, x)) } satisfies AddAnswer);
    if (!okId(c, raw?.added, "003")) throw new SalesforceError("upstream", "could not read who was added");
    added = raw!.added as string;
  } catch (e) {
    const why = reason(e);
    return why ? c.json({ error: why }, 400) : handleSfError(c, e);
  }
  await log(c, "person.add", added, "ok");
  let invite: InviteEnd = "no";
  if (b.invite) {
    // A held email is what should happen where everyone is made up. Anywhere else they would count as invited and never hear from WCF.
    if (!mock(c) && !inSandbox(c.env.SF_MEMBER_URL) && !(await canReach(c.env, email!))) invite = "not_yet";
    else {
      // Look-alikes were shown before the record was made, so it isn't asked again. Whatever goes wrong now, the record is there.
      const r = await invitePerson(c, added, true).catch(() => null);
      invite = r?.ok ? ((await r.json<{ held?: unknown }>()).held === true ? "held" : "sent") : "failed";
    }
  }
  return c.json({ added, invite } satisfies AddAnswer);
});
function shapeSame(c: C, x: unknown): SamePerson[] {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return okId(c, o.id, "003") ? [{ id: o.id, name: cleanText(o.name, 121), by: o.by === "email" || o.by === "phone" ? o.by : "name" }] : [];
}

/** Hours given in the last 90 days, the year's totals and the top volunteers. */
volunteersStaff.get("/hours", async (c) => {
  if (!noQuery(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeLog(mock(c) ? mockLog() : await sf(c, "GET", "/log")));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Hours given on a past day (or at an event nobody checked them in at). */
volunteersStaff.post("/hours", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !okId(c, b.contactId, "003") || !okId(c, b.eventId, "701")) return c.json({ error: "bad_request" }, 400);
  if (!okDay(b.day)) return c.json({ error: "bad_day" }, 400);
  if (!okHours(b.hours)) return c.json({ error: "bad_hours" }, 400);
  const body = { contactId: b.contactId as string, eventId: b.eventId as string, day: b.day as string, hours: b.hours as number };
  try {
    if (mock(c)) {
      const r = mockAddHours(body.contactId, body.eventId, body.day, body.hours);
      if ("error" in r) {
        await log(c, "volunteer.hours", body.eventId, "denied", r.error);
        return c.json({ error: r.error }, r.status);
      }
      await log(c, "volunteer.hours", body.eventId, "ok", "entered");
      return c.json(shapeLog(r));
    }
    const out = shapeLog(await sf(c, "POST", "/log", undefined, body));
    await log(c, "volunteer.hours", body.eventId, "ok", "entered");
    return c.json(out);
  } catch (e) {
    const why = reason(e);
    if (why) {
      await log(c, "volunteer.hours", body.eventId, "denied", why);
      return c.json({ error: why }, 400);
    }
    const code = e instanceof SalesforceError ? (e.message === "own_record" ? "own_record" : e.code) : "error";
    await log(c, "volunteer.hours", body.eventId, code === "own_record" || code === "forbidden" ? "denied" : "error", code);
    return handleSfError(c, e);
  }
});
