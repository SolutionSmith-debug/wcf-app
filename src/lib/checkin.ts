// Resiliency check-ins taken in the app: the intake (Baseline) and every follow-up.
// Shared by the page and the Worker, so both hold answers to the same shape and bounds.
//
// No question wording here: the questionnaires are licensed, so their wording lives in Salesforce
// (WCF_Form_Text__c) and comes with the form. This file only knows how many questions each part has
// and which answer values it takes, the same as WCF_CheckinScoring in Salesforce.

export type ScaleKey = "pcl5" | "who5" | "cdrisc" | "cope" | "ders" | "mspss" | "gad7";

/** The seven parts, in the order the website forms ask them. */
export const SCALES: readonly { key: ScaleKey; items: number; low: number; high: number }[] = [
  { key: "pcl5", items: 20, low: 0, high: 4 },
  { key: "who5", items: 5, low: 0, high: 5 },
  { key: "cdrisc", items: 10, low: 0, high: 4 },
  { key: "cope", items: 28, low: 1, high: 4 },
  { key: "ders", items: 18, low: 1, high: 5 },
  { key: "mspss", items: 12, low: 1, high: 7 },
  { key: "gad7", items: 7, low: 0, high: 3 },
];
export const TOTAL_QUESTIONS = SCALES.reduce((n, s) => n + s.items, 0);

export const BASELINE = "Baseline";
/** What members call each check-in. A wave Salesforce adds later still works, as "Your check-in". */
export const WAVE_LABEL: Record<string, string> = {
  Baseline: "Starting check-in",
  "Course Completion": "End-of-course check-in", "30-Day": "30-day check-in", "60-Day": "60-day check-in",
  "3-Month": "3-month check-in", "6-Month": "6-month check-in", "12-Month": "12-month check-in",
  "18-Month": "18-month check-in", "24-Month": "24-month check-in",
};
export const waveLabel = (wave: string): string => WAVE_LABEL[wave] ?? "Your check-in";
/** A wave name as Salesforce spells them (an Assessment Wave picklist value). */
export const isWave = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/.test(x);

/** Pages: the intake starts with the disclosure and a few questions about the member, then the seven parts, then a last look. */
export const MAX_STEP = 20;
export const INTAKE_STEPS = 2;

export type Answer = number | null;
export type Answers = Record<ScaleKey, Answer[]>;
export type YesNo = "yes" | "no";
export interface Intake { agree: boolean; research: YesNo | null; veteran: YesNo | null; branches: string[]; phone: string | null }

export interface CheckinSection {
  key: ScaleKey; title: string; about: string | null; ask: string;
  choices: { value: number; label: string }[];
  items: string[];
}
export interface CheckinConsent {
  title: string; paragraphs: string[]; agree: string;
  researchTitle: string; research: string[]; researchYes: string; researchNo: string;
  veteran: string; branch: string; phone: string; privacy: string | null;
  branches: string[]; needPhone: boolean;
}
export type MemberCheckin =
  | { state: "none" }
  | { state: "unavailable" }
  | { state: "received"; wave: string; label: string; support?: true }
  | {
    state: "open"; wave: string; label: string; due: string | null; intake: boolean;
    sections: CheckinSection[]; consent: CheckinConsent | null;
    draft: { step: number; answers: Answers; intake: Intake | null } | null;
  };

/** The Check-in page's tabs. "" is the check-in itself; the rest are /member/checkin/<key>. */
export const CHECKIN_TABS = [
  { key: "", label: "Check-in" }, { key: "results", label: "Past results" }, { key: "progress", label: "Since you started" }, { key: "lessons", label: "Lessons" },
] as const;
export type CheckinTab = (typeof CHECKIN_TABS)[number]["key"];
export const checkinHref = (tab: CheckinTab): string => (tab ? `/member/checkin/${tab}` : "/member/checkin");

export type TextBlock = { p: string } | { list: string[] };
/** One part of a letter or a lesson, under its heading. area: one of the letters' area names, when the part is about one. */
export interface TextPart { title: string | null; area: string | null; blocks: TextBlock[] }
/** The results letter WCF emailed for a past check-in. parts null: no letter to show. shortened: the part about the days after that check-in was left out. */
export interface PastCheckin { label: string; on: string | null; parts: TextPart[] | null; shortened: boolean }
/** A short lesson on something the course teaches, for the areas it goes with. Its words are WCF's: in Salesforce only. */
export interface CourseLesson { key: string; title: string; week: number; areas: string[]; parts: TextPart[] }
export interface PastCheckins { checkins: PastCheckin[]; lessons: CourseLesson[] }

