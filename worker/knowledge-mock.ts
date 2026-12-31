// Made-up weekly checks for local development with DEV_MOCK=1 (localhost only).
// Nothing here comes from WCF's course or workbook: the questions are invented samples, so the pages can be
// looked at and checked for accessibility. The answers behave like Salesforce's (WCF_MemberKnowledge). The staff side
// (worker/weekly-checks-sample.ts) changes these same questions.

import { mockMemberCourse } from "./mock";
import { todayEt } from "./member-data";
import type { CheckAnswers } from "./knowledge-types";

interface Q { n: number; type: "mc" | "tf"; stem: string; choices: [string, string][]; answer: string; why: string }
/** asked: the questions as they read when this was answered. */
interface Try { at: number; answers: CheckAnswers; right: number; asked: Q[] }
/** changedAt: null until someone changes it here (a Worker has no clock while its files load). */
export interface SampleQuestion extends Q { id: string; on: boolean; changedAt: number | null; changedBy: string }
export interface SampleWeek { shown: boolean; approved: { at: number; by: string; version: string } | null; questions: SampleQuestion[] }

export const TF: [string, string][] = [["A", "True"], ["B", "False"]];
const START: Q[][] = [
  [
    { n: 1, type: "tf", stem: "Sample question. Resilience is something a person can build with practice.", choices: TF, answer: "A",
      why: "Sample explanation. Like a muscle, it grows with use." },
    { n: 2, type: "mc", stem: "Sample question. Which of these is a kind of support?", answer: "D",
      choices: [["A", "A friend who listens"], ["B", "A group you belong to"], ["C", "Someone who helps with a task"], ["D", "All of these"]],
      why: "Sample explanation. Support comes in many forms." },
    { n: 3, type: "tf", stem: "Sample question. Asking for help is a sign of weakness.", choices: TF, answer: "B",
      why: "Sample explanation. Asking for help is a skill." },
    { n: 4, type: "mc", stem: "Sample question. What helps most when a week is hard?", answer: "B",
      choices: [["A", "Keeping it all to yourself"], ["B", "Reaching out to someone you trust"], ["C", "Skipping sleep to get more done"]],
      why: "Sample explanation. A trusted person can lighten the load." },
  ],
  [
    { n: 1, type: "tf", stem: "Sample question. Noticing small good things can lift your mood over time.", choices: TF, answer: "A",
      why: "Sample explanation. Small moments add up." },
    { n: 2, type: "mc", stem: "Sample question. A strength is best described as:", answer: "C",
      choices: [["A", "Something only other people have"], ["B", "A fixed score"], ["C", "Something you do well and can use on purpose"]],
      why: "Sample explanation. Strengths are tools you can choose to use." },
    { n: 3, type: "tf", stem: "Sample question. Gratitude means ignoring what is hard.", choices: TF, answer: "B",
      why: "Sample explanation. You can notice what is good and what is hard." },
  ],
  [
    { n: 1, type: "mc", stem: "Sample question. A goal tied to your values is one that:", answer: "A",
      choices: [["A", "Matters to you"], ["B", "Someone else picked"], ["C", "Has no first step"]],
      why: "Sample explanation. Values make a goal worth the effort." },
    { n: 2, type: "tf", stem: "Sample question. Breaking a goal into small steps makes it easier to start.", choices: TF, answer: "A",
      why: "Sample explanation. A small first step is easier to take." },
    { n: 3, type: "tf", stem: "Sample question. A missed step means the goal has failed.", choices: TF, answer: "B",
      why: "Sample explanation. Setbacks are part of the path." },
  ],
  [
    { n: 1, type: "tf", stem: "Sample question. The way we think about an event can change how we feel about it.", choices: TF, answer: "A",
      why: "Sample explanation. Thoughts, feelings and actions affect each other." },
    { n: 2, type: "mc", stem: "Sample question. Which is a more balanced thought?", answer: "B",
      choices: [["A", "I always get it wrong"], ["B", "That went badly, and I can try another way"], ["C", "Nothing ever works"]],
      why: "Sample explanation. Balanced thoughts leave room to act." },
    { n: 3, type: "tf", stem: "Sample question. Every thought we have is a fact.", choices: TF, answer: "B",
      why: "Sample explanation. Thoughts can be checked." },
  ],
  [
    { n: 1, type: "mc", stem: "Sample question. Mindfulness means:", answer: "C",
      choices: [["A", "Emptying your mind"], ["B", "Thinking about the future"], ["C", "Paying attention to the present, without judging it"]],
      why: "Sample explanation. It is about noticing, not clearing." },
    { n: 2, type: "tf", stem: "Sample question. A few slow breaths can help the body calm down.", choices: TF, answer: "A",
      why: "Sample explanation. Slow breathing can settle the body." },
    { n: 3, type: "tf", stem: "Sample question. You need an hour a day for mindfulness to help.", choices: TF, answer: "B",
      why: "Sample explanation. Short practice counts." },
  ],
  [
    { n: 1, type: "mc", stem: "Sample question. Which of these supports physical resilience?", answer: "D",
      choices: [["A", "Regular sleep"], ["B", "Moving your body"], ["C", "Eating regular meals"], ["D", "All of these"]],
      why: "Sample explanation. Body and mind work together." },
    { n: 2, type: "tf", stem: "Sample question. Sleep has little to do with mood.", choices: TF, answer: "B",
      why: "Sample explanation. Poor sleep can make hard days harder." },
    { n: 3, type: "tf", stem: "Sample question. A short walk counts as movement.", choices: TF, answer: "A",
      why: "Sample explanation. Every bit of movement counts." },
  ],
  [
    { n: 1, type: "mc", stem: "Sample question. What is a good way to keep a new habit going after the course?", answer: "B",
      choices: [["A", "Wait until you feel like it"], ["B", "Pick a set time and a reminder"], ["C", "Do everything at once"]],
      why: "Sample explanation. A set time and a cue make habits stick." },
    { n: 2, type: "tf", stem: "Sample question. Looking back on what you learned can help you keep it.", choices: TF, answer: "A",
      why: "Sample explanation. Reflection helps learning last." },
    { n: 3, type: "tf", stem: "Sample question. Once the course ends, support ends too.", choices: TF, answer: "B",
      why: "Sample explanation. Your team and WCF are still here." },
  ],
];

