// Finances, "Instructor invoices" (Seth and A.J., Dec 29 2026): what an instructor's invoice bills for, held against the records of
// those classes (class-records.ts) and the rate WCF approved. The Spending role only, which Salesforce checks on every call
// (WCF_AppInvoices).
//
//   GET  /api/finance/invoices                    every invoice with what doesn't agree, the approved rates, and the classes
//   POST /api/finance/invoices                    add an invoice, or change one (X-WCF-Save: the key of this press)
//   POST /api/finance/invoices/:id/check          {seen, outcome, name, note}
//   POST /api/finance/invoices/:id/reopen         {seen, name, note}: the check was wrong
//   POST /api/finance/invoices/:id/paid           {seen, day}: someone paid it, outside the app. null: that was a mistake
//   POST /api/finance/invoices/:id/remove         {seen}: typed in by mistake, and nobody has checked it
//   POST /api/finance/invoices/rates              {vendor, rate, starts, ends, source} (X-WCF-Save)
//   POST /api/finance/invoices/rates/:id/end      {seen, ends}
//   POST /api/finance/invoices/rates/:id/remove   {seen}
//
// It approves no rate, no invoice and no payment, and it pays nobody. The invoice's own file never comes here, and a long number (a
// bank account, a card, a tax number) is refused in every box. Kept in Salesforce only. It says where a class record stands, never
// what the record says about the class. The activity log gets the step and the record: never an amount, a name or a note. Never an
// agent tool, no export.

