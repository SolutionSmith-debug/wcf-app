// The staff side of the made-up weekly checks, for local development with DEV_MOCK=1 (localhost only). It changes the
// same invented questions the sample member answers (worker/knowledge-mock.ts) and refuses what Salesforce refuses.

import {
  TF, choices, count, iso, live, opensOn, sampleTriesOf, sampleTry, sampleVersion, sampleWeeks, title, tryView, type SampleQuestion,
} from "./knowledge-mock";
import type { CheckAnswers } from "./knowledge-types";
import { LETTERS, MAX_QUESTIONS, type QuestionDraft, type Refusal } from "../src/lib/weekly-checks";

export class SampleStop extends Error {
  constructor(readonly code: Refusal | "not_found" | "own_record" | "forbidden") {
    super(code);
  }
}

const DAY = 86_400_000;
const JORDAN = "003SAMPLE0000001";

const view = (q: SampleQuestion) => ({
  id: q.id, n: q.n, type: q.type, stem: q.stem, choices: choices(q), right: q.answer, why: q.why, version: sampleVersion([q]), changedAt: iso(q.changedAt ?? Date.now() - 20 * DAY), changedBy: q.changedBy,
});
function weekView(week: number) {
  const w = sampleWeeks[week - 1], version = sampleVersion(live(week));
  return {
    week, title: title(week), shown: w.shown, version, approvedAt: w.approved ? iso(w.approved.at) : null, approvedBy: w.approved?.by ?? null,
    changed: w.approved !== null && w.approved.version !== version, questions: live(week).map(view),
    removed: w.questions.filter((q) => !q.on).sort((a, b) => a.n - b.n).map(view),
  };
}
export const sampleQuestions = () => ({ asOf: iso(Date.now()), editor: true, weeks: sampleWeeks.map((_, i) => weekView(i + 1)) });

// ── changing ─────────────────────────────────────────────────────────────────

function find(id: unknown, version: unknown, on: boolean): { week: number; q: SampleQuestion } {
  for (const [i, w] of sampleWeeks.entries()) {
    const q = w.questions.find((x) => x.id === id);
    if (!q) continue;
    if (q.on !== on || sampleVersion([q]) !== version) throw new SampleStop("changed");
    return { week: i + 1, q };
  }
  throw new SampleStop("not_found");
}

/** Makes one change the way Salesforce would, and answers with its week. */
export function sampleChange(path: string, data: Record<string, unknown>, by: string): { week: unknown } {
  const now = Date.now();
  if (path === "/save") {
    const d = data as unknown as QuestionDraft;
    const words = {
      type: d.type, stem: d.stem, why: d.why, answer: d.right,
      choices: d.type === "tf" ? TF : d.choices.map((text, i): [string, string] => [LETTERS[i], text]),
    };
    if (data.id) {
      const { week, q } = find(data.id, data.version, true);
      const before = sampleVersion([q]);
      Object.assign(q, words);
      if (sampleVersion([q]) !== before) Object.assign(q, { changedAt: now, changedBy: by });
      return { week: weekView(week) };
    }
    const week = data.week as number, w = sampleWeeks[week - 1];
    if (live(week).length >= MAX_QUESTIONS) throw new SampleStop("full");
    const n = Math.max(0, ...w.questions.map((q) => q.n)) + 1;
    w.questions.push({ ...words, n, id: `a0QSAMPLE00${week}0${String(n).padStart(2, "0")}`, on: true, changedAt: now, changedBy: by });
    return { week: weekView(week) };
  }
  if (path === "/remove" || path === "/restore") {
    const back = path === "/restore";
    const { week, q } = find(data.id, data.version, !back);
    if (back && live(week).length >= MAX_QUESTIONS) throw new SampleStop("full");
    if (!back && live(week).length <= 1 && sampleWeeks[week - 1].shown) throw new SampleStop("last_question");
    Object.assign(q, { on: back, changedAt: now, changedBy: by });
    return { week: weekView(week) };
  }
  const week = data.week as number, w = sampleWeeks[week - 1];
  if (path === "/hide") w.shown = false;
  else {
    if (!live(week).length) throw new SampleStop("no_questions");
    if (data.version !== sampleVersion(live(week))) throw new SampleStop("changed");
    Object.assign(w, { shown: true, approved: { at: now, by, version: data.version as string } });
  }
  return { week: weekView(week) };
}

// ── scores ───────────────────────────────────────────────────────────────────

const CLASSES = [
  { id: "a0YSAMPLE000004", name: "Cohort 4 (January)", status: "Planned", start: null },
  { id: "a0YSAMPLE000005", name: "Cohort 5 (sample, in progress)", status: "Active", start: null },
  { id: "a0YSAMPLE000003", name: "Cohort 3", status: "Completed", start: null },
];
type Tries = ReadonlyMap<number, ReturnType<typeof sampleTry>[]>;
const made = (rows: [week: number, daysAgo: number, letters: string][]): Tries => {
  const out = new Map<number, ReturnType<typeof sampleTry>[]>();
  for (const [week, ago, letters] of rows)
    out.set(week, [sampleTry(week, Date.now() - ago * DAY, Object.fromEntries([...letters].map((l, i) => [i + 1, l])) as CheckAnswers), ...(out.get(week) ?? [])]);
  return out;
};
/** Made up once, on first look, so a later change to a question doesn't move them. */
let alex: Tries | null = null;
const PEOPLE: { enrollment: string; personId: string; name: string; own: boolean; tries: () => Tries }[] = [
  { enrollment: "a1PSAMPLE000001", personId: JORDAN, name: "Jordan Reyes", own: false, tries: () => sampleTriesOf(JORDAN) },
  { enrollment: "a1PSAMPLE000002", personId: "003SAMPLE0000006", name: "Alex Sample", own: false, tries: () => (alex ??= made([[1, 12, "ABAB"], [1, 11, "ADBB"], [2, 5, "ACA"]])) },
  { enrollment: "a1PSAMPLE000003", personId: "003SAMPLE0000007", name: "Casey Sample", own: false, tries: () => new Map() },
  { enrollment: "a1PSAMPLE000004", personId: "003SAMPLE0000008", name: "Sam Sample (you)", own: true, tries: () => new Map() },
];

export function sampleScores(cohort: string | null) {
  const c = CLASSES.find((x) => x.id === (cohort ?? "a0YSAMPLE000005"));
  if (!c) throw new SampleStop("not_found");
  const people = c.status !== "Active" ? [] : PEOPLE.map((p) => ({
    enrollment: p.enrollment, personId: p.personId, name: p.name, status: "Active", own: p.own,
    marks: [...p.tries()].map(([week, ts]) => ({ week, tries: ts.length, last: count(ts[0]), first: count(ts[ts.length - 1]) })),
  }));
  return {
    asOf: iso(Date.now()), classes: CLASSES,
    picked: { ...c, required: c.status === "Active", people, weeks: sampleWeeks.map((w, i) => ({ week: i + 1, title: title(i + 1), shown: w.shown, opensOn: c.status === "Active" ? opensOn(i + 1) : null })) },
  };
}

export function sampleTries(enrollment: string, week: number) {
  const p = PEOPLE.find((x) => x.enrollment === enrollment);
  if (!p) throw new SampleStop("not_found");
  if (p.own) throw new SampleStop("own_record");
  return { enrollment, personId: p.personId, name: p.name, week, tries: (p.tries().get(week) ?? []).map(tryView) };
}
