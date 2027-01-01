// Outreach volunteers (Seth, Dec 31 2026: "high-level volunteers with their own account where they can record outreach and task completion
// without Salesforce"). A volunteer staff have named records outreach and finishes tasks at /member/outreach; staff name them, give them
// tasks and read it at /volunteers?tab=outreach. Shared by the Worker and both pages. Limits and keys are WCF_OutreachVolunteers' own.

import type { AccountStatus } from "./types";

export const OUTREACH_HOW = [
  { key: "person", label: "In person" },
  { key: "call", label: "Phone call" },
  { key: "message", label: "Email or text" },
  { key: "event", label: "At an event" },
  { key: "dropoff", label: "Dropped off materials" },
  { key: "other", label: "Another way" },
] as const;
export type OutreachHow = (typeof OUTREACH_HOW)[number]["key"];

export const OUTREACH_KINDS = [
  { key: "business", label: "A business or sponsor" },
  { key: "veterans", label: "A veterans group" },
  { key: "responders", label: "A first responder agency" },
  { key: "community", label: "A school, church or community group" },
  { key: "public", label: "The public, like a booth" },
  { key: "person", label: "One person" },
] as const;
export type OutreachKind = (typeof OUTREACH_KINDS)[number]["key"];

export const OUTREACH_RESULTS = [
  { key: "interested", label: "They’re interested" },
  { key: "later", label: "Try again later" },
  { key: "waiting", label: "No answer yet" },
  { key: "shared", label: "Shared information" },
  { key: "no", label: "Not interested" },
] as const;
export type OutreachResult = (typeof OUTREACH_RESULTS)[number]["key"];

const labelIn = (list: readonly { key: string; label: string }[], key: string): string => list.find((x) => x.key === key)?.label ?? key;
export const howLabel = (k: OutreachHow): string => labelIn(OUTREACH_HOW, k);
export const kindLabel = (k: OutreachKind): string => labelIn(OUTREACH_KINDS, k);
export const resultLabel = (k: OutreachResult): string => labelIn(OUTREACH_RESULTS, k);

export const OUTREACH_MAX = { title: 120, details: 1000, who: 120, notes: 2000, reach: 200, note: 500, people: 5000, backDays: 60, aheadDays: 366, entries: 100, done: 30 } as const;

/** The follow-ups staff can hand to a volunteer (Seth, Dec 31 2026: "Also inquiries staff hand to them"). Never another kind. */
export const HAND_REASONS = ["Website Inquiry", "Partnership Inquiry", "Volunteer Application"] as const;
export type HandReason = (typeof HAND_REASONS)[number];
export const canHand = (reason: string): reason is HandReason => (HAND_REASONS as readonly string[]).includes(reason);
/** What the volunteer reads for each. */
export const HAND_WORDS: Record<HandReason, string> = { "Website Inquiry": "Wrote to WCF on the website", "Partnership Inquiry": "Asked about partnering with WCF", "Volunteer Application": "Offered to volunteer" };

/** One time they reached out, as the form sends it. people = about how many they talked with, null when not said. */
export interface OutreachInput {
  day: string; how: OutreachHow; kind: OutreachKind; who: string; people: number | null; result: OutreachResult; notes: string | null;
  /** WCF should follow up, and who to ask for and how to reach them. */
  wants: boolean; reach: string | null;
}
/** What goes with a new one: the task it was for, whether that finishes the task, and a day to go back to them (a task of their own). */
export interface OutreachWith { task: string | null; finish: boolean; next: string | null }

export interface OutreachEntry extends OutreachInput {
  /** The day WCF followed up on what they asked for. From then on it can't be changed. */
  handledOn: string | null;
  /** The task it was for, by its title. inquiry = that task was an inquiry WCF handed over. */
  task: string | null; inquiry: boolean;
}
export interface OutreachCount { records: number; people: number }
export interface OutreachTotals { month: OutreachCount; year: OutreachCount }

// ── the volunteer's page ─────────────────────────────────────────────────────

/** Someone who wrote to WCF, while it is this volunteer's to answer. phone and email are null when there is none, or the person asked not to be called or emailed. */
export interface HandedInquiry { reason: HandReason; name: string; phone: string | null; email: string | null; noCall: boolean; noEmail: boolean; message: string | null; on: string | null }
export interface MyTask { ref: string; title: string; details: string | null; due: string | null; fromWcf: boolean; since: string | null; inquiry: HandedInquiry | null }
export interface MyDoneTask { ref: string; title: string; fromWcf: boolean; inquiry: boolean; doneOn: string; note: string | null }
/** GET /api/member/outreach. named false = staff haven't named them, or stopped it. agreed false = the volunteer policies come first, and nothing else is sent. */
export interface MyOutreach {
  named: boolean; agreed: boolean; today: string; tasks: MyTask[]; done: MyDoneTask[]; moreDone: number; entries: (OutreachEntry & { ref: string })[]; moreEntries: number; totals: OutreachTotals;
  /** What they just wrote had a watch phrase in it, so the page shows the crisis lines. Nothing is kept about it. */
  support: boolean;
}

