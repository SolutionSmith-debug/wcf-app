// The workbook in the lessons, member side: /api/member/workbook/* (Seth and A.J., Dec 24 2026: notes, questions and
// thoughts while people learn). Data from the Apex class WCF_MemberWorkbook, run by the member service user:
//   GET  /            where they have written, and answers they haven't opened
//   GET  /:side/:n    one week ("class", 1 to 7) or module ("dogs", 0 to 19): WCF's prompts and what they wrote. A week also has its
//                     service branch cues, the branches on their own record and what the week teaches; Week 7 what they wrote earlier to carry forward.
//                     A week's reading is its lessons (Seth, Dec 30 2026): a prompt says which of them WCF placed it under, by that lesson's key on the page
//   GET  /class       the class workbook's front page: every week, everything to read by title, what they carried forward
//   GET  /class/all   all of it on one page: everything to read, and what they wrote in every week. For people in a class and people who
//                     finished (Seth, Dec 29 2026: "a reference guide for resiliency program completers")
//   POST /save        {side, n, kind, topic, prompt: ref, entry: ref, slide, text, shared}    entry = the one they are changing
//   POST /remove      {entry: ref}
//   POST /seen        {side, n}       the answers in this lesson are on their screen
//
// OFF unless MEMBER_WORKBOOK is "1", and for people in a program only. Salesforce decides whether the class or the module
// is open to them.
//
// WHO READS IT: WCF staff can read all of it, notes too (Seth, Dec 24 2026), and the top of the workbook says so. `shared` carries
// that their page said it: Salesforce refuses a save from an older page that promised private notes. The activity log gets the step only: never the words, the lesson's name or the topic. When a watch phrase is
// in it, the writer sees the crisis lines, and nobody is told. No AI agent tool reads or writes this, and none may be added.
//
// The member side's rules hold: the Contact comes only from the session, records are named by sealed refs made for this
// member alone, every answer must name the session's own Contact and is re-shaped field by field.

import { Hono } from "hono";
import { useMock } from "./data";
import { day, line, list, obj, text, unreadable } from "./donor-data";
import { idIn, isId, refTo } from "./forum-refs";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch } from "./member-data";
import { programOnly } from "./member-me";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";
import { cueIn, lessonIn, lessonKeys, readingIn, slideIn, workbookOpen } from "./workbook-data";
import { SampleStop, sampleMemberWorkbook } from "./workbook-sample";
import { prose } from "../src/lib/donor-pages";
import {
  ENTRY_KINDS, THOUGHT_TOPICS, WORKBOOK_MAX, isBranch, isLesson, isSide, lessonsOf, type BookEntry, type BookFront, type Carried, type EntryKind, type EntrySaved, type MemberBookFront, type MemberWorkbook, type WholeBook, type WorkbookEntry, type WorkbookPage,
  type WorkbookPlace, type WorkbookPrompt,
} from "../src/lib/workbook";

export const WORKBOOK_BASE = "/services/apexrest/wcfmemberworkbook/v1";

