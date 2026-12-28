// One event, for staff: /api/event-plan. Every event has a door list, costs with receipts and results. Tables, who does what
// and notes belong to an event in a large one (large-event.ts); Salesforce refuses them on any other (not_large). Tables and seats, who is in charge of what, who to call, a few words about
// each guest, the door list with photos, costs with receipts and pictures, and how it went (Seth and A.J., Dec 23 2026).
//
//   GET  /:event                       the whole plan
//   POST /:event/save                  {what, ...}: one change; the answer is the whole plan again
//   POST /:event/remove                {what, id}
//   POST /:event/file?name=&cost=      the file itself is the body: a receipt for that cost, or (no cost) an event picture
//   GET  /:event/file/:id              one of those files
//   GET  /:event/photos                whose profile photo there is to show, of the people on this event's list
//   GET  /:event/photo/:person         that photo
//
// Runs as the signed-in staff member through the Apex class WCF_AppEventPlan ("with sharing", USER_MODE): the
// WCF_Volunteer_Staff permission set, and for what came in also the Development or Spending role. A Private event is never
// here. Every answer is re-shaped field by field: names, seats and what staff typed, never an email or a program.
// The activity log says which event and which part of its plan changed: never a name, the words or an amount. Nothing goes
// to QuickBooks. Never an agent tool. What guests see of it is member-table.ts.

import { Hono } from "hono";
import { useMock } from "./data";
import { MONEY_KINDS, PLAN_FILE_TYPES, PLAN_MAX as MAX, PLAN_PARTS, ROLE_KINDS, SHARING, type Counted, type EventPlan, type GuestKey, type PlanCost, type PlanFile, type PlanFileType, type PlanIncome, type PlanMoney, type PlanPart, type PlanRole, type PlanSave } from "../src/lib/event-plan";
import { SIGNUP_STATES, type TrackedEvent } from "../src/lib/event-signups";
import { MAX_DOC_BYTES } from "../src/lib/handler";
import { PlanStop, sampleFile, sampleFileAdd, samplePhoto, samplePhotos, samplePlan, samplePlanRemove, samplePlanSave } from "./event-plan-sample";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { cleanJpeg } from "./jpeg";
import { cleanFileName, fileHeaders, sniff } from "./media";
import { details, isCampaignId, kindOf, line, list, ymd } from "./member-events";
import { picture, pictureFrom } from "./photo-data";
import { SalesforceError, apex, apexFile } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";

const BASE = "/services/apexrest/wcfeventplan/v1";

export const eventPlan = new Hono<{ Bindings: Env; Variables: Vars }>();
eventPlan.use("*", requireSession);
export const mock = (c: C) => useMock(c.env, c.req.url);

// ── checking what comes in ───────────────────────────────────────────────────

const SAMPLE_ID = /^(003|069|a[0-9A-Z]{2})SAMPLE[0-9]{6,7}$/;
export const okId = (c: C, x: unknown): x is string => typeof x === "string" && (isSfId(x) || (mock(c) && SAMPLE_ID.test(x)));

/** undefined = not something this field can hold. */
export type Field = (x: unknown) => unknown;
export const text = (max: number, must = false): Field => (x) => {
  if (x === null || x === undefined) return must ? undefined : null;
  if (typeof x !== "string" || x.trim().length > max) return undefined;
  return line(x, max) || (must ? undefined : null);
};
const long = (max: number): Field => (x) => (x === null || x === undefined ? null : typeof x === "string" && x.length <= max ? details(x, max) : undefined);
const oneOf = (all: readonly string[]): Field => (x) => all.find((k) => k === x);
const yes: Field = (x) => (typeof x === "boolean" ? x : undefined);
const whole = (max: number): Field => (x) => (x === null || x === undefined ? null : typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= max ? x : undefined);
const money: Field = (x) => (typeof x === "number" && Number.isFinite(x) && x > 0 && x <= MAX.amount && Math.abs(Math.round(x * 100) - x * 100) < 1e-6 ? Math.round(x * 100) / 100 : undefined);
export const day: Field = (x) => (ymd(x) && !Number.isNaN(Date.parse(`${x as string}T12:00:00Z`)) && new Date(`${x as string}T12:00:00Z`).toISOString().slice(0, 10) === x ? x : undefined);
const PHONE = /^[0-9+().x -]{3,40}$/;
const phone: Field = (x) => { const t = text(MAX.phone)(x); return typeof t === "string" && !PHONE.test(t) ? undefined : t; };

