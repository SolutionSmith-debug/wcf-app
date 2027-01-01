// Handler training for the member side: modules, quizzes and the safety acknowledgment.
//
// Salesforce (Apex class WCF_MemberTraining, run by the member service user) decides everything: who is a
// handler, which modules are open, the marks. The quiz answers never leave Salesforce before a handler passes.
// This file asks only about the signed-in member's own Contact, checks every answer names that same Contact,
// and re-shapes each answer field by field so nothing else reaches the browser.

import { isRecordId, serviceFetch } from "./member-data";
import { shapeLesson } from "./training-lesson";
import { mockModule, mockSign, mockSubmit, mockTraining, mockTrainingFile } from "./training-mock";
import { SalesforceError } from "./salesforce";
import type { Env } from "./types";
import type {
  ChoiceKey, MemberTraining, ModuleState, QuestionType, QuizAnswers, QuizQuestion, ReviewItem, TrainingCard, TrainingFile,
  TrainingModule, TrainingPacket, TrainingTry, TryStatus,
} from "./training-types";

const BASE = "/services/apexrest/wcftraining/v1";
export const MAX_MODULE = 19;
export const MAX_FILE = 9;
export const MAX_QUESTIONS = 100;
export const MAX_WRITTEN_LENGTH = 4000;

/** A refusal Salesforce gives on purpose (too soon to try again, an answer missing), passed on to the browser as it is. */
export class TrainingNo extends Error {
  constructor(public code: string, public status: 400 | 404 | 409, public extra: Record<string, unknown> = {}) {
    super(code);
  }
}

// ── shaping ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const KEYS: ChoiceKey[] = ["A", "B", "C", "D"];
const STATES: ModuleState[] = ["locked", "open", "waiting", "done"];
const STATUSES: TryStatus[] = ["passed", "to-mark", "not-passed"];
const TYPES: QuestionType[] = ["mc", "tf", "written"];

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const int = (x: unknown, min: number, max: number): number | null =>
  (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);
const pick = <T extends string>(x: unknown, from: readonly T[]): T | null => from.find((v) => v === x) ?? null;

export function shapeTry(raw: unknown): TrainingTry | null {
  const t = obj(raw);
  const status = pick(t?.status, STATUSES);
  if (!t || !status) return null;
  return {
    at: iso(t.at),
    status,
    written: int(t.written, 0, 2) ?? 0,
    writtenMarked: t.writtenMarked === true,
    points: int(t.points, 0, 999) ?? 0,
    possible: int(t.possible, 0, 999) ?? 0,
    needed: int(t.needed, 0, 999) ?? 0,
    toReview: status === "passed" ? [] : (Array.isArray(t.toReview) ? t.toReview : []).slice(0, 40).flatMap((s) => (str(s, 120) ? [str(s, 120)!] : [])),
  };
}

export function shapeCard(raw: unknown): TrainingCard | null {
  const m = obj(raw);
  const number = int(m?.number, 0, MAX_MODULE), title = str(m?.title, 80), state = pick(m?.state, STATES);
  if (!m || number === null || !title || !state) return null;
  return {
    number, title, state,
    summary: str(m.summary, 2000),
    lockedBy: state === "locked" ? int(m.lockedBy, 0, MAX_MODULE) : null,
    passed: m.passed === true,
    ackNeeded: m.ackNeeded === true,
    ackSigned: m.ackSigned === true,
    passMark: int(m.passMark, 1, 100) ?? 100,
    minutes: int(m.minutes, 1, 600),
    questions: int(m.questions, 0, 999) ?? 0,
    points: int(m.points, 0, 999) ?? 0,
    lastTry: shapeTry(m.lastTry),
    retakeAt: iso(m.retakeAt),
  };
}

function choices(x: unknown, type: QuestionType): { key: ChoiceKey; text: string }[] {
  if (type === "written") return [];
  const seen = new Set<ChoiceKey>();
  return list(x, 4).flatMap((c) => {
    const key = pick(c.key, KEYS), text = str(c.text, 255);
    if (!key || !text || seen.has(key)) return [];
    seen.add(key);
    return [{ key, text }];
  }).sort((a, b) => a.key.localeCompare(b.key));
}

function shapeQuestion(raw: Record<string, unknown>): QuizQuestion | null {
  const n = int(raw.n, 1, 999), type = pick(raw.type, TYPES), stem = str(raw.stem, 1000);
  if (n === null || !type || !stem) return null;
  const c = choices(raw.choices, type);
  if (type !== "written" && c.length < 2) return null;
  return { n, type, section: str(raw.section, 255), stem, points: int(raw.points, 1, 99) ?? 1, choices: c };
}

