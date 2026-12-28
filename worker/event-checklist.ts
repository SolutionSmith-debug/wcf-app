// The checklist on a large event, for staff: /api/event-checklist (A.J. and Seth, Dec 28 2026). Who owns each item, the day
// it's due and what shows it's done, the go or no-go decision at each gate, and what the printed summary says.
//
//   GET  /:id            the list and everything written on it. id: the large event
//   POST /:id/save       {what, key, ...}: one change, with every field its kind has; the answer is the rows again
//   POST /:id/remove     {what: "decision", key}: takes an open question off
//
// Runs as the signed-in staff member through the Apex class WCF_AppEventChecklist (the WCF_Volunteer_Staff permission set). The
// items themselves are WCF's own working template: they are in Salesforce only (static resource WCF_EventChecklist), never in
// this repo. Salesforce says who marked something done and when, and refuses a go while something is blocked. The page records a
// decision a person made: nothing here approves anything. The activity log says which large event and which kind of thing changed:
// never a name, the words or the item. Never an agent tool.

import { Hono } from "hono";
import { CHECK_FIELDS, CHECK_KINDS, CHECK_MAX as MAX, CHECK_STATES, STATES_OF, type CheckKind, type Checklist, type CheckRow, type CheckSave } from "../src/lib/event-checklist";
import { sampleChecklist, sampleCheckRemove, sampleCheckSave } from "./event-checklist-sample";
import { day, log, mock, no, obj, okId, only, rid, text, trouble, type Field } from "./event-plan";
import { jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { SalesforceError, apex } from "./salesforce";
import type { Env, Vars } from "./types";

const BASE = "/services/apexrest/wcfeventchecklist/v1";
const KEY = /^[A-Za-z0-9-]{1,20}$/;

export const eventChecklist = new Hono<{ Bindings: Env; Variables: Vars }>();
eventChecklist.use("*", requireSession);

// ── checking what comes in ───────────────────────────────────────────────────

const long: Field = (x) => (x === null || x === undefined ? null : typeof x === "string" && x.length <= MAX.words ? details(x, MAX.words) || null : undefined);
const maybeDay: Field = (x) => (x === null || x === undefined ? null : day(x));
const FIELD: Record<string, Field> = { person: text(MAX.person), backup: text(MAX.person), due: maybeDay, on: maybeDay, words: long, note: text(MAX.note), target: text(MAX.value), current: text(MAX.value) };

/** One change, or the field that won't do. Salesforce checks the key, the days and the rules again. */
export function cleanCheck(b: Record<string, unknown> | null): { save: CheckSave } | { error: string } {
  const what = CHECK_KINDS.find((k) => k === b?.what);
  if (!b || !what || typeof b.key !== "string" || !KEY.test(b.key)) return { error: "bad_request" };
  const fields: readonly string[] = CHECK_FIELDS[what], out: Record<string, unknown> = { what, key: b.key };
  if (Object.keys(b).some((k) => k !== "what" && k !== "key" && !fields.includes(k))) return { error: "bad_request" };
  for (const k of fields) {
    const v = k === "status" ? STATES_OF[what]?.find((s) => s === b.status) : FIELD[k](b[k]);
    if (v === undefined) return { error: k === "on" ? "bad_day" : `bad_${k}` };
    out[k] = v;
  }
  return { save: out as unknown as CheckSave };
}

// ── shaping what comes back ──────────────────────────────────────────────────

const key = (x: unknown): string | null => (typeof x === "string" && KEY.test(x) ? x : null);
const off = () => new SalesforceError("upstream", "event checklist answer did not match");
const between = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= -730 && x <= 730 ? x : null);