const FIELDS: Record<PlanSave["what"], Record<string, Field>> = {
  notes: { notes: long(MAX.notes) },
  shown: { shown: yes },
  table: { name: text(MAX.table, true), seats: whole(MAX.seats) },
  role: { kind: oneOf(ROLE_KINDS), job: text(MAX.job, true), name: text(MAX.name), phone, note: text(MAX.note) },
  cost: { category: text(80, true), item: text(MAX.item, true), vendor: text(MAX.vendor), amount: money, on: day },
  income: { item: text(MAX.item, true), amount: money, on: day },
  seat: { seat: whole(MAX.seats) },
  card: { headline: text(MAX.headline), bio: long(MAX.bio), told: yes },
  here: { here: yes },
};
const HAS_ID = ["table", "role", "cost", "income"], GUEST = ["seat", "card", "here"];

/** One change as a form sent it, or the field that won't do. Salesforce checks the choices, the seats and whose it is again. */
export function cleanSave(b: Record<string, unknown> | null, id: (x: unknown) => boolean): { save: PlanSave } | { error: string } {
  const what = b && typeof b.what === "string" && Object.hasOwn(FIELDS, b.what) ? (b.what as PlanSave["what"]) : null;
  if (!b || !what) return { error: "bad_request" };
  const fields = FIELDS[what], out: Record<string, unknown> = { what }, known = new Set(["what", ...Object.keys(fields)]);
  if (HAS_ID.includes(what)) {
    known.add("id");
    if (b.id !== undefined) { if (!id(b.id)) return { error: "bad_request" }; out.id = b.id; }
  }
  if (GUEST.includes(what)) {
    const keys: (keyof GuestKey)[] = what === "seat" ? ["id", "personId", "name"] : ["id", "personId"], given = keys.filter((k) => b[k] !== undefined);
    keys.forEach((k) => known.add(k));
    // At the door both are sent: the person's place, and who they are.
    if (given.length === 0 || (given.length > 1 && what !== "here")) return { error: "bad_request" };
    for (const k of given) {
      const v = k === "name" ? text(MAX.name, true)(b.name) : id(b[k]) ? b[k] : undefined;
      if (v === undefined) return { error: k === "name" ? "bad_name" : "bad_request" };
      out[k] = v;
    }
  }
  if (what === "seat") {
    known.add("tableId");
    if (b.tableId !== null && b.tableId !== undefined && !id(b.tableId)) return { error: "bad_request" };
    out.tableId = b.tableId ?? null;
  }
  if (Object.keys(b).some((k) => !known.has(k))) return { error: "bad_request" };
  for (const [k, f] of Object.entries(fields)) {
    const v = f(b[k]);
    if (v === undefined) return { error: `bad_${k}` };
    out[k] = v;
  }
  if (what === "role" && out.kind !== "In charge" && !out.phone) return { error: "bad_phone" };
  if (what === "seat" && out.tableId === null && out.seat !== null) return { error: "bad_seat" };
  return { save: out as unknown as PlanSave };
}

// ── shaping what comes back ──────────────────────────────────────────────────

export const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
export const rid = (x: unknown, prefix = ""): string | null => (typeof x === "string" && x.startsWith(prefix) && (isSfId(x) || SAMPLE_ID.test(x)) ? x : null);
export const n0 = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
const seatNo = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= MAX.seats ? x : null);
const dollars = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1e9 ? Math.round(x * 100) / 100 : 0);
const say = (x: unknown, max: number): string | null => line(x, max) || null;
export const only = <T,>(l: (T | null)[]): T[] => l.filter((x): x is T => x !== null);

