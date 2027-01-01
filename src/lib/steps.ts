// The "To do" list on My steps: everything a member can act on, in one list, in the order it is due.
// What is on the list is worked out here; the page says it in words and gives each its button.
// No browser or Worker globals here.

import { bookingStands, type MemberBooking } from "./booking";
import { buddyNames, sundayOf, type MemberBuddies } from "./buddies";
import type { BoardMine } from "./board-meetings";
import type { ClassDates } from "./class-dates";
import { foodRecalled, type MemberFeeding } from "./feeding";
import type { DueReminder } from "./handler";
import { newNotes, sessionOver, type MemberTrainingSession } from "./training-sessions";
import { canDoNow, nextModule, signLeft } from "./training-next";
import type { TrainingCard } from "./training-types";
import type { MyOutreach } from "./volunteer-outreach";
import type { Side, WorkbookPlace } from "./workbook";

/** One thing to do. Its due day is Eastern, YYYY-MM-DD; null = no date. */
export type Step =
  | { kind: "message"; due: null; count: number }
  /** WCF holds a place for them in a class, until they say yes or no. */
  | { kind: "place"; due: null; start: string; dayTime: string | null }
  /** WCF wrote about them for the community, and asks before showing it. */
  | { kind: "about"; due: null; count: number }
  /** WCF answered something they asked in a lesson. */
  | { kind: "answer"; due: null; side: Side; n: number; count: number }
  /** The food in a dog's feeding plan was recalled. */
  | { kind: "feeding"; due: null; dog: string }
  /** place: which reminder it is on My dog, from 1, so its button opens the form for that one. */
  | { kind: "record"; due: string; record: DueReminder; place: number }
  | { kind: "makeup"; due: string | null; week: number; until: string | null; required: boolean; watchedEnough: boolean }
  | { kind: "checkin"; due: string | null; label: string }
  /** Their battle buddy, once a week while the class runs. Due that Sunday, so it is never late. */
  | { kind: "buddy"; due: string; who: string }
  | { kind: "zoom"; due: null }
  | { kind: "quiz"; due: null; week: number; more: number; needed: boolean }
  | { kind: "rate"; due: null; week: number; title: string | null }
  /** A dog handler's next module: open its lesson, try the quiz again, or sign. */
  | { kind: "module"; due: null; n: number; title: string; todo: "start" | "again" | "sign" }
  /** A one-on-one training session that is set, and a trainer's notes they haven't read. */
  | { kind: "session"; due: string; at: string; dog: string }
  | { kind: "notes"; due: null; dog: string; at: string | null }
  /** Something WCF’s board waits for from them: they sit on it. */
  | { kind: "board"; due: string | null; what: BoardMine; n: number }
  /** A call with WCF that has a day and time, or one WCF had to call off. at null: WCF couldn't set a time. */
  | { kind: "booked"; due: string | null; at: string | null; name: string; how: "phone" | "zoom"; who: string | null; off: boolean }
  /** An outreach volunteer's open tasks, due with the first of them. agreed false = the volunteer policies come first. */
  | { kind: "outreach"; due: string | null; agreed: boolean; count: number; late: number }
  | { kind: "photo"; due: null };

export interface StepsFrom {
  /** How many messages from WCF they haven't opened. */
  unread?: number;
  /** Where they stand with their next class (src/lib/class-dates.ts). */
  dates?: Pick<ClassDates, "state" | "start" | "dayTime">;
  /** How many posts about them wait for their yes. */
  aboutYou?: number;
  /** Where they wrote in their workbook, with answers they haven't opened. */
  workbook?: WorkbookPlace[];
  /** Their battle buddy, and whether they have talked this week. */
  buddy?: MemberBuddies["buddy"];
  /** A dog handler's feeding trackers. */
  feeding?: MemberFeeding;
  /** Dog records due again within 30 days, or past due. */
  reminders?: DueReminder[];
  nights?: { week: number; makeup: { state: string; due: string | null; required: boolean; watchedEnough: boolean } | null }[];
  /** WCF invited them to the intake check-in and it isn't handed in yet. It has no due day. */
  intakeOpen?: boolean;
  checkins?: { label: string; due: string | null; state: string }[];
  checks?: { inClass: boolean; finished: boolean; required: boolean; weeks: { week: number; open: boolean; done: boolean }[] } | null;
  modules?: TrainingCard[];
  sessions?: MemberTrainingSession[];
  bookings?: MemberBooking[];
  needsZoom?: boolean;
  rate?: { week: number; title: string | null };
  /** What waits on them as a member of WCF’s board. */
  board?: BoardMine[];
  /** What they do as an outreach volunteer. */
  outreach?: Pick<MyOutreach, "named" | "agreed" | "tasks">;
  /** True only when WCF was asked and has no photo of them. */
  needsPhoto?: boolean;
}

