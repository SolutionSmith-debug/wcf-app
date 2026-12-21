// Made-up weekly checks for local development with DEV_MOCK=1 (localhost only).
// Nothing here comes from WCF's course or workbook: the questions are invented samples, so the pages can be
// looked at and checked for accessibility. The answers behave like Salesforce's (WCF_MemberKnowledge).

import { mockMemberCourse } from "./mock";
import { todayEt } from "./member-data";
import type { CheckAnswers } from "./knowledge-types";

interface Q { n: number; type: "mc" | "tf"; stem: string; choices: [string, string][]; answer: string; why: string }
interface Try { at: number; answers: CheckAnswers; right: number }

const TF: [string, string][] = [["A", "True"], ["B", "False"]];
const SAMPLE: Q[][] = [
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
const SAMPLE_TWO = "003SAMPLE0000002";
const people = new Map<string, Map<number, Try[]>>();

function tries(cid: string): Map<number, Try[]> {
  let p = people.get(cid);
  if (!p) {
    // The sample member did week 1 last week and got 3 of 4 right.
    p = new Map([[1, [{ at: Date.now() - 6 * DAY, answers: { 1: "A", 2: "D", 3: "B", 4: "A" }, right: 3 }]]]);
    people.set(cid, p);
  }
  return p;
}

/** The sample class (worker/mock.ts) met 14 days ago for week 1, so weeks 1 to 3 are open today. */
function opensOn(week: number): string {
  const d = new Date(`${todayEt()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 14 + 7 * (week - 1));
  return d.toISOString().slice(0, 10);
}
const title = (week: number) => (mockMemberCourse().weeks as { week: number; title: string }[]).find((w) => w.week === week)?.title ?? `Week ${week}`;
const choices = (q: Q) => q.choices.map(([key, text]) => ({ key, text }));
const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, ".000Z");

function card(cid: string, week: number) {
  const last = tries(cid).get(week)?.[0];
  return {
    week, title: title(week), opensOn: opensOn(week), open: opensOn(week) <= todayEt(), done: !!last, questions: SAMPLE[week - 1].length,
    last: last ? { at: iso(last.at), right: last.right, total: SAMPLE[week - 1].length } : null,
  };
}

function tryView(week: number, t: Try) {
  const qs = SAMPLE[week - 1];
  return {
    at: iso(t.at), right: t.right, total: qs.length,
    review: qs.map((q) => ({ n: q.n, type: q.type, stem: q.stem, choices: choices(q), yours: t.answers[String(q.n)] ?? null, right: q.answer, correct: t.answers[String(q.n)] === q.answer, why: q.why })),
  };
}

export function mockChecks(cid: string): Record<string, unknown> {
  if (cid === SAMPLE_TWO) return { contactId: cid, inClass: false, finished: false, required: false, done: 0, total: 0, weeks: [] };
  const weeks = SAMPLE.map((_, i) => card(cid, i + 1));
  return { contactId: cid, inClass: true, finished: false, required: true, done: weeks.filter((w) => w.done).length, total: weeks.length, weeks };
}

export function mockCheck(cid: string, week: number): Record<string, unknown> | null {
  if (cid === SAMPLE_TWO || week < 1 || week > SAMPLE.length) return null;
  const c = card(cid, week);
  const last = tries(cid).get(week)?.[0];
  return {
    ...c, contactId: cid, required: true,
    quiz: c.open ? SAMPLE[week - 1].map((q) => ({ n: q.n, type: q.type, stem: q.stem, choices: choices(q) })) : [],
    last: last ? tryView(week, last) : null,
  };
}

export function mockSendCheck(cid: string, week: number, answers: CheckAnswers): Record<string, unknown> | "not_found" | "not_open" | "changed" | "incomplete" | "bad_answer" {
  if (cid === SAMPLE_TWO || week < 1 || week > SAMPLE.length) return "not_found";
  if (opensOn(week) > todayEt()) return "not_open";
  const qs = SAMPLE[week - 1];
  if (Object.keys(answers).some((k) => !qs.some((q) => String(q.n) === k))) return "changed";
  for (const q of qs) {
    const a = answers[String(q.n)];
    if (!a) return "incomplete";
    if (!q.choices.some(([k]) => k === a)) return "bad_answer";
  }
  const t: Try = { at: Date.now(), answers, right: qs.filter((q) => answers[String(q.n)] === q.answer).length };
  const mine = tries(cid);
  mine.set(week, [t, ...(mine.get(week) ?? [])]);
  const done = SAMPLE.filter((_, i) => mine.has(i + 1)).length;
  return { contactId: cid, week, try: tryView(week, t), done, total: SAMPLE.length, required: true };
}
