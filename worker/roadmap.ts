// The executive roadmap (/api/roadmap; Seth, Dec 30 2026): WCF's milestones, decisions, numbers, projects, reviews and posts for the year,
// and, for leadership, its relationships. Salesforce decides who sees what (WCF_AppRoadmap): super admins, and people holding the
// Executive roadmap role, who never get the relationship lines or learn that they exist.
//
//   GET  /              every line this person may see
//   GET  /sheet         every line with what the workbook last said (super admins), to compare a newer copy with
//   GET  /:id           one line, with every change to it
//   POST /              add a line, or change one: only the fields that change (X-WCF-Save: the key of this press)
//   POST /:id/off {off} take it off the roadmap, or put it back (the same header)
//   POST /workbook      rows someone ticked from a newer workbook (super admins)
//
// The workbook itself is read in the browser and never sent. What a field may hold is one list, src/lib/roadmap.ts, checked here for every
// save. Nothing here approves, sends or posts anything. The activity log gets the step and the record: never a word, a name or a number
// from a line. Never an agent tool, no export.

import { Hono } from "hono";
import {
  BOOK_ROWS, CODE, NOTE_MAX, ROAD, cleanValue, isRoadKind, roadField, safeLink,
  type BadValue, type BookDone, type BookRow, type HeldLine, type HeldLines, type RoadChange, type RoadDetail, type RoadItem, type RoadKind, type RoadList, type RoadSave, type Values,
} from "../src/lib/roadmap";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { todayEt } from "./mock";
import { sampleRoadBook, sampleRoadLines, sampleRoadList, sampleRoadOne, sampleRoadWrite } from "./roadmap-sample";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const roadmap = new Hono<{ Bindings: Env; Variables: Vars }>();
roadmap.use("*", requireSession);

const PATH = "/roadmap";
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS: Record<string, string> = { exists: "road_exists", changed: "road_changed", off: "road_off", nothing: "road_nothing" };
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const code = (x: unknown): string | null => (typeof x === "string" && CODE.test(x) ? x : null);
const has = (b: Record<string, unknown>, keys: string[]) => Object.keys(b).sort().join() === [...keys].sort().join();

// ── what Salesforce answers, field by field ──────────────────────────────────

/** A value to show. A choice WCF no longer offers still shows. */
function told(kind: RoadKind, key: string, raw: unknown): string | null {
  const f = roadField(kind, key);
  if (!f || typeof raw !== "string") return null;
  if (f.type === "date") return ymd(raw);
  if (f.type === "link") return raw.length <= f.max ? safeLink(raw) : null;
  return (f.type === "area" ? details(raw, f.max) : line(raw, f.max)) || null;
}
const shapeValues = (kind: RoadKind, raw: unknown): Values => {
  const o = obj(raw);
  return Object.fromEntries(ROAD[kind].fields.flatMap((f) => { const v = told(kind, f.key, o[f.key]); return v === null ? [] : [[f.key, v]]; }));
};
export function shapeItem(x: unknown): RoadItem | null {
  const o = obj(x), id = rid(o.id), at = code(o.code);
  if (!id || !at || !isRoadKind(o.kind) || typeof o.seen !== "string") return null;
  return { id, kind: o.kind, code: at, off: o.off === true, values: shapeValues(o.kind, o.values), seen: line(o.seen, 30), changedOn: line(o.changedOn, 30) || null, changedBy: line(o.changedBy, 121) || null };
}
function shapeDetail(raw: unknown): RoadDetail {
  const o = obj(raw), item = shapeItem(o.item);
  if (!item) throw new SalesforceError("upstream", "no roadmap line in the answer");
  const history = list(o.history).flatMap((h): RoadChange[] => {
    const id = rid(h.id), what = h.what;
    if (!id || (what !== "add" && what !== "change" && what !== "off" && what !== "back")) return [];
    const fields = list(h.fields).flatMap((f) => { const at = typeof f.key === "string" ? roadField(item.kind, f.key) : undefined; return at ? [{ key: at.key, was: told(item.kind, at.key, f.was), now: told(item.kind, at.key, f.now) }] : []; });
    return [{ id, what, workbook: h.workbook === true, on: line(h.on, 30), by: line(h.by, 121) || null, note: details(h.note, NOTE_MAX) || null, fields }];
  });
  return { today: todayEt(), item, history };
}
function shapeLine(x: unknown): HeldLine | null {
  const i = shapeItem(x), sheet = obj(x).sheet;
  // An empty cell last time is not the same as a column that wasn't there, so empty ones stay in.
  const last = i && sheet !== null && sheet !== undefined ? Object.fromEntries(Object.entries(obj(sheet)).flatMap(([k, v]) => (roadField(i.kind, k) ? [[k, told(i.kind, k, v)]] : []))) : null;
  return i && { id: i.id, kind: i.kind, code: i.code, off: i.off, values: i.values, sheet: last, seen: i.seen };
}

