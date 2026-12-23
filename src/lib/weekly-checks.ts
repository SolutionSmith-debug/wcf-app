// Weekly checks for staff: the Resiliency questions and participants' scores (Seth, Dec 23 2026). Shared by the page and
// the Worker (worker/weekly-checks.ts), so both judge a question the same way. Salesforce (WCF_AppWeeklyChecks) has the
// last word on every rule here.

import type { CheckChoiceKey, CheckCount, CheckTry } from "./knowledge-types";

export const WEEKS = 7;
export const MAX_QUESTIONS = 10;
export const STEM_MAX = 1000;
export const CHOICE_MAX = 255;
export const WHY_MAX = 2000;
export const LETTERS: CheckChoiceKey[] = ["A", "B", "C", "D"];

export interface StaffQuestion {
  id: string;
  /** Its own number, never used again. Members see its place in the list instead. */
  n: number;
  type: "mc" | "tf";
  stem: string;
  choices: { key: CheckChoiceKey; text: string }[];
  right: CheckChoiceKey | null;
  why: string | null;
  /** A fingerprint of the question as it reads now; a change names the one it was made from. */
  version: string;
  changedAt: string | null;
  changedBy: string | null;
}

export interface StaffWeek {
  week: number;
  title: string;
  /** Members are offered this week's check. */
  shown: boolean;
  version: string;
  approvedAt: string | null;
  approvedBy: string | null;
  /** The questions changed since they were approved. */
  changed: boolean;
  questions: StaffQuestion[];
  removed: StaffQuestion[];
}
/** editor: holds the Weekly checks role. An admin without it reads the questions and approves or hides a week, nothing else. */
export interface StaffQuestions { asOf: string | null; editor: boolean; weeks: StaffWeek[] }

export interface ClassRow { id: string; name: string; status: string | null; start: string | null }
export interface Mark { week: number; tries: number; last: CheckCount; first: CheckCount }
export interface ScorePerson {
  enrollmentId: string;
  personId: string;
  name: string;
  status: string | null;
  /** The signed-in staff member themself: no scores are sent. */
  own: boolean;
  marks: Mark[];
}
export interface ClassScores extends ClassRow {
  /** This class has to do every check to finish the course. */
  required: boolean;
  weeks: { week: number; title: string; shown: boolean; opensOn: string | null }[];
  people: ScorePerson[];
}
export interface StaffScores { asOf: string | null; classes: ClassRow[]; picked: ClassScores | null }
export interface PersonTries { enrollmentId: string; name: string; week: number; tries: CheckTry[] }

/** A question as it is typed. True or false questions have no choices: A is True and B is False. */
export interface QuestionDraft { type: "mc" | "tf"; stem: string; choices: string[]; right: CheckChoiceKey; why: string }
export type DraftField = "stem" | "choices" | "right" | "why";

// Control characters never belong in a question. A question or explanation may have line breaks; a choice may not.
const lines = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").trim();
const line = (s: string) => s.replace(/[\u0000-\u001F\u007F]+/g, " ").trim();

/** Tidies what was typed: ends trimmed, empty choices at the end dropped. */
export function tidy(d: QuestionDraft): QuestionDraft {
  const choices = d.type === "tf" ? [] : d.choices.map(line);
  while (choices.length && !choices[choices.length - 1]) choices.pop();
  return { type: d.type, stem: lines(d.stem), choices, right: d.right, why: lines(d.why) };
}

/** What stops this (tidied) question from being saved, in plain words, by field. Empty when it is ready. */
export function problemsIn(d: QuestionDraft): Partial<Record<DraftField, string>> {
  const out: Partial<Record<DraftField, string>> = {};
  if (!d.stem) out.stem = "Write the question.";
  else if (d.stem.length > STEM_MAX) out.stem = `Keep the question under ${STEM_MAX.toLocaleString("en-US")} characters.`;
  if (d.type === "mc") {
    if (d.choices.length < 2) out.choices = "Write at least two choices.";
    else if (d.choices.some((c) => !c)) out.choices = "Fill the choices in order, with no gaps.";
    else if (d.choices.length > LETTERS.length) out.choices = "Four choices at most.";
    else if (d.choices.some((c) => c.length > CHOICE_MAX)) out.choices = `Keep each choice under ${CHOICE_MAX} characters.`;
    else if (new Set(d.choices.map((c) => c.toLowerCase())).size < d.choices.length) out.choices = "Two choices are the same. Make each one different.";
  }
  const offered = d.type === "tf" ? 2 : d.choices.length;
  if (LETTERS.indexOf(d.right) < 0 || (!out.choices && LETTERS.indexOf(d.right) >= offered)) out.right = "Pick which answer is right.";
  if (!d.why) out.why = "Say why. Members read this after they answer.";
  else if (d.why.length > WHY_MAX) out.why = `Keep the explanation under ${WHY_MAX.toLocaleString("en-US")} characters.`;
  return out;
}

/** What Salesforce refuses on purpose, in plain words. */
export const REFUSALS = {
  changed: "Someone changed this while you had it open, so nothing was saved. The page now shows how it reads: check it, then try again.",
  full: `A week can have ${MAX_QUESTIONS} questions at most. Remove one first.`,
  last_question: "This is the week's last question. Add another one first, or hide the week from members.",
  no_questions: "Add at least one question before you approve this week.",
} as const;
export type Refusal = keyof typeof REFUSALS;
export const isRefusal = (x: unknown): x is Refusal => typeof x === "string" && Object.hasOwn(REFUSALS, x);

/** The class at a glance for one week: how many have done it, and how the first tries went (a second go follows seeing the answers). */
export function weekSummary(people: ScorePerson[], week: number): { done: number; firstTryPercent: number | null } {
  const marks = people.flatMap((p) => p.marks.filter((m) => m.week === week));
  if (marks.length === 0) return { done: 0, firstTryPercent: null };
  const share = marks.reduce((sum, m) => sum + m.first.right / m.first.total, 0) / marks.length;
  return { done: marks.length, firstTryPercent: Math.round(share * 100) };
}
