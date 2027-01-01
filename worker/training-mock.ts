// Made-up handler training for local development with DEV_MOCK=1 (localhost only).
// Nothing here comes from WCF's curriculum or quiz bank: the modules and questions are invented samples, so
// the pages can be looked at and checked for accessibility. The answers behave like Salesforce's.

import { SAMPLE_APPROVED } from "./mock";
import type { QuizAnswers } from "./training-types";

interface Q { n: number; type: "mc" | "tf" | "written"; section: string; stem: string; choices?: [string, string][]; answer?: string; points: number; why?: string }
interface M { n: number; title: string; summary: string; passMark: number; after: number | null; minutes: number; ack?: { text: string; version: string }; qs: Q[] }
interface Try { at: number; answers: QuizAnswers; auto: number; written: { n: number; text: string; max: number; got: number | null }[]; status: "Passed" | "Not passed" | "To mark" }
interface Person { tries: Map<number, Try[]>; ack: Map<number, string>; opened: Set<number> }

const TF: [string, string][] = [["A", "True"], ["B", "False"]];
const SAMPLE_QS = (topic: string): Q[] => [
  { n: 1, type: "mc", section: `${topic}: rewards`, stem: "Sample question. When is the best moment to reward your dog?", points: 1, answer: "B",
    choices: [["A", "A few minutes later"], ["B", "Right as the dog does the behavior"], ["C", "Only at the end of the day"], ["D", "Never during practice"]],
    why: "Sample explanation. A reward right away links it to what the dog just did." },
  { n: 2, type: "tf", section: `${topic}: practice`, stem: "Sample question. Short, frequent practice sessions usually work better than one long one.", points: 1, answer: "A", choices: TF,
    why: "Sample explanation. Short sessions keep the dog keen." },
  { n: 3, type: "mc", section: `${topic}: reading your dog`, stem: "Sample question. Which of these can mean a dog needs a break?", points: 1, answer: "C",
    choices: [["A", "Wagging and focused"], ["B", "Eating treats eagerly"], ["C", "Yawning and looking away often"], ["D", "Sitting when asked"]],
    why: "Sample explanation. Yawning and looking away can be signs of stress." },
];
const WRITTEN = (topic: string): Q => ({ n: 4, type: "written", section: `${topic}: in your words`, points: 2,
  stem: "Sample question. In a sentence or two, what will you do first when your dog seems unwell?" });

const SAMPLE_MODULES: M[] = [
  { n: 0, title: "Safety first (sample)", summary: "Sample module. Staying safe with your dog at home and out and about.", passMark: 100, after: null, minutes: 30,
    ack: { version: "sample-1", text: "Sample acknowledgment.\n\nI have read the safety module. I will follow its steps, keep emergency numbers where I can see them, and ask my trainer when I am unsure." },
    qs: [...SAMPLE_QS("Safety"), WRITTEN("Safety")] },
  { n: 1, title: "Handler basics (sample)", summary: "Sample module. How you and your dog learn together.", passMark: 80, after: 0, minutes: 25, qs: [...SAMPLE_QS("Basics"), WRITTEN("Basics")] },
  { n: 2, title: "Leash skills (sample)", summary: "Sample module. Walking calmly side by side.", passMark: 80, after: 1, minutes: 15, qs: SAMPLE_QS("Leash") },
  { n: 3, title: "Calm in public (sample)", summary: "Sample module. Busy places, step by step.", passMark: 80, after: 2, minutes: 25, qs: SAMPLE_QS("Public") },
  { n: 4, title: "Settle and wait (sample)", summary: "Sample module. Settling on a mat and waiting.", passMark: 80, after: 3, minutes: 25, qs: SAMPLE_QS("Settle") },
  { n: 5, title: "Task practice (sample)", summary: "Sample module. Practicing your dog's tasks.", passMark: 80, after: 4, minutes: 20, qs: SAMPLE_QS("Tasks") },
  { n: 6, title: "Health and grooming (sample)", summary: "Sample module. Everyday care.", passMark: 80, after: 4, minutes: 25, qs: SAMPLE_QS("Care") },
];

