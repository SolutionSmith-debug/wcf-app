// The Fitness page (Seth and A.J., Dec 23 2026): a member's workout log, and WCF's workouts, challenges and recipes.
// Shared by the Worker (worker/fitness*.ts) and the pages, so both use the same rules. No browser or Worker globals here.

import { isVideo, readPlan } from "./lifting";
import { practiceWeeks, weekStart } from "./practice";

/** The same limits as WCF_MemberFitness (Salesforce). */
export const MINUTES_MAX = 300;
export const BACK_DAYS = 30;
export const NOTE_MAX = 500;
/** Weeks of the log a member sees added up. */
export const LOG_WEEKS = 8;
export const EFFORTS = ["Easy", "Medium", "Hard"] as const;
export type Effort = (typeof EFFORTS)[number];

export const FITNESS_KINDS = ["Workout", "Challenge", "Recipe", "Program", "Exercise"] as const;
export type FitnessKind = (typeof FITNESS_KINDS)[number];
export const GOAL_TYPES = ["Workouts", "Minutes", "Days"] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

/** Pages of the Fitness section, in order. "" is the log itself. The leaderboard is one for every member (src/lib/leaderboard.ts), and has its own line in the menu too. Stretch and bands lists the exercises with an area (EXERCISE_AREAS). Programs also has a page for each program, day and exercise (src/lib/lifting.ts), and My workouts one for each workout and the builder (member-workouts.ts). */
export const FITNESS_TABS = [
  { key: "", label: "My log" }, { key: "leaderboard", label: "Leaderboard" }, { key: "programs", label: "Programs" }, { key: "workouts", label: "Workouts" }, { key: "stretch", label: "Stretch and bands" }, { key: "mine", label: "My workouts" }, { key: "challenges", label: "Challenges" }, { key: "recipes", label: "Recipes" },
] as const;
export type FitnessTab = (typeof FITNESS_TABS)[number]["key"];

/**
 * What a member reads before they share their log (Seth, Dec 23 2026: "Sharing starts off. If a member turns it on, chosen
 * staff see days and minutes, never the member's notes. They can turn it off any time."). New words need a new version:
 * staff then stop seeing anyone who agreed to the old ones until they have read these.
 */
export const SHARE_TERMS = {
  version: "2026-12-23",
  points: [
    "The staff WCF chooses for this see your name, how many days you worked out each week, and how many minutes.",
    "They don't see your notes, what kind of workout it was or how hard it felt.",
    "They see workouts from today on, never older ones.",
    "Someone may ask how you're doing if your weeks change. Nobody watches your log as you fill it in, so it isn't a way to ask for help.",
    "You can turn this off any time. Staff stop seeing your log right away.",
  ],
} as const;

/** Where an exercise is listed on Stretch and bands (Seth and A.J., Dec 24 2026). Kept as its activity; none = only with the lifting exercises. */
export const EXERCISE_AREAS = ["Stretching", "Range of motion", "Bands"] as const;
export type ExerciseArea = (typeof EXERCISE_AREAS)[number];
export const areaOf = (x: unknown): ExerciseArea | null => EXERCISE_AREAS.find((a) => a === x) ?? null;

/** One workout, challenge, recipe, lifting program or exercise, as WCF wrote it. */
export interface FitnessWords {
  kind: FitnessKind;
  title: string;
  about: string;
  /** Workout: what it is logged as. Challenge: the only activity that counts; null = any. Exercise: its area. */
  activity: string | null;
  minutes: number | null;
  level: Effort | null;
  needs: string[];
  steps: string[];
  serves: number | null;
  goalType: GoalType | null;
  goal: number | null;
  starts: string | null;
  ends: string | null;
  /** Program: its weeks, days and exercises (readPlan in lifting.ts). */
  plan: string | null;
  /** Exercise: what to watch for, an easier option, the id of a YouTube video, and other names programs use for it. */
  watch: string[];
  swap: string | null;
  video: string | null;
  also: string[];
}
/** What a kind leaves empty. */
export const NO_WORDS: Omit<FitnessWords, "kind" | "title" | "about"> = {
  activity: null, minutes: null, level: null, needs: [], steps: [], serves: null, goalType: null, goal: null, starts: null, ends: null, plan: null, watch: [], swap: null, video: null, also: [],
};
/** As a member gets it. ref is an opaque handle for this member only. days: the weekdays they do a workout on, once they added it to their own (my-plans.ts). */
export interface FitnessItem extends FitnessWords { ref: string; joined: boolean; days: number[] | null }
export interface LoggedWorkout { ref: string; date: string; activity: string; minutes: number; effort: Effort | null; note: string | null; workout: string | null }
export interface FitnessShare { on: boolean; since: string | null }
/** GET /api/member/fitness */
export interface MemberFitness { activities: string[]; log: LoggedWorkout[]; items: FitnessItem[]; share: FitnessShare }
export interface WorkoutInput { date: string; activity: string; minutes: number; effort: Effort | null; note: string | null; workout: string | null }

