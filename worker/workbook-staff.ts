// The staff page "Workbook questions": /api/workbook/* (Seth and A.J., Dec 24 2026).
//
//   GET  /tabs                      which parts of the page this person gets: the sides they answer for, whose notes, and whether they keep the prompts
//   GET  /questions                 what members asked in the lessons, unanswered first, and the common questions
//   GET  /said                      their thoughts, and answers to the prompts WCF asked to hear about
//   GET  /notes                     their notes, and answers to every other prompt. Each look is logged
//   GET  /said/:side/:n, /notes/:side/:n   the same for one week or module only
//   GET  /prompts                   every prompt, drafts included, and the lessons of each class week that one can stand under
//   GET  /cues                      the class's service branch cues, drafts included
//   GET  /reading                   what the class workbook has to read, drafts included, and the Check-in page's short lessons that stand in it too
//   POST /questions/:id/answer      {answer, change}      answer null = answered in person; change = it was answered before
//   POST /questions/:id/faq         {faq}                 put it with a common question, or null to take it off
//   POST /faq                       {id, side, question, answer, link}     link = the member question it was made from
//   POST /faq/:id/remove            {}
//   POST /prompts                   {id, version, ...}    any admin. lesson: one of that week's lessons as /prompts named it, or null; Salesforce refuses any other
//   POST /prompts/:id/show | hide | remove   {version}    any admin
//   POST /cues                      {id, version, ...}    any admin
//   POST /cues/show | hide          {branch}              any admin: a whole branch at a time
//   POST /cues/:id/remove           {version}             any admin
//   POST /reading                   {id, version, ...}    any admin
//   POST /reading/show | hide       {parts: [{id, version}]}     any admin: one, or a whole week at a time
//   POST /reading/:id/remove        {version}             any admin: a hidden one
//
// The Apex class WCF_AppWorkbook decides who gets an answer, as the signed-in person: the Class planning role for the class,
// the Handler training role for the dogs' side, and noteSides there says who reads notes (Seth, Dec 24 2026: super admins, Resiliency
// managers and facilitators, moderators, and service dog staff for the dog lessons). It never sends one that was written while notes were still private.
// The common questions are for staff: no member route gives them (A.J. and Seth). The activity log gets the record and the step only:
// never the words. No AI agent tool reads or writes any of this, no export, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { day, line, list, obj, text, unreadable } from "./donor-data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { cueIn, lessonIn, slideIn } from "./workbook-data";
import { SampleStop, sampleStaffWorkbook } from "./workbook-sample";
import { LESSON_KEY } from "../src/lib/checkin";
import { oneLine, prose } from "../src/lib/donor-pages";
import { readParts } from "../src/lib/plain-text";
import {
  SIDES, THOUGHT_TOPICS, WORKBOOK_MAX, byAsked, cueProblems, isBranch, isLesson, isSide, isWorkbookRefusal, partProblems, promptProblems,
  type CueWords, type Faq, type LessonChoice, type Missing, type PartWords, type PromptWords, type Side, type StaffCue, type StaffCues, type StaffEntry, type StaffLesson, type StaffNotes, type StaffPart, type StaffPrompt, type StaffPrompts, type StaffQuestion, type StaffQuestions, type StaffReading, type StaffSaid, type StaffTabs, type StaffThought, type WorkbookRefusal,
} from "../src/lib/workbook";

export const workbookStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
workbookStaff.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

const BASE = "/services/apexrest/wcfworkbook/v1";
const isId = (x: unknown): x is string => typeof x === "string" && isSfId(x);
const isVersion = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9]{8,64}$/.test(x);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : 0);
const sidesIn = (x: unknown): Side[] => (Array.isArray(x) ? SIDES.filter((s) => x.includes(s)) : []);
const missingIn = (x: unknown): Missing => ({ class: count(obj(x).class), dogs: count(obj(x).dogs) });
const sideOr = (x: unknown): Side | null => (isSide(x) ? x : null);