/** An invented lesson in the shape Salesforce keeps (Lesson__c), with one of every kind of block. */
const sampleLesson = (m: M) => JSON.stringify({ v: 1, steps: [
  { slide: 1, kicker: `Module ${m.n}`, title: m.title, lines: [{ t: "Sample slide. What this module is about" }], notes: [{ k: "p", t: m.summary }] },
  { slide: 2, kicker: "Sample part one", title: "Short practice, often", lines: [
    { t: "A few minutes at a time.", b: true }, { t: "Reward right as it happens." }, { t: "With a treat or a kind word", in: true },
    { t: "Practice in new places.", note: "Sample caution. Start somewhere quiet." }, { t: "Sample line kept back", held: true, use: "Ask your trainer." }],
    notes: [
      { k: "h", l: 2, t: "Keeping it short" }, { k: "p", t: "Sample text. **Two or three minutes** is plenty to start with." },
      { k: "h", l: 4, t: "Do" }, { k: "ol", items: ["Pick a quiet spot.", "Ask once, then wait.", "Reward right away."] },
      { k: "h", l: 4, t: "Do not" }, { k: "ul", items: ["Do not repeat the cue over and over.", "Do not practice when you are both tired."] },
      { k: "care", t: "Sample caution. This part is still being corrected." },
      { k: "held", title: "Sample passage", t: "This part of the sample is waiting for a correction.", use: "Ask your trainer to show you." },
      { k: "call", t: "**Remember.** End on something your dog can do." }] },
  { slide: null, title: "What to bring", lines: [], notes: [
    { k: "table", head: ["Item", "Why"], rows: [["Treats", "Small and soft"], ["Water", "For both of you"], ["Leash", "The one you use every day"]] },
    { k: "link", t: "Sample bowl", d: "Folds flat.", u: "https://example.com/bowl" }] },
  { slide: 3, kicker: "Sample ending", title: "Where this goes", lines: [{ t: "Next: the quiz." }], notes: [] },
] });

const DAY = 86_400_000;
const people = new Map<string, Person>();

const SAMPLE_TWO = "003SAMPLE0000002";

function person(cid: string): Person {
  let p = people.get(cid);
  if (!p) {
    const now = Date.now();
    p = { tries: new Map(), ack: new Map(), opened: new Set() };
    if (cid === SAMPLE_TWO) {
      // Took the safety quiz this morning; the written answer waits for a trainer.
      const text = "Check them over, keep them still and phone the vet straight away.";
      p.tries.set(0, [{ at: now - DAY / 4, answers: { 1: "B", 2: "A", 3: "C", 4: text }, auto: 3, status: "To mark", written: [{ n: 4, text, max: 2, got: null }] }]);
    } else {
      // The sample member finished the safety module and has one try at Module 1 behind them.
      p.ack.set(0, "sample-1");
      p.tries.set(0, [{ at: now - 9 * DAY, answers: { 1: "B", 2: "A", 3: "C", 4: "Call the vet and tell my trainer." }, auto: 3, status: "Passed",
        written: [{ n: 4, text: "Call the vet and tell my trainer.", max: 2, got: 2 }] }]);
      p.tries.set(1, [{ at: now - 2 * DAY, answers: { 1: "A", 2: "A", 3: "B", 4: "Keep them calm and call the vet." }, auto: 1, status: "Not passed",
        written: [{ n: 4, text: "Keep them calm and call the vet.", max: 2, got: 2 }] }]);
    }
    people.set(cid, p);
  }
  return p;
}

const mod = (n: number) => SAMPLE_MODULES.find((m) => m.n === n) ?? null;
const possible = (m: M) => m.qs.reduce((s, q) => s + q.points, 0);
const needed = (m: M) => Math.ceil((possible(m) * m.passMark) / 100);
const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
const triesOf = (p: Person, n: number) => p.tries.get(n) ?? [];
const passed = (p: Person, m: M) => triesOf(p, m.n).some((t) => t.status === "Passed");
const waiting = (p: Person, m: M) => triesOf(p, m.n).some((t) => t.status === "To mark");
const ackSigned = (p: Person, m: M) => !!m.ack && p.ack.get(m.n) === m.ack.version;
const done = (p: Person, m: M) => passed(p, m) && (!m.ack || ackSigned(p, m));
const doneNumber = (p: Person, n: number | null) => n === null || !mod(n) || done(p, mod(n)!);
function lockedBy(p: Person, m: M): number | null {
  if (m.n !== 0 && !doneNumber(p, 0)) return 0;
  if (m.after === null || doneNumber(p, m.after) || p.opened.has(m.n)) return null;
  return m.after;
}
const state = (p: Person, m: M) => (done(p, m) ? "done" : lockedBy(p, m) !== null ? "locked" : waiting(p, m) ? "waiting" : "open");
function retakeAt(p: Person, m: M): number | null {
  const t = triesOf(p, m.n)[0];
  if (!t || passed(p, m) || waiting(p, m)) return null;
  return t.at + DAY > Date.now() ? t.at + DAY : null;
}
const canTry = (p: Person, m: M) => lockedBy(p, m) === null && !passed(p, m) && !waiting(p, m) && retakeAt(p, m) === null;

