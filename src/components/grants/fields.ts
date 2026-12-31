import type { Field } from "../OpForm";
import { GRANT_MAX as MAX, GRANT_PARTS, YEAR_LINES, type AnswerKind } from "../../lib/grant-answers";

/** What every answer says about itself: where it comes from, when it was true, and what is still open. */
const about: Field[] = [
  { name: "source", label: "Where it comes from", kind: "text", max: MAX.source, hint: "Needed with an answer. The 2025 tax return, the IRS letter, the website, a board decision." },
  { name: "asOf", label: "Day it was true", kind: "date", hint: "Needed with an answer. The date on the paper, or the day you looked." },
  { name: "check", label: "Someone should check this before it is used", kind: "check", hint: "Without this tick, saving says that you confirmed the answer today." },
  { name: "note", label: "Note", kind: "area", max: MAX.note, rows: 2, hint: "What is missing or unsure, and who can settle it. A note is never copied." },
];
const NEVER = "Never a sign-in, a bank account or anything about one person WCF serves.";
const long: Field[] = [
  { name: "answer", label: "Answer", kind: "area", max: MAX.text, rows: 6, hint: NEVER },
  { name: "short", label: "Shorter version", kind: "area", max: MAX.short, rows: 3, hint: `For boxes with a limit. ${MAX.short} characters at most.` },
];
export const answerFields = (kind: AnswerKind): Field[] => [
  ...(kind === "text" ? long : kind === "date" ? [{ name: "answer", label: "Answer", kind: "date" } as Field] : [{ name: "answer", label: "Answer", kind: "text", max: MAX.line } as Field]), ...about,
];
export const ownFields: Field[] = [
  { name: "question", label: "Question", kind: "text", max: MAX.question, required: true, hint: "In words that fit any form, not one funder's." },
  { name: "part", label: "Where it goes", kind: "select", options: GRANT_PARTS.map((p) => ({ value: p.key, label: p.title })), required: true },
  ...long, ...about,
];
export const yearFields: Field[] = [
  ...YEAR_LINES.map((l): Field => ({ name: l.key, label: l.label, kind: "number", min: l.key === "net" ? -1_000_000_000 : 0, max: 1_000_000_000, ...(l.key === "revenue" ? { hint: "Whole dollars. Leave a line empty when you don't know it." } : {}) })), ...about,
];