function row(o: Record<string, unknown>): StaffEntry | null {
  const at = lessonIn(o), words = text(o.text, WORKBOOK_MAX.text), on = day(o.on);
  if (!isId(o.id) || !at || !words || !on) return null;
  const personId = typeof o.personId === "string" && (isSfId(o.personId) || isSampleId(o.personId)) ? o.personId : null;
  return { id: o.id, ...at, title: line(o.title, 160), slide: slideIn(o.slide), personId, person: personId ? line(o.person, 121) : null, text: words, on };
}
export function shapeQuestion(raw: unknown): StaffQuestion | null {
  const o = obj(raw), r = row(o);
  return r && { ...r, answered: o.answered === true, answer: text(o.answer, WORKBOOK_MAX.answer), answeredBy: line(o.answeredBy, 121), answeredOn: day(o.answeredOn), faq: isId(o.faq) ? o.faq : null };
}
export function shapeSaid(raw: unknown, from: "said" | "notes"): StaffThought | null {
  const o = obj(raw), r = row(o), mine = from === "notes" ? "Note" as const : "Thought" as const, kind = o.kind === "Answer" ? "Answer" as const : o.kind === mine ? mine : null;
  return r && kind && { ...r, kind, topic: THOUGHT_TOPICS.find((t) => t === o.topic) ?? null, asked: line(o.asked, WORKBOOK_MAX.prompt), place: count(o.place) || null };
}
export const shapeFaqs = (raw: unknown): Faq[] => list(raw, 300).flatMap((o): Faq[] => {
  const question = line(o.question, WORKBOOK_MAX.question);
  return isId(o.id) && question ? [{ id: o.id, side: sideOr(o.side), question, answer: text(o.answer, WORKBOOK_MAX.answer), asked: count(o.asked), lastOn: day(o.lastOn) }] : [];
}).sort(byAsked);
export function shapePrompt(raw: unknown): StaffPrompt {
  const o = obj(raw), words = line(o.text, WORKBOOK_MAX.prompt), side = sideOr(o.side);
  if (!isId(o.id) || !isVersion(o.version) || !words) throw unreadable("a prompt");
  return {
    id: o.id, version: o.version, side, n: side && isLesson(side, o.n) ? o.n : null, section: line(o.section, WORKBOOK_MAX.section), text: words, help: text(o.help, WORKBOOK_MAX.help),
    shared: o.shared === true, again: o.again === true, carry: o.carry === true,
    // Only a question for one class week stands under a lesson.
    lesson: side === "class" && isLesson(side, o.n) ? line(o.lesson, WORKBOOK_MAX.title) : null,
    order: count(o.order) || 999, shown: o.shown === true, answers: count(o.answers), used: o.used === true,
  };
}
/** The lessons of each class week that a question can stand under, as Salesforce names them. */
export const shapeLessons = (raw: unknown): LessonChoice[] => list(raw, 300).flatMap((o): LessonChoice[] => {
  const value = line(o.value, WORKBOOK_MAX.title), title = line(o.title, WORKBOOK_MAX.title);
  return isLesson("class", o.week) && value && title ? [{ week: o.week, value, title, shown: o.shown === true }] : [];
});

// ── Salesforce, or the sample ────────────────────────────────────────────────

class Refused extends Error {
  constructor(readonly code: WorkbookRefusal) {
    super(code);
  }
}
async function ask(c: C, path: string, data?: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    if (useMock(c.env, c.req.url)) return sampleStaffWorkbook(path, data ?? null, c.get("session").displayName);
    return obj(await apex(c.env, c.get("session"), data ? "POST" : "GET", path, undefined, data, BASE));
  } catch (e) {
    if (e instanceof SampleStop) throw isWorkbookRefusal(e.code) ? new Refused(e.code) : new SalesforceError(e.status === 400 ? "bad_request" : "not_found", e.code);
    if (e instanceof SalesforceError && isWorkbookRefusal(e.apexCode)) throw new Refused(e.apexCode);
    throw e;
  }
}
const trouble = (c: C, e: unknown) => (e instanceof Refused ? c.json({ error: e.code }, 409) : handleSfError(c, e));
const log = (c: C, action: string, recordId: string | null, detail: string, e?: unknown) => {
  const s = c.get("session");
  const denied = e instanceof Refused || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found"));
  const why = e === undefined ? "" : ` (${e instanceof Refused || e instanceof SalesforceError ? e.code : "error"})`;
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail: detail + why });
};
/** One change: asked, logged (the record and the step, never the words), and answered with how things stand now. */
async function change<T>(c: C, action: string, id: string | null, what: string, path: string, data: Record<string, unknown>, shape: (r: Record<string, unknown>) => T) {
  try {
    const r = await ask(c, path, data);
    await log(c, action, id ?? (isId(r.id) ? r.id : null), what);
    return c.json(shape(r) as object);
  } catch (e) {
    await log(c, action, id, what, e);
    return trouble(c, e);
  }
}
const keysAre = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));
/** Undefined = not text, or too long. */
const typed = (x: unknown, max: number, tidy: (s: string) => string): string | null | undefined => {
  if (x === null) return null;
  const s = typeof x === "string" ? tidy(x) : undefined;
  return s === undefined || s.length > max ? undefined : s || null;
};