function toReview(m: M, t: Try): string[] {
  return [...new Set(m.qs.filter((q) => q.type !== "written" && t.answers[q.n] !== q.answer).map((q) => q.section))];
}
function tryView(m: M, t: Try, withReview: boolean) {
  const got = t.auto + t.written.reduce((s, w) => s + (w.got ?? 0), 0);
  return {
    at: iso(t.at), status: t.status === "Passed" ? "passed" : t.status === "To mark" ? "to-mark" : "not-passed",
    written: t.written.length, writtenMarked: t.written.length > 0 && t.written.every((w) => w.got !== null),
    points: got, possible: possible(m), needed: needed(m), ...(withReview && t.status !== "Passed" ? { toReview: toReview(m, t) } : {}),
  };
}
function card(p: Person, m: M) {
  const last = triesOf(p, m.n)[0];
  const r = retakeAt(p, m);
  return {
    number: m.n, title: m.title, summary: m.summary, state: state(p, m), lockedBy: lockedBy(p, m), passed: passed(p, m),
    ackNeeded: !!m.ack, ackSigned: ackSigned(p, m), passMark: m.passMark, minutes: m.minutes, questions: m.qs.length, points: possible(m),
    lastTry: last ? tryView(m, last, false) : null, retakeAt: r ? iso(r) : null,
  };
}
const choices = (q: Q) => (q.choices ?? []).map(([key, text]) => ({ key, text }));

export function mockTraining(cid: string): Record<string, unknown> {
  const p = person(cid);
  return { contactId: cid, handler: true, packet: { f: 1, name: "Full training packet (sample)", bytes: 715_000 }, modules: SAMPLE_MODULES.map((m) => card(p, m)) };
}

export function mockModule(cid: string, n: number): Record<string, unknown> | null {
  const m = mod(n);
  if (!m) return null;
  const p = person(cid), open = lockedBy(p, m) === null || done(p, m);
  const won = triesOf(p, n).find((t) => t.status === "Passed");
  return {
    contactId: cid, module: card(p, m), tries: triesOf(p, n).slice(0, 5).map((t) => tryView(m, t, true)),
    lesson: open ? sampleLesson(m) : null,
    files: open ? [{ name: `${m.title} handbook chapter`, kind: "PDF", bytes: 412_000 }, { name: `${m.title} picture guide`, kind: "PNG", bytes: 68 }] : [],
    ackText: open && m.ack ? m.ack.text : null, ackVersion: open && m.ack ? m.ack.version : null,
    ackSignedOn: ackSigned(p, m) ? iso(Date.now() - 9 * DAY).slice(0, 10) : null,
    canTry: canTry(p, m),
    quiz: canTry(p, m) ? { questions: m.qs.map((q) => ({ n: q.n, type: q.type, section: q.section, stem: q.stem, points: q.points, ...(q.type === "written" ? {} : { choices: choices(q) }) })) } : null,
    review: won ? m.qs.map((q) => q.type === "written"
      ? { n: q.n, type: q.type, stem: q.stem, points: q.points, yours: won.answers[q.n] ?? null, got: won.written.find((w) => w.n === q.n)?.got ?? null }
      : { n: q.n, type: q.type, stem: q.stem, points: q.points, choices: choices(q), yours: won.answers[q.n] ?? null, right: q.answer, correct: won.answers[q.n] === q.answer, explanation: q.why })
      : null,
  };
}

// A 1x1 picture and a one-page PDF, enough for a browser to open.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

export function mockTrainingFile(cid: string, n: number, f: number): Response | null {
  const m = mod(n);
  if (!m || f > 1) return null;
  const p = person(cid);
  if (lockedBy(p, m) !== null && !done(p, m)) return null;
  return new Response(f === 0 ? PDF : PNG, { headers: { "Content-Type": f === 0 ? "application/pdf" : "image/png", "X-WCF-Contact": cid } });
}

export function mockSubmit(cid: string, n: number, answers: QuizAnswers): Record<string, unknown> | "not_found" | "not_open" | "incomplete" | "bad_answer" {
  const m = mod(n);
  if (!m) return "not_found";
  const p = person(cid);
  if (!canTry(p, m)) return "not_open";
  if (m.qs.some((q) => !answers[q.n]) || Object.keys(answers).length !== m.qs.length) return "incomplete";
  if (m.qs.some((q) => q.type !== "written" && !(q.choices ?? []).some(([k]) => k === answers[q.n]))) return "bad_answer";
  const auto = m.qs.filter((q) => q.type !== "written" && answers[q.n] === q.answer).reduce((s, q) => s + q.points, 0);
  const written = m.qs.filter((q) => q.type === "written").map((q) => ({ n: q.n, text: answers[q.n], max: q.points, got: null }));
  const most = auto + written.reduce((s, w) => s + w.max, 0);
  const status = auto >= needed(m) ? "Passed" : most < needed(m) ? "Not passed" : written.length ? "To mark" : "Not passed";
  const t: Try = { at: Date.now(), answers, auto, written, status };
  p.tries.set(n, [t, ...triesOf(p, n)]);
  return tryView(m, t, true);
}

