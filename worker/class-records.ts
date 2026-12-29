// Class records (/api/class-records; Seth and A.J., Dec 29 2026): what happened at each night of a Resiliency class, filed by whoever
// taught it and checked by two other people. Whoever may run a class reads, files and corrects. The Class planning role checks.
// Salesforce decides both (WCF_AppClassRecords).
//
//   GET  /[?cohort=<class>]                     one class, a line for each night. Without one: the class that met last
//   GET  /one?cohort=&week=1..7[&again=0..3]    one night: its record, its history, and what the app knows about it
//   GET  /summary?cohort=                       every night with its words, for the end of a class
//   POST /                                      {cohort, week, again, …the form}: file a record (X-WCF-Save: the key of this press)
//   POST /:id/change                            {seen, why, …the form}: correct one. Both checks come off
//   POST /:id/check                             {seen, step: count|review, name, note}
//   POST /:id/back                              {seen, name, fix}: send one back to whoever filed it
//
// A record is about the class: counts, never a name. It approves no invoice and pays nobody. The activity log gets the record and the
// step, never the words, the counts or the typed names. Never an agent tool, no export.

import { Hono } from "hono";
import {
  MOST_AGAIN, REC_MAX as MAX, isClock, isFeel, isHappened, isSessionId, isStage, isWay, missing,
  type AppSays, type Check, type ClassRecord, type Night, type RecordChange, type RecordDetail, type RecordInput, type RecordsBoard, type RecordsSummary, type SummaryNight,
} from "../src/lib/class-records";
import { sampleBoard, sampleCheck, sampleFile, sampleOne, sampleSendBack, sampleSummary, sampleChange } from "./class-records-sample";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, signerOf, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { todayEt } from "./mock";
import { mockMyTrack } from "./my-track";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const classRecords = new Hono<{ Bindings: Env; Variables: Vars }>();
classRecords.use("*", requireSession);

/** Salesforce's reasons, passed on so the page can say them. Anything else is "rejected", as on every page. */
const REASONS = ["exists", "not_yet", "not_needed", "no_slides", "changed", "no_change", "held_again", "not_now", "yours", "same_person", "note_needed", "bad_date", "bad_times", "bad_count", "say_why", "names_someone", "no_name"];