import { Hono } from "hono";
import { isStage } from "../src/lib/class-records";
import {
  INV_MAX as MAX, LINE_FLAGS, STEPS, WHOLE_FLAGS, hasLongNumber, isMoney, isNight, isOutcome,
  type BillableNight, type ClassRate, type Invoice, type InvoiceDesk, type InvoiceLine, type InvoiceSave, type InvoiceStep, type LineInput, type RateSave,
} from "../src/lib/invoices";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, signerOf, validId, type C } from "./guard";
import { sampleInvoiceSave, sampleInvoices, type SampleStep } from "./invoices-sample";
import { line, list, ymd } from "./member-events";
import { todayEt } from "./mock";
import { SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const invoices = new Hono<{ Bindings: Env; Variables: Vars }>();
invoices.use("*", requireSession);
invoices.use("*", async (c, next) => (c.req.url.includes("?") ? c.json({ error: "bad_request" }, 400) : next()));

/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["exists", "changed", "no_change", "not_now", "not_right", "note_needed", "yours", "was_checked", "say_why", "adjust_why", "long_number", "rate_overlap", "no_name", "bad_date", "bad_amount"];
const mock = (c: C) => useMock(c.env, c.req.url);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
/** A class. The made-up ones have a shorter Id. */
const classId = (x: unknown): string | null => rid(x) ?? (typeof x === "string" && /^a0YSAMPLE\d{6}$/.test(x) ? x : null);
const say = (x: unknown, max: number): string | null => line(x, max) || null;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/;
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? new Date(x.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")).toISOString() : null);
const among = <T extends string>(all: readonly T[], x: unknown): T[] => all.filter((f) => Array.isArray(x) && x.includes(f));

// ── shaping what comes back ──────────────────────────────────────────────────

/** An invoice that can't be read whole is an error, never a shorter one: a line left out would look like nothing is wrong with it. */
const broken = () => new SalesforceError("upstream", "an invoice with a part missing");

function shapeLine(x: Record<string, unknown>): InvoiceLine {
  const day = ymd(x.day), flags = among(LINE_FLAGS, x.flags);
  if (!isNight(x.week, x.again) || !day || !isMoney(x.units) || !isMoney(x.rate) || !isMoney(x.amount) || !Array.isArray(x.flags) || flags.length !== x.flags.length) throw broken();
  return {
    week: x.week as number, again: x.again as number, day, units: x.units, rate: x.rate, amount: x.amount, flags, sessionId: say(x.sessionId, 40), heldOn: ymd(x.heldOn),
    stage: isStage(x.stage) ? x.stage : null, taught: say(x.taught, MAX.vendor), approved: isMoney(x.approved) ? x.approved : null, also: say(x.also, MAX.number),
  };
}
function shapeStep(x: Record<string, unknown>): InvoiceStep[] {
  const on = iso(x.on), step = STEPS.find((s) => s === x.step);
  return on && step ? [{
    on, step, by: say(x.by, 121), name: say(x.name, MAX.name), note: say(x.note, MAX.words),
    changes: list(x.changes).slice(0, 60).map((h) => ({ what: line(h.what, 30), was: say(h.was, 300), now: say(h.now, 300) })),
  }] : [];
}
export function shapeInvoice(x: Record<string, unknown>): Invoice {
  const id = rid(x.id), vendor = line(x.vendor, MAX.vendor), number = line(x.number, MAX.number), issued = ymd(x.issued), flags = among(WHOLE_FLAGS, x.flags);
  if (!id || !vendor || !number || !issued || !isMoney(x.total) || !isMoney(x.adjustment, true) || typeof x.changedOn !== "string" || !Array.isArray(x.lines) || !Array.isArray(x.flags) || flags.length !== x.flags.length) throw broken();
  return {
    id, vendor, number, issued, cohortId: classId(x.cohortId) ?? "", cohort: line(x.cohort, 80) || "A class that was deleted", total: x.total, adjustment: x.adjustment, adjustWhy: say(x.adjustWhy, MAX.words),
    outcome: isOutcome(x.outcome) ? x.outcome : null, checkedOn: iso(x.checkedOn), checkedBy: say(x.checkedBy, MAX.name), checkedNote: say(x.checkedNote, MAX.words), paidOn: ymd(x.paidOn),
    flags, lines: x.lines.slice(0, MAX.lines).map((l) => shapeLine(obj(l))), history: list(x.history).slice(-200).flatMap(shapeStep), mine: x.mine === true, changedOn: line(x.changedOn, 30),
  };
}
function shapeRate(x: Record<string, unknown>): ClassRate[] {
  const id = rid(x.id), vendor = line(x.vendor, MAX.vendor), starts = ymd(x.starts);
  return id && vendor && starts && isMoney(x.rate) && typeof x.changedOn === "string"
    ? [{ id, vendor, rate: x.rate, starts, ends: ymd(x.ends), source: line(x.source, MAX.words), addedBy: say(x.addedBy, 121), addedOn: iso(x.addedOn), changedOn: line(x.changedOn, 30) }] : [];
}
function shapeNight(x: Record<string, unknown>): BillableNight[] {
  return isNight(x.week, x.again) && isStage(x.stage)
    ? [{ week: x.week as number, again: x.again as number, date: ymd(x.date), stage: x.stage, sessionId: say(x.sessionId, 40), happened: say(x.happened, 12), heldOn: ymd(x.heldOn), taught: say(x.taught, MAX.vendor) }] : [];
}
export function shapeDesk(raw: unknown, signer: string | null = null): InvoiceDesk {
  const o = obj(raw);
  if (!Array.isArray(o.invoices)) throw new SalesforceError("upstream", "no list of invoices");
  return {
    signer, today: todayEt(), invoices: list(o.invoices).slice(0, 1000).map(shapeInvoice), rates: list(o.rates).slice(0, 500).flatMap(shapeRate),
    classes: list(o.classes).slice(0, 200).flatMap((k) => { const id = classId(k.id); return id ? [{ id, name: line(k.name, 80), nights: list(k.nights).slice(0, 28).flatMap(shapeNight) }] : []; }),
  };
}

// ── what the forms may send ──────────────────────────────────────────────────

type Refused = { error: "bad_request" | "bad_date" | "bad_amount" | "long_number" | "no_name" | "adjust_why" | "say_why" };
type Checked<T> = { ok: T } | Refused;
const no = (error: Refused["error"]): Refused => ({ error });
const has = (b: Record<string, unknown>, keys: readonly string[]) => Object.keys(b).sort().join() === [...keys].sort().join();
const isDay = (x: unknown): x is string => typeof x === "string" && ymd(x) !== null && x === new Date(`${x}T00:00:00Z`).toJSON()?.slice(0, 10);
/** One line of words, or null when it was left empty. undefined: too long, or not words. */
const words = (x: unknown, max: number): string | null | undefined => (x === null ? null : typeof x === "string" && x.length <= max ? say(x, max) : undefined);
const isName = (s: string): boolean => /\p{L}.*\p{L}/u.test(s);
const units = (x: unknown): x is number => isMoney(x) && x > 0 && x <= MAX.units;

function cleanLine(x: unknown, today: string): Checked<LineInput> {
  const l = obj(x);
  if (!has(l, ["week", "again", "day", "units", "rate", "amount"]) || !isNight(l.week, l.again)) return no("bad_request");
  if (!isDay(l.day) || l.day > today) return no("bad_date");
  if (!units(l.units) || !isMoney(l.rate) || !isMoney(l.amount)) return no("bad_amount");
  return { ok: { week: l.week as number, again: l.again as number, day: l.day, units: l.units, rate: l.rate, amount: l.amount } };
}
export function cleanInvoice(b: Record<string, unknown> | null, today: string): Checked<InvoiceSave> {
  if (!b || !has(b, ["id", "vendor", "number", "issued", "cohort", "total", "adjustment", "adjustWhy", "lines", "why", "seen"])) return no("bad_request");
  const id = b.id === null ? null : rid(b.id), seen = b.seen === null ? null : line(b.seen, 30), cohort = classId(b.cohort), number = words(b.number, MAX.number);
  const vendor = words(b.vendor, MAX.vendor), adjustWhy = words(b.adjustWhy, MAX.words), why = words(b.why, MAX.words);
  if ((b.id === null ? seen !== null || why !== null : !id || !seen) || !cohort || !number || adjustWhy === undefined || why === undefined || vendor === undefined) return no("bad_request");
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > MAX.lines) return no("bad_request");
  if (!vendor || !isName(vendor)) return no("no_name");
  if ([vendor, adjustWhy, why].some((s) => s && hasLongNumber(s))) return no("long_number");
  if (!isDay(b.issued) || b.issued > today) return no("bad_date");
  if (!isMoney(b.total) || !isMoney(b.adjustment, true)) return no("bad_amount");
  if ((b.adjustment !== 0) !== (adjustWhy !== null)) return no("adjust_why");
  if (id && !why) return no("say_why");
  const lines: LineInput[] = [];
  for (const l of b.lines) { const r = cleanLine(l, today); if ("error" in r) return r; lines.push(r.ok); }
  return { ok: { id, vendor, number, issued: b.issued, cohort, total: b.total, adjustment: b.adjustment, adjustWhy, lines, why, seen } };
}
export function cleanRate(b: Record<string, unknown> | null): Checked<RateSave> {
  if (!b || !has(b, ["vendor", "rate", "starts", "ends", "source"])) return no("bad_request");
  const vendor = words(b.vendor, MAX.vendor), source = words(b.source, MAX.words);
  if (vendor === undefined || !source) return no("bad_request");
  if (!vendor || !isName(vendor)) return no("no_name");
  if (hasLongNumber(vendor) || hasLongNumber(source)) return no("long_number");
  if (!isMoney(b.rate) || b.rate === 0) return no("bad_amount");
  if (!isDay(b.starts) || (b.ends !== null && (!isDay(b.ends) || b.ends < b.starts))) return no("bad_date");
  return { ok: { vendor, rate: b.rate, starts: b.starts, ends: b.ends, source } };
}

// ── routes ───────────────────────────────────────────────────────────────────

invoices.get("/", async (c) => {
  try {
    return c.json(shapeDesk(mock(c) ? sampleInvoices(c.get("session").displayName) : await apex<unknown>(c.env, c.get("session"), "GET", "/invoices/list"), signerOf(c)));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** One change in Salesforce, as this person. */
async function change(c: C, step: SampleStep, body: Record<string, unknown>, what: string = step) {
  const s = c.get("session"), about = rid(body.id);
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `invoice.${what}`, recordId, outcome, detail });
  let raw: unknown, desk: InvoiceDesk;
  try {
    raw = mock(c) ? sampleInvoiceSave(step, body, s.displayName) : await apex<unknown>(c.env, s, "POST", `/invoices/${step}`, undefined, body);
    desk = shapeDesk(raw, signerOf(c));
  } catch (e) {
    const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error", why = REASONS.find((r) => r === code);
    await log(why || (e instanceof SalesforceError && e.code === "forbidden") ? "denied" : "error", about, code);
    return why ? c.json({ error: why }, 409) : handleSfError(c, e);
  }
  await log("ok", rid(obj(raw).id) ?? about);
  return c.json(desk);
}

invoices.post("/", requireAppWrite, async (c) => {
  const r = cleanInvoice(await jsonObject(c), todayEt()), key = saveKey(c);
  if ("error" in r) return c.json({ error: r.error }, 400);
  if (!key) return c.json({ error: "bad_request" }, 400);
  return change(c, "save", { ...r.ok, key }, r.ok.id ? "change" : "add");
});
invoices.post("/rates", requireAppWrite, async (c) => {
  const r = cleanRate(await jsonObject(c)), key = saveKey(c);
  if ("error" in r) return c.json({ error: r.error }, 400);
  if (!key) return c.json({ error: "bad_request" }, 400);
  return change(c, "rate", { ...r.ok, key });
});

/** A step on one record: its Id from the address, and exactly these parts beside the version the person was looking at. */
async function about(c: C, keys: string[]): Promise<{ id: string; seen: string; b: Record<string, unknown> } | null> {
  const id = c.req.param("id") ?? "", b = await jsonObject(c), seen = line(b?.seen, 30);
  return validId(c, id) && b && seen && has(b, ["seen", ...keys]) ? { id, seen, b } : null;
}
const bad = (c: C, error: Refused["error"] = "bad_request") => c.json({ error }, 400);

for (const step of ["check", "reopen"] as const) {
  invoices.post(`/:id/${step}`, requireAppWrite, async (c) => {
    const r = await about(c, step === "check" ? ["outcome", "name", "note"] : ["name", "note"]);
    if (!r || (step === "check" && !isOutcome(r.b.outcome))) return bad(c);
    const name = words(r.b.name, MAX.name), note = words(r.b.note, MAX.words);
    if (name === undefined || note === undefined) return bad(c);
    if (!name || !isName(name)) return bad(c, "no_name");
    if (hasLongNumber(name) || (note && hasLongNumber(note))) return bad(c, "long_number");
    return change(c, step, { id: r.id, seen: r.seen, ...(step === "check" ? { outcome: r.b.outcome } : {}), name, note }, step === "check" ? String(r.b.outcome) : step);
  });
}
invoices.post("/:id/paid", requireAppWrite, async (c) => {
  const r = await about(c, ["day"]);
  if (!r) return bad(c);
  if (r.b.day !== null && (!isDay(r.b.day) || r.b.day > todayEt())) return bad(c, "bad_date");
  return change(c, "paid", { id: r.id, seen: r.seen, day: r.b.day }, r.b.day === null ? "unpaid" : "paid");
});
invoices.post("/:id/remove", requireAppWrite, async (c) => {
  const r = await about(c, []);
  return r ? change(c, "remove", { id: r.id, seen: r.seen }) : bad(c);
});
invoices.post("/rates/:id/end", requireAppWrite, async (c) => {
  const r = await about(c, ["ends"]);
  if (!r) return bad(c);
  if (r.b.ends !== null && !isDay(r.b.ends)) return bad(c, "bad_date");
  return change(c, "rate-end", { id: r.id, seen: r.seen, ends: r.b.ends });
});
invoices.post("/rates/:id/remove", requireAppWrite, async (c) => {
  const r = await about(c, []);
  return r ? change(c, "rate-remove", { id: r.id, seen: r.seen }) : bad(c);
});