// ── what the forms may send ──────────────────────────────────────────────────

type Refused = { error: "bad_request" | "road_value"; field?: string; why?: BadValue | "required" };
/** Fields of this kind only, each checked. Every one of them may be left out. */
function cleanValues(kind: RoadKind, raw: unknown, today: string): { ok: Values } | Refused {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "bad_request" };
  const out: Values = {};
  for (const [key, v] of Object.entries(raw)) {
    const f = roadField(kind, key);
    if (!f) return { error: "bad_request" };
    const r = cleanValue(f, v, today);
    if ("bad" in r) return r.bad === "wrong" ? { error: "bad_request" } : { error: "road_value", field: key, why: r.bad };
    if (r.ok === null && f.required) return { error: "road_value", field: key, why: "required" };
    out[key] = r.ok;
  }
  return { ok: out };
}
const missing = (kind: RoadKind, v: Values): string | undefined => ROAD[kind].fields.find((f) => f.required && !v[f.key])?.key;

export function cleanRoadSave(b: Record<string, unknown> | null, today: string): { ok: RoadSave } | Refused {
  if (!b || !has(b, ["id", "kind", "code", "values", "note", "seen"]) || !isRoadKind(b.kind)) return { error: "bad_request" };
  const id = b.id === null ? null : rid(b.id), at = b.code === null ? null : code(b.code), seen = b.seen === null ? null : line(b.seen, 30);
  // A line keeps its ID for good, so a change never sends one.
  if (b.id === null ? !at || seen : !id || !seen || b.code !== null) return { error: "bad_request" };
  const note = cleanValue({ key: "note", label: "Note", type: "area", max: NOTE_MAX, heads: [] }, b.note, today);
  if ("bad" in note) return note.bad === "wrong" ? { error: "bad_request" } : { error: "road_value", field: "note", why: note.bad };
  const v = cleanValues(b.kind, b.values, today);
  if ("error" in v) return v;
  if (!id) {
    const gap = missing(b.kind, v.ok);
    if (gap) return { error: "road_value", field: gap, why: "required" };
  }
  return { ok: { id, kind: b.kind, code: at, values: v.ok, note: note.ok, seen } };
}
export function cleanBookRows(b: Record<string, unknown> | null, today: string): BookRow[] | null {
  if (!b || !has(b, ["rows"]) || !Array.isArray(b.rows) || !b.rows.length || b.rows.length > BOOK_ROWS) return null;
  const out: BookRow[] = [], met = new Set<string>();
  for (const x of b.rows as unknown[]) {
    const r = obj(x), at = code(r.code), id = r.id === null ? null : rid(r.id), seen = r.seen === null ? null : line(r.seen, 30);
    if (!has(r, ["id", "kind", "code", "values", "sheet", "seen"]) || !isRoadKind(r.kind) || !at || (r.id === null ? seen !== null : !id || !seen)) return null;
    const values = cleanValues(r.kind, r.values, today), sheet = cleanValues(r.kind, r.sheet, today), key = `${r.kind}:${at.toUpperCase()}`;
    if ("error" in values || "error" in sheet || met.has(key) || (!id && missing(r.kind, values.ok))) return null;
    met.add(key);
    out.push({ id, kind: r.kind, code: at, values: values.ok, sheet: sheet.ok, seen });
  }
  return out;
}