export function shapeList(raw: unknown): Checklist {
  const o = obj(raw);
  const leads = only(list(o.functions).slice(0, 30).map((f) => { const id = key(f.id); return id ? { id, name: line(f.name, 80), usual: line(f.usual, 80) || null, does: line(f.does, 160) } : null; }));
  const gates = only(list(o.gates).slice(0, 12).map((g) => {
    const id = key(g.id), from = between(g.from), to = between(g.to);
    return id && from !== null && to !== null ? { id, name: line(g.name, 80), covers: line(g.covers, 200), from, to } : null;
  }));
  const isLead = (x: unknown) => leads.some((l) => l.id === x), isGate = (x: unknown) => gates.some((g) => g.id === x);
  const parts = only(list(o.sections).slice(0, 40).map((s) => {
    const id = key(s.id);
    if (!id || !isGate(s.gate)) return null;
    return {
      id, name: line(s.name, 120), hint: line(s.hint, 300), release: line(s.release, 300), optional: s.optional === true,
      items: only(list(s.tasks).slice(0, 40).map((t) => {
        const tid = key(t.id);
        return tid && isLead(t.lead) ? { id: tid, name: line(t.name, 160), evidence: line(t.evidence, 300), lead: t.lead as string, also: isLead(t.also) ? (t.also as string) : null, when: line(t.when, 40), days: between(t.days), gate: (isGate(t.gate) ? t.gate : s.gate) as string } : null;
      })),
    };
  }));
  if (!parts.length || !gates.length) throw off();
  return {
    version: line(o.version, 40), leads, gates, parts, measures: only(list(o.measures).slice(0, 20).map((m) => { const id = key(m.id); return id ? { id, name: line(m.name, 80) } : null; })),
    stops: Array.isArray(o.stops) ? o.stops.filter((x): x is string => isLead(x)) : [],
  };
}
export const shapeRows = (raw: unknown): CheckRow[] => only(list(raw).slice(0, 1000).map((r) => {
  const kind = CHECK_KINDS.find((k): k is CheckKind => k === r.kind), k = key(r.key), say = (x: unknown, max: number) => line(x, max) || null;
  return kind && k ? {
    kind, key: k, status: CHECK_STATES.find((s) => s === r.status) ?? null, person: say(r.person, MAX.person), backup: say(r.backup, MAX.person), due: ymd(r.due), words: details(r.words, MAX.words) || null, note: say(r.note, MAX.note),
    target: say(r.target, MAX.value), current: say(r.current, MAX.value), on: ymd(r.on), by: say(r.by, 80), doneOn: ymd(r.doneOn),
  } : null;
}));
/** Only if it's about the large event that was asked for. */
function ofLarge(raw: unknown, asked: string): Record<string, unknown> {
  const o = obj(raw), id = rid(o.large);
  if (!id || id.slice(0, 15) !== asked.slice(0, 15)) throw off();
  return o;
}

// ── the routes ───────────────────────────────────────────────────────────────

const post = (c: C, path: string, body: Record<string, unknown>) => apex<unknown>(c.env, c.get("session"), "POST", path, undefined, body, BASE);
const idOf = (c: C): string | null => { const id = c.req.param("id"); return okId(c, id) ? id : null; };

async function change(c: C, id: string, what: CheckKind, how: "change" | "remove", go: () => Promise<unknown>) {
  try {
    const rows = shapeRows(ofLarge(await go(), id).rows);
    await log(c, `large_event.check_${what}`, id, how);
    return c.json({ rows });
  } catch (e) {
    await log(c, `large_event.check_${what}`, id, how, e);
    return trouble(c, e);
  }
}

eventChecklist.get("/:id", async (c) => {
  const id = idOf(c);
  if (!id) return no(c);
  try {
    const o = ofLarge(mock(c) ? sampleChecklist(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/one", { large: id }, undefined, BASE), id), today = ymd(o.today);
    if (!today) throw off();
    return c.json({ today, list: shapeList(o.list), rows: shapeRows(o.rows) });
  } catch (e) {
    return trouble(c, e);
  }
});
eventChecklist.post("/:id/save", requireAppWrite, async (c) => {
  const id = idOf(c), r = cleanCheck(await jsonObject(c));
  if (!id) return no(c);
  if ("error" in r) return no(c, r.error);
  return change(c, id, r.save.what, "change", async () => (mock(c) ? sampleCheckSave(id, r.save) : post(c, "/save", { large: id, ...r.save })));
});
eventChecklist.post("/:id/remove", requireAppWrite, async (c) => {
  const id = idOf(c), b = await jsonObject(c), k = key(b?.key);
  if (!id || !k || b?.what !== "decision" || Object.keys(b).length !== 2) return no(c);
  return change(c, id, "decision", "remove", async () => (mock(c) ? sampleCheckRemove(id, k) : post(c, "/remove", { large: id, what: "decision", key: k })));
});