export const files = (x: unknown): PlanFile[] => only(list(x).slice(0, 100).map((f) => {
  const id = rid(f.id, "069"), type = PLAN_FILE_TYPES.find((t) => t === f.type);
  return id && type ? { id, name: line(f.name, MAX.fileName) || "File", type } : null;
}));
const counted = (x: unknown): Counted[] => list(x).slice(0, 80).map((o) => ({ name: line(o.name, 80), people: n0(o.people) })).filter((o) => o.people > 0).sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));

type Raw = Record<string, unknown>;
export const received = (x: unknown): PlanMoney["received"] => { const r = obj(x); return Object.fromEntries(MONEY_KINDS.map((k) => [k, dollars(r[k])])) as PlanMoney["received"]; };
export const incomeOf = (i: Raw): PlanIncome | null => { const id = rid(i.id); return id ? { id, what: line(i.what, MAX.item), amount: dollars(i.amount), on: ymd(i.on) } : null; };
export const roleOf = (r: Raw): PlanRole | null => {
  const id = rid(r.id), k = ROLE_KINDS.find((x) => x === r.kind), p = say(r.phone, MAX.phone);
  return id && k ? { id, kind: k, job: line(r.job, MAX.job), name: say(r.name, MAX.name), phone: p && PHONE.test(p) ? p : null, note: say(r.note, MAX.note) } : null;
};
export const costOf = (x: Raw): PlanCost | null => {
  const id = rid(x.id);
  return id ? { id, category: line(x.category, 80), what: line(x.what, MAX.item), vendor: say(x.vendor, MAX.vendor), amount: dollars(x.amount), on: ymd(x.on), by: say(x.by, 80), files: files(x.files) } : null;
};
export const categoriesOf = (x: unknown): string[] => (Array.isArray(x) ? x.slice(0, 40).map((k) => line(k, 80)).filter(Boolean) : []);
export function eventOf(x: unknown): TrackedEvent | null {
  const e = obj(x), kind = kindOf(e.kind), start = ymd(e.start);
  return isCampaignId(e.id) && kind && start ? { id: e.id, kind, name: line(e.name, 120) || "Event", start, end: ymd(e.end) } : null;
}
function shapeMoney(x: unknown): PlanMoney | null {
  if (!x || typeof x !== "object") return null;
  const o = obj(x);
  return { received: received(o.received), more: o.more === true, typed: only(list(o.typed).slice(0, 200).map(incomeOf)) };
}

/** The whole plan, only if it's for the event that was asked about. */
export function shapePlan(raw: unknown, asked: string): EventPlan {
  const o = obj(raw), event = eventOf(o.event), c = obj(o.counts), big = obj(o.large), bigId = rid(big.id), today = ymd(o.today);
  if (!event || event.id.slice(0, 15) !== asked.slice(0, 15) || !today) throw new SalesforceError("upstream", "event plan answer did not match");
  const state = (x: unknown) => SIGNUP_STATES.find((s) => s === x) ?? "signed_up";
  return {
    today, event, large: bigId ? { id: bigId, name: line(big.name, MAX.title) || "Large event" } : null, notes: details(o.notes, MAX.notes), shown: o.shown === true,
    tables: only(list(o.tables).slice(0, 200).map((t) => { const id = rid(t.id); return id ? { id, name: line(t.name, MAX.table) || "Table", seats: seatNo(t.seats) } : null; })),
    guests: only(list(o.guests).slice(0, 1000).map((g) => {
      const id = rid(g.id);
      return id ? {
        id, personId: rid(g.personId, "003"), name: line(g.name, 120) || "Name not shared", tableId: rid(g.tableId), seat: seatNo(g.seat), state: state(g.state), headline: say(g.headline, MAX.headline), bio: details(g.bio, MAX.bio),
        sharing: SHARING.find((s) => s === g.sharing) ?? "Not answered", answeredOn: ymd(g.answeredOn), answeredIn: g.answeredIn === "App" || g.answeredIn === "Told staff" ? g.answeredIn : null,
      } : null;
    })),
    people: only(list(o.people).slice(0, 1000).map((p) => { const id = rid(p.personId, "003"); return id ? { personId: id, name: line(p.name, 120) || "Name not shared", state: state(p.state) } : null; })),
    roles: only(list(o.roles).slice(0, 200).map(roleOf)), costs: only(list(o.costs).slice(0, 500).map(costOf)), pictures: files(o.pictures), categories: categoriesOf(o.categories),
    counts: { signedUp: n0(c.signedUp), came: n0(c.came), noShow: n0(c.noShow), canceled: n0(c.canceled), hours: dollars(c.hours) },
    heard: counted(o.heard), states: counted(o.states), money: shapeMoney(o.money),
  };
}

