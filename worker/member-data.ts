// Salesforce for the member side. Members have no Salesforce login, so these calls run as one
// limited Salesforce user (client credentials) that can run the Apex classes WCF_MemberApi and
// WCF_MemberApplication and nothing else: it has no access to any object, so its key opens no records on its own.

import { callOpen, roomFor } from "./class-call";
import { mac, open, seal } from "./crypto";
import { readAgain } from "./d1-read";
import { icsClock, icsDay, icsFile, icsStamp, icsText } from "./ics";
import { memberKey } from "./member-store";
import { mockMemberCall, mockMemberClass, mockMemberClassmates, mockMemberCourse, mockMemberGraduates, mockMemberHome, mockMemberPhone, mockMemberRate, mockZoomTested } from "./mock";
import { SalesforceError, isSalesforceHost } from "./salesforce";
import { isPhotoId, withPhotoRefs } from "./photo-data";
import { now } from "./session";
import type { CheckinState, Env, MemberCall, MemberClass, MemberClassmates, MemberCourse, MemberGraduates, MemberHome, Rating, SessionWhen } from "./types";
import type { CallRoom } from "../src/lib/class-call";
import { DOG_STAGES, FOLLOW_UP_WAVES, RES_STAGES, type FollowUp } from "../src/lib/journey";

const BASE = "/services/apexrest/wcfmember/v1";
/** The safety notices and the hourly check (chat.ts). */
export const ALERTS_BASE = "/services/apexrest/wcfchatalerts/v1";
export const APPLY_BASE = "/services/apexrest/wcfmemberapply/v1";
const TIMEOUT_MS = 15_000;
const TOKEN_KEY = "service_token";

/** The Salesforce user for the member side isn't set up on this deployment. */
export class MemberServiceOff extends Error {}

export const serviceReady = (env: Env): boolean => Boolean(env.SF_MEMBER_URL && env.SF_MEMBER_CLIENT_ID && env.SF_MEMBER_CLIENT_SECRET);

/**
 * The service user's key, kept in this running copy of the Worker too, so a page's 17 reads don't each ask the database for it.
 * Never longer than a minute, because the same look says whether Salesforce's calls for the day are nearly gone, and only for the
 * same Salesforce user. Salesforce still refuses a key that ended.
 */
const HOLD_S = 60;
let held: { who: string; token: string; nearlyOut: boolean; until: number } | null = null;
const whoOf = (env: Env): string => `${env.SF_MEMBER_URL} ${env.SF_MEMBER_CLIENT_ID}`;
const hold = (env: Env, token: string, nearlyOut: boolean): string => {
  held = { who: whoOf(env), token, nearlyOut, until: now() + HOLD_S };
  return token;
};
/** For tests: a fresh copy of the Worker holds nothing. */
export const forgetHeldToken = (): void => { held = null; };

async function newToken(env: Env, nearlyOut: boolean): Promise<string> {
  const res = await fetch(new URL("/services/oauth2/token", env.SF_MEMBER_URL), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.SF_MEMBER_CLIENT_ID!, client_secret: env.SF_MEMBER_CLIENT_SECRET! }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new SalesforceError("upstream", `service sign-in ${res.status}`);
  const token = ((await res.json()) as { access_token?: unknown }).access_token;
  if (typeof token !== "string" || !token) throw new SalesforceError("upstream", "service sign-in gave no token");
  await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(TOKEN_KEY, await seal(env.TOKEN_ENC_KEY, token), now()).run();
  return hold(env, token, nearlyOut);
}

/** app_state: how much of Salesforce's calls for the day are used, in percent (sf-room.ts, every 5 minutes). */
export const SF_USED = "sf_calls_used";
/** From here on members' pages don't read, so staff, safety notices and saves keep the rest. */
export const KEEP_FROM = 90;
/** A look older than this says nothing any more. */
const LOOK_S = 15 * 60;

