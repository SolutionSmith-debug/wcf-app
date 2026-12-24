// Large events, for staff: /api/large-events. A large event is a weekend such as the annual gala: several events planned
// together (Seth, Dec 23 2026). Each event in it keeps its own sign-ups, tables, door list and costs (event-plan.ts); what is
// for all of it hangs on the large event.
//
//   GET  /                        every large event, and which events are in one
//   POST /                        {name, start, end, place}: a new one
//   GET  /:id                     everything about one: its events, who does what, costs, money in, pictures
//   POST /:id/save                {what, ...}: one change; the answer is the large event again
//   POST /:id/remove              {what, id}; {what: "large"} deletes one with nothing in it and answers with the list
//   POST /:id/file?name=&cost=    a receipt or a picture for the whole of it: the file itself is the body
//   GET  /:id/file/:file          one of those files
//
// Runs as the signed-in staff member through the Apex class WCF_AppLargeEvent (the WCF_Volunteer_Staff permission set; money
// in also needs the Development or Spending role). A Private event is never here. The activity log says which large event
// and which part changed: never a name, the words or an amount. Nothing goes to QuickBooks. Never an agent tool.

import { Hono } from "hono";
import { LARGE_PARTS, PLAN_MAX as MAX, type LargeDetails, type LargeEvent, type LargeHead, type LargeList, type LargePart, type LargeSave } from "../src/lib/event-plan";
import { categoriesOf, cleanSave, costOf, day, eventOf, files, incomeOf, log, mock, n0, no, obj, okId, only, openFile, readUpload, received, rid, roleOf, text, trouble } from "./event-plan";
import { sampleLarge, sampleLargeAdd, sampleLargeDrop, sampleLargeFile, sampleLargeFileAdd, sampleLargeList, sampleLargeRemove, sampleLargeSave } from "./event-plan-sample";
import { jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { details, isCampaignId, line, list, ymd } from "./member-events";
import { SalesforceError, apex, apexFile } from "./salesforce";
import type { Env, Vars } from "./types";

const BASE = "/services/apexrest/wcflargeevent/v1";

export const largeEvents = new Hono<{ Bindings: Env; Variables: Vars }>();
largeEvents.use("*", requireSession);

// ── checking what comes in ───────────────────────────────────────────────────

const DETAILS = { name: text(MAX.title, true), start: day, end: day, place: text(MAX.place) };
function cleanDetails(b: Record<string, unknown> | null): LargeDetails | { error: string } {
  if (!b || Object.keys(b).some((k) => !Object.hasOwn(DETAILS, k))) return { error: "bad_request" };
  const out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(DETAILS)) {
    const v = f(b[k]);
    if (v === undefined) return { error: `bad_${k}` };
    out[k] = v;
  }
  return (out.end as string) < (out.start as string) ? { error: "bad_end" } : (out as unknown as LargeDetails);
}
const SHARED = ["notes", "role", "cost", "income"];
function cleanLarge(c: C, b: Record<string, unknown> | null): { save: LargeSave } | { error: string } {
  if (b?.what === "large") {
    const { what, ...rest } = b, d = cleanDetails(rest);
    return "error" in d ? d : { save: { what: "large", ...d } };
  }
  if (b?.what === "event") return isCampaignId(b.eventId) && typeof b.add === "boolean" && Object.keys(b).length === 3 ? { save: { what: "event", eventId: b.eventId, add: b.add } } : { error: "bad_request" };
  if (!b || !SHARED.includes(String(b.what))) return { error: "bad_request" };
  return cleanSave(b, (x) => okId(c, x)) as { save: LargeSave } | { error: string };
}

// ── shaping what comes back ──────────────────────────────────────────────────

const answerOff = () => new SalesforceError("upstream", "large event answer did not match");
function head(x: unknown): LargeHead | null {
  const o = obj(x), id = rid(o.id), start = ymd(o.start), end = ymd(o.end);
  return id && start && end ? { id, name: line(o.name, MAX.title) || "Large event", start, end, place: line(o.place, MAX.place) || null } : null;
}
export function shapeLargeList(raw: unknown): LargeList {
  const o = obj(raw), today = ymd(o.today);
  if (!today) throw answerOff();
  return {
    today, items: only(list(o.items).slice(0, 200).map((x) => { const h = head(x); return h ? { ...h, events: n0(x.events) } : null; })),
    inOne: only(list(o.inOne).slice(0, 500).map((x) => { const largeId = rid(x.largeId); return largeId && isCampaignId(x.eventId) ? { eventId: x.eventId, largeId } : null; })),
  };
}
/** Only if it's the one that was asked about (null: a new one). A row for an event that isn't in it is left out. */
export function shapeLarge(raw: unknown, asked: string | null): LargeEvent {
  const o = obj(raw), large = head(o.large), today = ymd(o.today);
  if (!large || !today || (asked !== null && large.id.slice(0, 15) !== asked.slice(0, 15))) throw answerOff();
  const events: LargePart[] = only(list(o.events).slice(0, 30).map((x) => {
    const event = eventOf(x.event);
    return event ? { event, time: line(x.time, 80) || null, place: line(x.place, MAX.place) || null, signedUp: n0(x.signedUp), came: n0(x.came), tables: n0(x.tables), seated: n0(x.seated), shown: x.shown === true } : null;
  }));
  const inIt = (x: unknown) => typeof x === "string" && events.some((e) => e.event.id === x);
  const rows = <T,>(x: unknown, max: number, of: (r: Record<string, unknown>) => T | null) => only(list(x).slice(0, max).map((r) => {
    const v = r.eventId === null || r.eventId === undefined || inIt(r.eventId) ? of(r) : null;
    return v ? { ...v, eventId: (r.eventId as string | null | undefined) ?? null } : null;
  }));
  const m = o.money && typeof o.money === "object" ? obj(o.money) : null;
  return {
    today, large, notes: details(o.notes, MAX.notes), events, categories: categoriesOf(o.categories),
    roles: rows(o.roles, 500, roleOf), costs: rows(o.costs, 1000, costOf), pictures: rows(o.pictures, 500, (f) => files([f])[0] ?? null),
    money: m && { events: only(list(m.events).slice(0, 30).map((x) => (inIt(x.eventId) ? { eventId: x.eventId as string, received: received(x.received) } : null))), typed: rows(m.typed, 500, incomeOf), more: m.more === true },
  };
}

