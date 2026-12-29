// Staff time and spending: the lists, shapes and sums shared by the Worker (worker/time.ts) and the pages.
// No browser or Worker globals here. Keep ACTIVITIES, PROGRAMS and functionOf in step with the Salesforce
// picklists and WCF_TimeEntries.cls.

/** What kind of work. */
export const ACTIVITIES = [
  "Outreach and follow-up", "Intake and applications", "Classes and sessions", "Dog training and placements", "Community and events",
  "Donors and fundraising", "Grants", "Administration and finance", "Board and governance", "Systems and technology",
  "Staff training and meetings", "Other",
] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Which program the work was for. General = all of WCF. */
export const PROGRAMS = ["Resiliency", "Service Dog", "Community", "General"] as const;
export type Program = (typeof PROGRAMS)[number];
export const PROGRAM_LABEL: Record<Program, string> = {
  Resiliency: "Resiliency", "Service Dog": "Service dog", Community: "Community", General: "All of WCF",
};

/** The three groups Form 990 Part IX splits a charity's costs into. */
export const FUNCTIONS = ["Program services", "Management and general", "Fundraising"] as const;
export type Fn = (typeof FUNCTIONS)[number];
export const FUNCTION_HINT: Record<Fn, string> = {
  "Program services": "Work that delivers the programs",
  "Management and general": "Running WCF: admin, finance, board, systems",
  Fundraising: "Donors, grants and fundraising events",
};

const FUNDRAISING: readonly string[] = ["Donors and fundraising", "Grants"];
const MANAGEMENT: readonly string[] = ["Administration and finance", "Board and governance", "Systems and technology"];
const FOLLOWS_PROGRAM: readonly string[] = ["Staff training and meetings", "Other"];

/** Same rule as WCF_TimeEntries.functionOf in Salesforce. */
export function functionOf(activity: string, program: string): Fn {
  if (FUNDRAISING.includes(activity)) return "Fundraising";
  if (MANAGEMENT.includes(activity)) return "Management and general";
  if (FOLLOWS_PROGRAM.includes(activity)) return program === "General" ? "Management and general" : "Program services";
  return "Program services";
}

export const isActivity = (x: unknown): x is Activity => typeof x === "string" && (ACTIVITIES as readonly string[]).includes(x);
export const isProgram = (x: unknown): x is Program => typeof x === "string" && (PROGRAMS as readonly string[]).includes(x);
export const isFn = (x: unknown): x is Fn => typeof x === "string" && (FUNCTIONS as readonly string[]).includes(x);

export const MAX_MINUTES = 960;
export const OUTREACH_MAX_MINUTES = 480;
export const NOTE_MAX = 255;
export const LOCK_DAYS = 14;
/** Most days the My time page asks for at once. */
export const MAX_RANGE_DAYS = 62;
export const SPENDING_MONTHS = [6, 12, 18] as const;
export type SpendingMonths = (typeof SPENDING_MONTHS)[number];
export const MAX_HOURLY = 1000;
/** Quick answers to "How long did that take?" after recording outreach. */
export const QUICK_MINUTES = [5, 10, 15, 30, 45, 60] as const;

export const SOURCES = ["Entered", "Timer", "After outreach"] as const;
export type Source = (typeof SOURCES)[number];