/** The saved sign-in, and whether Salesforce's calls for the day are nearly gone. One look at the database for both. */
async function savedToken(env: Env): Promise<{ token: string | null; nearlyOut: boolean }> {
  const { results } = await readAgain(() => env.DB.prepare("SELECT key, value, updated_at FROM app_state WHERE key IN (?, ?)").bind(TOKEN_KEY, SF_USED)
    .all<{ key: string; value: string; updated_at: number }>());
  const used = results.find((r) => r.key === SF_USED), row = results.find((r) => r.key === TOKEN_KEY);
  const nearlyOut = used !== undefined && now() - used.updated_at <= LOOK_S && Number(used.value) >= KEEP_FROM;
  try {
    return { token: row ? hold(env, await open(env.TOKEN_ENC_KEY, row.value), nearlyOut) : null, nearlyOut };
  } catch {
    return { token: null, nearlyOut };
  }
}

/** Salesforce said no for a reason the member can act on (WCF_MemberApi answers 409), like "not_yet" for a session still to come. */
export class MemberRefused extends Error {
  constructor(public code: string) { super(code); }
}
const REFUSALS = ["not_yet", "too_late", "no_class", "no_makeup", "no_email", "note_full"];

/** One call as the service user, with one fresh sign-in if the saved one has ended. `always`: a read that goes even when calls are kept back. */
export async function serviceCall(env: Env, path: string, query: Record<string, string> = {}, body?: { type: string; data: string | Uint8Array }, timeoutMs = TIMEOUT_MS, always = false): Promise<Response> {
  if (!serviceReady(env)) throw new MemberServiceOff();
  if (!isSalesforceHost(env.SF_MEMBER_URL!)) throw new SalesforceError("upstream", "bad member service address");
  const u = new URL(path, env.SF_MEMBER_URL);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const go = (t: string) => fetch(u, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${t}`, Accept: "application/json", ...(body ? { "Content-Type": body.type } : {}) },
    body: body?.data,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const mine = held && held.who === whoOf(env) && held.until > now() ? held : null;
  const look = mine ?? (await savedToken(env));
  if (look.nearlyOut && !body && !always && !path.startsWith(ALERTS_BASE)) throw new SalesforceError("upstream", "salesforce calls kept back");
  let token = look.token, fresh = false;
  if (!token) [token, fresh] = [await newToken(env, look.nearlyOut), true];
  let res = await go(token);
  if (res.status === 401 && mine) {
    // Another copy of the Worker may have signed in again already: its key is the one to try before asking for one more.
    const { token: saved } = await savedToken(env);
    if (saved && saved !== mine.token) res = await go(saved);
  }
  if (res.status === 401 && !fresh) res = await go(await newToken(env, look.nearlyOut));
  return res;
}

/**
 * A JSON call to one of the member Apex classes (WCF_MemberApi by default) as the service user. Hands back
 * Salesforce's answer as it came, whatever its status.
 */
export function serviceFetch(
  env: Env, path: string, opts: { base?: string; method?: "GET" | "POST"; query?: Record<string, string>; body?: unknown; timeoutMs?: number } = {},
): Promise<Response> {
  const post = opts.method === "POST" || opts.body !== undefined;
  const body = post ? { type: "application/json", data: JSON.stringify(opts.body ?? {}) } : undefined;
  return serviceCall(env, (opts.base ?? BASE) + path, opts.query ?? {}, body, opts.timeoutMs);
}

/** WCF_MemberApi's JSON answer, or the error it stands for. */
async function answer(res: Response): Promise<unknown> {
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 409) {
    const code = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    throw typeof code === "string" && REFUSALS.includes(code) ? new MemberRefused(code) : new SalesforceError("upstream", "member service 409");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member service ${res.status}`);
  return res.json();
}
/** GET from WCF_MemberApi. */
export async function serviceGet(env: Env, path: string, query: Record<string, string>): Promise<unknown> {
  return answer(await serviceCall(env, BASE + path, query));
}
/** POST a JSON body to WCF_MemberApi. The caller puts the session's Contact in the body. */
export async function servicePost(env: Env, path: string, body: Record<string, unknown>): Promise<unknown> {
  return answer(await serviceCall(env, BASE + path, {}, { type: "application/json", data: JSON.stringify(body) }));
}

