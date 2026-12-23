// The weekly Resiliency knowledge checks for the member side.
//
// Salesforce (Apex class WCF_MemberKnowledge, run by the member service user) decides everything: which class is
// theirs, which weeks are open, the marking. This file asks only about the signed-in member's own Contact, checks
// that every answer names that same Contact, and re-shapes each answer field by field so nothing else reaches the
// browser. The right answers come only with a try the member has sent.

import { isRecordId, serviceFetch } from "./member-data";
import { mockCheck, mockChecks, mockSendCheck } from "./knowledge-mock";
import { SalesforceError } from "./salesforce";
import type { Env } from "./types";
import type {
  CheckAnswers, CheckChoiceKey, CheckCount, CheckQuestion, CheckReview, CheckSent, CheckTry, CheckWeek, MemberCheck, MemberChecks,
} from "./knowledge-types";

const BASE = "/services/apexrest/wcfknowledge/v1";
export const WEEKS = 7;
const MAX_QUESTIONS = 10;

/** A refusal Salesforce gives on purpose (not open yet, an answer missing, the check changed), passed on as it is. */
export class CheckNo extends Error {
  constructor(public code: "not_open" | "changed" | "incomplete" | "bad_answer", public status: 400 | 409) {
    super(code);
  }
}

// ── shaping ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const KEYS: CheckChoiceKey[] = ["A", "B", "C", "D"];

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const int = (x: unknown, min: number, max: number): number | null =>
  (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);
const key = (x: unknown): CheckChoiceKey | null => KEYS.find((k) => k === x) ?? null;

function shapeCount(raw: unknown): CheckCount | null {
  const t = obj(raw);
  const right = int(t?.right, 0, 99), total = int(t?.total, 1, 99);
  if (!t || right === null || total === null || right > total) return null;
  return { at: typeof t.at === "string" && ISO.test(t.at) ? t.at : null, right, total };
}

export function shapeWeek(raw: unknown): CheckWeek | null {
  const w = obj(raw);
  const week = int(w?.week, 1, WEEKS), title = str(w?.title, 100);
  if (!w || week === null || !title) return null;
  return {
    week, title,
    opensOn: typeof w.opensOn === "string" && YMD.test(w.opensOn) ? w.opensOn : null,
    open: w.open === true,
    done: w.done === true,
    questions: int(w.questions, 0, MAX_QUESTIONS) ?? 0,
    last: shapeCount(w.last),
  };
}

function shapeChoices(x: unknown, type: "mc" | "tf"): { key: CheckChoiceKey; text: string }[] {
  const seen = new Set<CheckChoiceKey>();
  return list(x, 4).flatMap((c) => {
    const k = key(c.key), text = str(c.text, 255);
    if (!k || !text || seen.has(k) || (type === "tf" && k !== "A" && k !== "B")) return [];
    seen.add(k);
    return [{ key: k, text }];
  }).sort((a, b) => a.key.localeCompare(b.key));
}

function shapeQuestion(raw: Record<string, unknown>): CheckQuestion | null {
  const n = int(raw.n, 1, 99), type = raw.type === "mc" || raw.type === "tf" ? raw.type : null, stem = str(raw.stem, 1000);
  if (n === null || !type || !stem) return null;
  const choices = shapeChoices(raw.choices, type);
  return choices.length >= 2 ? { n, type, stem, choices } : null;
}

function shapeReview(raw: Record<string, unknown>): CheckReview | null {
  const q = shapeQuestion(raw);
  if (!q) return null;
  const yours = key(raw.yours), right = key(raw.right);
  return { ...q, yours, right, correct: yours !== null && yours === right, why: str(raw.why, 2000) };
}

export function shapeTry(raw: unknown): CheckTry | null {
  const count = shapeCount(raw);
  if (!count) return null;
  const review = list(obj(raw)!.review, MAX_QUESTIONS).map(shapeReview);
  // A try that can't be shown whole would mislead: better to say so than to half-show it.
  if (review.length === 0 || review.some((r) => r === null)) return null;
  return { ...count, review: review as CheckReview[] };
}

export function shapeChecks(raw: Record<string, unknown>): MemberChecks {
  const inClass = raw.inClass === true;
  const weeks = inClass ? list(raw.weeks, WEEKS).flatMap((w) => (shapeWeek(w) ? [shapeWeek(w)!] : [])) : [];
  return {
    inClass,
    finished: inClass && raw.finished === true,
    required: inClass && raw.required === true,
    done: weeks.filter((w) => w.done).length,
    total: weeks.length,
    weeks,
  };
}

