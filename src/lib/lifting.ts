// Lifting programs on the Fitness page (Seth, Dec 23 2026: "preset different workouts, such as a weekly warrior lifting
// program", with links in the tables to "record the data for the workout, such as reps and weight", an explanation and a
// YouTube video). Shared by the Worker, the member pages and the staff page. No browser or Worker globals here.

import type { ExerciseArea } from "./fitness";

/** The same limits as WCF_MemberFitness (Salesforce). */
export const LIFT_MAX = { sets: 10, reps: 999, pounds: 1500, name: 80 } as const;
export const PLAN_MAX = { chars: 120_000, weeks: 16, days: 7, rows: 15, dayName: 60, cell: 40, note: 200 } as const;
/** A program sits this far along in its own weeks: "/3/2/1" is week 3, day 2, exercise 1. */
export interface LiftAt { program: string; week?: number; day?: number; slot?: number }

/** pair: "A1" and "A2" are done back to back. */
export interface PlanRow { pair: string | null; exercise: string; sets: number; reps: string; hard: string | null; rest: string | null; note: string | null }
export interface PlanDay { name: string; rows: PlanRow[] }
export interface PlanWeek { days: PlanDay[] }

/** One set done. pounds null = no weight added. */
export interface LiftSet { reps: number; pounds: number | null }
/** One exercise a member logged. program: the ref of the program, or null when WCF no longer shows it. now: part of the time through they are on, not one from before they started over. */
export interface Lift { program: string | null; now: boolean; week: number; day: number; slot: number; exercise: string; date: string; sets: LiftSet[] }
export interface LiftInput { program: string; week: number; day: number; slot: number; exercise: string; date: string; sets: LiftSet[] }

export const PLAN_HELP = "Weeks 1-2\nDay 1: Full body A\nBack squat | 3 | 8-10 | Stop 3 short | 2-3 min | Slow on the way down";

/** A lifting program and an exercise page, as a member gets them. ref is an opaque handle for this member only. days: the weekdays they do it on, once they added it to their own workouts (my-plans.ts). */
export interface ProgramText { ref: string; title: string; about: string; activity: string | null; minutes: number | null; level: string | null; needs: string[]; steps: string[]; plan: string; days: number[] | null }
/** area: where Stretch and bands lists it, if it does. */
export interface ExercisePage { area: ExerciseArea | null; title: string; about: string; needs: string[]; steps: string[]; watch: string[]; swap: string | null; video: string | null; also: string[] }
/** GET /api/member/fitness/programs. mail: where a member sends a workout of their own for WCF to add. */
export interface MemberLifting { mail: string; programs: ProgramText[]; exercises: ExercisePage[]; lifts: Lift[] }

const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
export const sameName = (s: string): string => squash(s).toLowerCase();

/**
 * Reads a program from the text staff type or paste. A week line ("Week 3" or "Weeks 1-4"), a day line ("Day 2: Upper
 * body"), then a line for each exercise: name | sets | reps | how hard | rest | note. Tabs work like |, so rows copied
 * from a spreadsheet can be pasted as they are. "A1: Name" and "A2: Name" are done back to back.
 */