function words(raw: unknown): (Omit<WorkbookEntry, "ref"> & { id: string }) | null {
  const o = obj(raw), kind = ENTRY_KINDS.find((k) => k === o.kind), body = text(o.text, WORKBOOK_MAX.text), on = day(o.on);
  if (!isId(o.id) || !kind || !body || !on) return null;
  const answered = kind === "Question" && o.answered === true;
  return {
    id: o.id, kind, topic: THOUGHT_TOPICS.find((t) => t === o.topic) ?? null,
    prompt: isId(o.prompt) ? o.prompt : null, asked: line(o.asked, WORKBOOK_MAX.prompt), slide: slideIn(o.slide), text: body,
    // Unknown reads as shared, so nobody is told something is private when it might not be.
    shared: o.shared !== false, on, answered, answer: answered ? text(o.answer, WORKBOOK_MAX.answer) : null, fresh: answered && o.fresh === true,
  };
}
async function entry(env: Env, contactId: string, raw: unknown): Promise<WorkbookEntry | null> {
  const e = words(raw);
  if (!e) return null;
  const { id, ...rest } = e;
  return { ref: await refTo(env, contactId, "wbentry", id), ...rest };
}
/** under: the lesson on this page that the question's own names, as the page knows it. One for every week stands under none. */
async function prompt(env: Env, contactId: string, raw: unknown, under: (value: unknown) => string | null): Promise<(WorkbookPrompt & { id: string }) | null> {
  const o = obj(raw), asks = line(o.text, WORKBOOK_MAX.prompt), every = o.every === true;
  if (!isId(o.id) || !asks) return null;
  return {
    id: o.id, ref: await refTo(env, contactId, "wbprompt", o.id), section: line(o.section, WORKBOOK_MAX.section), text: asks, help: text(o.help, WORKBOOK_MAX.help), shared: o.shared !== false, again: o.again === true, every,
    lesson: every ? null : under(o.lesson),
  };
}
const some = async <T>(all: Promise<T | null>[]): Promise<T[]> => (await Promise.all(all)).filter((x): x is Awaited<T> & T => x !== null);

export async function shapePage(env: Env, contactId: string, raw: Record<string, unknown>): Promise<WorkbookPage> {
  const at = lessonIn(raw);
  if (!at) throw unreadable("the workbook");
  // A question stands under a lesson only where that lesson is on this page: a class week's own reading.
  const keys = at.side === "class" ? lessonKeys(raw.reading) : null;
  const prompts = await some(list(raw.prompts, 200).map((p) => prompt(env, contactId, p, (v) => keys?.named(at.n, v) ?? null)));
  const refs = new Map(prompts.map((p) => [p.id, p.ref]));
  const entries = await some(list(raw.entries, 500).map((e) => entry(env, contactId, e)));
  return {
    ...at, title: line(raw.title, 160), prompts: prompts.map(({ id: _id, ...p }) => p),
    // An answer whose prompt WCF took down still shows, by the words it was asked in.
    entries: entries.map((e) => ({ ...e, prompt: e.prompt ? refs.get(e.prompt) ?? null : null })),
    ...(at.side === "class" ? { reading: readingIn(raw.reading), cues: list(raw.cues, 400).flatMap((c) => cueIn(c) ?? []), branches: Array.isArray(raw.branches) ? raw.branches.filter(isBranch) : [], carried: at.n === 7 ? list(raw.carried, 60).flatMap(carried) : [] }
      : { reading: [], cues: [], branches: [], carried: [] }),
  };
}
/** Their own words from an earlier week. */
function carried(raw: unknown): Carried[] {
  const o = obj(raw), asked = line(o.asked, WORKBOOK_MAX.prompt);
  return isLesson("class", o.n) && o.n < 7 && asked ? [{ n: o.n, asked, text: text(o.text, WORKBOOK_MAX.text) }] : [];
}
/** Every week of the class by its title, whether or not Salesforce has one for it. */
function weeksIn(raw: Record<string, unknown>): { n: number; title: string | null }[] {
  const all = list(raw.weeks, 20);
  if (!all.length) throw unreadable("the workbook");
  return lessonsOf("class").map((n) => ({ n, title: line(all.find((w) => w.n === n)?.title, 160) }));
}
/** The front page needs how much there is, not the words: those are on each week's own page. */
export function shapeFront(raw: Record<string, unknown>): BookFront {
  const reading = readingIn(raw.reading), mine = list(raw.entries, 1000);
  return {
    weeks: weeksIn(raw).map((w) => { const here = mine.filter((e) => e.n === w.n); return { ...w, written: here.length, news: here.filter((e) => e.answered === true && e.fresh === true).length }; }),
    items: reading.filter((r) => r.week !== null).map(({ parts: _parts, ...r }) => r), whole: reading.filter((r) => r.week === null), carried: list(raw.carried, 60).flatMap(carried),
  };
}
/** Their own entries stand in the workbook's order: each answer where its question is, then everything else by day. Each says which lesson of its week it stands under, if any. */
export function shapeWhole(raw: Record<string, unknown>): WholeBook {
  const keys = lessonKeys(raw.reading);
  const rows = list(raw.entries, 1000).flatMap((o): (BookEntry & { place: number })[] => {
    const e = words(o);
    if (!e || !isLesson("class", o.n)) return [];
    const under = e.kind === "Answer" ? keys.named(o.n, o.lesson) : e.slide ? keys.titled(o.n, e.slide.title) : null;
    return [{ n: o.n, kind: e.kind, topic: e.topic, asked: e.asked, text: e.text, on: e.on, answered: e.answered, answer: e.answer, under, place: e.kind === "Answer" && typeof o.place === "number" ? o.place : 1000 }];
  });
  return {
    weeks: weeksIn(raw), reading: readingIn(raw.reading), missing: typeof raw.missing === "number" && Number.isInteger(raw.missing) && raw.missing > 0 ? raw.missing : 0,
    // Salesforce sends the newest first.
    entries: rows.reverse().sort((a, b) => a.n - b.n || a.place - b.place || a.on.localeCompare(b.on)).map(({ place: _place, ...e }) => e),
  };
}
export function shapePlaces(raw: Record<string, unknown>): MemberWorkbook {
  const whole = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : 0);
  return { places: list(raw.places, 40).flatMap((p): WorkbookPlace[] => { const at = lessonIn(p); return at ? [{ ...at, written: whole(p.written), news: whole(p.news) }] : []; }) };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