export function mockSign(cid: string, n: number, version: string): "ok" | "not_found" | "not_open" | "changed" {
  const m = mod(n);
  if (!m) return "not_found";
  const p = person(cid);
  if (!m.ack || (lockedBy(p, m) !== null && !done(p, m))) return "not_open";
  if (version !== m.ack.version) return "changed";
  p.ack.set(n, version);
  return "ok";
}

// ── staff ──
// Two made-up handlers: the sample member, and one whose written answer waits to be marked.

const STAFF_PEOPLE = [
  { id: "003SAMPLE0000001", name: "Sample Handler One", dog: "Sample Dog Biscuit", placement: "Active" },
  { id: SAMPLE_TWO, name: "Sample Handler Two", dog: "Sample Dog Maple", placement: "Pending" },
  { id: SAMPLE_APPROVED, name: "Sample Applicant Three", dog: null, placement: "Approved" },
];
/** A made-up try id in the sample id shape: person, module and try number. */
const tryId = (cid: string, n: number, i: number) => `a0XSAMPLE${cid === SAMPLE_APPROVED ? 3 : cid.slice(-1)}${String(n).padStart(2, "0")}${String(i).padStart(2, "0")}00`;

function findTry(id: string): { who: (typeof STAFF_PEOPLE)[number]; m: M; t: Try; i: number } | null {
  for (const who of STAFF_PEOPLE) for (const m of SAMPLE_MODULES) {
    const ts = triesOf(person(who.id), m.n);
    for (let i = 0; i < ts.length; i++) if (tryId(who.id, m.n, ts.length - 1 - i) === id) return { who, m, t: ts[i], i };
  }
  return null;
}
function row(who: (typeof STAFF_PEOPLE)[number], m: M, t: Try, i: number, count: number) {
  return { id: tryId(who.id, m.n, count - 1 - i), ref: `QT-${String(m.n * 10 + count - i).padStart(5, "0")}`, personId: who.id, personName: who.name,
    module: m.n, moduleTitle: m.title, submittedAt: iso(t.at), status: t.status, written: t.written.length };
}

export function mockOverview(): Record<string, unknown> {
  const toMark: unknown[] = [];
  for (const who of STAFF_PEOPLE) for (const m of SAMPLE_MODULES) {
    const ts = triesOf(person(who.id), m.n);
    ts.forEach((t, i) => { if (t.status === "To mark") toMark.push(row(who, m, t, i, ts.length)); });
  }
  return {
    asOf: iso(Date.now()), toMark,
    modules: SAMPLE_MODULES.map((m) => ({ number: m.n, title: m.title })),
    handlers: STAFF_PEOPLE.map((who) => {
      const p = person(who.id);
      return { personId: who.id, personName: who.name, dogName: who.dog, placement: who.placement, done: SAMPLE_MODULES.filter((m) => done(p, m)).length,
        modules: SAMPLE_MODULES.map((m) => ({ number: m.n, state: state(p, m), tries: triesOf(p, m.n).length, openedEarly: p.opened.has(m.n),
          lockedBy: lockedBy(p, m), ackNeeded: !!m.ack, ackSigned: ackSigned(p, m) })) };
    }),
  };
}

export function mockTryDetail(id: string): Record<string, unknown> | null {
  const f = findTry(id);
  if (!f) return null;
  const { who, m, t, i } = f;
  const count = triesOf(person(who.id), m.n).length;
  return {
    ...row(who, m, t, i, count),
    points: t.auto + t.written.reduce((s, w) => s + (w.got ?? 0), 0), possible: possible(m), needed: needed(m), autoPoints: t.auto,
    writtenAnswers: t.written.map((w, slot) => {
      const q = m.qs.find((x) => x.n === w.n)!;
      return { slot: slot + 1, n: w.n, section: q.section, stem: q.stem, guide: "Sample marking guide. Full marks: calls the vet and tells the trainer.", answer: w.text, points: w.got, max: w.max };
    }),
    canMark: true,
  };
}

export function mockMark(id: string, points: number[]): Record<string, unknown> | "not_found" | "bad_points" {
  const f = findTry(id);
  if (!f) return "not_found";
  if (points.length !== f.t.written.length || points.some((x, k) => x > f.t.written[k].max)) return "bad_points";
  f.t.written.forEach((w, k) => { w.got = points[k]; });
  const total = f.t.auto + points.reduce((s, x) => s + x, 0);
  f.t.status = total >= needed(f.m) ? "Passed" : "Not passed";
  return mockTryDetail(id)!;
}

export function mockOpen(cid: string, n: number): "ok" | "not_found" {
  const who = STAFF_PEOPLE.find((x) => x.id === cid);
  if (!who || !mod(n) || n === 0) return "not_found";
  person(cid).opened.add(n);
  return "ok";
}