/** The Eastern day a moment falls on. */
function dayEt(iso: string | null): string | null {
  const t = iso === null ? NaN : Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** Something due this many days ahead or sooner comes before the things with no date. */
const SOON_DAYS = 14;

/** A message from WCF, a place held for them, an answer, word about a dog's food or a board meeting in session first. Then late and due soon, by day; then things with no date; then what is due later. The photo waits until last. */
export function memberSteps(from: StepsFrom, today: string): Step[] {
  const steps: Step[] = [];
  if (from.unread) steps.push({ kind: "message", due: null, count: from.unread });
  if (from.dates?.state === "offered" && from.dates.start) steps.push({ kind: "place", due: null, start: from.dates.start, dayTime: from.dates.dayTime });
  for (const p of from.workbook ?? []) if (p.news) steps.push({ kind: "answer", due: null, side: p.side, n: p.n, count: p.news });
  for (const d of from.feeding?.dogs ?? []) if (foodRecalled(d, from.feeding!.foods)) steps.push({ kind: "feeding", due: null, dog: d.name });
  for (const [i, record] of (from.reminders ?? []).entries()) steps.push({ kind: "record", due: record.dueOn, record, place: i + 1 });
  for (const { week, makeup: m } of from.nights ?? []) {
    if (m?.state === "open") steps.push({ kind: "makeup", due: dayEt(m.due), week, until: m.due, required: m.required, watchedEnough: m.watchedEnough });
  }
  if (from.intakeOpen) steps.push({ kind: "checkin", due: null, label: "Intake check-in" });
  for (const c of from.checkins ?? []) if (c.state === "open") steps.push({ kind: "checkin", due: c.due, label: c.label });
  if (from.buddy?.due && !from.buddy.talked) steps.push({ kind: "buddy", due: sundayOf(from.buddy.week), who: buddyNames(from.buddy.people) });
  for (const s of from.sessions ?? []) if (s.state === "set" && s.startsAt && !sessionOver(s)) steps.push({ kind: "session", due: dayEt(s.startsAt)!, at: s.startsAt, dog: s.dog });
  for (const s of newNotes(from.sessions ?? [])) steps.push({ kind: "notes", due: null, dog: s.dog, at: s.startsAt });
  for (const b of from.bookings ?? []) if (b.state !== "asked" && bookingStands(b)) steps.push({ kind: "booked", due: dayEt(b.startsAt), at: b.startsAt, name: b.name, how: b.how, who: b.who, off: b.state === "off" });
  if (from.needsZoom) steps.push({ kind: "zoom", due: null });
  if (from.checks?.inClass) {
    const ready = from.checks.weeks.filter((w) => w.open && !w.done);
    if (ready[0]) steps.push({ kind: "quiz", due: null, week: ready[0].week, more: ready.length - 1, needed: from.checks.required && from.checks.finished });
  }
  if (from.rate) steps.push({ kind: "rate", due: null, week: from.rate.week, title: from.rate.title });
  const next = nextModule(from.modules ?? []);
  if (next && canDoNow(next)) steps.push({ kind: "module", due: null, n: next.number, title: next.title, todo: signLeft(next) ? "sign" : next.lastTry ? "again" : "start" });
  for (const [n, what] of (from.board ?? []).entries()) steps.push({ kind: "board", due: what.due, what, n });
  const o = from.outreach;
  if (o?.named && (!o.agreed || o.tasks.length > 0)) {
    const days = o.tasks.flatMap((t) => t.due ?? []).sort();
    steps.push({ kind: "outreach", due: days[0] ?? null, agreed: o.agreed, count: o.tasks.length, late: days.filter((d) => d < today).length });
  }
  if (from.aboutYou) steps.push({ kind: "about", due: null, count: from.aboutYou });
  if (from.needsPhoto) steps.push({ kind: "photo", due: null });

  const soon = new Date(Date.parse(`${today}T12:00:00Z`) + SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
  const place = (s: Step) => (s.kind === "message" || s.kind === "place" || s.kind === "answer" || s.kind === "feeding" || (s.kind === "board" && s.what.kind === "now") ? -1 : s.kind === "photo" ? 3 : s.due === null ? 1 : s.due <= soon ? 0 : 2);
  return steps.sort((a, b) => place(a) - place(b) || (a.due ?? "").localeCompare(b.due ?? ""));
}

/**
 * Whether My steps opens with "You finished the Resiliency Program". Not while they are in a class (again), and not for a dog
 * handler, whose page opens with today's practice.
 */
export const opensWithFinish = (who: { finished: boolean; inClass: boolean; handler: boolean }): boolean =>
  who.finished && !who.inClass && !who.handler;
