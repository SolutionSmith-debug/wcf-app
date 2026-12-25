// A member's class dates: when they can start a Resiliency class, and the place held for them. Shared by the Worker
// (worker/class-dates.ts) and My class.

/**
 * early: not ready for a class yet. waiting: in line for one. offered: a place is held for them until they answer.
 * booked: they have a place in a class that hasn't started. running: their class is on. none: nothing to pick, never why.
 */
export const DATE_STATES = ["none", "early", "waiting", "offered", "booked", "running"] as const;
export type DateState = (typeof DATE_STATES)[number];
export interface ClassStart { start: string; dayTime: string | null }
export interface ClassDates {
  state: DateState;
  /** The dates they picked. Both null: any time. */
  from: string | null; to: string | null;
  /** The class held for them or booked. */
  start: string | null; dayTime: string | null;
  /** Class starts being planned. */
  classes: ClassStart[];
  /** The missed-session rule, while WCF has it on. */
  rule: { misses: number; inARow: boolean } | null;
}
/**
 * Whether My class has a panel about their place or their dates. Not while their class runs, and not for a place in a class whose
 * first day isn't set yet: there is no day to show and nothing to answer, and the panel was an empty box headed "Your place".
 */
export const datesPanel = (d: Pick<ClassDates, "state" | "start">): boolean =>
  d.state !== "none" && d.state !== "running" && !(d.state === "booked" && !d.start);

/** How far ahead someone can pick (WCF_MemberClassDates.MAX_MONTHS). */
export const MAX_MONTHS_AHEAD = 18;

/** Why these dates can't be saved, or null. today: the Eastern day. Salesforce checks the same. */
export function datesProblem(from: string, to: string, today: string): string | null {
  if (!from || !to) return "Pick both a first and a last day, or choose \"Any time works\".";
  if (from < today) return "The first day has already passed. Pick today or later.";
  if (to < from) return "The last day is before the first day.";
  if (to > monthsOn(today, MAX_MONTHS_AHEAD)) return `Pick a last day in the next ${MAX_MONTHS_AHEAD} months.`;
  return null;
}
/** The same day some months on, or that month's last day. */
export function monthsOn(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