// ── the staff pages ──────────────────────────────────────────────────────────

export interface OutreachPerson {
  personId: string; name: string; active: boolean; since: string | null; endedOn: string | null;
  /** The signed-in person's own record, which they can't open here. */
  own: boolean;
  open: number; late: number; inquiries: number;
  /** Times they reached out in the last 30 days, and the last day. */
  records: number; last: string | null;
  /** They have opened their account in the app. Without one they can't get to their page. */
  account: boolean;
}
/** Something a volunteer asked WCF to follow up on. */
export interface OutreachAsk extends OutreachEntry { id: string; personId: string; name: string; own: boolean; since: string | null }
export interface OutreachStaffList { people: OutreachPerson[]; asks: OutreachAsk[]; moreAsks: number; totals: OutreachTotals }
export interface StaffTask {
  id: string; title: string; details: string | null; due: string | null; fromWcf: boolean; since: string | null;
  /** name null = the volunteer can't see that inquiry any more. */
  inquiry: { name: string | null; reason: string | null } | null;
}
export interface OutreachVolunteer {
  personId: string; name: string; email: string | null; named: { active: boolean; since: string | null; endedOn: string | null } | null;
  /** The day they agreed to the volunteer policies in force, or null. */
  agreedOn: string | null;
  account: AccountStatus;
  tasks: StaffTask[]; done: { id: string; title: string; fromWcf: boolean; inquiry: boolean; doneOn: string; note: string | null }[]; moreDone: number;
  entries: (OutreachEntry & { id: string; handledBy: string | null })[]; moreEntries: number; totals: OutreachTotals; today: string;
}
/** Who has an inquiry now, or who it could go to. stays = it can't be handed over. message = the person's words, just as the volunteer reads them. */
export interface HandOver { id: string; stays: boolean; message: string | null; volunteers: { personId: string; name: string }[]; holder: { task: string; personId: string; name: string; since: string | null; due: string | null } | null }

export interface TaskInput { title: string; details: string | null; due: string | null }

// ── checks both sides make ───────────────────────────────────────────────────

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export function dayFrom(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const isDay = (x: unknown): x is string => typeof x === "string" && YMD.test(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`)) && dayFrom(x, 0) === x;
/** A day they can have reached out on. */
export const dayOk = (x: unknown, today: string): x is string => isDay(x) && x <= today && x >= dayFrom(today, -OUTREACH_MAX.backDays);
/** A day a task can be due. */
export const dueOk = (x: unknown, today: string): x is string => isDay(x) && x >= today && x <= dayFrom(today, OUTREACH_MAX.aheadDays);

export type OutreachField = "day" | "how" | "kind" | "who" | "people" | "result" | "reach" | "next";
/** The form as typed. people is what stands in the box. */
export interface OutreachDraft { day: string; how: OutreachHow | null; kind: OutreachKind | null; who: string; people: string; result: OutreachResult | null; notes: string; wants: boolean; reach: string; next: string }
/** What is wrong with a form, beside each part of it. */
export function outreachProblems(d: OutreachDraft, today: string): Partial<Record<OutreachField, string>> {
  const people = d.people.trim();
  return {
    ...(dayOk(d.day, today) ? {} : { day: `Pick a day from the last ${OUTREACH_MAX.backDays} days.` }),
    ...(d.how ? {} : { how: "Choose how you reached out." }),
    ...(d.kind ? {} : { kind: "Choose who it was." }),
    ...(d.who.trim() ? {} : { who: "Say who you reached." }),
    ...(!people || (/^\d{1,4}$/.test(people) && Number(people) >= 1 && Number(people) <= OUTREACH_MAX.people) ? {} : { people: `Type a number from 1 to ${OUTREACH_MAX.people.toLocaleString("en-US")}, or leave it empty.` }),
    ...(d.result ? {} : { result: "Choose how it went." }),
    ...(!d.wants || d.reach.trim() ? {} : { reach: "Say who WCF should ask for, with a phone number or an email address." }),
    ...(!d.next || dueOk(d.next, today) ? {} : { next: "Pick a day from today on." }),
  };
}
export const inputFrom = (d: OutreachDraft): OutreachInput => ({
  day: d.day, how: d.how!, kind: d.kind!, who: d.who.trim(), people: d.people.trim() ? Number(d.people) : null, result: d.result!, notes: d.notes.trim() || null, wants: d.wants, reach: d.wants ? d.reach.trim() : null,
});

/** "3 times, about 40 people" */
export const sayCount = (c: OutreachCount): string => `${c.records.toLocaleString("en-US")} ${c.records === 1 ? "time" : "times"}${c.people > 0 ? `, about ${c.people.toLocaleString("en-US")} ${c.people === 1 ? "person" : "people"}` : ""}`;