export const isRecordId = (x: unknown): x is string => typeof x === "string" && /^003[A-Za-z0-9]{15}$/.test(x);
const TRACK_LABEL = { resiliency: "Resiliency Program", k9: "Service Dog Program" } as const;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object") : []);

/** Salesforce's answer about one member, refused unless it names that same member. */
export function mustBeFor(raw: unknown, contactId: string): Record<string, unknown> {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || Array.isArray(r) || !isRecordId(r.contactId) || r.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return r;
}
export async function ownRecord(env: Env, path: string, contactId: string, extra: Record<string, string> = {}): Promise<Record<string, unknown>> {
  return mustBeFor(await serviceGet(env, path, { contact: contactId, ...extra }), contactId);
}

/**
 * The member's one-way rater key for session ratings. Salesforce keeps the rating with this key, never the Contact, so a rating
 * says nothing about who gave it to anyone without this app's secret. The same member always gets the same key.
 */
export const raterKey = (env: Env, contactId: string): Promise<string> => mac(memberKey(env), "session-rating", contactId);

/** The 30-day and 60-day check-ins, each once, in the states a member may see. */
function followUps(x: unknown): FollowUp[] {
  const seen = new Set<string>();
  return list(x).flatMap((f) => {
    const wave = FOLLOW_UP_WAVES.find((w) => w === f.wave), state = CHECKIN_STATES.find((st) => st === f.state);
    if (!wave || !state || seen.has(wave)) return [];
    seen.add(wave);
    return [{ wave, state }];
  });
}

/** Field by field: the plain steps, and the stage the journey bar shows. */
export function shapeHome(raw: Record<string, unknown>): MemberHome {
  return {
    firstName: typeof raw.firstName === "string" && raw.firstName ? raw.firstName.slice(0, 80) : null,
    tracks: list(raw.tracks).flatMap((t) => (t.key === "resiliency" || t.key === "k9" ? [{
      key: t.key,
      label: TRACK_LABEL[t.key],
      steps: list(t.steps).slice(0, 12).map((s) => ({
        label: typeof s.label === "string" ? s.label.slice(0, 80) : "",
        done: s.done === true,
        date: typeof s.date === "string" && YMD.test(s.date) ? s.date : null,
      })),
      stage: (t.key === "resiliency" ? RES_STAGES : DOG_STAGES).find((x) => x === t.stage) ?? null,
      followUps: t.key === "resiliency" ? followUps(t.followUps) : [],
      intakeOpen: t.key === "resiliency" && t.intakeOpen === true,
    }] : [])),
  };
}

/** The signed-in member's own steps. contactId comes from the session and is checked again on the answer. */
export async function memberHome(env: Env, contactId: string, mock: boolean): Promise<MemberHome> {
  return shapeHome(mock ? mockMemberHome(contactId) : await ownRecord(env, "/home", contactId));
}

// ── the member's class and the course ────────────────────────────────────────

const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