function shapeReview(raw: Record<string, unknown>): ReviewItem | null {
  const n = int(raw.n, 1, 999), type = pick(raw.type, TYPES), stem = str(raw.stem, 1000);
  if (n === null || !type || !stem) return null;
  const written = type === "written";
  return {
    n, type, stem,
    points: int(raw.points, 1, 99) ?? 1,
    choices: choices(raw.choices, type),
    yours: written ? str(raw.yours, MAX_WRITTEN_LENGTH) : pick(raw.yours, KEYS),
    right: written ? null : pick(raw.right, KEYS),
    correct: written ? null : raw.correct === true,
    explanation: written ? null : str(raw.explanation, 2000),
    got: written ? int(raw.got, 0, 99) : null,
  };
}

function shapeFiles(x: unknown): TrainingFile[] {
  return list(x, MAX_FILE + 1).flatMap((f, i) => {
    const name = str(f.name, 120), kind = pick(f.kind, ["PDF", "PNG", "JPG"] as const);
    return name && kind ? [{ f: i, name, kind, bytes: int(f.bytes, 0, 50_000_000) ?? 0 }] : [];
  });
}

function shapePacket(x: unknown): TrainingPacket | null {
  const p = obj(x);
  const f = int(p?.f, 0, MAX_FILE), name = str(p?.name, 120);
  return p && f !== null && name ? { f, name, bytes: int(p.bytes, 0, 50_000_000) ?? 0 } : null;
}

export function shapeTraining(raw: Record<string, unknown>): MemberTraining {
  const handler = raw.handler === true;
  return { handler, packet: handler ? shapePacket(raw.packet) : null, modules: handler ? list(raw.modules, MAX_MODULE + 1).flatMap((m) => (shapeCard(m) ? [shapeCard(m)!] : [])) : [] };
}

export function shapeModule(raw: Record<string, unknown>): TrainingModule {
  const module = shapeCard(raw.module);
  if (!module) throw new SalesforceError("upstream", "module answer without a module");
  const qs = obj(raw.quiz) ? list(obj(raw.quiz)!.questions, MAX_QUESTIONS) : null;
  const quiz = qs ? qs.map(shapeQuestion) : null;
  // A question that can't be shown would leave the quiz impossible to finish: better to say so than to half-show it.
  if (quiz?.some((q) => q === null)) throw new SalesforceError("upstream", "a quiz question could not be shown");
  const text = str(raw.ackText, 8000), version = str(raw.ackVersion, 20);
  const canTry = raw.canTry === true && !!quiz && quiz.length > 0;
  return {
    module,
    tries: list(raw.tries, 5).flatMap((t) => (shapeTry(t) ? [shapeTry(t)!] : [])),
    lesson: module.state === "locked" ? null : shapeLesson(raw.lesson),
    files: module.state === "locked" ? [] : shapeFiles(raw.files),
    ack: module.ackNeeded && !module.ackSigned && text && version ? { text, version } : null,
    ackSignedOn: typeof raw.ackSignedOn === "string" && YMD.test(raw.ackSignedOn) ? raw.ackSignedOn : null,
    canTry,
    quiz: canTry ? (quiz as QuizQuestion[]) : null,
    review: Array.isArray(raw.review) && module.passed ? list(raw.review, MAX_QUESTIONS).flatMap((r) => (shapeReview(r) ? [shapeReview(r)!] : [])) : null,
  };
}

// ── checking what a member sends ─────────────────────────────────────────────

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Quiz answers: question number to a letter, or to their own words for a written question. Null when anything is off. */
export function cleanAnswers(x: unknown): QuizAnswers | null {
  const a = obj(x);
  if (!a) return null;
  const keys = Object.keys(a);
  if (keys.length === 0 || keys.length > MAX_QUESTIONS) return null;
  const out: QuizAnswers = {};
  let long = 0;
  for (const k of keys) {
    if (!/^[1-9]\d{0,2}$/.test(k)) return null;
    const v = a[k];
    if (typeof v !== "string") return null;
    const text = v.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
    if (!text || text.length > MAX_WRITTEN_LENGTH) return null;
    if (text.length > 1) long += text.length;
    out[k] = text;
  }
  // Every quiz has at most two written answers.
  return long > 2 * MAX_WRITTEN_LENGTH ? null : out;
}