/** A real calendar day, YYYY-MM-DD. */
export function isDay(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = Date.parse(`${x}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === x;
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** The Monday of the week a day falls in. */
export function weekStart(ymd: string): string {
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}

/** Only a super admin may change time for a day before this. */
export function lockedDay(ymd: string, today: string, lockDays = LOCK_DAYS): boolean {
  return daysBetween(ymd, today) > lockDays;
}

/** Note text as Salesforce keeps it: one line, single spaces, no control characters. Null when too long. */
export function cleanNote(x: unknown): string | null {
  if (x === undefined || x === null) return "";
  if (typeof x !== "string") return null;
  const s = x.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return s.length > NOTE_MAX ? null : s;
}

/** "45 min", "2 h", "1 h 30 min". */
export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/** Hours with one decimal: "12.5". */
export function hours(minutes: number): string {
  return (Math.round((minutes / 60) * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function dollars(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n >= 1000 ? 0 : 2 });
}

// ── shapes (GET /api/time and /api/time/spending) ─────────────────────────────

export interface TimeEntry {
  id: string;
  workedOn: string;
  /** null only for a running timer. */
  minutes: number | null;
  startedAt: string | null;
  activity: Activity;
  program: Program;
  fn: Fn;
  note: string;
  personId: string | null;
  personName: string | null;
  source: Source;
  /** Older than the lock: only a super admin can change it. */
  locked: boolean;
}

export interface MyTime {
  asOf: string;
  today: string;
  from: string;
  to: string;
  lockDays: number;
  spendingAdmin: boolean;
  running: TimeEntry | null;
  /** Somebody else on this shared login has a timer going, and a login has one at a time. */
  othersTimer?: boolean;
  entries: TimeEntry[];
}

export interface Sum { minutes: number; cost: number; uncostedMinutes: number }
export interface MonthRow extends Sum { month: string; fn: Fn }
export interface GroupRow extends Sum { activity: Activity; program: Program; fn: Fn }
export interface PersonRow extends Sum { userId: string; name: string }
export interface RateHistory { id: string; hourlyCost: number; from: string }
export interface RateRow { userId: string; name: string; current: number | null; history: RateHistory[] }

export interface Spending {
  asOf: string;
  from: string;
  to: string;
  monthsBack: SpendingMonths;
  /** More entries than Salesforce returns at once: totals are short. */
  truncated: boolean;
  months: MonthRow[];
  groups: GroupRow[];
  people: PersonRow[];
  rates: RateRow[];
}

// ── sums ─────────────────────────────────────────────────────────────────────

export function total(rows: readonly Sum[]): Sum {
  const t = rows.reduce((a, r) => ({ minutes: a.minutes + r.minutes, cost: a.cost + r.cost, uncostedMinutes: a.uncostedMinutes + r.uncostedMinutes }),
    { minutes: 0, cost: 0, uncostedMinutes: 0 });
  return { ...t, cost: Math.round(t.cost * 100) / 100 };
}

/** Every month from..to as YYYY-MM, oldest first. */
export function monthList(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (let i = 0; i < 36; i++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    out.push(k);
    if (k >= end) break;
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** The first month with any logged time, or null. Months before it are from before WCF logged time, not empty months. */
export function firstMonth(months: readonly MonthRow[]): string | null {
  let first: string | null = null;
  for (const r of months) if (r.minutes > 0 && (first === null || r.month < first)) first = r.month;
  return first;
}

/** The months of the period to show, oldest first: from the first month with logged time (or the period's start, if later). */
export function shownMonths(months: readonly MonthRow[], from: string, to: string): string[] {
  const first = firstMonth(months);
  if (first === null) return [];
  return monthList(from, to).filter((m) => m >= first);
}

/**
 * Staff cost per month at the pace of the last three whole months of logged time (fewer while logging is new; the
 * month in progress is left out). Null until a whole month of logged time is in the period. Counts costed time only.
 */
export function monthlyPace(months: readonly MonthRow[], from: string, to: string): { perMonth: number; months: number } | null {
  const whole = shownMonths(months, from, to).slice(0, -1).slice(-3);
  if (whole.length === 0) return null;
  const sum = months.filter((r) => whole.includes(r.month)).reduce((a, r) => a + r.cost, 0);
  return { perMonth: Math.round((sum / whole.length) * 100) / 100, months: whole.length };
}

/** Share of costed time cost per group, as whole percents that add to 100 (largest remainder). */
export function shares(months: readonly MonthRow[]): Record<Fn, number> {
  const by: Record<Fn, number> = { "Program services": 0, "Management and general": 0, Fundraising: 0 };
  for (const r of months) by[r.fn] += r.cost;
  const all = by["Program services"] + by["Management and general"] + by.Fundraising;
  if (all <= 0) return { "Program services": 0, "Management and general": 0, Fundraising: 0 };
  const raw = FUNCTIONS.map((f) => ({ f, v: (by[f] / all) * 100 }));
  const out = Object.fromEntries(raw.map((x) => [x.f, Math.floor(x.v)])) as Record<Fn, number>;
  let left = 100 - FUNCTIONS.reduce((a, f) => a + out[f], 0);
  for (const x of [...raw].sort((a, b) => (b.v % 1) - (a.v % 1))) {
    if (left <= 0) break;
    out[x.f]++;
    left--;
  }
  return out;
}