/** An https link on one of the given hosts (or their subdomains), with nothing hidden in it. Anything else is dropped. */
export function safeLink(x: unknown, hosts: string[], max = 1000): string | null {
  if (typeof x !== "string" || x.length > max) return null;
  let u: URL;
  try {
    u = new URL(x.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase();
  return hosts.some((ok) => h === ok || h.endsWith("." + ok)) ? u.href : null;
}
const ZOOM = ["zoom.us"];
const CHAT = ["chat.google.com", "mail.google.com"];
const WORKBOOK = (x: unknown) => {
  const u = safeLink(x, ["warriorschoice.org"], 300);
  return u && new URL(u).pathname.toLowerCase().endsWith(".pdf") ? u : null;
};

/** Today in Eastern time, the day WCF and the class schedule run on. */
export const todayEt = (at = Date.now()): string => new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** "7:00 to 8:30 PM ET" from "19:00" and 90 minutes; the same wording as the session reminder emails. */
export function timeRange(start: unknown, minutes: unknown): string | null {
  const m = typeof start === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(start) : null;
  if (!m) return null;
  const from = Number(m[1]) * 60 + Number(m[2]);
  const len = typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0 && minutes <= 600 ? minutes : 60;
  const to = (from + len) % (24 * 60);
  const clock = (t: number) => `${((Math.floor(t / 60) + 11) % 12) + 1}:${String(t % 60).padStart(2, "0")}`;
  const half = (t: number) => (t < 12 * 60 ? "AM" : "PM");
  return `${half(from) === half(to) ? clock(from) : `${clock(from)} ${half(from)}`} to ${clock(to)} ${half(to)} ET`;
}

export const CHECKIN_LABEL: Record<string, string> = {
  "Course Completion": "End-of-course check-in", "30-Day": "30-day check-in", "60-Day": "60-day check-in",
  "3-Month": "3-month check-in", "6-Month": "6-month check-in", "12-Month": "12-month check-in",
  "18-Month": "18-month check-in", "24-Month": "24-month check-in",
};
const CHECKIN_STATES: CheckinState[] = ["done", "open", "later", "closed"];
const TEAMS = ["Alpha", "Bravo", "Charlie"] as const;

function cleanWeeks(x: unknown): { week: number; title: string }[] {
  const seen = new Set<number>();
  return list(x).flatMap((w) => {
    const week = w.week, title = str(w.title, 100);
    if (typeof week !== "number" || !Number.isInteger(week) || week < 1 || week > 12 || seen.has(week) || !title) return [];
    seen.add(week);
    return [{ week, title }];
  }).sort((a, b) => a.week - b.week);
}

/** A session can be rated once it has ended, and for this many days after (the same as WCF_MemberApi.RATE_DAYS). */
export const RATE_DAYS = 7;
const isRating = (x: unknown): x is Rating => x === 1 || x === 2 || x === 3 || x === 4 || x === 5;

/** The class's sessions and meeting time, checked one by one. Week N is session N. */
function schedule(c: Record<string, unknown>) {
  const dated = list(c.sessions).flatMap((s) => {
    const week = s.week, date = ymd(s.date);
    return typeof week === "number" && Number.isInteger(week) && week >= 1 && week <= 12 && date ? [{ week, date }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week).slice(0, 12);
  const m = typeof c.startTime === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(c.startTime) : null;
  const start = m ? Number(m[1]) * 60 + Number(m[2]) : null;
  const minutes = typeof c.minutes === "number" && Number.isInteger(c.minutes) && c.minutes > 0 && c.minutes <= 600 ? c.minutes : 60;
  return { dated, start, minutes };
}

/** Days from one calendar day to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/**
 * Field by field: only what a member may see, with each session placed against today.
 * clock is the time now in Eastern time ("19:45"), to tell whether today's session has ended; without it, today's can't be rated yet.
 */
export function shapeClass(raw: Record<string, unknown>, today: string, clock: string | null = null): MemberClass {
  const course = obj(raw.course);
  const titles = new Map(cleanWeeks(course?.weeks).map((w) => [w.week, w.title]));
  const c = obj(raw.cohort);
  let cohort: MemberClass["cohort"] = null;
  if (c && str(c.name, 80)) {
    const { dated, start, minutes } = schedule(c);
    const next = dated.find((s) => s.date > today)?.date;
    const hasToday = dated.some((s) => s.date === today);
    const rated = new Map<number, Rating>();
    for (const r of list(raw.ratings)) if (typeof r.week === "number" && isRating(r.rating) && !rated.has(r.week)) rated.set(r.week, r.rating);
    const cm = clock ? /^(\d{2}):(\d{2})$/.exec(clock) : null;
    const nowMin = cm ? Number(cm[1]) * 60 + Number(cm[2]) : null;
    const ended = (date: string) => date < today
      || (date === today && start !== null && nowMin !== null && start + minutes < 24 * 60 && nowMin >= start + minutes);
    const sessions = dated.map((s) => ({
      week: s.week, title: titles.get(s.week) ?? null, date: s.date,
      when: (s.date < today ? "past" : s.date === today ? "today" : !hasToday && s.date === next ? "next" : "later") as SessionWhen,
      rating: rated.get(s.week) ?? null,
      canRate: s.week <= 7 && ended(s.date) && daysBetween(s.date, today) <= RATE_DAYS,
    }));
    const team = TEAMS.find((t) => t === c.team) ?? null;
    cohort = {
      name: str(c.name, 80)!,
      state: c.finished === true || c.status === "Completed" ? "finished" : c.status === "Active" ? "active" : "planned",
      startDate: ymd(c.startDate), endDate: ymd(c.endDate),
      time: timeRange(c.startTime, c.minutes),
      sessions,
      joinUrl: safeLink(c.joinUrl, ZOOM),
      team,
      teamChatUrl: team ? safeLink(c.teamChatUrl, CHAT, 255) : null,
      zoomTestedOn: ymd(c.zoomTestedOn),
    };
  }
  const checkins = list(raw.checkins).flatMap((k) => {
    const label = typeof k.wave === "string" ? CHECKIN_LABEL[k.wave] : undefined;
    const state = CHECKIN_STATES.find((s) => s === k.state);
    return label && state ? [{ label, due: ymd(k.due), state }] : [];
  }).slice(0, 12);
  return { cohort, checkins, workbookUrl: WORKBOOK(course?.workbookUrl) };
}

/** "19:45": the time now in Eastern time. */
export const clockEt = (at = Date.now()): string =>
  new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The class as Salesforce sends it, for this member, with their own ratings. */
async function rawClass(env: Env, contactId: string, mock: boolean, today: string): Promise<Record<string, unknown>> {
  if (mock) return mockMemberClass(contactId, today);
  return ownRecord(env, "/class", contactId, { rater: await raterKey(env, contactId) });
}

/** The signed-in member's own class and check-ins. */
export async function memberClass(env: Env, contactId: string, mock: boolean): Promise<MemberClass> {
  const today = todayEt();
  return { ...shapeClass(await rawClass(env, contactId, mock, today), today, clockEt()), ...(callOpen(env) ? { callOpen: true } : {}) };
}

/**
 * Tonight's Zoom class for the signed-in member, to open inside the app (class-call.ts): their own link, on the day of a session only. The
 * name and address are the ones on their own record, which is how Zoom tells WCF who came.
 */
export async function memberRoom(env: Env, contactId: string, mock: boolean): Promise<CallRoom> {
  if (!callOpen(env)) throw new MemberServiceOff();
  const today = todayEt(), raw = await rawClass(env, contactId, mock, today), k = shapeClass(raw, today).cohort, own = obj(raw.cohort);
  if (!k?.joinUrl || k.state === "finished" || !k.sessions.some((s) => s.when === "today")) throw new MemberRefused("no_call");
  const room = await roomFor(env, k.joinUrl, "member", { name: str(own?.zoomName, 60) ?? "WCF member", email: str(own?.zoomEmail, 200) ?? "" });
  if (!room) throw new MemberRefused("no_call");
  return room;
}

// ── "Ask WCF to call me" ─────────────────────────────────────────────────────

function shapeCall(raw: Record<string, unknown>): MemberCall {
  const end = typeof raw.phoneEnding === "string" && /^\d{4}$/.test(raw.phoneEnding) ? raw.phoneEnding : null;
  return { waiting: raw.waiting === true, askedOn: raw.waiting === true ? ymd(raw.askedOn) : null, phoneEnding: end };
}

/** Whether the member's call request is still waiting. */
export async function memberCall(env: Env, contactId: string, mock: boolean): Promise<MemberCall> {
  return shapeCall(mock ? mockMemberCall(contactId) : await ownRecord(env, "/call", contactId));
}

export interface CallAsk { about: string; when: string; note?: string; phone?: string }
/**
 * Opens a Call Request for staff, unless one is already waiting (created = false; a new note is added to it). A phone number goes on
 * their Contact. support = the note has a watch phrase in it, so the page shows the writer the crisis lines and nothing else happens.
 */
export async function askForCall(env: Env, contactId: string, ask: CallAsk, mock: boolean): Promise<MemberCall & { created: boolean; support: boolean }> {
  const raw = mock ? mockMemberCall(contactId, ask) : mustBeFor(await servicePost(env, "/call", { contact: contactId, ...ask }), contactId);
  return { ...shapeCall(raw), created: raw.created === true, support: raw.support === true };
}

/** The end of the number on their record, and a new number for it. */
export async function memberPhone(env: Env, contactId: string, mock: boolean): Promise<{ phoneEnding: string | null }> {
  return { phoneEnding: (await memberCall(env, contactId, mock)).phoneEnding };
}
export async function savePhone(env: Env, contactId: string, phone: string, mock: boolean): Promise<{ phoneEnding: string | null }> {
  const raw = mock ? mockMemberPhone(contactId, phone) : mustBeFor(await servicePost(env, "/phone", { contact: contactId, phone }), contactId);
  return { phoneEnding: shapeCall(raw).phoneEnding };
}

// ── one-tap session rating ───────────────────────────────────────────────────

/** Rates one session of the member's own class. Salesforce checks the session is theirs and has started. */
export async function rateSession(env: Env, contactId: string, week: number, rating: Rating, mock: boolean): Promise<{ week: number; rating: Rating }> {
  const raw = mock ? mockMemberRate(contactId, week, rating)
    : mustBeFor(await servicePost(env, "/rate", { contact: contactId, rater: await raterKey(env, contactId), week, rating }), contactId);
  if (raw.week !== week || raw.rating !== rating) throw new SalesforceError("upstream", "rating answer did not match");
  return { week, rating };
}

// ── "Test your Zoom" ─────────────────────────────────────────────────────────

/** "It worked": stamps the day on their own class. Salesforce refuses (no_class) once the class is over, or without one. */
export async function zoomTested(env: Env, contactId: string, mock: boolean): Promise<{ zoomTestedOn: string }> {
  const raw = mock ? mockZoomTested(contactId) : mustBeFor(await servicePost(env, "/zoom-tested", { contact: contactId }), contactId);
  if (!raw) throw new MemberRefused("no_class");
  const on = ymd(raw.zoomTestedOn);
  if (!on) throw new SalesforceError("upstream", "zoom answer had no date");
  return { zoomTestedOn: on };
}

// ── the class dates as a calendar file ───────────────────────────────────────

/**
 * The member's sessions from today on, as an .ics file for their own calendar. On purpose it names no program and no week
 * topic (calendars are often shared or shown on a lock screen) and carries no Zoom link: the event points back to My class.
 * null when there is nothing ahead to add.
 */
export async function classCalendar(env: Env, contactId: string, mock: boolean, site: string, at = Date.now()): Promise<string | null> {
  const today = todayEt(at);
  const raw = await rawClass(env, contactId, mock, today);
  const c = obj(raw.cohort);
  if (!c || !str(c.name, 80) || c.finished === true || c.status === "Completed") return null;
  const { dated, start, minutes } = schedule(c);
  const ahead = dated.filter((s) => s.date >= today);
  if (start === null || ahead.length === 0) return null;
  const page = `${site}/member/class`;
  const stamp = icsStamp(at);
  const lines: string[] = [];
  for (const s of ahead) {
    // The same event keeps the same id, so adding the file again updates it instead of doubling it.
    const uid = (await mac(memberKey(env), "calendar", `${contactId}\n${str(c.name, 80)}\n${s.week}`)).slice(0, 32);
    lines.push(
      "BEGIN:VEVENT", `UID:${uid}@wcf-app`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=America/New_York:${icsDay(s.date)}T${icsClock(start)}`, `DURATION:PT${minutes}M`,
      `SUMMARY:${icsText(`WCF class, week ${s.week}`)}`,
      `DESCRIPTION:${icsText(`Join on Zoom from your WCF page: ${page}`)}`,
      `LOCATION:${icsText("Zoom (join from your WCF page)")}`,
      `URL:${page}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText("WCF class in 30 minutes")}`, "TRIGGER:-PT30M", "END:VALARM",
      "END:VEVENT",
    );
  }
  return icsFile(lines);
}

// ---------------------------------------------------------------- other members
/** Letters, marks and spaces only, so a name can carry no markup, link or number (a phone, an Id). */
const NAME = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

/**
 * "Sam R." from first name and last initial. Anything else Salesforce might send about a person is dropped here.
 * An apostrophe as a phone types it (De’Andre) counts as a plain one: left as it came, the name failed the check, and that
 * person was on nobody's list of classmates or alumni, and their battle buddy was told they had none.
 */
export function memberName(p: Record<string, unknown>): string | null {
  const first = typeof p.first === "string" ? p.first.normalize("NFC").replace(/[\u2018\u2019\u00B4`]/g, "'").replace(/\s+/g, " ").trim().slice(0, 40) : "";
  if (!first || !NAME.test(first)) return null;
  const initial = typeof p.initial === "string" && /^\p{Lu}$/u.test(p.initial) ? p.initial : null;
  return initial ? `${first} ${initial}.` : first;
}

/**
 * The Id of a listed person's profile photo (a Salesforce File), or null. It never reaches the browser: the list
 * swaps it for a ref that opens only for the member who asked (withPhotoRefs).
 */
const photoOf = (p: Record<string, unknown>): string | null => (isPhotoId(p.photo) ? p.photo : null);

export function shapeClassmates(raw: Record<string, unknown>): MemberClassmates {
  const classmates = list(raw.classmates).flatMap((p) => {
    const name = memberName(p);
    return name ? [{ name, team: TEAMS.find((t) => t === p.team) ?? null, photo: photoOf(p) }] : [];
  }).slice(0, 200);
  return { classmates };
}

export function shapeGraduates(raw: Record<string, unknown>): MemberGraduates {
  const graduate = raw.graduate === true;
  const graduates = graduate ? list(raw.graduates).flatMap((p) => {
    const name = memberName(p);
    const classOf = typeof p.classOf === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(p.classOf) ? p.classOf : null;
    return name ? [{ name, classOf, photo: photoOf(p) }] : [];
  }).slice(0, 2000) : [];
  return { graduate, graduates };
}

/**
 * The rest of the signed-in member's own class (Seth, Dec 21 2026: classmates see each other), each with a ref to
 * their photo if they have one (Seth, Dec 21 2026: whoever sees the name sees the photo).
 */
export async function memberClassmates(env: Env, contactId: string, mock: boolean): Promise<MemberClassmates> {
  const s = shapeClassmates(mock ? mockMemberClassmates(contactId) : await ownRecord(env, "/classmates", contactId));
  return { classmates: await withPhotoRefs(env, contactId, s.classmates) };
}

/** Once the signed-in member has finished: everyone else who has, with photo refs. Salesforce decides who has finished. */
export async function memberGraduates(env: Env, contactId: string, mock: boolean): Promise<MemberGraduates> {
  const s = shapeGraduates(mock ? mockMemberGraduates(contactId) : await ownRecord(env, "/graduates", contactId));
  return { graduate: s.graduate, graduates: await withPhotoRefs(env, contactId, s.graduates) };
}

/** The seven weeks and the workbook. Nothing personal, but still only for signed-in members. */
export async function memberCourse(env: Env, mock: boolean): Promise<MemberCourse> {
  const raw = obj(mock ? mockMemberCourse() : await serviceGet(env, "/course", {}));
  return { weeks: cleanWeeks(raw?.weeks), workbookUrl: WORKBOOK(raw?.workbookUrl) };
}
