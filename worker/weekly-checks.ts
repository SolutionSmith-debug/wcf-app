// The Resiliency weekly checks for staff: /api/weekly-checks/*. The page is "Weekly checks" (Seth, Dec 23 2026: see the
// questions, edit them, add or remove some, and see participants' scores).
//
//   GET  /questions                  every week's questions, with the right answers and why
//   GET  /scores[/:cohort]           the classes, and one class's scores
//   GET  /tries/:enrollment/:week    one person's tries at one week, with what they answered
//   POST /question                   {week, type, stem, choices, right, why}      add one
//   POST /question/:id               {version, type, stem, choices, right, why}   change one
//   POST /question/:id/remove | /restore   {version}
//   POST /week/:week/approve         {version}   approved as read, and shown to members
//   POST /week/:week/hide            {}
//
// The Apex class WCF_AppWeeklyChecks decides everything, as the signed-in person: holders of the Weekly checks role
// (permission set WCF_Weekly_Checks_Staff), and never about their own record as a participant. Any admin may also read the
// questions and approve or hide a week (Seth, Dec 23 2026), but gets no scores and changes no question. These are course quizzes; assessment scores are the score viewer's alone (/api/scores) and never pass through here.
//
// The activity log gets which class, person or question was opened or changed and which week: never a question's words,
// an answer or a score. No AI agent tool reads or writes any of this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { isVersion, shapeTry, weekNumber } from "./knowledge";
import { OWN_RECORD, SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { SampleStop, sampleChange, sampleQuestions, sampleScores, sampleTries } from "./weekly-checks-sample";
import {
  LETTERS, WEEKS, isRefusal, problemsIn, tidy,
  type ClassRow, type ClassScores, type Mark, type PersonTries, type QuestionDraft, type Refusal, type ScorePerson, type StaffQuestion, type StaffQuestions,
  type StaffScores, type StaffWeek,
} from "../src/lib/weekly-checks";
import type { CheckChoiceKey, CheckCount } from "./knowledge-types";

export const weeklyChecks = new Hono<{ Bindings: Env; Variables: Vars }>();
weeklyChecks.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

const BASE = "/services/apexrest/wcfweeklychecks/v1";
const BODY_LIMIT = 20_000;

// ── shaping Salesforce's answers, field by field ─────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).map(obj) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const int = (x: unknown, min: number, max: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(x) ? x : null);
const ymd = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
const isId = (x: unknown): x is string => typeof x === "string" && (isSfId(x) || isSampleId(x));
const letter = (x: unknown): CheckChoiceKey | null => LETTERS.find((l) => l === x) ?? null;

function shapeQuestion(o: Record<string, unknown>): StaffQuestion | null {
  const n = int(o.n, 1, 999), stem = str(o.stem, 1000), type = o.type === "mc" || o.type === "tf" ? o.type : null;
  if (!isId(o.id) || n === null || !stem || !type || !isVersion(o.version)) return null;
  const choices = list(o.choices, 4).flatMap((x) => {
    const key = letter(x.key), text = str(x.text, 255);
    return key && text ? [{ key, text }] : [];
  });
  return { id: o.id, n, type, stem, choices, right: letter(o.right), why: str(o.why, 2000), version: o.version, changedAt: iso(o.changedAt), changedBy: str(o.changedBy, 121) };
}

export function shapeWeek(x: unknown): StaffWeek {
  const o = obj(x);
  const week = int(o.week, 1, WEEKS), title = str(o.title, 100);
  // A question that can't be shown is said out loud: staff approve what they read here, so nothing may quietly drop out.
  const read = (v: unknown) => list(v, 1000).map((q) => {
    const s = shapeQuestion(q);
    if (!s) throw new SalesforceError("upstream", "a question could not be shown");
    return s;
  });
  if (week === null || !title || !isVersion(o.version)) throw new SalesforceError("upstream", "week answer without a week");
  const approvedAt = iso(o.approvedAt);
  return {
    week, title, shown: o.shown === true, version: o.version, approvedAt, approvedBy: approvedAt ? str(o.approvedBy, 121) : null,
    changed: approvedAt !== null && o.changed === true, questions: read(o.questions), removed: read(o.removed),
  };
}

export function shapeQuestions(x: unknown): StaffQuestions {
  const o = obj(x);
  return { asOf: iso(o.asOf), editor: o.editor === true, weeks: list(o.weeks, WEEKS).map(shapeWeek).sort((a, b) => a.week - b.week) };
}

function shapeCount(x: unknown): CheckCount | null {
  const o = obj(x), right = int(o.right, 0, 99), total = int(o.total, 1, 99);
  return right === null || total === null || right > total ? null : { at: iso(o.at), right, total };
}

function shapeClass(o: Record<string, unknown>): ClassRow | null {
  const name = str(o.name, 120);
  return isId(o.id) && name ? { id: o.id, name, status: str(o.status, 40), start: ymd(o.start) } : null;
}

function shapePerson(o: Record<string, unknown>): ScorePerson | null {
  if (!isId(o.enrollment) || !isId(o.personId)) return null;
  const own = o.own === true;
  const marks = own ? [] : list(o.marks, WEEKS).flatMap((m): Mark[] => {
    const week = int(m.week, 1, WEEKS), tries = int(m.tries, 1, 9999), last = shapeCount(m.last), first = shapeCount(m.first);
    return week === null || tries === null || !last || !first ? [] : [{ week, tries, last, first }];
  });
  return { enrollmentId: o.enrollment, personId: o.personId, name: str(o.name, 121) ?? "Unnamed member", status: str(o.status, 40), own, marks };
}

export function shapeScores(x: unknown, asked: string | null): StaffScores {
  const o = obj(x);
  const p = o.picked === null || o.picked === undefined ? null : obj(o.picked);
  const row = p && shapeClass(p);
  // Only the class that was asked for.
  if (asked && row?.id !== asked) throw new SalesforceError("upstream", "scores were for a different class");
  const picked: ClassScores | null = p && row ? {
    ...row, required: p.required === true,
    weeks: list(p.weeks, WEEKS).flatMap((w) => {
      const week = int(w.week, 1, WEEKS), title = str(w.title, 100);
      return week === null || !title ? [] : [{ week, title, shown: w.shown === true, opensOn: ymd(w.opensOn) }];
    }),
    people: list(p.people, 200).flatMap((r) => shapePerson(r) ?? []),
  } : null;
  return { asOf: iso(o.asOf), classes: list(o.classes, 60).flatMap((r) => shapeClass(r) ?? []), picked };
}

export function shapeTries(x: unknown, asked: { enrollmentId: string; week: number }): PersonTries {
  const o = obj(x);
  if (o.enrollment !== asked.enrollmentId || o.week !== asked.week) throw new SalesforceError("upstream", "tries were for a different person or week");
  const tries = list(o.tries, 20).map((t) => {
    const s = shapeTry(t);
    if (!s) throw new SalesforceError("upstream", "a try could not be shown");
    return s;
  });
  return { ...asked, name: str(o.name, 121) ?? "Unnamed member", tries };
}

// ── what the page may send ───────────────────────────────────────────────────

const keysIn = (b: Record<string, unknown>, allowed: string[]): boolean => Object.keys(b).every((k) => allowed.includes(k));

/** A question as typed, tidied and checked. Null when it can't be saved. */
export function cleanDraft(b: Record<string, unknown>): QuestionDraft | null {
  const right = letter(b.right);
  if ((b.type !== "mc" && b.type !== "tf") || typeof b.stem !== "string" || typeof b.why !== "string" || !right) return null;
  if (!Array.isArray(b.choices) || b.choices.length > 4 || !b.choices.every((x) => typeof x === "string")) return null;
  const d = tidy({ type: b.type, stem: b.stem, choices: b.choices as string[], right, why: b.why });
  return Object.keys(problemsIn(d)).length ? null : d;
}

async function readBody(c: C): Promise<Record<string, unknown> | null> {
  return Number(c.req.header("Content-Length") ?? 0) > BODY_LIMIT ? null : jsonObject(c);
}

// ── Salesforce, or the sample questions on localhost ─────────────────────────

class Refused extends Error {
  constructor(readonly code: Refusal | "bad_question") {
    super(code);
  }
}

async function ask(c: C, method: "GET" | "POST", path: string, sample: () => unknown, data?: Record<string, string> | Record<string, unknown>): Promise<unknown> {
  if (useMock(c.env, c.req.url)) {
    try {
      return sample();
    } catch (e) {
      if (!(e instanceof SampleStop)) throw e;
      if (isRefusal(e.code)) throw new Refused(e.code);
      throw new SalesforceError(e.code === "not_found" ? "not_found" : "forbidden", e.code);
    }
  }
  try {
    return method === "GET"
      ? await apex<unknown>(c.env, c.get("session"), "GET", path, data as Record<string, string> | undefined, undefined, BASE)
      : await apex<unknown>(c.env, c.get("session"), "POST", path, undefined, data, BASE);
  } catch (e) {
    if (e instanceof SalesforceError) {
      if (e.message.endsWith("409") && isRefusal(e.apexCode)) throw new Refused(e.apexCode);
      if (e.code === "bad_request" && e.apexCode === "bad_question") throw new Refused("bad_question");
    }
    throw e;
  }
}

function trouble(c: C, e: unknown) {
  if (e instanceof Refused) return c.json({ error: e.code }, e.code === "bad_question" ? 400 : 409);
  return handleSfError(c, e);
}

const log = (c: C, action: string, recordId: string | null, detail: string, e?: unknown) => {
  const s = c.get("session");
  const denied = e instanceof Refused || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found"));
  const why = e === undefined ? "" : ` (${e instanceof Refused ? e.code : e instanceof SalesforceError ? (e.message === OWN_RECORD ? OWN_RECORD : e.code) : "error"})`;
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail: detail + why });
};