export function readPlan(text: string): { weeks: PlanWeek[]; problems: string[] } {
  const weeks: PlanWeek[] = [], problems: string[] = [];
  let now: PlanWeek[] = [], day: PlanDay | null = null;
  const no = (n: number, why: string) => { if (problems.length < 8) problems.push(`Line ${n}: ${why}`); };
  if (text.length > PLAN_MAX.chars) return { weeks, problems: ["The plan is too long."] };
  text.split(/\r?\n/).forEach((raw, k) => {
    const at = k + 1;
    if (!raw.trim()) return;
    const w = /^weeks?\s+(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?\s*:?$/i.exec(raw.trim());
    if (w) {
      const from = Number(w[1]), to = Number(w[2] ?? w[1]);
      day = null;
      now = [];
      if (from !== weeks.length + 1 || to < from) return no(at, `the next week should be week ${weeks.length + 1}.`);
      if (to > PLAN_MAX.weeks) return no(at, `keep it to ${PLAN_MAX.weeks} weeks.`);
      for (let i = from; i <= to; i++) now.push({ days: [] });
      weeks.push(...now);
      return;
    }
    const d = /^day\s+(\d)\s*(?:[:.–-]\s*(.*))?$/i.exec(raw.trim());
    if (d) {
      day = null;
      if (!now.length) return no(at, "put a week line first, such as \"Weeks 1-4\".");
      const n = Number(d[1]), name = squash(d[2] ?? "");
      if (n !== now[0]!.days.length + 1) return no(at, `the next day should be day ${now[0]!.days.length + 1}.`);
      if (n > PLAN_MAX.days) return no(at, "a week has 7 days.");
      if (name.length > PLAN_MAX.dayName) return no(at, `keep the day's name to ${PLAN_MAX.dayName} characters.`);
      day = { name: name || `Day ${n}`, rows: [] };
      for (const x of now) x.days.push(day);
      return;
    }
    if (!day) return no(at, "put a day line first, such as \"Day 1: Full body\".");
    const [named = "", sets = "", reps = "", hard = "", rest = "", ...more] = raw.split(raw.includes("|") ? "|" : "\t").map(squash);
    const two = /^([A-F][1-4])[.:)]\s*(.+)$/.exec(named), exercise = two ? two[2]! : named;
    const note = squash(more.filter(Boolean).join(" ")), n = Number(sets);
    if (!exercise || exercise.length > LIFT_MAX.name) return no(at, `start with the exercise's name, up to ${LIFT_MAX.name} characters.`);
    if (!/^\d{1,2}$/.test(sets) || n < 1 || n > LIFT_MAX.sets) return no(at, `after the name, put how many sets, from 1 to ${LIFT_MAX.sets}.`);
    if (!reps) return no(at, "after the sets, put the reps, such as 8-10.");
    if ([reps, hard, rest].some((x) => x.length > PLAN_MAX.cell)) return no(at, `keep reps, how hard and rest to ${PLAN_MAX.cell} characters each.`);
    if (note.length > PLAN_MAX.note) return no(at, `keep the note to ${PLAN_MAX.note} characters.`);
    if (day.rows.length >= PLAN_MAX.rows) return no(at, `keep a day to ${PLAN_MAX.rows} exercises.`);
    day.rows.push({ pair: two ? two[1]! : null, exercise, sets: n, reps, hard: hard || null, rest: rest || null, note: note || null });
  });
  if (!problems.length) {
    if (!weeks.length) problems.push("Write the plan: a week line, a day line, then the exercises.");
    weeks.forEach((x, i) => {
      if (problems.length >= 8) return;
      if (!x.days.length) problems.push(`Week ${i + 1} has no days.`);
      else if (x.days.some((y) => !y.rows.length)) problems.push(`Week ${i + 1} has a day with no exercises.`);
    });
  }
  return { weeks, problems };
}