const mock = (c: C) => useMock(c.env, c.req.url);
/** Sample data: a facilitator files records, and nobody on that track checks them. */
const who = (c: C) => ({ name: c.get("session").displayName, checks: mockMyTrack(c.env).track !== "facilitator" });
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const SAMPLE = /^(a0Y|a0X)SAMPLE[0-9]{6,7}$/;
const idIn = (x: unknown, sample: boolean): x is string => typeof x === "string" && (isSfId(x) || (sample && SAMPLE.test(x)));
const rid = (x: unknown): string | null => (idIn(x, true) ? x : null);
const say = (x: unknown, max: number): string | null => line(x, max) || null;
const between = (x: unknown, least: number, most: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= least && x <= most ? x : null);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/;
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? new Date(x.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")).toISOString() : null);
const clock = (x: unknown): string | null => (isClock(x) ? x : null);
const same = (a: string, b: string) => a.slice(0, 15) === b.slice(0, 15);
const upstream = (why: string) => new SalesforceError("upstream", why);

// ── shaping what comes back ──────────────────────────────────────────────────

const cohortOf = (x: unknown) => { const o = obj(x), id = rid(o.id); return id ? { id, name: line(o.name, 80), status: line(o.status, 40) } : null; };

function nightOf(o: Record<string, unknown>): Night | null {
  const week = between(o.week, 1, 7), again = between(o.again, 0, MOST_AGAIN);
  if (week === null || again === null || !isSessionId(o.sessionId) || !isStage(o.stage)) return null;
  return {
    week, again, sessionId: o.sessionId, date: ymd(o.date), at: clock(o.at), due: ymd(o.due), stage: o.stage, id: rid(o.id),
    happened: isHappened(o.happened) ? o.happened : null, feel: isFeel(o.feel) ? o.feel : null, heldOn: ymd(o.heldOn), minutes: between(o.minutes, 1, MAX.minutes),
  };
}
export function shapeBoard(raw: unknown): RecordsBoard {
  const o = obj(raw);
  return { today: todayEt(), classes: list(o.classes).slice(0, 20).flatMap((k) => cohortOf(k) ?? []), cohort: cohortOf(o.cohort), nights: list(o.nights).slice(0, 28).flatMap((n) => nightOf(n) ?? []) };
}
export function shapeSummary(raw: unknown): RecordsSummary {
  const o = obj(raw), cohort = cohortOf(o.cohort);
  if (!cohort) throw upstream("no class in the answer");
  return {
    today: todayEt(), cohort,
    nights: list(o.nights).slice(0, 28).flatMap((n): SummaryNight[] => {
      const night = nightOf(n);
      return night ? [{
        ...night, way: isWay(n.way) ? n.way : null, expected: between(n.expected, 0, MAX.people), present: between(n.present, 0, MAX.people), covered: details(n.covered, MAX.covered), went: details(n.went, MAX.went),
        off: details(n.off, MAX.off), taught: say(n.taught, MAX.taught),
      }] : [];
    }),
  };
}
const deckOf = (x: unknown): RecordDetail["deck"] => { const o = obj(x), on = iso(o.on), number = line(o.number, 40); return on && number ? { number, title: say(o.title, 120), on } : null; };
const checkOf = (x: unknown): Check | null => { const o = obj(x), on = iso(o.on); return on ? { name: line(o.name, MAX.name), on, by: say(o.by, 121), note: details(o.note, MAX.note) } : null; };
function recordOf(x: unknown): ClassRecord | null {
  const o = obj(x), id = rid(o.id), filedOn = iso(o.filedOn);
  if (!id || !filedOn || !isHappened(o.happened) || typeof o.seen !== "string") return null;
  return {
    id, filedOn, filedBy: say(o.filedBy, 121), seen: line(o.seen, 30), deck: deckOf(o.deck), counted: checkOf(o.counted), reviewed: checkOf(o.reviewed), back: checkOf(o.back),
    happened: o.happened, heldOn: ymd(o.heldOn), start: clock(o.start), end: clock(o.end), minutes: between(o.minutes, 1, MAX.minutes), way: isWay(o.way) ? o.way : null,
    expected: between(o.expected, 0, MAX.people), present: between(o.present, 0, MAX.people), covered: details(o.covered, MAX.covered), slides: o.slides === true, materials: say(o.materials, MAX.materials),
    assignment: details(o.assignment, MAX.assignment), feel: isFeel(o.feel) ? o.feel : null, went: details(o.went, MAX.went), off: details(o.off, MAX.off), handoff: o.handoff === true, taught: line(o.taught, MAX.taught),
  };
}
function appOf(x: unknown): AppSays {
  const o = obj(x), p = o.people === null || o.people === undefined ? null : obj(o.people), n = (v: unknown) => between(v, 0, 2000) ?? 0;
  return { on: ymd(o.on), expected: n(o.expected), people: p && { present: n(p.present), part: n(p.part), absent: n(p.absent) }, start: clock(o.start), end: clock(o.end) };
}
export function shapeDetail(raw: unknown, signer: string | null = null): RecordDetail {
  const o = obj(raw), cohort = cohortOf(o.cohort), night = nightOf(obj(o.night)), record = o.record === null ? null : recordOf(o.record), p = obj(o.planned), can = obj(o.can);
  if (!cohort || !night || (o.record !== null && !record)) throw upstream("no class night in the answer");
  return {
    signer, today: todayEt(), cohort: { id: cohort.id, name: cohort.name }, night, planned: { date: ymd(p.date), at: clock(p.at), minutes: between(p.minutes, 1, 600) }, app: appOf(o.app), deck: deckOf(o.deck), record,
    changes: list(o.changes).slice(0, 200).flatMap((h): RecordChange[] => {
      const id = rid(h.id), on = iso(h.on), what = line(h.what, 20);
      return id && on && what ? [{ id, what, was: details(h.was, 2000), now: details(h.now, 2000), why: say(h.why, MAX.why), on, by: say(h.by, 121) }] : [];
    }),
    can: { file: can.file === true, change: can.change === true, count: can.count === true, review: can.review === true, back: can.back === true, why: can.why === "yours" || can.why === "counted" || can.why === "role" ? can.why : null },
  };
}

// ── checking what comes in ───────────────────────────────────────────────────

const FORM = ["happened", "heldOn", "start", "end", "minutes", "way", "expected", "present", "covered", "slides", "materials", "assignment", "feel", "went", "off", "handoff", "taught"];
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => !!b && Object.keys(b).sort().join() === [...keys].sort().join();
const BAD = Symbol("bad");
/** Words within their limit, null for none, BAD for anything else. */
const words = (x: unknown, max: number, long = false): string | null | typeof BAD => (x === null ? null : typeof x !== "string" || x.length > max ? BAD : (long ? details(x, max) : line(x, max)) || null);
const isDay = (x: unknown): x is string => !!ymd(x) && x === new Date(`${x as string}T00:00:00Z`).toJSON()?.slice(0, 10);

/** The form as the page sent it, or "bad_request". What is still missing is Salesforce's and the page's to say; here it is only refused. */
export function cleanForm(b: Record<string, unknown>, today: string): RecordInput | null {
  const covered = words(b.covered, MAX.covered, true), went = words(b.went, MAX.went, true), off = words(b.off, MAX.off, true), materials = words(b.materials, MAX.materials),
    assignment = words(b.assignment, MAX.assignment, true), taught = words(b.taught, MAX.taught);
  const count = (x: unknown, least: number, most: number) => x === null || between(x, least, most) !== null;
  if (covered === BAD || went === BAD || off === BAD || materials === BAD || assignment === BAD || taught === BAD || taught === null) return null;
  if (!isHappened(b.happened) || typeof b.slides !== "boolean" || typeof b.handoff !== "boolean" || (b.heldOn !== null && !isDay(b.heldOn)) || (b.start !== null && !isClock(b.start)) || (b.end !== null && !isClock(b.end))
    || (b.way !== null && !isWay(b.way)) || (b.feel !== null && !isFeel(b.feel)) || !count(b.minutes, 1, MAX.minutes) || !count(b.expected, 0, MAX.people) || !count(b.present, 0, MAX.people)) return null;
  const f = { happened: b.happened, heldOn: b.heldOn, start: b.start, end: b.end, minutes: b.minutes, way: b.way, expected: b.expected, present: b.present, covered, slides: b.slides, materials, assignment, feel: b.feel, went, off, handoff: b.handoff, taught } as RecordInput;
  if (f.happened === "cancelled" && (f.heldOn ?? f.start ?? f.end ?? f.minutes ?? f.way ?? f.expected ?? f.present ?? f.covered ?? f.materials ?? f.assignment ?? f.feel ?? f.went ?? (f.slides || null)) !== null) return null;
  return missing(f, null, today) ? null : f;
}

// ── routes ───────────────────────────────────────────────────────────────────

const sf = (c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown) => apex<unknown>(c.env, c.get("session"), method, `/class-records/${path}`, query, body);
const bad = (c: C) => c.json({ error: "bad_request" }, 400);
/** The address's own parts, or null when there is anything else in it. */
function query(c: C, keys: string[]): Record<string, string | null> | null {
  const q = new URL(c.req.url).searchParams, id = q.get("cohort");
  return [...q.keys()].some((k) => !keys.includes(k)) || (id !== null && !idIn(id, mock(c))) ? null : Object.fromEntries(keys.map((k) => [k, q.get(k)]));
}

classRecords.get("/", async (c) => {
  const q = query(c, ["cohort"]);
  if (!q) return bad(c);
  const id = q.cohort;
  try {
    const d = shapeBoard(mock(c) ? sampleBoard(id) : await sf(c, "GET", "list", id ? { id } : undefined));
    if (id && (!d.cohort || !same(d.cohort.id, id))) throw upstream("answer was for another class");
    return c.json(d);
  } catch (e) {
    return handleSfError(c, e);
  }
});
classRecords.get("/summary", async (c) => {
  const id = query(c, ["cohort"])?.cohort;
  if (!id) return bad(c);
  try {
    const d = shapeSummary(mock(c) ? sampleSummary(id) : await sf(c, "GET", "summary", { id }));
    if (!same(d.cohort.id, id)) throw upstream("answer was for another class");
    return c.json(d);
  } catch (e) {
    return handleSfError(c, e);
  }
});
classRecords.get("/one", async (c) => {
  const q = query(c, ["cohort", "week", "again"]), id = q?.cohort, week = q?.week ?? "", again = q?.again ?? "0";
  if (!id || !/^[1-7]$/.test(week) || !/^[0-3]$/.test(again)) return bad(c);
  try {
    const d = shapeDetail(mock(c) ? sampleOne(id, Number(week), Number(again), who(c)) : await sf(c, "GET", "one", { id, week, again }), signerOf(c));
    if (!same(d.cohort.id, id) || d.night.week !== Number(week) || d.night.again !== Number(again)) throw upstream("answer was for another class");
    return c.json(d);
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One step in Salesforce, as this person. Logged either way: the record and the step, never what was written. */
async function change(c: C, step: "file" | "change" | "check" | "back", what: string, record: string | null, body: Record<string, unknown>, sample: () => unknown) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `class_record.${what}`, recordId, outcome, detail });
  let d: RecordDetail;
  try {
    d = shapeDetail(mock(c) ? sample() : await sf(c, "POST", step, undefined, body), signerOf(c));
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS.find((r) => r === code);
    await log(why || (e instanceof SalesforceError && e.code === "forbidden") ? "denied" : "error", record, code);
    return why ? c.json({ error: why }, 409) : handleSfError(c, e);
  }
  await log("ok", d.record?.id ?? record);
  return c.json(d);
}
const nameIn = (x: unknown, max: number) => { const n = words(x, max); return n !== BAD && n !== null ? n : null; };

classRecords.post("/", requireAppWrite, async (c) => {
  const b = await jsonObject(c), key = saveKey(c);
  if (!key || !only(b, ["cohort", "week", "again", ...FORM]) || !idIn(b.cohort, mock(c))) return bad(c);
  const week = between(b.week, 1, 7), again = between(b.again, 0, MOST_AGAIN), f = cleanForm(b, todayEt()), cohort = b.cohort;
  if (week === null || again === null || !f) return bad(c);
  return change(c, "file", "file", null, { cohort, week, again, ...f, key }, () => sampleFile(cohort, week, again, f, key, who(c)));
});
classRecords.post("/:id/change", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!idIn(id, mock(c)) || !only(b, ["seen", "why", ...FORM])) return bad(c);
  const seen = line(b.seen, 30), why = nameIn(b.why, MAX.why), f = cleanForm(b, todayEt());
  if (!seen || !why || !f) return bad(c);
  return change(c, "change", "change", id, { id, seen, why, ...f }, () => sampleChange(id, seen, why, f, who(c)));
});
classRecords.post("/:id/check", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!idIn(id, mock(c)) || !only(b, ["seen", "step", "name", "note"]) || (b.step !== "count" && b.step !== "review")) return bad(c);
  const seen = line(b.seen, 30), name = nameIn(b.name, MAX.name), note = words(b.note, MAX.note, true), step = b.step;
  if (!seen || !name || note === BAD) return bad(c);
  return change(c, "check", step, id, { id, seen, step, name, note }, () => sampleCheck(id, seen, step, name, note, who(c)));
});
classRecords.post("/:id/back", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!idIn(id, mock(c)) || !only(b, ["seen", "name", "fix"])) return bad(c);
  const seen = line(b.seen, 30), name = nameIn(b.name, MAX.name), fix = words(b.fix, MAX.fix, true);
  if (!seen || !name || fix === BAD || !fix) return bad(c);
  return change(c, "back", "back", id, { id, seen, name, fix }, () => sampleSendBack(id, seen, name, fix, who(c)));
});
