// Resiliency weekly knowledge checks: the shapes the app sends to the browser.
// Mirror of worker/knowledge-types.ts: keep the two the same.

export type CheckChoiceKey = "A" | "B" | "C" | "D";

/** How a try went. Members see this count (Seth, Dec 21 2026: "3 of 4 right"). */
export interface CheckCount { at: string | null; right: number; total: number }

/** One week in the list. A week is done once every question has been answered, whatever the count. */
export interface CheckWeek {
  week: number;
  title: string;
  /** The session's date; the check opens that day (Eastern time). */
  opensOn: string | null;
  open: boolean;
  done: boolean;
  questions: number;
  last: CheckCount | null;
}

export interface MemberChecks {
  inClass: boolean;
  finished: boolean;
  /** Their class needs every check done before the course is finished. */
  required: boolean;
  done: number;
  total: number;
  weeks: CheckWeek[];
}

export interface CheckQuestion { n: number; type: "mc" | "tf"; stem: string; choices: { key: CheckChoiceKey; text: string }[] }
/** A question after a try: their answer, the right one, and why. */
export interface CheckReview extends CheckQuestion { yours: CheckChoiceKey | null; right: CheckChoiceKey | null; correct: boolean; why: string | null }
export interface CheckTry extends CheckCount { review: CheckReview[] }

/** One week: the questions while it is open (never the answers), and their latest try with every answer and why. */
export interface MemberCheck {
  week: CheckWeek;
  required: boolean;
  quiz: CheckQuestion[];
  /** Names the questions as they read here, sent back with the answers. Null while the week isn't open. */
  version: string | null;
  last: CheckTry | null;
}

/** What comes back from a sent check. */
export interface CheckSent { try: CheckTry; done: number; total: number; required: boolean }

/** Question number to the letter chosen. */
export type CheckAnswers = Record<string, CheckChoiceKey>;