// ── Salesforce, or the sample one on localhost ───────────────────────────────

const get = (c: C, path: string, q?: Record<string, string>) => apex<unknown>(c.env, c.get("session"), "GET", path, q, undefined, BASE);
const post = (c: C, path: string, body: Record<string, unknown>) => apex<unknown>(c.env, c.get("session"), "POST", path, undefined, body, BASE);
const idOf = (c: C): string | null => { const id = c.req.param("id"); return okId(c, id) ? id : null; };

/** One change, and its line in the activity log. */
async function change<T>(c: C, id: string | null, part: string, how: "add" | "change" | "remove", go: () => Promise<T>) {
  try {
    const d = await go();
    await log(c, `large_event.${part}`, id ?? (d as { large?: LargeHead }).large?.id ?? null, how);
    return c.json(d as object);
  } catch (e) {
    await log(c, `large_event.${part}`, id, how, e);
    return trouble(c, e);
  }
}

largeEvents.get("/", async (c) => {
  try {
    return c.json(shapeLargeList(mock(c) ? sampleLargeList() : await get(c, "/list")));
  } catch (e) {
    return trouble(c, e);
  }
});
largeEvents.post("/", requireAppWrite, async (c) => {
  const d = cleanDetails(await jsonObject(c));
  if ("error" in d) return no(c, d.error);
  return change(c, null, "large", "add", async () => shapeLarge(mock(c) ? sampleLargeAdd(d) : await post(c, "/save", { what: "large", ...d }), null));
});
largeEvents.get("/:id", async (c) => {
  const id = idOf(c);
  if (!id) return no(c);
  try {
    return c.json(shapeLarge(mock(c) ? sampleLarge(id) : await get(c, "/one", { large: id }), id));
  } catch (e) {
    return trouble(c, e);
  }
});
largeEvents.post("/:id/save", requireAppWrite, async (c) => {
  const id = idOf(c), r = cleanLarge(c, await jsonObject(c));
  if (!id) return no(c);
  if ("error" in r) return no(c, r.error);
  const s = r.save, how = s.what === "event" ? (s.add ? "add" : "remove") : s.what === "large" || s.what === "notes" || s.id ? "change" : "add";
  return change(c, id, s.what, how, async () => shapeLarge(mock(c) ? sampleLargeSave(id, s) : await post(c, "/save", { large: id, ...s }), id));
});
largeEvents.post("/:id/remove", requireAppWrite, async (c) => {
  const id = idOf(c), b = await jsonObject(c), what = LARGE_PARTS.find((p) => p === b?.what), row = b?.id;
  if (!id || !b || !what) return no(c);
  if (what === "large") {
    if (Object.keys(b).length !== 1) return no(c);
    return change(c, id, what, "remove", async () => shapeLargeList(mock(c) ? sampleLargeDrop(id) : await post(c, "/remove", { large: id, what })));
  }
  if (!okId(c, row) || Object.keys(b).length !== 2) return no(c);
  return change(c, id, what, "remove", async () => shapeLarge(mock(c) ? sampleLargeRemove(id, what, row) : await post(c, "/remove", { large: id, what, id: row }), id));
});
largeEvents.post("/:id/file", requireAppWrite, async (c) => {
  const id = idOf(c);
  if (!id) return no(c);
  const f = await readUpload(c);
  if ("error" in f) return no(c, f.error);
  return change(c, id, "file", "add", async () => shapeLarge(mock(c) ? sampleLargeFileAdd(id, f)
    : await (await apexFile(c.env, c.get("session"), "POST", "/file", { large: id, name: f.name, type: f.type, ...(f.cost ? { cost: f.cost } : {}) }, BASE, f.bytes)).json(), id));
});
largeEvents.get("/:id/file/:file", async (c) => {
  const id = idOf(c), f = c.req.param("file");
  return id && okId(c, f) ? openFile(c, f, () => sampleLargeFile(id, f), { large: id }, BASE) : no(c);
});
