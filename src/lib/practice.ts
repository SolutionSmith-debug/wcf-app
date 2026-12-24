// Dog handlers' practice log: what a handler can log and how weeks are added up.
// Shared by the Worker (worker/handler*.ts) and the pages, so both use the same rules.
// No browser or Worker globals here.

import { isDay } from "./handler";

/** Up to 5 hours a session. */
export const MINUTES_MAX = 300;
/** A session can be logged up to this many days after the day it happened. */
export const BACK_DAYS = 30;
/** A handler can take a session back for this many days after logging it. */
export const REMOVE_DAYS = 14;
export const SKILLS_MAX = 12;
export const SKILL_MAX_LEN = 60;
/** Weeks shown to handlers and trainers. */
export const PRACTICE_WEEKS = 8;
/** Trainers see a handler flagged when nothing was logged for this long. */
export const QUIET_DAYS = 14;

/** One logged session, as the handler sees it. ref is an opaque handle for this member only. */
export interface PracticeSession {
  ref: string;
  dog: string | null;
  date: string;
  minutes: number;
  skills: string[];
  note: string | null;
  loggedAt: string;
  canRemove: boolean;
}

/** GET /api/member/handler/practice: the skills to choose from (set in Salesforce) and the last 13 weeks. */
export interface PracticeLog { skills: string[]; sessions: PracticeSession[] }

export interface PracticeWeek {
  /** The Monday the week starts on. */
  start: string;
  minutes: number;
  sessions: number;
}

/** The Monday on or before a day. */
export function weekStart(day: string): string {
  const t = Date.parse(`${day}T12:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
}

/** Minutes and sessions for each of the last n weeks (this week first), with empty weeks as zero. */
export function practiceWeeks(sessions: { date: string; minutes: number }[], today: string, n = PRACTICE_WEEKS): PracticeWeek[] {
  const first = weekStart(today);
  const weeks: PracticeWeek[] = [];
  for (let i = 0; i < n; i++) weeks.push({ start: new Date(Date.parse(`${first}T12:00:00Z`) - i * 7 * 86_400_000).toISOString().slice(0, 10), minutes: 0, sessions: 0 });
  const byStart = new Map(weeks.map((w) => [w.start, w]));
  for (const s of sessions) {
    if (!isDay(s.date) || s.date > today) continue;
    const w = byStart.get(weekStart(s.date));
    if (!w) continue;
    w.minutes += s.minutes;
    w.sessions += 1;
  }
  return weeks;
}

/** The skills practiced most often, most first (ties in the order given). */
export function topSkills(sessions: { skills: string[] }[], n = 3): string[] {
  const count = new Map<string, number>();
  for (const s of sessions) for (const k of s.skills) count.set(k, (count.get(k) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

/** The skills worked on most lately (sessions newest first) that are still on the list, then the list's own first ones, up to n. */
export function recentSkills(skills: string[], sessions: { skills: string[] }[], n: number): string[] {
  const lately = sessions.flatMap((s) => s.skills).filter((k) => skills.includes(k));
  return [...new Set([...lately, ...skills])].slice(0, n);
}

/** "1 hr 5 min", "45 min", "0 min". */
export function minutesText(n: number): string {
  const h = Math.floor(n / 60), m = n % 60;
  return h ? `${h} hr${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** Staff: one handler and dog, their last weeks, and their latest sessions (GET /api/handler-uploads/practice). */
export interface StaffPracticeRow {
  handlerId: string;
  handlerName: string;
  dogName: string;
  weeks: PracticeWeek[];
  lastOn: string | null;
  topSkills: string[];
  recent: { date: string; minutes: number; skills: string[]; note: string | null }[];
  /** Nothing logged for QUIET_DAYS or more. */
  quiet: boolean;
}
export interface StaffPractice { weeks: number; quietDays: number; rows: StaffPracticeRow[] }
