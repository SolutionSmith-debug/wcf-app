// The service dog application's rules, used by the page and by the Worker so both judge an answer the same way.
//
// The questions themselves live in Salesforce (static resource WCF_DogApplicationForm) and are loaded when
// the page opens. This file only knows the shapes: what kinds of question there are, when one shows, and
// what counts as a finished answer. It has no wording from the real form.

export type Block = { p: string } | { list: string[] } | { steps: string[] };
/** Show only when the answer to `key` is (or includes) `is`, or one of them. */
export interface When { key: string; is: string | string[] }
export interface Option { v: string; l: string }

export interface Note { type: "note"; title?: string; body: Block[]; when?: When; legal?: boolean }
export type QuestionType = "text" | "long" | "email" | "tel" | "zip" | "date" | "int" | "choice" | "select" | "multi" | "agree" | "file" | "fixed";
export interface Question {
  type: QuestionType;
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  options?: Option[];
  /** Longest answer, in characters (or the largest number for "int"). */
  max?: number;
  when?: When;
  /** Files: which kinds are taken. */
  accept?: "any" | "photo" | "essay";
  /** Dates: today or earlier. */
  past?: boolean;
  /** For the browser to fill in, such as "tel" or "postal-code". */
  auto?: string;
}
/** A set of questions that repeats, such as one per dog. */
export interface Group { type: "group"; key: string; label: string; add: string; max: number; when?: When; items: Question[] }
export type Item = Note | Question | Group;
export interface Section { key: string; title: string; items: Item[] }
export interface Fee {
  cents: number;
  coverCents: number;
  /** The line on the payment page. */
  name: string;
  coverName: string;
}
export interface FormDef { version: string; title: string; fee: Fee; sections: Section[] }

export type Answer = string | string[] | true | Record<string, string>[];
export type Answers = Record<string, Answer>;

export const isQuestion = (i: Item): i is Question => i.type !== "note" && i.type !== "group";
export const questions = (form: FormDef): Question[] => form.sections.flatMap((s) => s.items.filter(isQuestion));
export const fileSlots = (form: FormDef): Question[] => questions(form).filter((q) => q.type === "file");

const DEFAULT_MAX: Partial<Record<QuestionType, number>> = { text: 120, long: 2000, email: 80, tel: 40, zip: 10, int: 999 };
export const maxOf = (q: Question): number => q.max ?? DEFAULT_MAX[q.type] ?? 255;

/** A question shows when its own rule holds and the question it hangs on shows too. */
export function shows(form: FormDef, item: Item, answers: Answers): boolean {
  let w = item.when;
  for (let depth = 0; w; depth++) {
    const key = w.key, a = answers[key], given: unknown[] = Array.isArray(a) ? a : [a];
    if (depth > 5 || ![w.is].flat().some((x) => given.includes(x))) return false;
    w = questions(form).find((q) => q.key === key)?.when;
  }
  return true;
}

// Control characters never belong in an answer. New lines and tabs do, in long ones.
const oneLine = (s: string): string => s.replace(/[\u0000-\u001F\u007F]+/g, " ");
const manyLines = (s: string): string => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "");

function cleanOne(q: Question, x: unknown): Answer | undefined {
  if (q.type === "file" || q.type === "fixed") return undefined;
  if (q.type === "agree") return x === true ? true : undefined;
  if (q.type === "multi") {
    if (!Array.isArray(x)) return undefined;
    const picked = (q.options ?? []).map((o) => o.v).filter((v) => x.includes(v));
    return picked.length ? picked : undefined;
  }
  if (typeof x !== "string") return undefined;
  if (q.type === "choice" || q.type === "select") return (q.options ?? []).some((o) => o.v === x) ? x : undefined;
  const s = q.type === "long" ? manyLines(x) : oneLine(x);
  const cut = s.slice(0, q.type === "int" ? 6 : q.type === "date" ? 10 : maxOf(q));
  return cut.trim() ? cut : undefined;
}

/** Keep only answers to questions on this form, in the right shape and length. Unfinished answers stay. */
export function cleanAnswers(form: FormDef, raw: unknown): Answers {
  const out: Answers = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const src = raw as Record<string, unknown>;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(src, k);
  for (const item of form.sections.flatMap((s) => s.items)) {
    if (item.type === "note" || !has(item.key)) continue;
    if (item.type === "group") {
      const rows = src[item.key];
      if (!Array.isArray(rows)) continue;
      const kept = rows.slice(0, item.max).map((r) => {
        const row: Record<string, string> = {};
        if (r && typeof r === "object") for (const q of item.items) {
          const a = cleanOne(q, (r as Record<string, unknown>)[q.key]);
          if (typeof a === "string") row[q.key] = a;
        }
        return row;
      });
      if (kept.length) out[item.key] = kept;
      continue;
    }
    const a = cleanOne(item, src[item.key]);
    if (a !== undefined) out[item.key] = a;
  }
  return out;
}

// The same rule Salesforce applies to an email field. Salesforce only checks when the application is created, which
// is after the fee was paid, so an address it would refuse (a stray comma or dot at the end, brackets, an accent)
// has to be caught here. Before the @: letters, digits and ! # $ % & ' * + - / = ? ^ _ ` { | } ~, with single dots
// inside. After it: names of letters, digits and hyphens with single dots between, ending in letters.
const EMAIL_WORD = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const EMAIL = new RegExp(`^${EMAIL_WORD}(?:\\.${EMAIL_WORD})*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+[A-Za-z]{2,}$`);
export function realDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s && s >= "1900-01-01" && s <= "2100-12-31";
}