// ── reading ──────────────────────────────────────────────────────────────────

weeklyChecks.get("/questions", async (c) => {
  try {
    return c.json(shapeQuestions(await ask(c, "GET", "/questions", sampleQuestions)));
  } catch (e) {
    return trouble(c, e);
  }
});

async function scores(c: C, cohort: string | null) {
  try {
    const d = shapeScores(await ask(c, "GET", "/scores", () => sampleScores(cohort), cohort ? { cohort } : undefined), cohort);
    if (d.picked) await log(c, "checks.scores", d.picked.id, "class");
    return c.json(d);
  } catch (e) {
    await log(c, "checks.scores", cohort, "class", e);
    return trouble(c, e);
  }
}
weeklyChecks.get("/scores", (c) => scores(c, null));
weeklyChecks.get("/scores/:cohort", (c) => {
  const id = c.req.param("cohort");
  return isId(id) ? scores(c, id) : c.json({ error: "bad_request" }, 400);
});

weeklyChecks.get("/tries/:enrollment/:week", async (c) => {
  const enrollmentId = c.req.param("enrollment"), week = weekNumber(c.req.param("week"));
  if (!isId(enrollmentId) || week === null) return c.json({ error: "bad_request" }, 400);
  try {
    const d = shapeTries(await ask(c, "GET", "/tries", () => sampleTries(enrollmentId, week), { enrollment: enrollmentId, week: String(week) }), { enrollmentId, week });
    await log(c, "checks.answers", enrollmentId, `week ${week}`);
    return c.json(d);
  } catch (e) {
    await log(c, "checks.answers", enrollmentId, `week ${week}`, e);
    return trouble(c, e);
  }
});