const DAY = 86_400_000;
/** Sample Ids ending in 2 are in no class (mock.ts). */
const noClass = (cid: string): boolean => cid.endsWith("2");
const people = new Map<string, Map<number, Try[]>>();

export const sampleWeeks: SampleWeek[] = START.map((qs, w) => ({
  shown: true, approved: null,
  questions: qs.map((q) => ({ ...q, id: `a0QSAMPLE00${w + 1}0${String(q.n).padStart(2, "0")}`, on: true, changedAt: null, changedBy: "Sample Staff" })),
}));
/** The questions a week has in use, by number. */
export const live = (week: number): SampleQuestion[] => (sampleWeeks[week - 1]?.questions ?? []).filter((q) => q.on).sort((a, b) => a.n - b.n);
const offered = (week: number): boolean => sampleWeeks[week - 1]?.shown === true && live(week).length > 0;

/** Stands in for Salesforce's fingerprint of a set of questions: 16 hex digits that change with any word. */
export function sampleVersion(qs: SampleQuestion[]): string {
  const text = JSON.stringify(qs.map((q) => [q.id, q.n, q.type, q.stem, q.choices, q.answer, q.why]));
  return [0x811c9dc5, 0x01000193].map((seed) => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, "0");
  }).join("");
}

export function sampleTry(week: number, at: number, answers: CheckAnswers): Try {
  const asked = live(week).map((q) => ({ ...q }));
  return { at, answers, asked, right: asked.filter((q) => answers[String(q.n)] === q.answer).length };
}