const REFUSALS = ["changed", "answered", "full", "bad_details"] as const;
class WorkbookRefused extends Error {
  constructor(readonly code: (typeof REFUSALS)[number]) {
    super(code);
  }
}
function refuse(status: number, code: unknown): never {
  const no = REFUSALS.find((r) => r === code);
  if (no && (status === 409 || status === 400)) throw new WorkbookRefused(no);
  throw new SalesforceError(status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 400 ? "bad_request" : "upstream", `member workbook ${status}`);
}
async function ask(c: MC, path: string, body?: Record<string, unknown>, query: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const id = c.get("member").contactId;
  if (useMock(c.env, c.req.url)) {
    try {
      return sampleMemberWorkbook(path, id, body ?? { ...query, n: Number(query.n) });
    } catch (e) {
      if (e instanceof SampleStop) refuse(e.status, e.code);
      throw e;
    }
  }
  const res = await serviceFetch(c.env, path, body ? { base: WORKBOOK_BASE, body: { contact: id, ...body } } : { base: WORKBOOK_BASE, query: { contact: id, ...query } });
  if (!res.ok) refuse(res.status, obj(await res.json().catch(() => null)).error);
  return mustBeFor(await res.json(), id);
}

// ── routes ───────────────────────────────────────────────────────────────────