// ── changing ─────────────────────────────────────────────────────────────────

/** Makes one change and answers with its week as it now stands. */
async function change(c: C, action: string, recordId: string | null, what: string, path: string, data: Record<string, unknown>) {
  try {
    const week = shapeWeek(obj(await ask(c, "POST", path, () => sampleChange(path, data, c.get("session").displayName), data)).week);
    await log(c, action, recordId, recordId ? `${what} week ${week.week}` : what);
    return c.json({ week });
  } catch (e) {
    await log(c, action, recordId, what, e);
    return trouble(c, e);
  }
}

const DRAFT = ["type", "stem", "choices", "right", "why"];

weeklyChecks.post("/question", requireAppWrite, async (c) => {
  const b = await readBody(c);
  const week = b && keysIn(b, ["week", ...DRAFT]) ? int(b.week, 1, WEEKS) : null;
  if (!b || week === null) return c.json({ error: "bad_request" }, 400);
  const d = cleanDraft(b);
  return d ? change(c, "checks.question", null, `add week ${week}`, "/save", { week, ...d }) : c.json({ error: "bad_question" }, 400);
});

weeklyChecks.post("/question/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await readBody(c);
  if (!isId(id) || !b || !keysIn(b, ["version", ...DRAFT]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  const d = cleanDraft(b);
  return d ? change(c, "checks.question", id, "edit", "/save", { id, version: b.version, ...d }) : c.json({ error: "bad_question" }, 400);
});

for (const what of ["remove", "restore"] as const) {
  weeklyChecks.post(`/question/:id/${what}`, requireAppWrite, async (c) => {
    const id = c.req.param("id"), b = await readBody(c);
    if (!isId(id) || !b || !keysIn(b, ["version"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
    return change(c, "checks.question", id, what, `/${what}`, { id, version: b.version });
  });
}

weeklyChecks.post("/week/:week/approve", requireAppWrite, async (c) => {
  const week = weekNumber(c.req.param("week")), b = await readBody(c);
  if (week === null || !b || !keysIn(b, ["version"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  return change(c, "checks.week", null, `approve week ${week}`, "/approve", { week, version: b.version });
});

weeklyChecks.post("/week/:week/hide", requireAppWrite, async (c) => {
  const week = weekNumber(c.req.param("week")), b = await readBody(c);
  if (week === null || !b || !keysIn(b, [])) return c.json({ error: "bad_request" }, 400);
  return change(c, "checks.week", null, `hide week ${week}`, "/hide", { week });
});
