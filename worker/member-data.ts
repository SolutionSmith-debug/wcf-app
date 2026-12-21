// Salesforce for the member side. Members have no Salesforce login, so these calls run as one
// limited Salesforce user (client credentials) that can run the Apex class WCF_MemberApi and
// nothing else: it has no access to any object, so its key opens no records on its own.

import { open, seal } from "./crypto";
import { mockMemberClass, mockMemberClassmates, mockMemberCourse, mockMemberGraduates, mockMemberHome } from "./mock";
import { SalesforceError, isSalesforceHost } from "./salesforce";
import { now } from "./session";
import type { CheckinState, Env, MemberClass, MemberClassmates, MemberCourse, MemberGraduates, MemberHome, SessionWhen } from "./types";

const BASE = "/services/apexrest/wcfmember/v1";
const TIMEOUT_MS = 15_000;
const TOKEN_KEY = "service_token";

/** The Salesforce user for the member side isn't set up on this deployment. */
export class MemberServiceOff extends Error {}

export const serviceReady = (env: Env): boolean => Boolean(env.SF_MEMBER_URL && env.SF_MEMBER_CLIENT_ID && env.SF_MEMBER_CLIENT_SECRET);

async function newToken(env: Env): Promise<string> {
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
  return token;
}

async function savedToken(env: Env): Promise<string | null> {
  const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(TOKEN_KEY).first<{ value: string }>();
  try {
    return row ? await open(env.TOKEN_ENC_KEY, row.value) : null;
  } catch {
    return null;
  }
}