/** The plan as it is saved: one tidy line each, with | between the parts, so an exercise's name in it reads just as the table shows it. */
export const tidyPlan = (text: string): string =>
  text.split(/\r?\n/).map((l) => (l.includes("|") ? l.split("|") : l.replace(/\t+$/, "").split("\t")).map(squash).join(" | ").replace(/[\s|]+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();

type Named = { title: string; also: string[] };
export const findExercise = <T extends Named>(all: T[], name: string): T | undefined => {
  const n = sameName(name);
  return all.find((x) => sameName(x.title) === n) ?? all.find((x) => x.also.some((a) => sameName(a) === n));
};
/** Exercises in a plan that have no page, under any of its names, each once. */
export function withoutPage(weeks: PlanWeek[], pages: Named[]): string[] {
  const out = new Map<string, string>();
  for (const w of weeks) for (const d of w.days) for (const r of d.rows) if (!out.has(sameName(r.exercise)) && !findExercise(pages, r.exercise)) out.set(sameName(r.exercise), r.exercise);
  return [...out.values()];
}

/** "3 days a week", or "2 to 4 days a week". */
export function daysAWeek(weeks: PlanWeek[]): string {
  const n = weeks.map((w) => w.days.length), least = Math.min(...n), most = Math.max(...n);
  return `${least === most ? most : `${least} to ${most}`} ${most === 1 ? "day" : "days"} a week`;
}

// ── what a member logs ───────────────────────────────────────────────────────

/** Exercises held or carried for time: the number of a set is seconds. */
export const timed = (reps: string): boolean => /\bsec(ond)?s?\b/i.test(reps);
const pounds = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
/** Short enough for a table: "8 × 95, 8 × 95, 7 × 95 lb", or "12, 10, 10". */
export function setsText(sets: LiftSet[], sec: boolean): string {
  const any = sets.some((s) => s.pounds !== null), S = "\u00a0"; // a set never breaks across two lines
  return `${sets.map((s) => (s.pounds === null ? String(s.reps) : `${s.reps}${S}×${S}${pounds(s.pounds)}`)).join(", ")}${sec ? `${S}sec` : ""}${any ? `${S}lb` : ""}`;
}
export function setOk(s: LiftSet): boolean {
  const half = (n: number) => Math.round(n * 2) === n * 2;
  return Number.isInteger(s.reps) && s.reps >= 1 && s.reps <= LIFT_MAX.reps && (s.pounds === null || (Number.isFinite(s.pounds) && s.pounds >= 0.5 && s.pounds <= LIFT_MAX.pounds && half(s.pounds)));
}
export const setsOk = (sets: LiftSet[]): boolean => sets.length <= LIFT_MAX.sets && sets.every(setOk);
/** How sets are kept in Salesforce: "8x95,8x95,12x". */
export const packSets = (sets: LiftSet[]): string => sets.map((s) => `${s.reps}x${s.pounds ?? ""}`).join(",");
export function unpackSets(raw: unknown): LiftSet[] | null {
  if (typeof raw !== "string" || !raw) return null;
  const sets = raw.split(",").map((x) => {
    const m = /^(\d{1,3})x(\d{1,4}(?:\.5)?)?$/.exec(x);
    return { reps: m ? Number(m[1]) : 0, pounds: m?.[2] ? Number(m[2]) : null };
  });
  return setsOk(sets) ? sets : null;
}

/** What they logged for one line of the plan, this time through. A line staff have since changed to another exercise starts empty. */
export const liftAt = (lifts: Lift[], program: string, week: number, day: number, slot: number, exercise: string): Lift | undefined =>
  lifts.find((l) => l.now && l.program === program && l.week === week && l.day === day && l.slot === slot && sameName(l.exercise) === sameName(exercise));
/** Every time they logged this exercise, under any of its names and in any program, newest first. */
export const liftsOf = (lifts: Lift[], x: Named): Lift[] => {
  const names = new Set([x.title, ...x.also].map(sameName));
  return lifts.filter((l) => names.has(sameName(l.exercise))).sort((a, b) => b.date.localeCompare(a.date));
};

/** The first day with nothing logged after the last day they logged something on. Null when they have reached the end. */
export function nextDay(p: { ref: string; weeks: PlanWeek[] }, lifts: Lift[]): { week: number; day: number } | null {
  const mine = lifts.filter((l) => l.now && l.program === p.ref), all = p.weeks.flatMap((w, i) => w.days.map((_, j) => ({ week: i + 1, day: j + 1 })));
  let last = -1;
  all.forEach((d, i) => { if (mine.some((l) => l.week === d.week && l.day === d.day)) last = i; });
  return all[last + 1] ?? null;
}

// ── addresses and videos ─────────────────────────────────────────────────────

export const slugOf = (title: string): string => title.normalize("NFKD").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
export const programHref = (title: string, week?: number, day?: number, slot?: number): string =>
  ["/member/fitness/programs", slugOf(title), week, day, slot].filter((x) => x !== undefined).join("/");
export const exerciseHref = (title: string): string => `/member/fitness/exercises/${slugOf(title)}`;
/** Where on the Programs page an address points: a program (and a day, and an exercise in it), or an exercise's own page. exercise "" = the list of all of them. */
export interface LiftPlace { at?: LiftAt; exercise?: string }
export function liftAddress(path: string): LiftPlace | null {
  const e = /^\/member\/fitness\/exercises(?:\/([a-z0-9-]{1,80}))?$/.exec(path);
  if (e) return { exercise: e[1] ?? "" };
  const p = /^\/member\/fitness\/programs\/([a-z0-9-]{1,80})(?:\/([1-9]\d?)\/([1-7])(?:\/([1-9]\d?))?)?$/.exec(path);
  if (!p) return null;
  const n = (x?: string) => (x ? Number(x) : undefined);
  return { at: { program: p[1]!, week: n(p[2]), day: n(p[3]), slot: n(p[4]) } };
}

export const isVideo = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{11}$/.test(x);
/** The id of the YouTube video in an address someone copied, or null. */
export function videoOf(typed: string): string | null {
  const s = typed.trim();
  if (isVideo(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`), host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
    const id = host === "youtu.be" ? u.pathname.slice(1).split("/")[0]
      : host === "youtube.com" || host === "youtube-nocookie.com" ? u.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] : null;
    return isVideo(id) ? id : null;
  } catch {
    return null;
  }
}
export const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;
/** YouTube's privacy-enhanced player: it sets nothing in the browser until someone plays the video. */
export const playerUrl = (id: string): string => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;
