// Handler training (modules and quizzes): the shapes the app sends to the browser.
// Mirrored for the browser in src/lib/training-types.ts.

/** locked: an earlier module first. open: can be done now. waiting: a trainer is marking written answers. done: passed (and signed, where needed). */
export type ModuleState = "locked" | "open" | "waiting" | "done";
export type TryStatus = "passed" | "to-mark" | "not-passed";
export type QuestionType = "mc" | "tf" | "written";
export type ChoiceKey = "A" | "B" | "C" | "D";

/** One submitted quiz as the handler sees it: their points (Seth, Dec 21 2026) and what to go over again. Never a trainer's name or notes. */
export interface TrainingTry {
  at: string | null;
  status: TryStatus;
  /** Written answers in this try, and whether a trainer has marked them all. */
  written: number;
  writtenMarked: boolean;
  points: number;
  possible: number;
  needed: number;
  /** Topics of the questions they missed. Empty once passed. */
  toReview: string[];
}

export interface TrainingCard {
  number: number;
  title: string;
  summary: string | null;
  state: ModuleState;
  /** The module to finish first, when locked. */
  lockedBy: number | null;
  passed: boolean;
  ackNeeded: boolean;
  ackSigned: boolean;
  passMark: number;
  minutes: number | null;
  questions: number;
  points: number;
  lastTry: TrainingTry | null;
  /** When the next try can start, if they have to wait. */
  retakeAt: string | null;
}

export interface MemberTraining { handler: boolean; modules: TrainingCard[] }

export interface QuizQuestion {
  n: number;
  type: QuestionType;
  section: string | null;
  stem: string;
  points: number;
  choices: { key: ChoiceKey; text: string }[];
}

/** After a pass: each question with their answer and the right one. Written answers carry the points given. */
export interface ReviewItem {
  n: number;
  type: QuestionType;
  stem: string;
  points: number;
  choices: { key: ChoiceKey; text: string }[];
  yours: string | null;
  right: ChoiceKey | null;
  correct: boolean | null;
  explanation: string | null;
  got: number | null;
}

export interface TrainingFile { f: number; name: string; kind: "PDF" | "PNG" | "JPG"; bytes: number }

export interface TrainingModule {
  module: TrainingCard;
  tries: TrainingTry[];
  files: TrainingFile[];
  /** The acknowledgment to sign, while it still needs signing. */
  ack: { text: string; version: string } | null;
  ackSignedOn: string | null;
  canTry: boolean;
  quiz: QuizQuestion[] | null;
  review: ReviewItem[] | null;
}

export type QuizAnswers = Record<string, string>;

// ── staff ──

export interface TrainingTryRow {
  id: string;
  ref: string | null;
  personId: string;
  personName: string | null;
  module: number | null;
  moduleTitle: string | null;
  submittedAt: string | null;
  status: string;
  written: number;
}

export interface TrainingHandler {
  personId: string;
  personName: string | null;
  dogName: string | null;
  placement: string | null;
  done: number;
  modules: { number: number; state: ModuleState; tries: number; openedEarly: boolean; lockedBy: number | null; ackNeeded: boolean; ackSigned: boolean }[];
}

export interface TrainingOverview {
  asOf: string | null;
  toMark: TrainingTryRow[];
  modules: { number: number; title: string }[];
  handlers: TrainingHandler[];
}

export interface TrainingTryDetail extends TrainingTryRow {
  points: number;
  possible: number;
  needed: number;
  autoPoints: number;
  writtenAnswers: { slot: 1 | 2; n: number; section: string | null; stem: string | null; guide: string | null; answer: string | null; points: number | null; max: number }[];
  canMark: boolean;
}