// ── routes ───────────────────────────────────────────────────────────────────

roadmap.use("*", async (c, next) => (c.req.url.includes("?") ? c.json({ error: "bad_request" }, 400) : next()));

roadmap.get("/", async (c) => {
  try {
    const o = obj(mock(c) ? sampleRoadList() : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/list`));
    return c.json({ today: todayEt(), leadership: o.leadership === true, items: list(o.items).flatMap((x) => shapeItem(x) ?? []) } satisfies RoadList);
  } catch (e) {
    return handleSfError(c, e);
  }
});
roadmap.get("/sheet", async (c) => {
  try {
    const o = obj(mock(c) ? sampleRoadLines() : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/lines`));
    return c.json({ lines: list(o.lines).flatMap((x) => shapeLine(x) ?? []), last: line(o.last, 30) || null } satisfies HeldLines);
  } catch (e) {
    return handleSfError(c, e);
  }
});
roadmap.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeDetail(mock(c) ? sampleRoadOne(id) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/one`, { id })));
  } catch (e) {
    return handleSfError(c, e);
  }
});

const logger = (c: C, what: string) => {
  const s = c.get("session");
  return (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `roadmap.${what}`, recordId, outcome, detail });
};
type Log = ReturnType<typeof logger>;
/** Says why Salesforce refused, and writes it down. */
async function refused(c: C, log: Log, about: string | null, e: unknown) {
  const at = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS[at];
  await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", about, at);
  return why ? c.json({ error: why }, 409) : handleSfError(c, e);
}
/** One change in Salesforce, as this person. */
async function change(c: C, step: "save" | "off", body: Record<string, unknown>, what: string) {
  const log = logger(c, what);
  let d: RoadDetail;
  try {
    d = shapeDetail(mock(c) ? sampleRoadWrite(step, body, c.get("session").displayName) : await apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/${step}`, undefined, body));
  } catch (e) {
    return refused(c, log, rid(body.id), e);
  }
  await log("ok", d.item.id);
  return c.json(d);
}

roadmap.post("/", requireAppWrite, async (c) => {
  const r = cleanRoadSave(await jsonObject(c), todayEt()), key = saveKey(c);
  if ("error" in r) return c.json(r, 400);
  if (!key) return c.json({ error: "bad_request" }, 400);
  if (r.ok.id && !Object.keys(r.ok.values).length && !r.ok.note) return c.json({ error: "road_nothing" }, 409);
  return change(c, "save", { ...r.ok, key }, r.ok.id ? "change" : "add");
});
roadmap.post("/workbook", requireAppWrite, async (c) => {
  const rows = cleanBookRows(await jsonObject(c), todayEt());
  if (!rows) return c.json({ error: "bad_request" }, 400);
  const log = logger(c, "workbook");
  try {
    const raw = mock(c) ? sampleRoadBook(rows, c.get("session").displayName) : await apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/workbook`, undefined, { rows });
    const done = list(obj(raw).done).flatMap((d): BookDone[] => {
      const at = code(d.code), how = d.how;
      return at && isRoadKind(d.kind) && (how === "added" || how === "changed" || how === "noted" || how === "stale") ? [{ kind: d.kind, code: at, how }] : [];
    });
    if (done.length !== rows.length) throw new SalesforceError("upstream", "a different number of rows in the answer");
    await log("ok", null, `${done.filter((d) => d.how === "added").length} added, ${done.filter((d) => d.how === "changed").length} changed`);
    return c.json({ done });
  } catch (e) {
    return refused(c, log, null, e);
  }
});
roadmap.post("/:id/off", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), key = saveKey(c), seen = line(b?.seen, 30);
  if (!validId(c, id) || !b || !has(b, ["off", "seen"]) || typeof b.off !== "boolean" || !seen || !key) return c.json({ error: "bad_request" }, 400);
  return change(c, "off", { id, off: b.off, seen, key }, b.off ? "off" : "back");
});