/** The name typed to sign the acknowledgment. */
export function cleanName(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const s = x.replace(CONTROL, "").replace(/\s+/g, " ").trim();
  return s.length >= 2 && s.length <= 120 && /\p{L}/u.test(s) ? s : null;
}

export const cleanVersion = (x: unknown): string | null => (typeof x === "string" && /^[\w.\- ]{1,20}$/.test(x) ? x : null);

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
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `training ${res.status}`);
  const raw = await body(res);
  if (!isRecordId(raw.contactId) || raw.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return raw;
}

/** Every module and where the signed-in member stands. Someone with no dog and no approved application gets { handler: false }. */
export async function memberTraining(env: Env, contactId: string, mock: boolean): Promise<MemberTraining> {
  if (mock) return shapeTraining(mockTraining(contactId));
  return shapeTraining(await own(await call(env, "/training", { query: { contact: contactId } }), contactId));
}

/** One module: its files, the quiz (no answers), the member's tries, and the answers once they have passed. */
export async function memberModule(env: Env, contactId: string, n: number, mock: boolean): Promise<TrainingModule> {
  if (mock) {
    const m = mockModule(contactId, n);
    if (!m) throw new SalesforceError("not_found", "not found");
    return shapeModule(m);
  }
  return shapeModule(await own(await call(env, "/module", { query: { contact: contactId, n: String(n) } }), contactId));
}

const FILE_TYPES: Record<string, { ext: string; inline: boolean }> = {
  "application/pdf": { ext: "pdf", inline: false },
  "image/png": { ext: "png", inline: true },
  "image/jpeg": { ext: "jpg", inline: true },
};

/** One of an open module's files. Salesforce says whose request it answered, and that must be this member. */
export async function memberTrainingFile(env: Env, contactId: string, n: number, f: number, mock: boolean): Promise<Response> {
  let res: Response;
  if (mock) {
    const m = mockTrainingFile(contactId, n, f);
    if (!m) throw new SalesforceError("not_found", "not found");
    res = m;
  } else {
    res = await call(env, "/file", { query: { contact: contactId, n: String(n), f: String(f) } });
  }
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `training file ${res.status}`);
  const type = (res.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  const kind = FILE_TYPES[type];
  if (res.headers.get("X-WCF-Contact") !== contactId || !kind) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "file answer was not for this member");
  }
  const name = `wcf-module-${n}-file-${f + 1}.${kind.ext}`;
  return new Response(res.body, {
    status: 200,
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${kind.inline ? "inline" : "attachment"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

async function refused(res: Response): Promise<never> {
  const b = await body(res);
  const code = typeof b.error === "string" ? b.error : "";
  if (res.status === 409 && (code === "not_open" || code === "changed")) {
    throw new TrainingNo(code, 409, code === "not_open" && iso(b.retakeAt) ? { retakeAt: iso(b.retakeAt) } : {});
  }
  if (res.status === 400 && ["incomplete", "bad_answer", "bad_name"].includes(code)) throw new TrainingNo(code, 400);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `training ${res.status}`);
}

/** Send a finished quiz. Salesforce marks it; the answer is the try as the member may see it. */
export async function submitQuiz(env: Env, contactId: string, n: number, answers: QuizAnswers, mock: boolean): Promise<TrainingTry> {
  if (mock) {
    const r = mockSubmit(contactId, n, answers);
    if (typeof r === "string") throw new TrainingNo(r, r === "not_open" ? 409 : r === "not_found" ? 404 : 400);
    return shapeTry(r)!;
  }
  const res = await call(env, "/quiz", { method: "POST", body: { contact: contactId, n, answers } });
  if (!res.ok) return refused(res);
  const t = shapeTry((await own(res, contactId)).try);
  if (!t) throw new SalesforceError("upstream", "quiz answer without a try");
  return t;
}

/** Sign a module's acknowledgment (Module 0: safety) with the version the member read. */
export async function signAck(env: Env, contactId: string, n: number, name: string, version: string, mock: boolean): Promise<{ signedOn: string | null }> {
  if (mock) {
    const r = mockSign(contactId, n, version);
    if (r !== "ok") throw new TrainingNo(r, r === "not_found" ? 404 : 409);
    return { signedOn: new Date().toISOString().slice(0, 10) };
  }
  const res = await call(env, "/ack", { method: "POST", body: { contact: contactId, n, name, version } });
  if (!res.ok) return refused(res);
  const raw = await own(res, contactId);
  return { signedOn: typeof raw.signedOn === "string" && YMD.test(raw.signedOn) ? raw.signedOn : null };
}