/** GET from WCF_MemberApi as the service user, with one fresh sign-in if the saved one has ended. */
export async function serviceGet(env: Env, path: string, query: Record<string, string>): Promise<unknown> {
  if (!serviceReady(env)) throw new MemberServiceOff();
  if (!isSalesforceHost(env.SF_MEMBER_URL!)) throw new SalesforceError("upstream", "bad member service address");
  const u = new URL(BASE + path, env.SF_MEMBER_URL);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const go = (t: string) => fetch(u, { headers: { Authorization: `Bearer ${t}`, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const saved = await savedToken(env);
  let res = await go(saved ?? (await newToken(env)));
  if (res.status === 401 && saved) res = await go(await newToken(env));
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member service ${res.status}`);
  return res.json();
}

/** POST to WCF_MemberApi (or a longer mapping under it) as the service user. The caller puts the contact in the body, from the session. */
export async function servicePost(env: Env, path: string, body: Record<string, unknown>): Promise<unknown> {
  if (!serviceReady(env)) throw new MemberServiceOff();
  if (!isSalesforceHost(env.SF_MEMBER_URL!)) throw new SalesforceError("upstream", "bad member service address");
  const u = new URL(BASE + path, env.SF_MEMBER_URL);
  const go = (t: string) => fetch(u, {
    method: "POST",
    headers: { Authorization: `Bearer ${t}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const saved = await savedToken(env);
  let res = await go(saved ?? (await newToken(env)));
  if (res.status === 401 && saved) res = await go(await newToken(env));
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member service ${res.status}`);
  return res.json();
}

export const isRecordId = (x: unknown): x is string => typeof x === "string" && /^003[A-Za-z0-9]{15}$/.test(x);
const TRACK_LABEL = { resiliency: "Resiliency Program", k9: "Service Dog Program" } as const;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object") : []);

/** Salesforce's answer about one member, refused unless it names that same member. */
export async function ownRecord(env: Env, path: string, contactId: string): Promise<Record<string, unknown>> {
  const raw = (await serviceGet(env, path, { contact: contactId })) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || !isRecordId(raw.contactId) || raw.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return raw;
}

/** The signed-in member's own steps. contactId comes from the session and is checked again on the answer. */
export async function memberHome(env: Env, contactId: string, mock: boolean): Promise<MemberHome> {
  if (mock) return mockMemberHome(contactId);
  const raw = await ownRecord(env, "/home", contactId);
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
    }] : [])),
  };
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

/** Field by field: only what a member may see, with each session placed against today. */
export function shapeClass(raw: Record<string, unknown>, today: string): MemberClass {
  const course = obj(raw.course);
  const titles = new Map(cleanWeeks(course?.weeks).map((w) => [w.week, w.title]));
  const c = obj(raw.cohort);
  let cohort: MemberClass["cohort"] = null;
  if (c && str(c.name, 80)) {
    const dated = list(c.sessions).flatMap((s) => {
      const week = s.week, date = ymd(s.date);
      return typeof week === "number" && Number.isInteger(week) && week >= 1 && week <= 12 && date ? [{ week, date }] : [];
    }).sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week).slice(0, 12);
    const next = dated.find((s) => s.date > today)?.date;
    const hasToday = dated.some((s) => s.date === today);
    const sessions = dated.map((s) => ({
      week: s.week, title: titles.get(s.week) ?? null, date: s.date,
      when: (s.date < today ? "past" : s.date === today ? "today" : !hasToday && s.date === next ? "next" : "later") as SessionWhen,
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
    };
  }
  const checkins = list(raw.checkins).flatMap((k) => {
    const label = typeof k.wave === "string" ? CHECKIN_LABEL[k.wave] : undefined;
    const state = CHECKIN_STATES.find((s) => s === k.state);
    return label && state ? [{ label, due: ymd(k.due), state }] : [];
  }).slice(0, 12);
  return { cohort, checkins, workbookUrl: WORKBOOK(course?.workbookUrl) };
}

/** The signed-in member's own class and check-ins. */
export async function memberClass(env: Env, contactId: string, mock: boolean): Promise<MemberClass> {
  const today = todayEt();
  if (mock) return shapeClass(mockMemberClass(contactId, today), today);
  return shapeClass(await ownRecord(env, "/class", contactId), today);
}

// ---------------------------------------------------------------- other members
/** Letters, marks and spaces only, so a name can carry no markup, link or number (a phone, an Id). */
const NAME = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

/** "Sam R." from first name and last initial. Anything else Salesforce might send about a person is dropped here. */
export function memberName(p: Record<string, unknown>): string | null {
  const first = typeof p.first === "string" ? p.first.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 40) : "";
  if (!first || !NAME.test(first)) return null;
  const initial = typeof p.initial === "string" && /^\p{Lu}$/u.test(p.initial) ? p.initial : null;
  return initial ? `${first} ${initial}.` : first;
}

export function shapeClassmates(raw: Record<string, unknown>): MemberClassmates {
  const classmates = list(raw.classmates).flatMap((p) => {
    const name = memberName(p);
    return name ? [{ name, team: TEAMS.find((t) => t === p.team) ?? null }] : [];
  }).slice(0, 200);
  return { classmates };
}

export function shapeGraduates(raw: Record<string, unknown>): MemberGraduates {
  const graduate = raw.graduate === true;
  const graduates = graduate ? list(raw.graduates).flatMap((p) => {
    const name = memberName(p);
    const classOf = typeof p.classOf === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(p.classOf) ? p.classOf : null;
    return name ? [{ name, classOf }] : [];
  }).slice(0, 2000) : [];
  return { graduate, graduates };
}

/** The rest of the signed-in member's own class (Seth, Dec 21 2026: classmates see each other). */
export async function memberClassmates(env: Env, contactId: string, mock: boolean): Promise<MemberClassmates> {
  return shapeClassmates(mock ? mockMemberClassmates(contactId) : await ownRecord(env, "/classmates", contactId));
}

/** Once the signed-in member has finished: everyone else who has. Salesforce decides who has finished. */
export async function memberGraduates(env: Env, contactId: string, mock: boolean): Promise<MemberGraduates> {
  return shapeGraduates(mock ? mockMemberGraduates(contactId) : await ownRecord(env, "/graduates", contactId));
}

/** The seven weeks and the workbook. Nothing personal, but still only for signed-in members. */
export async function memberCourse(env: Env, mock: boolean): Promise<MemberCourse> {
  const raw = obj(mock ? mockMemberCourse() : await serviceGet(env, "/course", {}));
  return { weeks: cleanWeeks(raw?.weeks), workbookUrl: WORKBOOK(raw?.workbookUrl) };
}