// ── Salesforce, or the sample plan on localhost ──────────────────────────────

/** Salesforce said no for a reason staff can act on. Everything else reads as "couldn't save". */
const KNOWN = ["table_full", "seat_taken", "they_said_no", "no_card", "use_checkin", "not_open", "no_file", "bad_file", "too_big", "not_large", "in_another", "too_many", "not_empty", "bad_start", "bad_end", "bad_place",
  "no_checklist", "needs_words", "needs_person", "needs_note", "item_blocked", "bad_status", "bad_person", "bad_backup", "bad_words", "bad_target", "bad_current", "bad_due", "bad_day"];
export function trouble(c: C, e: unknown) {
  const code = e instanceof PlanStop ? e.code : e instanceof SalesforceError ? e.apexCode : undefined;
  if (e instanceof PlanStop && code === "not_found") return c.json({ error: "not_found" }, 404);
  if (code && (KNOWN.includes(code) || (code.startsWith("bad_") && Object.values(FIELDS).some((f) => Object.hasOwn(f, code.slice(4)))))) return c.json({ error: code }, 409);
  return handleSfError(c, e);
}
type How = "add" | "change" | "remove";
/** what: event_plan.<part>, or large_event.<part>. */
export const log = (c: C, what: string, id: string | null, how: How, e?: unknown) => {
  const s = c.get("session"), denied = e instanceof SalesforceError && e.code === "forbidden";
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: what, recordId: id, outcome: e === undefined ? "ok" : denied ? "denied" : "error", detail: how });
};
async function change(c: C, event: string, part: PlanPart | PlanSave["what"], how: How, go: () => Promise<unknown>) {
  try {
    const p = shapePlan(await go(), event);
    await log(c, `event_plan.${part}`, event, how);
    return c.json(p);
  } catch (e) {
    await log(c, `event_plan.${part}`, event, how, e);
    return trouble(c, e);
  }
}

const event = (c: C): string | null => { const id = c.req.param("event"); return isCampaignId(id) ? id : null; };
export const no = (c: C, error = "bad_request") => c.json({ error }, error === "too_big" ? 413 : 400);