// ── what members ask and say ─────────────────────────────────────────────────

workbookStaff.get("/tabs", async (c) => {
  try {
    const r = await ask(c, "/tabs");
    return c.json({ sides: sidesIn(r.sides), notes: sidesIn(r.notes), admin: r.admin === true } satisfies StaffTabs);
  } catch (e) {
    return trouble(c, e);
  }
});
workbookStaff.get("/questions", async (c) => {
  try {
    const r = await ask(c, "/questions");
    return c.json({ sides: sidesIn(r.sides), questions: list(r.questions, 700).flatMap((q) => shapeQuestion(q) ?? []), faqs: shapeFaqs(r.faqs), missing: { open: missingIn(obj(r.missing).open), done: missingIn(obj(r.missing).done) } } satisfies StaffQuestions);
  } catch (e) {
    return trouble(c, e);
  }
});
/** "/said" or "/notes", for every lesson or for the one the address names. Null = no such lesson. */
const listOf = (c: C, name: string): string | null => {
  const side = c.req.param("side"), n = c.req.param("n");
  if (side === undefined || n === undefined) return name;
  return isSide(side) && /^\d{1,2}$/.test(n) && isLesson(side, Number(n)) ? `${name}/${side}/${Number(n)}` : null;
};
workbookStaff.on("GET", ["/said", "/said/:side/:n"], async (c) => {
  const path = listOf(c, "/said");
  if (!path) return c.json({ error: "not_found" }, 404);
  try {
    const r = await ask(c, path);
    return c.json({ sides: sidesIn(r.sides), said: list(r.said, 600).flatMap((q) => shapeSaid(q, "said") ?? []), missing: missingIn(r.missing) } satisfies StaffSaid);
  } catch (e) {
    return trouble(c, e);
  }
});
workbookStaff.on("GET", ["/notes", "/notes/:side/:n"], async (c) => {
  const path = listOf(c, "/notes");
  if (!path) return c.json({ error: "not_found" }, 404);
  try {
    const r = await ask(c, path);
    await log(c, "workbook.notes", null, "opened");
    return c.json({ sides: sidesIn(r.sides), notes: list(r.notes, 600).flatMap((q) => shapeSaid(q, "notes") ?? []), missing: missingIn(r.missing) } satisfies StaffNotes);
  } catch (e) {
    await log(c, "workbook.notes", null, "opened", e);
    return trouble(c, e);
  }
});

const one = (r: Record<string, unknown>) => {
  const question = shapeQuestion(r.question);
  if (!question) throw unreadable("the question");
  return { question, faqs: shapeFaqs(r.faqs) };
};
workbookStaff.post("/questions/:id/answer", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!isId(id) || !keysAre(b, ["answer", "change"]) || typeof b.change !== "boolean") return c.json({ error: "bad_request" }, 400);
  const answer = typed(b.answer, WORKBOOK_MAX.answer, prose);
  // An empty box isn't "answered in person": that is its own button.
  if (answer === undefined || (b.answer !== null && !answer)) return c.json({ error: "rejected" }, 400);
  return change(c, "workbook.question", id, b.change ? "answer changed" : answer ? "answered" : "answered in person", "/answer", { id, answer, change: b.change }, one);
});
workbookStaff.post("/questions/:id/faq", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!isId(id) || !keysAre(b, ["faq"]) || !(b.faq === null || isId(b.faq))) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.question", id, b.faq ? "put with a common question" : "taken off a common question", "/faq/link", { id, faq: b.faq }, one);
});

const faqsNow = (r: Record<string, unknown>) => ({ faqs: shapeFaqs(r.faqs) });
workbookStaff.post("/faq", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!keysAre(b, ["id", "side", "question", "answer", "link"]) || !(b.id === null || isId(b.id)) || !(b.link === null || isId(b.link)) || !(b.side === null || isSide(b.side))) return c.json({ error: "bad_request" }, 400);
  const question = typed(b.question, WORKBOOK_MAX.question, oneLine), answer = typed(b.answer, WORKBOOK_MAX.answer, prose);
  if (!question || answer === undefined) return c.json({ error: "rejected" }, 400);
  return change(c, "workbook.common", b.id as string | null, b.id ? "edit" : "add", "/faq/save", { id: b.id, side: b.side, question, answer, link: b.link }, faqsNow);
});
workbookStaff.post("/faq/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!isId(id) || !keysAre(b, [])) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.common", id, "remove", "/faq/remove", { id }, faqsNow);
});

