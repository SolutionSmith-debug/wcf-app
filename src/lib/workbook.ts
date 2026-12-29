// The workbook in the lessons (Seth and A.J., Dec 24 2026): members write notes, questions and what they think while they
// learn, in the Resiliency class and in the dog handlers' training. Shared by the pages and the Worker. No browser or Worker globals here.
//
// WCF staff can read all of it, notes too (Seth, Dec 24 2026), and READ_BY says so at the top of every workbook. `shared` is
// that promise, kept with each entry: Salesforce refuses a save from an older page that still said notes were private.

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

export const ENTRY_KINDS = ["Note", "Question", "Thought", "Answer"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** What a thought is about: tapped first, so staff can count them without anyone sorting the words. */
export const THOUGHT_TOPICS = ["What stood out", "What was unclear", "How I'll use this", "What I'd change", "Something else"] as const;
export type ThoughtTopic = (typeof THOUGHT_TOPICS)[number];

/** Said once, at the top of a workbook. Staff must never be able to read notes without it. It never says when anyone will read. */
export const READ_BY = "WCF staff can read what you write here, with your name. It isn’t watched, so if you need help now, call 988 and press 1.";

export const WORKBOOK_MAX = { text: 2000, slide: 200, prompt: 400, help: 600, section: 80, question: 300, answer: 2000 } as const;

/** One question or exercise WCF put in a lesson's workbook. shared: WCF asked to hear about it, so staff find the answers under What they said, not Notes. again: it can be written more than once, such as a weekly report. */
export interface WorkbookPrompt { ref: string; section: string | null; text: string; help: string | null; shared: boolean; again: boolean }
export interface WorkbookEntry {
  ref: string;
  kind: EntryKind;
  topic: ThoughtTopic | null;
  /** The prompt it answers, while WCF still shows it, and its words as they were asked. */
  prompt: string | null;
  asked: string | null;
  /** The slide it was written on. */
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
export interface WorkbookPage { side: Side; n: number; title: string | null; prompts: WorkbookPrompt[]; entries: WorkbookEntry[] }
/** Where a member has written, and answers from WCF they haven't opened. */
export interface WorkbookPlace { side: Side; n: number; written: number; news: number }
export interface MemberWorkbook { places: WorkbookPlace[] }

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
export interface StaffThought extends StaffEntry { kind: "Note" | "Thought" | "Answer"; topic: ThoughtTopic | null; asked: string | null }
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
  order: number; shown: boolean;
  /** Answers staff can read. used: somebody answered it, so it can only be hidden. */
  answers: number; used: boolean;
}
export interface StaffPrompts { sides: Side[]; admin: boolean; prompts: StaffPrompt[] }
export type PromptWords = Pick<StaffPrompt, "side" | "n" | "section" | "text" | "help" | "shared" | "again" | "order">;

export function promptProblems(p: PromptWords): string[] {
  const out: string[] = [];
  if (!p.text.trim()) out.push("Write the question.");
  if (p.n !== null && p.side === null) out.push("Choose the class or the dog training before a week or module.");
  if (p.n !== null && p.side !== null && !isLesson(p.side, p.n)) out.push("Choose a week or module from the list.");
  if (!Number.isInteger(p.order) || p.order < 1 || p.order > 999) out.push("Its place in the list is a number from 1 to 999.");
  return out;
}

export interface SaidGroup { key: string; side: Side; n: number; title: string | null; topics: { topic: string; count: number }[]; rows: StaffThought[] }
/** What people said, lesson by lesson, with how many said each kind of thing. The lesson with the most first. */
export function saidByLesson(said: StaffThought[]): SaidGroup[] {
  const groups = new Map<string, SaidGroup>();
  for (const s of said) {
    const key = `${s.side}-${s.n}`;
    const g = groups.get(key) ?? { key, side: s.side, n: s.n, title: s.title, topics: [], rows: [] };
    groups.set(key, g);
    g.rows.push(s);
    if (s.topic) {
      const t = g.topics.find((x) => x.topic === s.topic);
      if (t) t.count += 1;
      else g.topics.push({ topic: s.topic, count: 1 });
    }
  }
  const all = [...groups.values()];
  for (const g of all) g.topics.sort((a, b) => b.count - a.count);
  return all.sort((a, b) => b.rows.length - a.rows.length || a.key.localeCompare(b.key));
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