eventPlan.get("/:event", async (c) => {
  const id = event(c);
  if (!id) return no(c);
  try {
    return c.json(shapePlan(mock(c) ? samplePlan(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/plan", { event: id }, undefined, BASE), id));
  } catch (e) {
    return trouble(c, e);
  }
});

eventPlan.post("/:event/save", requireAppWrite, async (c) => {
  const id = event(c), r = cleanSave(await jsonObject(c), (x) => okId(c, x));
  if (!id) return no(c);
  if ("error" in r) return no(c, r.error);
  const s = r.save, how = "id" in s && s.id ? "change" : HAS_ID.includes(s.what) ? "add" : "change";
  return change(c, id, s.what, how, async () => (mock(c) ? samplePlanSave(id, s) : apex<unknown>(c.env, c.get("session"), "POST", "/save", undefined, { event: id, ...s }, BASE)));
});

eventPlan.post("/:event/remove", requireAppWrite, async (c) => {
  const id = event(c), b = await jsonObject(c), what = PLAN_PARTS.find((p) => p === b?.what), row = b?.id;
  if (!id || !b || !what || !okId(c, row) || Object.keys(b).length !== 2) return no(c);
  return change(c, id, what, "remove", async () => (mock(c) ? samplePlanRemove(id, what, row) : apex<unknown>(c.env, c.get("session"), "POST", "/remove", undefined, { event: id, what, id: row }, BASE)));
});

const EXT = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic" } as const;
const TYPE = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", heic: "image/heic" } as const;

export interface Upload { bytes: Uint8Array<ArrayBuffer>; type: PlanFileType; name: string; cost: string | null }
/** A receipt or a picture as it was sent, or why not. What it is comes from its first bytes. A JPEG is taken apart, so where it was taken never goes with it. */
export async function readUpload(c: C): Promise<Upload | { error: string }> {
  const q = c.req.query(), cost = q.cost, len = Number(c.req.header("Content-Length"));
  if (Object.keys(q).some((k) => k !== "name" && k !== "cost") || (cost !== undefined && !okId(c, cost))) return { error: "bad_request" };
  if (Number.isFinite(len) && len > MAX_DOC_BYTES) return { error: "too_big" };
  let bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0) return { error: "no_file" };
  if (bytes.length > MAX_DOC_BYTES) return { error: "too_big" };
  const kind = sniff(bytes.subarray(0, 64)), type = kind && Object.hasOwn(EXT, kind) ? EXT[kind as keyof typeof EXT] : null;
  if (!type || (cost === undefined && type !== "jpg")) return { error: "bad_file" };
  if (type === "jpg") {
    const clean = cleanJpeg(bytes);
    if (!clean) return { error: "bad_file" };
    bytes = new Uint8Array(clean.bytes);
  }
  return { bytes, type, name: cleanFileName(q.name, cost ? "Receipt" : "Picture"), cost: cost ?? null };
}
eventPlan.post("/:event/file", requireAppWrite, async (c) => {
  const id = event(c);
  if (!id) return no(c);
  const f = await readUpload(c);
  if ("error" in f) return no(c, f.error);
  return change(c, id, "file", "add", async () => (mock(c) ? sampleFileAdd(id, f.cost, f.name, f.type, f.bytes)
    : (await apexFile(c.env, c.get("session"), "POST", "/file", { event: id, name: f.name, type: f.type, ...(f.cost ? { cost: f.cost } : {}) }, BASE, f.bytes)).json()));
});

/** One file, only if Salesforce answered with that very one. */
export async function openFile(c: C, f: string, sample: () => Uint8Array | null, of: Record<string, string>, base: string): Promise<Response> {
  try {
    let bytes: Uint8Array | null;
    if (mock(c)) bytes = sample();
    else {
      const res = await apexFile(c.env, c.get("session"), "GET", "/file", { ...of, file: f }, base);
      if (res.headers.get("X-WCF-Contact") !== f) {
        await res.body?.cancel();
        throw new SalesforceError("upstream", "file answer did not match");
      }
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    const type = bytes && sniff(bytes.subarray(0, 64));
    if (!bytes || !type || !Object.values<string>(TYPE).includes(type)) return c.json({ error: "not_found" }, 404);
    return new Response(bytes, { headers: fileHeaders(type, "event-file") });
  } catch (e) {
    return trouble(c, e);
  }
}
eventPlan.get("/:event/file/:id", async (c) => {
  const id = event(c), f = c.req.param("id");
  return id && okId(c, f) ? openFile(c, f, () => sampleFile(id, f), { event: id }, BASE) : no(c);
});

eventPlan.get("/:event/photos", async (c) => {
  const id = event(c);
  if (!id) return no(c);
  try {
    const o = obj(mock(c) ? samplePhotos(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/photos", { event: id }, undefined, BASE));
    if (typeof o.eventId !== "string" || o.eventId.slice(0, 15) !== id.slice(0, 15)) throw new SalesforceError("upstream", "photos answer did not match");
    return c.json({ people: Array.isArray(o.people) ? only(o.people.slice(0, 2000).map((x) => rid(x, "003"))) : [] });
  } catch (e) {
    return trouble(c, e);
  }
});

/** The person's own profile photo, for the staff member at the door: only someone on this event's list. */
eventPlan.get("/:event/photo/:person", async (c) => {
  const id = event(c), who = c.req.param("person");
  if (!id || !okId(c, who) || !who.startsWith("003")) return no(c);
  try {
    const bytes = mock(c) ? samplePhoto(id, who) : await pictureFrom(await apexFile(c.env, c.get("session"), "GET", "/photo", { event: id, person: who }, BASE), who);
    return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, e);
  }
});
