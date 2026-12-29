// Dog handlers' practice log: what a handler can log and how weeks are added up.
// Shared by the Worker (worker/handler*.ts) and the pages, so both use the same rules.
// No browser or Worker globals here.

import { isDay } from "./handler";
import type { PracticeWhere } from "./training-weather";

/** Up to 5 hours a session. */
export const MINUTES_MAX = 300;
/** A session can be logged up to this many days after the day it happened. */
export const BACK_DAYS = 30;
/** A handler can take a session back for this many days after logging it. */
export const REMOVE_DAYS = 14;
export const SKILLS_MAX = 12;
/** Why the skills picked can't be logged as one practice, or null. */
export const pickedProblem = (picked: readonly string[]): string | null =>
  !picked.length ? "Pick at least one skill you worked on."
    : picked.length > SKILLS_MAX ? `One training session holds up to ${SKILLS_MAX} skills, and you picked ${picked.length}. Untick ${picked.length - SKILLS_MAX}, or log the rest as a second session.`
      : null;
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
  /** Where they trained and the weather there. Null on a practice from before the place was required. */
  where: PracticeWhere | null;
  loggedAt: string;
  canRemove: boolean;
}

/** How often the dog does a command when it's asked, as the handler set it: 0 to 100, and 100 is proficient. on is the day they set it. */
export interface CommandLevel { percent: number; on: string }
export interface PracticeDog { ref: string; name: string; photo: boolean; levels: Record<string, CommandLevel> }
/** What a command's name leads to: its own lesson once WCF shows one, and a part of a training module that is about it. */
export interface CommandInfo { lesson: boolean; module: number | null; part: number | null; about: string | null; video: CommandVideo | null; /** Nobody at WCF has approved the description and the video yet. */ draft: boolean }
/** Someone else's video on YouTube: the page always says it isn't WCF's. */
export interface CommandVideo { id: string; title: string; by: string }
export const videoUrl = (v: CommandVideo): string => `https://www.youtube.com/watch?v=${v.id}`;

/** GET /api/member/handler/practice: the skills to choose from (set in Salesforce), their dogs with each command's level, and the last 13 weeks. */
export interface PracticeLog { skills: string[]; commands: Record<string, CommandInfo>; dogs: PracticeDog[]; sessions: PracticeSession[] }

export const PROFICIENT = 100;
/** The slider moves this much at a time. */
export const LEVEL_STEP = 5;
export const isPercent = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= PROFICIENT;

/** On the practice list but nothing a dog is asked to do, so "how often when asked" means nothing. A skill WCF adds later gets a slider. */
const NOT_ASKED = ["Public places", "Handling and grooming", "Other"];
export const hasLevel = (skill: string): boolean => !NOT_ASKED.includes(skill);

/** A command's own address: /member/practice/stay-or-wait. */
export const commandSlug = (skill: string): string => skill.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const commandHref = (skill: string): string => `/member/practice/${commandSlug(skill)}`;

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

/**
 * The notes from the last times this dog worked on the skills picked: up to `each` for a skill, newest first. A practice has
 * one note, so one that covered two of them shows once, under both. Sessions come newest first and name the dog, not its ref.
 */
export function earlierNotes(sessions: PracticeSession[], dog: string, picked: readonly string[], each = 2): { session: PracticeSession; about: string[] }[] {
  const left = new Map(picked.map((k) => [k, each]));
  return sessions.flatMap((session) => {
    if (!session.note || session.dog !== dog) return [];
    const about = session.skills.filter((k) => left.has(k));
    if (!about.some((k) => left.get(k)! > 0)) return [];
    for (const k of about) left.set(k, left.get(k)! - 1);
    return [{ session, about }];
  });
}

/** What is still missing before a practice can be logged, or null. The place and a note are always needed (Seth, Dec 28 2026); the weather isn't, because some days have none. */
export const missingProblem = (f: { place: boolean; note: string; dog: string }): string | null =>
  !f.place ? "Add where you trained: type the time you started and the place, then press Get the weather."
    : !f.note.trim() ? `Write a note about how ${f.dog} did.`
      : null;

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
  /** Opens this dog's photo, for this staff member only. */
  dogRef: string;
  dogPhoto: boolean;
  weeks: PracticeWeek[];
  lastOn: string | null;
  topSkills: string[];
  /** What the handler says, highest first. Not a trainer's judgement. */
  levels: { skill: string; percent: number; on: string }[];
  recent: { date: string; minutes: number; skills: string[]; note: string | null }[];
  /** Nothing logged for QUIET_DAYS or more. */
  quiet: boolean;
}
export interface StaffPractice { weeks: number; quietDays: number; rows: StaffPracticeRow[] }

/** The training history: a PDF for one dog, from one day to another, with the handler's notes or without. */
export interface HistoryAsk { from: string; to: string; notes: boolean }
export const historyFile = (h: HistoryAsk): string => `${h.from}_${h.to}${h.notes ? "_notes" : ""}.pdf`;
export function historyAsk(file: string, today: string): HistoryAsk | null {
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})(_notes)?\.pdf$/.exec(file);
  return m && isDay(m[1]) && isDay(m[2]) && m[1] >= "2000-01-01" && m[1] <= m[2] && m[2] <= today ? { from: m[1], to: m[2], notes: !!m[3] } : null;
}
