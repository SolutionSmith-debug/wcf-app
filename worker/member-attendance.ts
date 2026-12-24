// A member's own class attendance and make-ups, for My class.
//
//   GET  /api/member/attendance    (routes in member.ts; data from WCF_MemberAttendance as the member service user)
//   POST /api/member/makeup-link   { week }: "Email me my link" for a make-up that is open (WCF_MemberMakeupLink)
//
// Like every member read: the Contact comes from the session, the route takes no input, and Salesforce's answer is
// refused unless it names that same Contact. Then it is re-shaped field by field, so only this comes through: for
// each session that has happened, whether they were there, joined part of it, missed it, or nothing was recorded
// that night; and for a missed or part-joined session, where their make-up stands.
//
// The rule that matters most: a night with no record for anyone in the class is "unrecorded", never "missed"
// (that is what a quiet Zoom feed looks like). Salesforce decides which is which; this file only passes it on, and
// shows nothing at all for a class with no record on any night.
//
// Never minutes, join or leave times, the make-up link, worksheet answers, or why a make-up closed.
// Asking for the link again sends the same email WCF sent the first time. The answer says only that it went.

import { MemberRefused, mustBeFor, ownRecord, servicePost, todayEt } from "./member-data";
import { MY_MAKEUP_STATES, type MemberAttendance, type MyMakeup, type MyNight, type MyNightState } from "./attendance-types";
import { SalesforceError } from "./salesforce";
import type { Env } from "./types";

/** WCF_MemberAttendance, under WCF_MemberApi's /wcfmember/v1. */
const PATH = "/attendance/mine";
const WEEKS = 7;
/** Weeks 1 to 6 have a make-up; the last week has none (WCF_Makeup). */
export const MAKEUP_WEEKS = 6;
/** The share of the recording that counts as watched (WCF_Makeup.WATCH_THRESHOLD), if Salesforce doesn't say. */
const WATCH_NEEDED = 90;

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`)) ? x : null);
const instant = (x: unknown): string | null => (typeof x === "string" && INSTANT.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const percent = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? Math.min(100, Math.max(0, Math.round(x))) : null);

/** Salesforce's words for a night, in the member's. */
const NIGHT = new Map<unknown, MyNightState>([["present", "present"], ["partial", "partial"], ["absent", "missed"], ["no_data", "unrecorded"]]);

function shapeMakeup(m: Record<string, unknown> | null): MyMakeup | null {
  const state = MY_MAKEUP_STATES.find((s) => s === m?.state);
  if (!m || !state) return null;
  const live = state === "open" || state === "coming";
  const watched = state === "open" ? percent(m.watched) : null;
  return {
    state,
    due: live ? instant(m.due) : null,
    required: live && m.required === true,
    watched,
    watchedEnough: watched !== null && watched >= (percent(m.needed) ?? WATCH_NEEDED),
    doneOn: state === "done" ? ymd(m.completedOn) : null,
  };
}

/**
 * Field by field. A session dated after today is dropped, each week shows once, and a make-up shows only beside a
 * session they missed or part-joined in Weeks 1 to 6.
 */
export function shapeAttendance(raw: Record<string, unknown>, today: string): MemberAttendance {
  if (raw.inClass !== true) return { nights: [] };
  const seen = new Set<number>();
  const nights: MyNight[] = list(raw.sessions).flatMap((s) => {
    const week = s.week, date = ymd(s.date), state = NIGHT.get(s.state);
    if (typeof week !== "number" || !Number.isInteger(week) || week < 1 || week > WEEKS || !date || date > today || !state || seen.has(week)) return [];
    seen.add(week);
    const gap = state === "missed" || state === "partial";
    return [{ week, date, state, makeup: gap && week <= MAKEUP_WEEKS ? shapeMakeup(obj(s.makeup)) : null }];
  }).sort((a, b) => a.week - b.week);
  // No record on any night (an older class, or Zoom sent nothing throughout): show nothing, not seven "not recorded" lines.
  return { nights: nights.some((n) => n.state !== "unrecorded") ? nights : [] };
}

/**
 * A made-up member's attendance for the sample class in mock.ts (Week 1 two weeks ago, Week 2 last week, Week 3
 * today), shaped like Salesforce's answer: there for Week 1, missed Week 2, with a make-up open until tonight's
 * session. The second sample person isn't in a class.
 */
export function sampleAttendance(contactId: string, today: string, at = Date.now()): Record<string, unknown> {
  if (contactId.endsWith("2")) return { contactId, inClass: false, sessions: [] };
  const day = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const due = new Date(Math.ceil((at + 3 * 3_600_000) / 3_600_000) * 3_600_000).toISOString().replace(/\.\d+Z$/, "Z");
  return {
    contactId, inClass: true,
    sessions: [
      { week: 1, date: day(-14), state: "present", makeup: null },
      { week: 2, date: day(-7), state: "absent", makeup: { state: "open", due, required: false, watched: 40, needed: WATCH_NEEDED, completedOn: null } },
    ],
  };
}

/** The signed-in member's own attendance. contactId comes from the session and is checked again on the answer. */
export async function memberAttendance(env: Env, contactId: string, mock: boolean): Promise<MemberAttendance> {
  const today = todayEt();
  return shapeAttendance(mock ? sampleAttendance(contactId, today) : await ownRecord(env, PATH, contactId), today);
}

/** Emails the member their own open make-up for a week again. Salesforce finds it from their Contact, and refuses when none is open. */
export async function emailMakeupLink(env: Env, contactId: string, week: number, mock: boolean): Promise<{ week: number; sent: true }> {
  if (mock) {
    const mine = shapeAttendance(sampleAttendance(contactId, todayEt()), todayEt()).nights.find((n) => n.week === week);
    if (mine?.makeup?.state !== "open") throw new MemberRefused("no_makeup");
    return { week, sent: true };
  }
  const raw = mustBeFor(await servicePost(env, "/makeup-link/send", { contact: contactId, week }), contactId);
  if (raw.week !== week || raw.sent !== true) throw new SalesforceError("upstream", "make-up link answer did not match");
  return { week, sent: true };
}