function tries(cid: string): Map<number, Try[]> {
  let p = people.get(cid);
  if (!p) {
    // The sample member did week 1 last week and got 3 of 4 right.
    p = new Map([[1, [sampleTry(1, Date.now() - 6 * DAY, { 1: "A", 2: "D", 3: "B", 4: "A" })]]]);
    people.set(cid, p);
  }
  return p;
}

/** The sample class (worker/mock.ts) met 14 days ago for week 1, so weeks 1 to 3 are open today. */
export function opensOn(week: number): string {
  const d = new Date(`${todayEt()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 14 + 7 * (week - 1));
  return d.toISOString().slice(0, 10);
}
export const title = (week: number) => (mockMemberCourse().weeks as { week: number; title: string }[]).find((w) => w.week === week)?.title ?? `Week ${week}`;
export const choices = (q: Pick<Q, "choices">) => q.choices.map(([key, text]) => ({ key, text }));
export const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, ".000Z");
export const count = (t: Try) => ({ at: iso(t.at), right: t.right, total: t.asked.length });

function card(cid: string, week: number) {
  const last = tries(cid).get(week)?.[0];
  return {
    week, title: title(week), opensOn: opensOn(week), open: opensOn(week) <= todayEt(), done: !!last, questions: live(week).length,
    last: last ? count(last) : null,
  };
}

export function tryView(t: Try) {
  return {
    ...count(t),
    review: t.asked.map((q) => ({ n: q.n, type: q.type, stem: q.stem, choices: choices(q), yours: t.answers[String(q.n)] ?? null, right: q.answer, correct: t.answers[String(q.n)] === q.answer, why: q.why })),
  };
}

const cards = (cid: string) => sampleWeeks.map((_, i) => i + 1).filter(offered).map((w) => card(cid, w));

export function mockChecks(cid: string): Record<string, unknown> {
  if (noClass(cid)) return { contactId: cid, inClass: false, finished: false, required: false, done: 0, total: 0, weeks: [] };
  const weeks = cards(cid);
  return { contactId: cid, inClass: true, finished: false, required: true, done: weeks.filter((w) => w.done).length, total: weeks.length, weeks };
}

export function mockCheck(cid: string, week: number): Record<string, unknown> | null {
  if (noClass(cid) || !offered(week)) return null;
  const c = card(cid, week);
  const last = tries(cid).get(week)?.[0];
  return {
    ...c, contactId: cid, required: true, version: c.open ? sampleVersion(live(week)) : null,
    quiz: c.open ? live(week).map((q) => ({ n: q.n, type: q.type, stem: q.stem, choices: choices(q) })) : [],
    last: last ? tryView(last) : null,
  };
}

export function mockSendCheck(cid: string, week: number, version: string, answers: CheckAnswers): Record<string, unknown> | "not_found" | "not_open" | "changed" | "incomplete" | "bad_answer" {
  if (noClass(cid) || !offered(week)) return "not_found";
  if (opensOn(week) > todayEt()) return "not_open";
  const qs = live(week);
  if (version !== sampleVersion(qs) || Object.keys(answers).some((k) => !qs.some((q) => String(q.n) === k))) return "changed";
  for (const q of qs) {
    const a = answers[String(q.n)];
    if (!a) return "incomplete";
    if (!q.choices.some(([k]) => k === a)) return "bad_answer";
  }
  const t = sampleTry(week, Date.now(), answers);
  const mine = tries(cid);
  mine.set(week, [t, ...(mine.get(week) ?? [])]);
  const now = cards(cid);
  return { contactId: cid, week, try: tryView(t), done: now.filter((w) => w.done).length, total: now.length, required: true };
}

/** One sample member's tries at each week, newest first, for the staff side. */
export const sampleTriesOf = (cid: string): ReadonlyMap<number, Try[]> => tries(cid);