export const LESSON_KEY = /^[a-z0-9-]{1,40}$/;
export const lessonPage = (key: string): string => `/member/checkin/lessons/${key}`;

/** One save from the page: which check-in, the page they're on, and everything answered so far. */
export interface CheckinSave { wave: string; step: number; answers: Answers; intake: Intake | null }

/** What Salesforce says after a save. support: the answers handed in met the rule that makes a high-risk follow-up. */
export interface CheckinSaved { state: "open" | "received"; support?: true }

export const emptyAnswers = (): Answers =>
  Object.fromEntries(SCALES.map((s) => [s.key, Array<Answer>(s.items).fill(null)])) as Answers;
export const emptyIntake = (): Intake => ({ agree: false, research: null, veteran: null, branches: [], phone: null });

/**
 * Answers as the page sends them: only the seven parts, no part longer than it is, and each answer blank or one of its
 * values. Anything else is null (refused). Short or missing parts are filled with blanks.
 */
export function cleanAnswers(x: unknown): Answers | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).some((k) => !SCALES.some((s) => s.key === k))) return null;
  const out = emptyAnswers();
  for (const s of SCALES) {
    const v = o[s.key];
    if (v === undefined || v === null) continue;
    if (!Array.isArray(v) || v.length > s.items) return null;
    for (let i = 0; i < v.length; i++) {
      const a = v[i];
      if (a === null) continue;
      if (typeof a !== "number" || !Number.isInteger(a) || a < s.low || a > s.high) return null;
      out[s.key][i] = a;
    }
  }
  return out;
}

export const answered = (a: Answers): number => SCALES.reduce((n, s) => n + a[s.key].filter((v) => v !== null).length, 0);
/** Question numbers (from 1) left blank in one part. */
export const blanks = (a: Answers, key: ScaleKey): number[] => a[key].flatMap((v, i) => (v === null ? [i + 1] : []));

const BRANCH = /^[\p{L}\p{N}][\p{L}\p{N} &'(),./-]{0,79}$/u;
export const PHONE_MAX = 30;
/** 10 to 15 digits once spaces, dots, dashes and brackets are taken out, maybe starting with +. Salesforce checks the same. */
export const phoneOk = (s: string): boolean => s.length <= PHONE_MAX && /^\+?[0-9]{10,15}$/.test(s.replace(/[\s().-]/g, ""));

/** The intake's own answers, shape and bounds only (Salesforce checks branches against its list). Null when refused. */
export function cleanIntake(x: unknown): Intake | null {
  if (x === undefined || x === null) return emptyIntake();
  if (typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).some((k) => !["agree", "research", "veteran", "branches", "phone"].includes(k))) return null;
  const yn = (v: unknown): YesNo | null | undefined => (v === undefined || v === null ? null : v === "yes" || v === "no" ? v : undefined);
  const research = yn(o.research), veteran = yn(o.veteran);
  if (research === undefined || veteran === undefined) return null;
  if (o.agree !== undefined && o.agree !== null && typeof o.agree !== "boolean") return null;
  let branches: string[] = [];
  if (o.branches !== undefined && o.branches !== null) {
    if (!Array.isArray(o.branches) || o.branches.length > 10 || o.branches.some((b) => typeof b !== "string" || !BRANCH.test(b))) return null;
    branches = [...new Set(o.branches as string[])];
  }
  let phone: string | null = null;
  if (o.phone !== undefined && o.phone !== null && o.phone !== "") {
    if (typeof o.phone !== "string" || o.phone.length > PHONE_MAX || /[\u0000-\u001F\u007F]/.test(o.phone)) return null;
    // Every kind of space becomes a plain one: Salesforce takes only plain spaces out before it counts the digits, and a
    // number someone pasted can carry one that doesn't break. The page took it, and then the intake could not be handed in.
    phone = o.phone.replace(/\s/g, " ").trim() || null;
  }
  return { agree: o.agree === true, research, veteran, branches: veteran === "no" ? [] : branches, phone };
}

/** What the intake still needs before it can be handed in, in the order the page asks. Empty when it's ready. */
export function intakeMissing(i: Intake, needPhone: boolean): ("agree" | "research" | "veteran" | "phone")[] {
  const out: ("agree" | "research" | "veteran" | "phone")[] = [];
  if (!i.agree) out.push("agree");
  if (!i.research) out.push("research");
  if (!i.veteran) out.push("veteran");
  if (needPhone && !(i.phone && phoneOk(i.phone))) out.push("phone");
  return out;
}