// ── prompts ──────────────────────────────────────────────────────────────────

workbookStaff.get("/prompts", async (c) => {
  try {
    const r = await ask(c, "/prompts");
    return c.json({ sides: sidesIn(r.sides), admin: r.admin === true, prompts: list(r.prompts, 1000).map(shapePrompt), lessons: shapeLessons(r.lessons) } satisfies StaffPrompts);
  } catch (e) {
    return trouble(c, e);
  }
});

const PROMPT_KEYS = ["side", "n", "section", "text", "help", "shared", "again", "carry", "lesson", "order"];
/** What was typed, tidied and checked. Null when it can't be saved. */
export function cleanPrompt(b: Record<string, unknown>): PromptWords | null {
  const section = typed(b.section, WORKBOOK_MAX.section, oneLine), words = typed(b.text, WORKBOOK_MAX.prompt, oneLine), help = typed(b.help, WORKBOOK_MAX.help, prose);
  // The lesson it stands under comes from the page's list, so it is taken only as it stands: nothing tidied into another name.
  const lesson = b.lesson === null ? null : typeof b.lesson === "string" && b.lesson !== "" && oneLine(b.lesson) === b.lesson ? b.lesson : undefined;
  if (!(b.side === null || isSide(b.side)) || !(b.n === null || typeof b.n === "number") || section === undefined || !words || help === undefined || lesson === undefined ||
    typeof b.shared !== "boolean" || typeof b.again !== "boolean" || typeof b.carry !== "boolean" || typeof b.order !== "number") return null;
  const p: PromptWords = { side: b.side, n: b.n, section, text: words, help, shared: b.shared, again: b.again, carry: b.carry, lesson, order: b.order };
  return promptProblems(p).length ? null : p;
}
workbookStaff.post("/prompts", requireAppWrite, async (c) => {
  const b = await jsonObject(c), fresh = b?.id === null && b.version === null;
  if (!keysAre(b, ["id", "version", ...PROMPT_KEYS]) || !(fresh || (isId(b.id) && isVersion(b.version)))) return c.json({ error: "bad_request" }, 400);
  const p = cleanPrompt(b);
  if (!p) return c.json({ error: "rejected" }, 400);
  return change(c, "workbook.prompt", fresh ? null : (b.id as string), fresh ? "add" : "edit", "/prompts/save", { id: b.id, version: b.version, ...p }, shapePrompt);
});
workbookStaff.post("/prompts/:id/:act{show|hide|remove}", requireAppWrite, async (c) => {
  const id = c.req.param("id"), act = c.req.param("act"), b = await jsonObject(c);
  if (!isId(id) || !keysAre(b, ["version"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.prompt", id, act, `/prompts/${act}`, { id, version: b.version }, (r): object => (act === "remove" ? { ok: true } : shapePrompt(r)));
});

// ── service branch cues ──────────────────────────────────────────────────────

export function shapeCues(raw: Record<string, unknown>): StaffCues {
  return {
    admin: raw.admin === true,
    cues: list(raw.cues, 400).map((o): StaffCue => {
      const cue = cueIn(o);
      if (!cue || !isId(o.id) || !isVersion(o.version)) throw unreadable("a cue");
      return { ...cue, id: o.id, version: o.version, order: count(o.order) || 999, shown: o.shown === true };
    }),
  };
}
workbookStaff.get("/cues", async (c) => {
  try {
    return c.json(shapeCues(await ask(c, "/cues")));
  } catch (e) {
    return trouble(c, e);
  }
});
/** What was typed, tidied and checked. Null when it can't be saved. */
export function cleanCue(b: Record<string, unknown>): CueWords | null {
  const cue = typed(b.cue, WORKBOOK_MAX.cue, oneLine), meaning = typed(b.meaning, WORKBOOK_MAX.meaning, oneLine), use = typed(b.use, WORKBOOK_MAX.use, oneLine), goesWith = typed(b.goesWith, WORKBOOK_MAX.goesWith, oneLine);
  if (!isBranch(b.branch) || !(b.week === null || typeof b.week === "number") || !cue || !meaning || use === undefined || goesWith === undefined || typeof b.order !== "number") return null;
  const w: CueWords = { branch: b.branch, week: b.week, cue, meaning, use, goesWith, order: b.order };
  return cueProblems(w).length ? null : w;
}
workbookStaff.post("/cues", requireAppWrite, async (c) => {
  const b = await jsonObject(c), fresh = b?.id === null && b.version === null;
  if (!keysAre(b, ["id", "version", "branch", "week", "cue", "meaning", "use", "goesWith", "order"]) || !(fresh || (isId(b.id) && isVersion(b.version)))) return c.json({ error: "bad_request" }, 400);
  const w = cleanCue(b);
  if (!w) return c.json({ error: "rejected" }, 400);
  return change(c, "workbook.cue", fresh ? null : (b.id as string), fresh ? "add" : "edit", "/cues/save", { id: b.id, version: b.version, ...w }, shapeCues);
});
workbookStaff.post("/cues/:act{show|hide}", requireAppWrite, async (c) => {
  const act = c.req.param("act"), b = await jsonObject(c);
  if (!keysAre(b, ["branch"]) || !isBranch(b.branch)) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.cue", null, `${act} a branch`, `/cues/${act}`, { branch: b.branch }, shapeCues);
});
workbookStaff.post("/cues/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!isId(id) || !keysAre(b, ["version"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.cue", id, "remove", "/cues/remove", { id, version: b.version }, shapeCues);
});

// ── what there is to read ────────────────────────────────────────────────────

const PARTS_AT_ONCE = 60;
/** A part's title, when to use it, text and place. Its text keeps its line breaks: they are its paragraphs, lists and tables. */
const partIn = (o: Record<string, unknown>) => {
  const title = line(o.title, WORKBOOK_MAX.title), body = text(o.body, WORKBOOK_MAX.body);
  return title && body ? { title, when: line(o.when, WORKBOOK_MAX.when), body, order: count(o.order) || 999 } : null;
};
export function shapeReading(raw: Record<string, unknown>): StaffReading {
  return {
    admin: raw.admin === true,
    parts: list(raw.parts, 300).map((o): StaffPart => {
      const p = partIn(o);
      if (!p || !isId(o.id) || !isVersion(o.version)) throw unreadable("the reading");
      return { id: o.id, version: o.version, week: isLesson("class", o.week) ? o.week : null, ...p, shown: o.shown === true };
    }),
    lessons: list(raw.lessons, 60).flatMap((o): StaffLesson[] => {
      const p = partIn(o);
      return p && typeof o.lesson === "string" && LESSON_KEY.test(o.lesson) && isLesson("class", o.week) ? [{ key: o.lesson, week: o.week, ...p }] : [];
    }),
  };
}
workbookStaff.get("/reading", async (c) => {
  try {
    return c.json(shapeReading(await ask(c, "/reading")));
  } catch (e) {
    return trouble(c, e);
  }
});
/** What was typed, tidied and checked. Null when it can't be saved. */
export function cleanPart(b: Record<string, unknown>): PartWords | null {
  const title = typed(b.title, WORKBOOK_MAX.title, oneLine), when = typed(b.when, WORKBOOK_MAX.when, oneLine), body = typed(b.body, WORKBOOK_MAX.body, prose);
  if (!(b.week === null || typeof b.week === "number") || !title || when === undefined || !body || typeof b.order !== "number") return null;
  const p: PartWords = { week: b.week, title, when, body, order: b.order };
  return partProblems(p, readParts(body)).length ? null : p;
}
workbookStaff.post("/reading", requireAppWrite, async (c) => {
  const b = await jsonObject(c), fresh = b?.id === null && b.version === null;
  if (!keysAre(b, ["id", "version", "week", "title", "when", "body", "order"]) || !(fresh || (isId(b.id) && isVersion(b.version)))) return c.json({ error: "bad_request" }, 400);
  const p = cleanPart(b);
  if (!p) return c.json({ error: "rejected" }, 400);
  return change(c, "workbook.reading", fresh ? null : (b.id as string), fresh ? "add" : "edit", "/reading/save", { id: b.id, version: b.version, ...p }, shapeReading);
});
workbookStaff.post("/reading/:act{show|hide}", requireAppWrite, async (c) => {
  const act = c.req.param("act"), b = await jsonObject(c), parts = keysAre(b, ["parts"]) && Array.isArray(b.parts) ? b.parts.map(obj) : [];
  if (!parts.length || parts.length > PARTS_AT_ONCE || !parts.every((p) => keysAre(p, ["id", "version"]) && isId(p.id) && isVersion(p.version))) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.reading", parts.length === 1 ? (parts[0]!.id as string) : null, parts.length === 1 ? act : `${act} ${parts.length} parts`, `/reading/${act}`, { parts }, shapeReading);
});
workbookStaff.post("/reading/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!isId(id) || !keysAre(b, ["version"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  return change(c, "workbook.reading", id, "remove", "/reading/remove", { id, version: b.version }, shapeReading);
});