/** What is wrong with one answer, in plain words, or null. */
export function problemWith(q: Question, a: Answer | undefined, today: string): string | null {
  if (a === undefined || (typeof a === "string" && !a.trim())) {
    if (!q.required) return null;
    if (q.type === "agree") return "Check this box to continue.";
    if (q.type === "choice" || q.type === "select") return "Choose one.";
    if (q.type === "multi") return "Choose at least one.";
    return "This one is needed.";
  }
  if (typeof a !== "string") return null;
  const s = a.trim();
  switch (q.type) {
    case "email": return EMAIL.test(s) ? null : "Type a full email address, like name@example.com.";
    case "tel": return s.replace(/\D/g, "").length >= 7 ? null : "Type the full phone number, with the area code.";
    case "zip": return /^\d{5}(-\d{4})?$/.test(s) ? null : "Type a 5-digit ZIP code.";
    case "int": return /^\d{1,6}$/.test(s) && Number(s) <= maxOf(q) ? null : `Type a whole number, ${maxOf(q)} or less.`;
    case "date": return !realDate(s) ? "Choose a full date." : q.past && s > today ? "This date can't be in the future." : null;
    default: return null;
  }
}

export interface Problem { section: string; key: string; label: string; text: string }

/** Everything still to fix. `files` = the keys of the uploads we already have. */
export function problems(form: FormDef, answers: Answers, files: ReadonlySet<string>, today: string, only?: string): Problem[] {
  const out: Problem[] = [];
  for (const s of form.sections) {
    if (only && s.key !== only) continue;
    for (const item of s.items) {
      if (item.type === "note" || item.type === "fixed" || !shows(form, item, answers)) continue;
      const add = (key: string, label: string, text: string | null) => { if (text) out.push({ section: s.key, key, label, text }); };
      if (item.type === "group") {
        const rows = (answers[item.key] ?? []) as Record<string, string>[];
        rows.forEach((r, n) => item.items.forEach((q) => add(`${item.key}.${n}.${q.key}`, `${item.label} ${n + 1}: ${q.label}`, problemWith(q, r[q.key], today))));
      } else if (item.type === "file") {
        if (item.required && !files.has(item.key)) add(item.key, item.label, "Add this file.");
      } else add(item.key, item.label, problemWith(item, answers[item.key], today));
    }
  }
  return out;
}

/** The questions Salesforce named when it wouldn't take an application, as problems. Only ones that show, so nothing else gets through. */
export function questionsNamed(form: FormDef, answers: Answers, keys: string[], text: string): Problem[] {
  const out: Problem[] = [];
  for (const s of form.sections) for (const item of s.items) {
    if (item.type === "note" || item.type === "fixed" || !shows(form, item, answers)) continue;
    if (keys.includes(item.key)) out.push({ section: s.key, key: item.key, label: item.label, text });
    if (item.type === "group") ((answers[item.key] ?? []) as Record<string, string>[]).forEach((_r, n) => item.items.forEach((q) => {
      const key = `${item.key}.${n}.${q.key}`;
      if (keys.includes(key)) out.push({ section: s.key, key, label: `${item.label} ${n + 1}: ${q.label}`, text });
    }));
  }
  return out;
}

/** What is sent when the application goes in: only answers to questions that show. */
export function finalAnswers(form: FormDef, answers: Answers): Answers {
  const out: Answers = {};
  for (const item of form.sections.flatMap((s) => s.items)) {
    if (item.type === "note" || !shows(form, item, answers)) continue;
    const a = answers[item.key];
    if (a === undefined) continue;
    if (item.type === "group") {
      const rows = (a as Record<string, string>[]).filter((r) => Object.values(r).some((v) => v.trim()));
      if (rows.length) out[item.key] = rows;
    } else out[item.key] = typeof a === "string" ? a.trim() : a;
  }
  return out;
}

/** Today in Eastern time, WCF's own clock. */
export const easternToday = (at = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(at);
export const dollars = (cents: number): string => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

// ── files ──────────────────────────────────────────────────────────────────

/** Salesforce takes about 6 MB of work in one call, so one file has to stay under this. */
export const MAX_FILE = 4_500_000;
export type FileType = "pdf" | "jpg" | "png" | "doc" | "docx";
export const FILE_TYPES: Record<NonNullable<Question["accept"]>, FileType[]> = {
  any: ["pdf", "jpg", "png", "doc", "docx"], photo: ["jpg", "png"], essay: ["pdf", "doc", "docx"],
};

/** What a file really is, from how it starts. A name or a browser's label can say anything. */
export function fileType(b: Uint8Array): FileType | null {
  const at = (sig: number[]) => sig.every((x, i) => b[i] === x);
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf";
  if (at([0xff, 0xd8, 0xff])) return "jpg";
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (at([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "doc";
  // A .docx is a zip whose list of parts names word/. Other zips (and macro-enabled files) are refused.
  if (at([0x50, 0x4b, 0x03, 0x04])) {
    const text = new TextDecoder("latin1").decode(b);
    return text.includes("word/document.xml") && !text.includes("vbaProject") ? "docx" : null;
  }
  return null;
}
