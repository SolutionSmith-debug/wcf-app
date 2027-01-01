// The people in a Resiliency class, for whoever runs it (Seth and A.J., Dec 28 2026): a line on each, and a page with their
// class nights, what they asked and wrote in the workbook, class notes and intake scores. Shared by the pages and the Worker.

import { SCALES, type ScaleKey } from "./checkin";
import type { EntryKind } from "./workbook";
import type { CellState } from "./attendance-types";

/** Someone in the class. id is their place in it (the enrollment). The staff member's own row has a name and nothing else. */
export interface ClassPerson {
  id: string; name: string; own: boolean; team: string | null; buddies: string[];
  /** null: this staff member may not read attendance, or nothing is recorded yet. */
  attended: number | null; madeUp: number | null; missed: number | null;
  /** The day of the intake their scores come from, or null when there is none. */
  intakeOn: string | null;
  asked: number; waiting: number; wrote: number; notes: number;
  /** A high-risk follow-up nobody has finished. Class facilitator and Resiliency tracks only; false for everyone else. */
  highRisk: boolean;
}
export interface ClassPeople {
  asOf: string; classes: { id: string; name: string }[]; cohort: { id: string; name: string } | null; people: ClassPerson[];
  attendance: boolean;
  /** This staff member may open intake scores. */
  scores: boolean;
}

export type MakeupWord = "done" | "open" | "closed";
export interface ClassWeek { week: number; state: CellState; makeup: MakeupWord | null }
export interface AskedQuestion { id: string; n: number; title: string | null; text: string; on: string | null; answered: boolean; answer: string | null }
export interface WrittenEntry { id: string; n: number; title: string | null; text: string; on: string | null; kind: Exclude<EntryKind, "Question">; topic: string | null; asked: string | null }
export interface StaffNote { id: string; tookPart: string | null; text: string | null; by: string | null; on: string | null; from: string | null }
/** Their number and address, and what they asked us not to do. */
export interface ClassContact { phone: string | null; email: string | null; stop: boolean; noEmail: boolean; noCalls: boolean }
/** Where a high-risk follow-up stands. Never what was written on it. */
export interface RiskFollowUp { id: string; status: string; open: boolean; openedOn: string | null; updatedOn: string | null; with: string | null }
/** One part of the intake as they answered it. A null text or label: the wording isn't in Salesforce. */
export interface AnsweredPart { key: ScaleKey; title: string | null; ask: string | null; items: { n: number; text: string | null; value: number | null; label: string | null }[] }
export interface IntakeAnswers { asOf: string; name: string; parts: AnsweredPart[] }
export const PART_KEYS = SCALES.map((s) => s.key);
export interface ClassPersonPage {
  asOf: string; id: string; name: string; team: string | null; buddies: string[]; cohort: { id: string; name: string };
  weeks: ClassWeek[] | null; intakeOn: string | null; scores: boolean;
  /** These three are for the Class facilitator and Resiliency tracks: null or false for everyone else. */
  answers: boolean; contact: ClassContact | null; followUps: RiskFollowUp[] | null;
  questions: AskedQuestion[]; written: WrittenEntry[]; more: boolean; notes: StaffNote[];
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
export const peopleHref = (cohort: string | null): string => `/resiliency/people${cohort ? `?cohort=${encodeURIComponent(cohort)}` : ""}`;
export const personHref = (id: string): string => `/resiliency/people/${encodeURIComponent(id)}`;

/** Where someone stands with the class nights so far, or null when there is nothing to say yet. */
export function nightsText(p: Pick<ClassPerson, "attended" | "madeUp" | "missed">): string | null {
  if (p.attended === null || p.attended + (p.madeUp ?? 0) + (p.missed ?? 0) === 0) return null;
  return [`Came to ${p.attended}`, p.madeUp ? `made up ${p.madeUp}` : "", p.missed ? `missed ${p.missed}` : ""].filter(Boolean).join(", ");
}
/** What they added themselves, and what staff noted. */
export function addedText(p: Pick<ClassPerson, "asked" | "wrote" | "notes">): string {
  const parts = [p.asked && n(p.asked, "question"), p.wrote && n(p.wrote, "workbook entry", "workbook entries"), p.notes && n(p.notes, "class note")].filter(Boolean);
  return parts.length ? parts.join(", ") : "Nothing added yet";
}
export const waitingText = (count: number): string => `${n(count, "question")} to answer`;
const CAME: Record<CellState, string> = { present: "Came", partial: "Came for part of it", absent: "Missed", no_data: "Not recorded", today: "Today", upcoming: "Coming up", unscheduled: "No date yet" };
export const weekText = (w: ClassWeek): string => CAME[w.state] + (w.makeup === "done" ? ", made up" : w.makeup === "open" ? ", make-up open" : w.makeup === "closed" ? ", make-up closed" : "");