export function shapeCheck(raw: Record<string, unknown>): MemberCheck {
  const week = shapeWeek(raw);
  if (!week) throw new SalesforceError("upstream", "check answer without a week");
  const qs = list(raw.quiz, MAX_QUESTIONS).map(shapeQuestion);
  if (qs.some((q) => q === null)) throw new SalesforceError("upstream", "a question could not be shown");
  const last = raw.last == null ? null : shapeTry(raw.last);
  if (raw.last != null && !last) throw new SalesforceError("upstream", "a try could not be shown");
  return { week: { ...week, last: last ? { at: last.at, right: last.right, total: last.total } : week.last }, required: raw.required === true, quiz: week.open ? (qs as CheckQuestion[]) : [], version: week.open && isVersion(raw.version) ? raw.version : null, last };
}

// ── checking what a member sends ─────────────────────────────────────────────

/** Answers: question number to one letter. Null when anything is off. */
export function cleanLetters(x: unknown): CheckAnswers | null {
  const a = obj(x);
  if (!a) return null;
  const keys = Object.keys(a);
  if (keys.length === 0 || keys.length > MAX_QUESTIONS) return null;
  const out: CheckAnswers = {};
  for (const k of keys) {
    const v = a[k];
    const letter = typeof v === "string" ? key(v.trim().toUpperCase()) : null;
    if (!/^[1-9]\d?$/.test(k) || !letter) return null;
    out[k] = letter;
  }
  return out;
}

/** Which questions a page is showing (WCF_MemberKnowledge.version). */
export const isVersion = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{16}$/.test(x);

export const weekNumber = (s: string | undefined): number | null => (s && /^[1-7]$/.test(s) ? Number(s) : null);

// ── calls ────────────────────────────────────────────────────────────────────

const call = (env: Env, path: string, opts: Parameters<typeof serviceFetch>[2]) => serviceFetch(env, path, { base: BASE, ...opts });

async function body(res: Response): Promise<Record<string, unknown>> {
  try {
    return obj(await res.json()) ?? {};
  } catch {
    return {};
  }
}

/** Salesforce's answer, refused unless it names the same Contact the app asked about. */
async function own(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `checks ${res.status}`);
  const raw = await body(res);
  if (!isRecordId(raw.contactId) || raw.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return raw;
}

/** Every week on offer and where the signed-in member stands. */
export async function memberChecks(env: Env, contactId: string, mock: boolean): Promise<MemberChecks> {
  if (mock) return shapeChecks(mockChecks(contactId));
  return shapeChecks(await own(await call(env, "/checks", { query: { contact: contactId } }), contactId));
}

/** One week: questions while it is open, and their latest try with every answer and why. */
export async function memberCheck(env: Env, contactId: string, week: number, mock: boolean): Promise<MemberCheck> {
  if (mock) {
    const m = mockCheck(contactId, week);
    if (!m) throw new SalesforceError("not_found", "not found");
    return shapeCheck(m);
  }
  return shapeCheck(await own(await call(env, "/check", { query: { contact: contactId, week: String(week) } }), contactId));
}

/** Send a finished check, naming the questions it answers. Salesforce marks it; any score counts as done. */
export async function sendCheck(env: Env, contactId: string, week: number, version: string, answers: CheckAnswers, mock: boolean): Promise<CheckSent> {
  let raw: Record<string, unknown>;
  if (mock) {
    const r = mockSendCheck(contactId, week, version, answers);
    if (typeof r === "string") {
      if (r === "not_found") throw new SalesforceError("not_found", "not found");
      throw new CheckNo(r, r === "not_open" || r === "changed" ? 409 : 400);
    }
    raw = r;
  } else {
    const res = await call(env, "/check", { method: "POST", body: { contact: contactId, week, version, answers } });
    if (!res.ok) {
      const code = (await body(res)).error;
      if (res.status === 409 && (code === "not_open" || code === "changed")) throw new CheckNo(code, 409);
      if (res.status === 400 && (code === "incomplete" || code === "bad_answer")) throw new CheckNo(code, 400);
      if (res.status === 404) throw new SalesforceError("not_found", "not found");
      throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `checks ${res.status}`);
    }
    raw = await own(res, contactId);
  }
  const t = shapeTry(raw.try);
  if (!t) throw new SalesforceError("upstream", "check answer without a try");
  return { try: t, done: int(raw.done, 0, WEEKS) ?? 0, total: int(raw.total, 0, WEEKS) ?? 0, required: raw.required === true };
}
