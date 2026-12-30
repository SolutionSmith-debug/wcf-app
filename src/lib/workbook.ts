// The workbook in the lessons (Seth and A.J., Dec 24 2026): members write notes, questions and what they think while they
// learn, in the Resiliency class and in the dog handlers' training. Shared by the pages and the Worker. No browser or Worker globals here.
//
// WCF staff can read all of it, notes too (Seth, Dec 24 2026), and READ_BY says so at the top of every workbook. `shared` is
// that promise, kept with each entry: Salesforce refuses a save from an older page that still said notes were private.
//
// The class side is also what people come back to after they finish (Seth, Dec 29 2026: "a reference guide for resiliency program
// completers who can go back and review"): what each week teaches, and their own words, on one front page and on one page to print.
//
// A class week is three parts (Seth, Dec 30 2026: "rework the workbook so it has the lessons from the week and guided reflections and
// notes"): the week's lessons, which are its reading, each with the questions WCF placed under it and a box for notes on it; the guided
// reflections, which are every other question; and the member's notes. byLesson sorts a week that way.

import type { ReadPart } from "./plain-text";

export const SIDES = ["class", "dogs"] as const;
export type Side = (typeof SIDES)[number];
export const isSide = (x: unknown): x is Side => typeof x === "string" && (SIDES as readonly string[]).includes(x);
/** The numbers each side has: weeks 1 to 7, modules 0 to 19. */
const RANGE: Record<Side, readonly [number, number]> = { class: [1, 7], dogs: [0, 19] };
export const isLesson = (side: Side, n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= RANGE[side][0] && n <= RANGE[side][1];
export const lessonsOf = (side: Side): number[] => Array.from({ length: RANGE[side][1] - RANGE[side][0] + 1 }, (_, i) => i + RANGE[side][0]);
export const SIDE_LABEL: Record<Side, string> = { class: "Resiliency class", dogs: "Dog training" };
export const lessonName = (side: Side, n: number): string => `${side === "class" ? "Week" : "Module"} ${n}`;
export const lessonHref = (side: Side, n: number): string => (side === "class" ? `/member/class/workbook/${n}` : `/member/training/${n}`);
/** The class workbook's front page, and all of it on one page to print or save. */
export const BOOK_HREF = "/member/class/workbook";
export const BOOK_ALL = `${BOOK_HREF}/all`;

export const ENTRY_KINDS = ["Note", "Question", "Thought", "Answer"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** What a thought is about: tapped first, so staff can count them without anyone sorting the words. */
export const THOUGHT_TOPICS = ["What stood out", "What was unclear", "How I'll use this", "What I'd change", "Something else"] as const;
export type ThoughtTopic = (typeof THOUGHT_TOPICS)[number];

/** Said once, at the top of a workbook. Staff must never be able to read notes without it. It never says when anyone will read. */
export const READ_BY = "WCF staff can read what you write here, with your name, and use it to make the lessons better. It isn’t watched, so if you need help now, call 988 and press 1.";

export const WORKBOOK_MAX = { text: 2000, slide: 200, prompt: 400, help: 600, section: 80, question: 300, answer: 2000, cue: 40, meaning: 255, use: 255, goesWith: 20, title: 100, when: 160, body: 8000 } as const;

/** The service branches with cues in the class workbook, as a person's record names them (Contact.Branch_or_Service__c). */
export const BRANCHES = ["Army", "Marines", "Navy", "Air Force", "Space Force", "Coast Guard"] as const;
export type Branch = (typeof BRANCHES)[number];
export const isBranch = (x: unknown): x is Branch => typeof x === "string" && (BRANCHES as readonly string[]).includes(x);
export const branchName = (b: Branch): string => (b === "Marines" ? "Marine Corps" : b);
/**
 * A familiar term from one branch and what WCF uses it for (A.J.'s participant workbook, Dec 29 2026): WCF's own meaning, never the
 * military's. week null = part of the branch's full list, which any week can open and Week 7 shows.
 */
export interface WorkbookCue { branch: Branch; week: number | null; cue: string; meaning: string; use: string | null; goesWith: string | null }
/** "3/4" as a list names it: "Weeks 3 and 4", and "1-6": "Weeks 1 to 6". Anything else stays as typed. */
export const cueWeeks = (goesWith: string): string => {
  const [, from, to] = /^([1-7])[-\u2013]([1-7])$/.exec(goesWith) ?? [];
  if (from && to) return `Weeks ${from} to ${to}`;
  const n = /^[1-7]([/,][1-7])*$/.test(goesWith) ? goesWith.split(/[/,]/).sort() : null;
  return !n ? goesWith : n.length === 1 ? `Week ${n[0]}` : `Weeks ${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
};
/** What someone wrote in an earlier week to carry forward, for Week 7. text null = nothing yet. */
export interface Carried { n: number; asked: string; text: string | null }

/** One thing a week teaches, to read and come back to. week null = for the whole program. when: what someone would reach for it for. key names it in the address. */
export interface Reading { key: string; week: number | null; title: string; when: string | null; parts: ReadPart[] }
/** Where one stands on its page, as an id, and in an address. */
export const readingId = (key: string): string => `r-${key}`;
export const readingHref = (r: Pick<Reading, "key" | "week">): string => `${r.week === null ? BOOK_HREF : lessonHref("class", r.week)}#${readingId(r.key)}`;

/**
 * One question or exercise WCF put in a lesson's workbook. shared: WCF asked to hear about it, so staff find the answers under What they said, not Notes. again: it can be
 * written more than once, such as a weekly report. every: it is in every week or module, not only this one. lesson: the key of the reading on this page that WCF placed it
 * under; null = it stands with the guided reflections, which is also where one goes whose lesson isn't showing in this week.
 */
export interface WorkbookPrompt { ref: string; section: string | null; text: string; help: string | null; shared: boolean; again: boolean; every: boolean; lesson: string | null }
export interface WorkbookEntry {
  ref: string;
  kind: EntryKind;
  topic: ThoughtTopic | null;
  /** The prompt it answers, while WCF still shows it, and its words as they were asked. */
  prompt: string | null;
  asked: string | null;
  /** The slide it was written on. In a class week: the lesson it was written under, by its place in the week and its title as it was then. */
  slide: { n: number; title: string } | null;
  text: string;
  shared: boolean;
  /** YYYY-MM-DD, Eastern. */
  on: string;
  /** Questions only: WCF's answer, or that someone answered it in person. */
  answered: boolean;
  answer: string | null;
  /** An answer they haven't had on their screen yet. */
  fresh: boolean;
}
/** reading, cues, branches (the ones on the member's own record) and carried are the class's only: empty for a dog module. */
export interface WorkbookPage { side: Side; n: number; title: string | null; reading: Reading[]; prompts: WorkbookPrompt[]; entries: WorkbookEntry[]; cues: WorkbookCue[]; branches: Branch[]; carried: Carried[] }
/** Where a member has written, and answers from WCF they haven't opened. */
export interface WorkbookPlace { side: Side; n: number; written: number; news: number }
export interface MemberWorkbook { places: WorkbookPlace[] }

/** The class workbook's front page. items: everything the weeks teach, by title. whole: what is for the whole program, to read right there. */
export interface BookFront {
  weeks: { n: number; title: string | null; written: number; news: number }[];
  items: Pick<Reading, "key" | "week" | "title" | "when">[]; whole: Reading[]; carried: Carried[];
}
/** book null: they aren't in a class yet. */
export interface MemberBookFront { book: BookFront | null }
/** under: the key of the lesson in its week that it stands under: an answer by its question's place, a note by the lesson it was written under. */
export type BookEntry = Pick<WorkbookEntry, "kind" | "topic" | "asked" | "text" | "on" | "answered" | "answer"> & { n: number; under: string | null };
/** All of it. missing: how many of their older entries there was no room for. */
export interface WholeBook { weeks: { n: number; title: string | null }[]; reading: Reading[]; entries: BookEntry[]; missing: number }

/** What a member sends. entry: the one they are changing. */
export interface EntryInput {
  side: Side; n: number; kind: EntryKind; topic: ThoughtTopic | null; prompt: string | null; entry: string | null;
  slide: { n: number; title: string } | null; text: string;
  /** Their page said that staff can read it (READ_BY). Salesforce refuses anything new without it. */
  shared: boolean;
}
/** support: show the writer the crisis lines. Nobody else is told. */
export interface EntrySaved { entry: WorkbookEntry; support: boolean }

/** One box on the page: what is being written, the prompt it answers, or the entry it changes. */
export interface EntryBox { kind: EntryKind; topic?: ThoughtTopic | null; prompt?: WorkbookPrompt; entry?: WorkbookEntry; slide?: { n: number; title: string } | null; text: string }
/**
 * What the page sends for one box. A changed answer still names the question it answers: the Worker and Salesforce refuse an
 * answer that names none, and the member was told to "write something first" each time they changed one.
 */
export function entryInput(side: Side, n: number, v: EntryBox): EntryInput {
  return { side, n, kind: v.kind, topic: v.topic ?? null, prompt: v.prompt?.ref ?? v.entry?.prompt ?? null, entry: v.entry?.ref ?? null, slide: v.slide ?? null, text: v.text, shared: v.entry?.shared ?? true };
}

/** A report that is the same every week, such as a weekly plan: it folds under the week's own questions. One WCF asked to hear about stays in view. */
export const everyWeek = (p: WorkbookPrompt): boolean => p.every && !p.shared;
/** The prompts under their headings, in WCF's order. */
export function bySection(prompts: WorkbookPrompt[]): { section: string | null; prompts: WorkbookPrompt[] }[] {
  const out: { section: string | null; prompts: WorkbookPrompt[] }[] = [];
  for (const p of prompts) {
    const at = out.find((x) => x.section === p.section);
    if (at) at.prompts.push(p);
    else out.push({ section: p.section, prompts: [p] });
  }
  return out;
}

// ── a week as lessons, guided reflections and notes ──────────────────────────

/**
 * Whether a question WCF placed under a lesson stands there, with that lesson's reading. false = "three parts down the page": every
 * question stands with the guided reflections, and nothing else changes.
 */
export const QUESTIONS_UNDER_LESSONS = true;

/** One lesson of a week: n of how many, and the questions that stand under it. */
export interface WeekLesson<P> { lesson: Reading; n: number; of: number; prompts: P[] }
/**
 * A week's questions under its lessons, in WCF's order. rest: the guided reflections, which is every question no lesson on this page holds:
 * one placed nowhere, one that is in every week, and one whose lesson isn't showing here.
 */
export function byLesson<P extends Pick<WorkbookPrompt, "lesson" | "every">>(reading: Reading[], prompts: P[], nest: boolean = QUESTIONS_UNDER_LESSONS): { lessons: WeekLesson<P>[]; rest: P[] } {
  const under = (p: P, r: Reading): boolean => nest && !p.every && p.lesson !== null && p.lesson === r.key;
  const lessons = reading.map((lesson, i) => ({ lesson, n: i + 1, of: reading.length, prompts: prompts.filter((p) => under(p, lesson)) }));
  return { lessons, rest: prompts.filter((p) => !reading.some((r) => under(p, r))) };
}
/** What a note under a lesson carries, in the entry's slide: where the lesson stands in its week, and its title. */
export const lessonSlide = (l: Pick<WeekLesson<unknown>, "lesson" | "n">): { n: number; title: string } => ({ n: l.n, title: l.lesson.title });
/** The lesson on this page that something was written under, by its title. Null: not under one, or that lesson was renamed or is gone. Never an answer: it stands with its question. */
export const lessonOf = (reading: Reading[], e: Pick<WorkbookEntry, "kind" | "slide">): Reading | null =>
  (e.kind === "Answer" || !e.slide ? null : reading.find((r) => r.title === e.slide!.title) ?? null);
/** "Slide 2: Short and often" in a dog module. In a class week, the lesson it was written under, by the title it had then. */
export const writtenAt = (side: Side, slide: { n: number; title: string }): string =>
  (side === "class" ? `Lesson: ${slide.title || slide.n}` : `Slide ${slide.n}${slide.title && `: ${slide.title}`}`);

// ── staff side ───────────────────────────────────────────────────────────────

/** Who wrote it and where. No name when the staff member may not open that person in Salesforce. Never one written when notes were private: Salesforce doesn't send those. */
export interface StaffEntry {
  id: string; side: Side; n: number; title: string | null; slide: { n: number; title: string } | null;
  personId: string | null; person: string | null; text: string; on: string;
}
export interface StaffQuestion extends StaffEntry {
  answered: boolean; answer: string | null; answeredBy: string | null; answeredOn: string | null;
  /** The question on the list below that this one was put with. */
  faq: string | null;
}
export interface StaffThought extends StaffEntry { kind: "Note" | "Thought" | "Answer"; topic: ThoughtTopic | null; asked: string | null; /** Where the question it answers stands in the workbook. */ place: number | null }
/** One question WCF keeps getting, with the answer staff agreed on. Staff only: members never see this list. */
export interface Faq { id: string; side: Side | null; question: string; answer: string | null; asked: number; lastOn: string | null }
/** How many more there are on each side than the list holds. */
export type Missing = Record<Side, number>;
export const missingOn = (m: Missing, side: Side | null): number => (side ? m[side] : m.class + m.dogs);
export interface StaffQuestions { sides: Side[]; questions: StaffQuestion[]; faqs: Faq[]; missing: { open: Missing; done: Missing } }
export interface StaffSaid { sides: Side[]; said: StaffThought[]; missing: Missing }
/** What the page offers this person: the sides whose questions they answer, whose notes they may read, and whether they keep the prompts. */
export interface StaffTabs { sides: Side[]; notes: Side[]; admin: boolean }
export interface StaffNotes { sides: Side[]; notes: StaffThought[]; missing: Missing }
export interface StaffPrompt {
  id: string; version: string; side: Side | null; n: number | null; section: string | null; text: string; help: string | null; shared: boolean; again: boolean;
  /** Week 7 shows the member's own answer again. Only for a question in one class week, 1 to 6. */
  carry: boolean;
  /** The lesson of its week it stands under, as Salesforce keeps it (LessonChoice.value). Null = with the guided reflections. Only for a question in one class week. */
  lesson: string | null;
  order: number; shown: boolean;
  /** Answers staff can read. used: somebody answered it, so it can only be hidden. */
  answers: number; used: boolean;
}
/**
 * One lesson of a class week that a question can stand under: a part of the reading, or a short lesson from the Check-in page. value is what the
 * question keeps: a part's title, or "lesson." and a short lesson's name. The same in every org, so nobody types it. shown false = members don't see it yet.
 */
export interface LessonChoice { week: number; value: string; title: string; shown: boolean }
/** lessons: empty for someone who doesn't work on the class side. */
export interface StaffPrompts { sides: Side[]; admin: boolean; prompts: StaffPrompt[]; lessons: LessonChoice[] }
export type PromptWords = Pick<StaffPrompt, "side" | "n" | "section" | "text" | "help" | "shared" | "again" | "carry" | "lesson" | "order">;
/**
 * Where members find a question in its week. lesson: under that lesson. hidden: its lesson isn't shown to members yet. lost: nothing in that
 * week has that name any more. Members find the last two with the guided reflections, and the staff list says so.
 */
export type PromptPlace = { at: "reflections" } | { at: "lesson" | "hidden"; title: string } | { at: "lost"; value: string };
export function placeOf(p: Pick<StaffPrompt, "side" | "n" | "lesson">, lessons: LessonChoice[]): PromptPlace {
  if (p.lesson === null || p.side !== "class" || p.n === null) return { at: "reflections" };
  const all = lessons.filter((l) => l.week === p.n && l.value === p.lesson), l = all.find((x) => x.shown) ?? all[0];
  return l ? { at: l.shown ? "lesson" : "hidden", title: l.title } : { at: "lost", value: p.lesson };
}
export interface StaffCue extends WorkbookCue { id: string; version: string; order: number; shown: boolean }
export interface StaffCues { admin: boolean; cues: StaffCue[] }
export type CueWords = WorkbookCue & Pick<StaffCue, "order">;

/** One part of the class workbook's reading as staff keep it. body: the text with its marks (src/lib/plain-text.ts). */
export interface StaffPart { id: string; version: string; week: number | null; title: string; when: string | null; body: string; order: number; shown: boolean }
/** A short lesson from the Check-in page. It stands in its week too, and its words are changed only in Salesforce. */
export type StaffLesson = Omit<StaffPart, "id" | "version" | "shown" | "week"> & { key: string; week: number };
export interface StaffReading { admin: boolean; parts: StaffPart[]; lessons: StaffLesson[] }
export type PartWords = Pick<StaffPart, "week" | "title" | "when" | "body" | "order">;

export function promptProblems(p: PromptWords): string[] {
  const out: string[] = [];
  if (!p.text.trim()) out.push("Write the question.");
  if (p.n !== null && p.side === null) out.push("Choose the class or the dog training before a week or module.");
  if (p.n !== null && p.side !== null && !isLesson(p.side, p.n)) out.push("Choose a week or module from the list.");
  if (p.carry && (p.side !== "class" || p.n === null || p.n > 6)) out.push("Only a question for one class week, 1 to 6, can show again in Week 7.");
  if (p.lesson !== null && (p.side !== "class" || p.n === null)) out.push("Only a question for one class week can stand under a lesson.");
  if (p.lesson !== null && (!p.lesson.trim() || p.lesson.length > WORKBOOK_MAX.title)) out.push("Choose the lesson from the list.");
  if (!isPlace(p.order)) out.push(PLACE);
  return out;
}
const PLACE = "Its place in the list is a number from 1 to 999.";
const isPlace = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 999;
export function cueProblems(c: CueWords): string[] {
  const out: string[] = [];
  if (!c.cue.trim()) out.push("Write the cue.");
  if (!c.meaning.trim()) out.push("Write what it means here.");
  if (c.week !== null && !isLesson("class", c.week)) out.push("Choose a week from the list.");
  if (!isPlace(c.order)) out.push(PLACE);
  return out;
}
/** parts: what its text comes to when it is read (readParts). */
export function partProblems(p: PartWords, parts: ReadPart[]): string[] {
  const out: string[] = [];
  if (!p.title.trim()) out.push("Write a title.");
  if (!parts.length) out.push("Write the text.");
  if (p.week !== null && !isLesson("class", p.week)) out.push("Choose a week from the list.");
  if (!isPlace(p.order)) out.push(PLACE);
  return out;
}

export interface SaidGroup { key: string; side: Side; n: number; title: string | null; rows: StaffThought[] }
/** What people said, lesson by lesson. The lesson with the most first. */
export function saidByLesson(said: StaffThought[]): SaidGroup[] {
  const groups = new Map<string, SaidGroup>();
  for (const s of said) {
    const key = `${s.side}-${s.n}`;
    const g = groups.get(key) ?? { key, side: s.side, n: s.n, title: s.title, rows: [] };
    groups.set(key, g);
    g.rows.push(s);
  }
  return [...groups.values()].sort((a, b) => b.rows.length - a.rows.length || a.key.localeCompare(b.key));
}
export interface QuestionGroup { title: string; rows: StaffThought[] }
/** One lesson's rows under what each one answers: thoughts by topic, then notes, then each question in the workbook's order. */
export function byQuestion(rows: StaffThought[]): QuestionGroup[] {
  const groups = new Map<string, QuestionGroup & { at: number }>();
  for (const r of rows) {
    const title = r.topic ?? r.asked ?? (r.kind === "Note" ? "Notes" : "Something else");
    const at = r.topic ? THOUGHT_TOPICS.indexOf(r.topic) - 10 : r.asked ? r.place ?? 1000 : 0;
    const g = groups.get(title) ?? { title, rows: [], at };
    groups.set(title, g);
    g.rows.push(r);
  }
  return [...groups.values()].sort((a, b) => a.at - b.at || a.title.localeCompare(b.title)).map(({ title, rows: all }) => ({ title, rows: all }));
}
/** The most asked first, then the latest. */
export const byAsked = (a: Faq, b: Faq): number => b.asked - a.asked || (b.lastOn ?? "").localeCompare(a.lastOn ?? "") || a.question.localeCompare(b.question);

export const WORKBOOK_REFUSALS = {
  changed: "Someone else changed this a moment ago. The page now shows how it stands.",
  own_record: "That one is yours as a participant, so another staff member has to answer it.",
  answered: "Someone already answered this one. The page now shows their answer.",
  full: "This list is full. Take something off it first.",
  used: "Members have answered this one, so it can't be deleted. Hide it instead.",
} as const;
export type WorkbookRefusal = keyof typeof WORKBOOK_REFUSALS;
export const isWorkbookRefusal = (x: unknown): x is WorkbookRefusal => typeof x === "string" && Object.hasOwn(WORKBOOK_REFUSALS, x);