type Done = Pick<LoggedWorkout, "date" | "activity" | "minutes">;

/** How far a member is in a challenge: every workout they logged within its dates counts, also from before they joined. */
export function challengeProgress(c: Pick<FitnessWords, "goalType" | "goal" | "activity" | "starts" | "ends">, log: Done[]): { done: number; goal: number; met: boolean } {
  const goal = c.goal ?? 0;
  const counts = log.filter((w) => c.starts !== null && c.ends !== null && w.date >= c.starts && w.date <= c.ends && (c.activity === null || w.activity === c.activity));
  const done = c.goalType === "Minutes" ? counts.reduce((n, w) => n + w.minutes, 0) : c.goalType === "Days" ? new Set(counts.map((w) => w.date)).size : counts.length;
  return { done, goal, met: goal > 0 && done >= goal };
}
export const challengeState = (c: Pick<FitnessWords, "starts" | "ends">, today: string): "soon" | "now" | "over" =>
  c.starts !== null && today < c.starts ? "soon" : c.ends !== null && today > c.ends ? "over" : "now";

/** "20 workouts", "1 day": the goal in words. */
export function goalText(type: GoalType | null, n: number): string {
  const one = type === "Minutes" ? "minute" : type === "Days" ? "day" : "workout";
  return `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
}
/** What to do, in one sentence. */
export const challengeRule = (c: Pick<FitnessWords, "goalType" | "goal" | "activity">): string =>
  `${c.goalType === "Days" ? "Work out on" : "Log"} ${goalText(c.goalType, c.goal ?? 0)}.${c.activity ? ` Only "${c.activity}" counts.` : " Any workout counts."}`;

export interface FitnessWeek { start: string; minutes: number; days: number }
/** Minutes and days worked out for each of the last n weeks, this week first. */
export function fitnessWeeks(log: { date: string; minutes: number }[], today: string, n = LOG_WEEKS): FitnessWeek[] {
  const byDay = new Map<string, number>();
  for (const w of log) byDay.set(w.date, (byDay.get(w.date) ?? 0) + w.minutes);
  return practiceWeeks([...byDay].map(([date, minutes]) => ({ date, minutes })), today, n).map((w) => ({ start: w.start, minutes: w.minutes, days: w.sessions }));
}
export const daysText = (n: number): string => `${n} ${n === 1 ? "day" : "days"}`;

// ── staff ────────────────────────────────────────────────────────────────────

/** One workout, challenge or recipe on the staff page. used: a member joined it or logged it, so its rules are locked and it can't be deleted. */
export interface StaffFitnessItem extends FitnessWords { id: string; version: string; shown: boolean; shownOn: string | null; shownBy: string | null; used: boolean }
export interface StaffFitness { activities: string[]; items: StaffFitnessItem[] }

/** Weeks of shared logs staff see. The same as WCF_AppFitness.WEEKS. */
export const SHARED_WEEKS = 8;
/** Nothing logged for this long is worth a look. */
export const QUIET_DAYS = 14;
/** One member who shares: days and minutes only. */
export interface SharedLog { id: string; name: string; since: string; lastOn: string | null; weeks: FitnessWeek[]; change: "quiet" | "less" | null }
export interface SharedLogs { people: SharedLog[] }

const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
/**
 * Whether someone's weeks changed enough to be worth asking about. quiet: nothing logged for 14 days. less: last week was
 * under half of what they did on average in the 4 weeks before it. Only weeks they shared in full count, and there have to
 * be 4 of those. It says something about a log, never about a person.
 */
export function sharedChange(p: Pick<SharedLog, "since" | "lastOn" | "weeks">, today: string): SharedLog["change"] {
  if (daysBetween(p.lastOn ?? p.since, today) >= QUIET_DAYS) return "quiet";
  const [, last, ...before] = p.weeks, four = before.slice(0, 4);
  if (four.length < 4 || four[3].start < p.since) return null;
  const usual = four.reduce((n, w) => n + w.minutes, 0) / 4;
  return usual >= 30 && last.minutes < usual / 2 ? "less" : null;
}
/** Weeks before someone shared are not shown as empty: nobody knows what they did then. */
export const sharedFrom = (since: string): string => weekStart(since);

// ── what staff may save ──────────────────────────────────────────────────────

export const ITEM_MAX = { title: 80, about: 300, need: 120, step: 400, rows: 25, minutes: 300, serves: 50, goal: 10_000, days: 62, swap: 250, also: 70 } as const;
export const FITNESS_REFUSALS = {
  changed: "Someone else changed this while you had it open. It now shows how it stands. Look at it and try again.",
  joined: "Members already joined or logged this. What a challenge counts, its goal and its dates can't change now, and it can't be deleted. You can hide it.",
  over: "This challenge is already over. Give it new dates first.",
  full: "The list is full. Delete some you no longer need first.",
} as const;
export type FitnessRefusal = keyof typeof FITNESS_REFUSALS;
export const isFitnessRefusal = (x: unknown): x is FitnessRefusal => typeof x === "string" && Object.hasOwn(FITNESS_REFUSALS, x);

const realDay = (x: string | null): x is string => x !== null && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x;
const whole = (n: number | null, max: number): boolean => n !== null && Number.isInteger(n) && n >= 1 && n <= max;

/** What still needs fixing before a workout, challenge or recipe can be saved. */
export function itemProblems(i: FitnessWords): string[] {
  const out: string[] = [];
  if (!i.title || i.title.length > ITEM_MAX.title) out.push(`Give it a name, up to ${ITEM_MAX.title} characters.`);
  if (!i.about || i.about.length > ITEM_MAX.about) out.push(`Say what it is in a sentence or two, up to ${ITEM_MAX.about} characters.`);
  if (i.kind === "Challenge") {
    if (!i.goalType) out.push("Choose what counts.");
    if (!whole(i.goal, ITEM_MAX.goal)) out.push("Type the goal as a whole number.");
    if (!realDay(i.starts) || !realDay(i.ends)) out.push("Choose the first and the last day.");
    else if (i.ends < i.starts) out.push("The last day can't be before the first day.");
    else if (daysBetween(i.starts, i.ends) >= ITEM_MAX.days) out.push(`Keep it to ${ITEM_MAX.days} days or fewer.`);
    else if (i.goalType === "Days" && (i.goal ?? 0) > daysBetween(i.starts, i.ends) + 1) out.push("The goal has more days than the challenge.");
    return out;
  }
  if (i.kind !== "Exercise" && !whole(i.minutes, ITEM_MAX.minutes)) out.push(`Type how many minutes it takes, from 1 to ${ITEM_MAX.minutes}.`);
  if (i.kind === "Program") {
    out.push(...readPlan(i.plan ?? "").problems);
  } else if (i.kind === "Exercise") {
    if (i.video !== null && !isVideo(i.video)) out.push("That isn't the address of a YouTube video. Copy it from the video's page.");
    if ((i.swap?.length ?? 0) > ITEM_MAX.swap) out.push(`Keep the easier option to ${ITEM_MAX.swap} characters.`);
    if (i.also.some((x) => x.length > ITEM_MAX.also)) out.push(`Keep each other name to ${ITEM_MAX.also} characters.`);
  }
  if (i.kind === "Workout" || i.kind === "Program") {
    if (!i.activity) out.push("Choose what kind of workout it is.");
    if (!i.level) out.push("Choose how hard it is.");
  } else if (i.kind === "Recipe") {
    if (!whole(i.serves, ITEM_MAX.serves)) out.push("Type how many people it feeds.");
    if (!i.needs.length) out.push("List the ingredients, one on each line.");
  }
  if (!i.steps.length) out.push("Write the steps, one on each line.");
  if (i.needs.length > ITEM_MAX.rows || i.steps.length > ITEM_MAX.rows || i.watch.length > ITEM_MAX.rows || i.also.length > ITEM_MAX.rows) out.push(`Keep each list to ${ITEM_MAX.rows} lines.`);
  if (i.needs.some((x) => x.length > ITEM_MAX.need)) out.push(`Keep each ${i.kind === "Recipe" ? "ingredient" : "thing they need"} to ${ITEM_MAX.need} characters.`);
  if ([...i.steps, ...i.watch].some((x) => x.length > ITEM_MAX.step)) out.push(`Keep each step to ${ITEM_MAX.step} characters.`);
  return out;
}