export const workbook = new Hono<{ Bindings: Env; Variables: MemberVars }>();
workbook.use("*", requireMember, noInput, programOnly, async (c, next) => {
  if (!workbookOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

/** A long evening with a lesson is a lot of small notes. */
const LIMIT: Limit = { free: 150, capS: 3600, quietS: NIGHT_S };
const slow = (c: MC) => slowDown(c.env, "member-workbook", c.get("member").memberId, LIMIT);
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> =>
  b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof WorkbookRefused) return e.code === "bad_details" ? c.json({ error: e.code }, 400) : c.json({ error: `workbook_${e.code}` }, 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_workbook_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

workbook.get("/", async (c) => {
  try {
    return c.json(shapePlaces(await ask(c, "/all")));
  } catch (e) {
    return trouble(c, "list", e);
  }
});

workbook.get("/class", async (c) => {
  try {
    return c.json({ book: shapeFront(await ask(c, "/book")) } satisfies MemberBookFront);
  } catch (e) {
    // Not in a class yet: the page says when it opens.
    if (sfAnswer(e).status === 404) return c.json({ book: null } satisfies MemberBookFront);
    return trouble(c, "front", e);
  }
});
workbook.get("/class/all", async (c) => {
  try {
    return c.json(shapeWhole(await ask(c, "/book")));
  } catch (e) {
    return trouble(c, "whole", e);
  }
});
workbook.get("/:side/:n", async (c) => {
  const side = c.req.param("side"), raw = c.req.param("n"), n = /^\d{1,2}$/.test(raw) ? Number(raw) : -1;
  if (!isSide(side) || !isLesson(side, n)) return c.json({ error: "not_found" }, 404);
  try {
    const page = await shapePage(c.env, c.get("member").contactId, await ask(c, "/lesson", undefined, { side, n: String(n) }));
    if (page.side !== side || page.n !== n) throw unreadable("the workbook");
    return c.json(page);
  } catch (e) {
    return trouble(c, "read", e);
  }
});

const STEP: Record<EntryKind, string> = { Note: "note saved", Question: "question asked", Thought: "thought sent", Answer: "answer saved" };

workbook.post("/save", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["side", "n", "kind", "topic", "prompt", "entry", "slide", "text", "shared"])) return c.json({ error: "bad_request" }, 400);
  const at = lessonIn(b), kind = ENTRY_KINDS.find((k) => k === b.kind), topic = b.topic === null ? null : THOUGHT_TOPICS.find((t) => t === b.topic);
  const said = typeof b.text === "string" ? prose(b.text) : "", slide = b.slide === null ? null : slideIn(b.slide);
  // A new answer names the prompt it answers, and nothing else names one. A changed answer may come without: once WCF takes a
  // prompt down the page has none left to name, and the answer stays with the prompt it was written for either way.
  const promptFits = kind === "Answer" ? b.prompt !== null || b.entry !== null : b.prompt === null;
  if (!at || !kind || topic === undefined || (kind === "Thought") !== (topic !== null) || !promptFits || !said || said.length > WORKBOOK_MAX.text ||
    (b.slide !== null && !slide) || typeof b.shared !== "boolean") return c.json({ error: "bad_details" }, 400);
  const was = b.entry === null ? null : await idIn(c.env, m.contactId, "wbentry", b.entry);
  const asked = b.prompt === null ? null : await idIn(c.env, m.contactId, "wbprompt", b.prompt);
  if ((b.entry !== null && !was) || (b.prompt !== null && !asked)) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    const key = was ? null : saveKey(c), save = () => ask(c, "/save", { ...at, kind, topic, prompt: asked, entry: was, slide, text: said, shared: b.shared, saveKey: key });
    const r = await (useMock(c.env, c.req.url) ? sampleOnce(`workbook:${m.contactId}`, key, save) : save());
    const done = await entry(c.env, m.contactId, r.entry);
    if (!done) throw unreadable("the entry");
    await log(c, "member.workbook", m.contactId, "ok", was ? "entry changed" : STEP[kind]); // never the words or the lesson
    // A changed entry goes back under the ref the page has for it. Each ref made is a new one, and the page lists entries and puts
    // "Saved." beside them by that ref: with a new one the message had nowhere to show, and the keyboard lost its place.
    const ref = was && typeof b.entry === "string" ? b.entry : done.ref;
    return c.json({ entry: { ...done, ref, prompt: typeof b.prompt === "string" ? b.prompt : null }, support: r.support === true } satisfies EntrySaved);
  } catch (e) {
    return trouble(c, "save", e);
  }
});

workbook.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["entry"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "wbentry", b.entry);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    if ((await ask(c, "/remove", { entry: id })).removed !== true) throw unreadable("the answer");
    await log(c, "member.workbook", m.contactId, "ok", "entry removed");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

workbook.post("/seen", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const at = only(b, ["side", "n"]) ? lessonIn(b) : null;
  if (!at) return c.json({ error: "bad_request" }, 400);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    await ask(c, "/seen", { ...at });
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "seen", e);
  }
});
