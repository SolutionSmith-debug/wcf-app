// Giving histories and donor thank-yous (Seth, Dec 23 2026).
//
// Member side (routes in member.ts, data from WCF_MemberGiving as the member service user):
//   GET  /api/member/giving               their own gifts, every year
//   GET  /api/member/giving/2026.pdf      one year as a PDF (giving-pdf.ts)
// Staff side (/api/giving/*, data from WCF_AppGiving as the signed-in staff user; WCF Development permission set only):
//   GET  /donors?year=2026       who gave that year, and every payment to sort, whatever its year
//   POST /find                   {q}: donors for what someone has typed so far, each with their latest gift
//   GET  /donor/:id              one donor's gifts, every year, and the ones an email can name
//   GET  /donor/:id/2026.pdf     the same PDF the donor can make
//   POST /answer                 {id, what, value}: what a payment was
//   GET  /thanks                 thank-yous to do, and the ones settled lately
//   POST /thanks                 {id, step, tracking, reason}: done, skipped, or put back
//   POST /add                    {donor, kind, item}: a thank-you added by hand
//   GET  /rules                  when a thank-you is made by itself
//   POST /rules                  one rule (super admins only)
//   GET  /saved                  the thank-yous staff wrote and saved to use again
//   POST /saved                  {id?, name, subject, message}, or {id, removed} to take one off or put it back
//   POST /note                   {donor, thanks, subject, message, gift, says}: one email to one donor, sent now, in a staff member's own words
//   POST /sample                 {when, subject, message} or {donor, gift, says, subject, message}: a sample of an email, to the signed-in person only
//
// An email can name one gift (Seth, Dec 31 2026: "Connect donation amounts"). Salesforce writes that sentence from the record. The page sends
// it back as it was shown, and Salesforce refuses (gift_changed) when it would say something else by now.
//
// Salesforce decides what a gift is (WCF_Giving), makes the thank-yous and sends the emails (WCF_Thanks, once a day).
// The donor sees only what WCF is sure is a gift, never a record Id, a campaign or a question staff still have to answer.
// The activity log gets the step and the record, never a donor's name, an amount, a message or what was searched for.

import { Hono } from "hono";
import {
  ANSWERS, CANT_EMAIL, FOUND_BY, PROBLEMS, RULE_MAX, SAYS_MAX, SKIP_REASONS, THANKS_KINDS, THANKS_WHENS, givingYears, historyFile,
  type DonorData, type DonorsData, type FoundDonors, type GiftNamed, type GiftRecord, type GivingGift, type GivingHistory, type Note, type RuleInput, type RulesData, type SavedData, type SavedThanks, type ThanksData,
  type ThankableGift, type ThanksKind, type ThanksRule, type ThanksWhen,
} from "../src/lib/giving";
import { useMock } from "./data";
import { todayEt } from "./development";
import { givingPdf } from "./giving-pdf";
import { mockGiving, mockMemberGiving, MockNo } from "./giving-mock";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { ownRecord } from "./member-data";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const lineOrNull = (x: unknown, max: number): string | null => line(x, max) || null;
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").trim().slice(0, max) : "");
const ymd = (x: unknown): string | null => (typeof x === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(x) ? x : null);
const iso = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(x) ? x : null);
const money = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : 0);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : 0);
/** How many of a list Salesforce left out: all there are, less the ones it sent. */
const left = (all: unknown, sent: unknown[]): number => Math.max(0, count(all) - sent.length);
const oneOf = <T extends string>(x: unknown, all: readonly T[]): T | null => all.find((a) => a === x) ?? null;
const lines = (x: unknown): string[] => (Array.isArray(x) ? x.map((l) => line(l, 120)).filter(Boolean).slice(0, 6) : []);

const SAMPLE = /^[0-9a-zA-Z]{3}SAMPLE[0-9]{7}$/;
const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || SAMPLE.test(x)) ? x : null);
/** A link into the signed-in user's own org; null in sample data. */
const link = (sf: string, id: string | null): string | null => (sf && id && isSfId(id) ? new URL(`/${id}`, sf).href : null);

// ── a donor's own history ────────────────────────────────────────────────────

function gifts(x: unknown): GivingGift[] {
  return list(x).flatMap((g) => {
    const on = ymd(g.on), goods = g.goods === true, amount = goods ? 0 : money(g.amount), part = !goods && g.part === true;
    if (!on || (!goods && amount <= 0)) return [];
    return [{
      on, kind: line(g.kind, 40) || "Gift", amount, refunded: goods ? 0 : money(g.refunded), part, value: part ? Math.min(money(g.value), amount) : 0,
      goods, description: goods ? lineOrNull(g.description, 300) : null,
    }];
  }).slice(0, 5000);
}

export const shapeHistory = (raw: Record<string, unknown>, today: string): GivingHistory => ({
  name: line(raw.name, 120), address: lines(raw.address), today, gifts: gifts(raw.gifts),
});

export async function memberGiving(env: Env, contactId: string, mock: boolean): Promise<GivingHistory> {
  return shapeHistory(mock ? mockMemberGiving(contactId) : await ownRecord(env, "/giving/mine", contactId), todayEt());
}

/** "2026.pdf" and nothing else. */
export const pdfYear = (file: string): number | null => (/^20\d{2}\.pdf$/.test(file) ? Number(file.slice(0, 4)) : null);

/** One year's PDF; null when there is nothing in that year. */
export function givingFile(h: GivingHistory, year: number): Response | null {
  if (!givingYears(h.gifts).includes(year)) return null;
  return new Response(givingPdf(h, year), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${historyFile(year)}"` },
  });
}

// ── staff: Salesforce's answers, field by field ──────────────────────────────

function records(x: unknown, sf: string): GiftRecord[] {
  return list(x).flatMap((r) => {
    const id = idOf(r.id), on = ymd(r.on);
    if (!id || !on) return [];
    return [{
      id, url: link(sf, id), record: line(r.record, 160) || "No name", donorId: idOf(r.donorId), donor: line(r.donor, 160) || "Unknown donor", org: r.org === true, on,
      kind: line(r.kind, 40) || "Gift", amount: money(r.amount), refunded: money(r.refunded), value: money(r.value), goods: r.goods === true,
      description: lineOrNull(r.description, 300), campaign: lineOrNull(r.campaign, 80), what: oneOf(r.what, ANSWERS), answered: r.answered === true,
      asks: r.asks === true, problem: oneOf(r.problem, PROBLEMS),
    }];
  }).slice(0, 500);
}

export function cleanDonors(x: unknown, year: number, sf: string): DonorsData {
  const o = obj(x);
  const toCheck = records(o.toCheck, sf);
  const donors = list(o.donors).flatMap((d) => {
    const id = idOf(d.id);
    return id ? [{ id, name: line(d.name, 160) || "Unknown donor", org: d.org === true, gifts: count(d.gifts), total: money(d.total), waiting: count(d.waiting) }] : [];
  }).slice(0, 500);
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(), today: ymd(o.today) ?? todayEt(), year, truncated: o.truncated === true, toCheck, donors,
    missing: { toCheck: left(o.toCheckCount, toCheck), donors: left(o.donorCount, donors) },
  };
}

/** The donors one search found. */
export const cleanFound = (x: unknown): FoundDonors => ({
  people: list(obj(x).people).flatMap((p) => {
    const id = idOf(p.id), last = obj(p.last), on = ymd(last.on), goods = last.goods === true, given = goods ? 0 : money(last.amount);
    return id ? [{
      id, name: line(p.name, 160) || "Unknown donor", org: p.org === true, place: lineOrNull(p.place, 80), by: oneOf(p.by, FOUND_BY) ?? "name",
      last: on && (goods || given > 0) ? { on, amount: given, goods } : null, waiting: count(p.waiting), cantEmail: oneOf(p.cantEmail, CANT_EMAIL),
    }] : [];
  }).slice(0, 25),
});

const thankable = (x: unknown): ThankableGift[] => list(x).flatMap((g) => {
  const id = idOf(g.id), on = ymd(g.on), says = line(g.says, SAYS_MAX), goods = g.goods === true, given = goods ? 0 : money(g.amount);
  return id && on && says && (goods || given > 0) ? [{ id, on, amount: given, goods, says, thankedOn: ymd(g.thankedOn) }] : [];
}).slice(0, 500);

/** null when Salesforce answered for someone else. */
export function cleanDonor(x: unknown, id: string, sf: string): DonorData | null {
  const o = obj(x);
  const got = idOf(o.id);
  if (!got || got.slice(0, 15) !== id.slice(0, 15)) return null;
  const rows = records(o.records, sf);
  return {
    ...shapeHistory(o, ymd(o.today) ?? todayEt()), id: got, org: o.org === true, asOf: iso(o.asOf) ?? new Date().toISOString(), url: link(sf, got),
    records: rows, truncated: o.truncated === true, missing: left(o.recordCount, rows), firstName: lineOrNull(o.firstName, 80), cantEmail: oneOf(o.cantEmail, CANT_EMAIL),
    thankable: thankable(o.thankable),
  };
}

export function cleanThanks(x: unknown): ThanksData {
  const o = obj(x);
  const base = (t: Record<string, unknown>) => {
    const id = idOf(t.id), kind = oneOf(t.kind, THANKS_KINDS), on = ymd(t.on);
    return id && kind && on ? {
      id, kind, on, donorId: idOf(t.donorId), donor: line(t.donor, 160) || "Unknown donor", org: t.org === true, attention: lineOrNull(t.attention, 160),
      item: lineOrNull(t.item, RULE_MAX.item), reason: lineOrNull(t.reason, 120), byHand: t.byHand === true, problem: lineOrNull(t.problem, 255),
    } : null;
  };
  const toDo = list(o.toDo).flatMap((t) => {
    const b = base(t);
    return b ? [{ ...b, failed: t.status === "Could not send", address: lines(t.address), firstName: lineOrNull(t.firstName, 80), cantEmail: oneOf(t.cantEmail, CANT_EMAIL), giftOn: ymd(t.giftOn), giftId: idOf(t.giftId), warning: t.warning === true }] : [];
  }).slice(0, 500);
  const settled = list(o.settled).flatMap((t) => {
    const b = base(t);
    return b ? [{
      ...b, skipped: t.status === "Skipped", doneOn: ymd(t.doneOn), doneBy: lineOrNull(t.doneBy, 120), tracking: lineOrNull(t.tracking, 60), skipReason: oneOf(t.skipReason, SKIP_REASONS), subject: lineOrNull(t.subject, RULE_MAX.subject),
    }] : [];
  }).slice(0, 500);
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(), settledDays: count(o.settledDays) || 30, toDo, settled,
    missing: {
      mail: left(o.mailCount, toDo.filter((t) => t.kind === "Gift to mail")), own: left(o.ownCount, toDo.filter((t) => t.kind !== "Gift to mail")),
      settled: left(o.settledCount, settled),
    },
  };
}

export function cleanRules(x: unknown): RulesData {
  const o = obj(x);
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(), today: ymd(o.today) ?? todayEt(), canChange: o.canChange === true,
    rules: list(o.rules).flatMap((r): ThanksRule[] => {
      const id = idOf(r.id), kind = oneOf(r.kind, THANKS_KINDS), when = oneOf(r.when, THANKS_WHENS);
      return id && kind && when ? [{
        id, kind, when, name: line(r.name, RULE_MAX.name) || "No name", minimum: money(r.minimum), item: lineOrNull(r.item, RULE_MAX.item),
        itemCost: typeof r.itemCost === "number" ? money(r.itemCost) : null, subject: lineOrNull(r.subject, RULE_MAX.subject), message: text(r.message, RULE_MAX.message) || null,
        active: r.active === true, since: iso(r.since), checkedAt: iso(r.checkedAt),
      }] : [];
    }).slice(0, 100),
  };
}

export const cleanSaved = (x: unknown): SavedData => ({
  saved: list(obj(x).saved).flatMap((s): SavedThanks[] => {
    const id = idOf(s.id), subject = line(s.subject, RULE_MAX.subject), message = text(s.message, RULE_MAX.message);
    return id && subject && message ? [{ id, name: line(s.name, RULE_MAX.name) || "No name", subject, message }] : [];
  }).slice(0, 200),
});

// ── staff: what they send ────────────────────────────────────────────────────

const only = (b: Record<string, unknown>, keys: string[]) => Object.keys(b).every((k) => keys.includes(k));
type Bad = { error: string };
/** Dollars from 0 to a million, to the cent; undefined for anything else. */
function amount(x: unknown): number | null | undefined {
  if (x === null || x === undefined) return null;
  return typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= RULE_MAX.money ? Math.round(x * 100) / 100 : undefined;
}
/** One line of at most max characters. */
function words(x: unknown, max: number): string | Bad {
  if (x === null || x === undefined) return "";
  if (typeof x !== "string") return { error: "bad_request" };
  const s = line(x, 10_000);
  return s.length > max ? { error: "too_long" } : s;
}
const isBad = (x: unknown): x is Bad => typeof x === "object" && x !== null && "error" in x;

export function checkAnswer(b: Record<string, unknown> | null): { id: string; what: string; value?: number } | Bad {
  if (!b || !only(b, ["id", "what", "value"])) return { error: "bad_request" };
  const id = idOf(b.id), what = b.what === "" ? "" : oneOf(b.what, ANSWERS), value = amount(b.value);
  if (!id || what === null) return { error: "bad_request" };
  if (what === "Part gift" ? !value : value !== null) return { error: "bad_value" };
  return { id, what, ...(value ? { value } : {}) };
}

export function checkStep(b: Record<string, unknown> | null): { id: string; step: "done" | "skip" | "undo"; tracking?: string; reason?: string } | Bad {
  if (!b || !only(b, ["id", "step", "tracking", "reason"])) return { error: "bad_request" };
  const id = idOf(b.id), step = oneOf(b.step, ["done", "skip", "undo"] as const), tracking = words(b.tracking, 60);
  if (isBad(tracking)) return tracking;
  if (!id || !step || (step !== "done" && tracking)) return { error: "bad_request" };
  if (step === "skip") {
    const reason = oneOf(b.reason, SKIP_REASONS);
    return reason ? { id, step, reason } : { error: "bad_reason" };
  }
  if (b.reason !== undefined && b.reason !== null && b.reason !== "") return { error: "bad_reason" };
  return { id, step, ...(tracking ? { tracking } : {}) };
}

export function checkAdd(b: Record<string, unknown> | null): { donor: string; kind: ThanksKind; item?: string } | Bad {
  if (!b || !only(b, ["donor", "kind", "item"])) return { error: "bad_request" };
  const donor = idOf(b.donor), kind = oneOf(b.kind, THANKS_KINDS), item = words(b.item, RULE_MAX.item);
  if (isBad(item)) return item;
  if (!donor || !kind || kind === "Email") return { error: "bad_request" };
  if (kind === "Gift to mail" && !item) return { error: "item_missing" };
  return { donor, kind, ...(kind === "Gift to mail" ? { item } : {}) };
}

export function checkRule(b: Record<string, unknown> | null): RuleInput | Bad {
  if (!b || !only(b, ["id", "name", "kind", "when", "minimum", "item", "itemCost", "subject", "message", "active"])) return { error: "bad_request" };
  const id = b.id === undefined || b.id === null ? undefined : idOf(b.id);
  const kind = oneOf(b.kind, THANKS_KINDS), when = oneOf(b.when, THANKS_WHENS), name = words(b.name, RULE_MAX.name), item = words(b.item, RULE_MAX.item), subject = words(b.subject, RULE_MAX.subject);
  if (isBad(name)) return name;
  if (isBad(item)) return item;
  if (isBad(subject)) return subject;
  if (id === null || !kind || !when || typeof b.active !== "boolean" || (b.message !== undefined && b.message !== null && typeof b.message !== "string")) return { error: "bad_request" };
  const message = text(b.message, 10_000), minimum = amount(b.minimum), itemCost = amount(b.itemCost);
  if (message.length > RULE_MAX.message) return { error: "too_long" };
  if (minimum === undefined || itemCost === undefined) return { error: "bad_amount" };
  if (!name) return { error: "name_missing" };
  if (when === "Year total" && !minimum) return { error: "minimum_missing" };
  if (kind === "Gift to mail" && !item) return { error: "item_missing" };
  if (kind === "Email" && !message) return { error: "message_missing" };
  const mail = kind === "Gift to mail";
  return { ...(id ? { id } : {}), name, kind, when, minimum: minimum ?? 0, item: mail ? item : null, itemCost: mail ? itemCost : null, subject: kind === "Email" ? subject || null : null, message: kind === "Email" ? message : null, active: b.active };
}

/** A subject and a message, both there and short enough. */
function letter(b: Record<string, unknown>): { subject: string; message: string } | Bad {
  const subject = words(b.subject, RULE_MAX.subject), message = text(b.message, 10_000);
  if (isBad(subject)) return subject;
  if (typeof b.message !== "string") return { error: b.message === undefined || b.message === null ? "message_missing" : "bad_request" };
  if (!subject) return { error: "subject_missing" };
  if (!message) return { error: "message_missing" };
  return message.length > RULE_MAX.message ? { error: "too_long" } : { subject, message };
}

/** The gift an email names and the sentence the page showed for it: both, or neither (null). */
function named(b: Record<string, unknown>): GiftNamed | null | Bad {
  if (b.gift === undefined && b.says === undefined) return null;
  const gift = idOf(b.gift), says = words(b.says, SAYS_MAX);
  return !gift || isBad(says) || !says ? { error: "bad_request" } : { gift, says };
}

/** Without a subject it is a rule's usual one. A "when" is a rule's email; an email written by hand has the donor and the gift it names, if any. */
export function checkSample(b: Record<string, unknown> | null): { when?: ThanksWhen; donor?: string; subject: string; message: string } & Partial<GiftNamed> | Bad {
  if (!b || !only(b, ["when", "subject", "message", "donor", "gift", "says"])) return { error: "bad_request" };
  const about = named(b), donor = b.donor === undefined ? null : idOf(b.donor);
  if (isBad(about)) return about;
  if (about ? !donor || b.when !== undefined : b.donor !== undefined) return { error: "bad_request" };
  const when = b.when === undefined ? undefined : oneOf(b.when, THANKS_WHENS), subject = words(b.subject, RULE_MAX.subject), message = text(b.message, 10_000);
  if (isBad(subject)) return subject;
  if (when === null) return { error: "bad_request" };
  if (!message) return { error: "message_missing" };
  return message.length > RULE_MAX.message ? { error: "too_long" } : { ...(when ? { when } : {}), ...(about && donor ? { donor, ...about } : {}), subject, message };
}

export function checkNote(b: Record<string, unknown> | null): Note | Bad {
  if (!b || !only(b, ["donor", "thanks", "subject", "message", "gift", "says"])) return { error: "bad_request" };
  const donor = idOf(b.donor), thanks = b.thanks === undefined || b.thanks === null ? null : idOf(b.thanks);
  if (!donor || (b.thanks && !thanks)) return { error: "bad_request" };
  const l = letter(b), about = named(b);
  if (isBad(l)) return l;
  return isBad(about) ? about : { donor, thanks, ...l, ...about };
}

/** What someone typed to find a donor; null when there is nothing in it to look for. */
export function checkFind(b: Record<string, unknown> | null): { q: string } | null {
  const q = b && only(b, ["q"]) && typeof b.q === "string" ? line(b.q, 200) : "";
  return q.length <= 80 && /[\p{L}\p{N}]/u.test(q) ? { q } : null;
}

export function checkSaved(b: Record<string, unknown> | null): (Omit<SavedThanks, "id"> & { id?: string }) | { id: string; removed: boolean } | Bad {
  if (!b) return { error: "bad_request" };
  const id = b.id === undefined || b.id === null ? undefined : idOf(b.id);
  if (id === null) return { error: "bad_request" };
  if ("removed" in b) return id && typeof b.removed === "boolean" && only(b, ["id", "removed"]) ? { id, removed: b.removed } : { error: "bad_request" };
  if (!only(b, ["id", "name", "subject", "message"])) return { error: "bad_request" };
  const name = words(b.name, RULE_MAX.name);
  if (isBad(name)) return name;
  if (!name) return { error: "name_missing" };
  const l = letter(b);
  return isBad(l) ? l : { ...(id ? { id } : {}), name, ...l };
}

// ── staff: routes ────────────────────────────────────────────────────────────

export const giving = new Hono<{ Bindings: Env; Variables: Vars }>();
giving.use("*", requireSession);

/** What WCF_AppGiving may answer with that the pages have words for. */
const KNOWN = ["bad_value", "value_too_big", "bad_reason", "bad_state", "bad_amount", "item_missing", "name_missing", "message_missing", "minimum_missing", "too_long", "not_sent", "subject_missing", "gift_changed", ...CANT_EMAIL];

function fail(c: C, e: unknown) {
  if (e instanceof MockNo) return c.json({ error: e.code }, e.status);
  if (e instanceof SalesforceError) {
    if (e.code === "forbidden") return c.json({ error: e.apexCode === "super_admin_only" ? "super_admin_only" : "development_only" }, 403);
    if (e.apexCode && KNOWN.includes(e.apexCode)) {
      if (e.apexCode === "not_sent") return c.json({ error: "not_sent" }, 502);
      if (e.code === "bad_request") return c.json({ error: e.apexCode }, 400);
      if (e.message.endsWith("409")) return c.json({ error: e.apexCode }, 409);
    }
  }
  return handleSfError(c, e);
}
const codeOf = (e: unknown): string => (e instanceof MockNo ? e.code : e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
const org = (c: C): string => (useMock(c.env, c.req.url) ? "" : c.get("session").instanceUrl);
const bad = (c: C, error = "bad_request") => c.json({ error }, 400);

/** One call to WCF_AppGiving as the signed-in person (or to the sample data on localhost). */
function ask(c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown): Promise<unknown> {
  if (useMock(c.env, c.req.url)) {
    const { key, ...b } = obj(body);
    return sampleOnce("giving", typeof key === "string" ? key : null, () => mockGiving(method, path, query ?? {}, b));
  }
  return apex<unknown>(c.env, c.get("session"), method, `/giving/${path}`, query, body);
}

/** A write: done, logged by its step and record only, and answered. */
async function write(c: C, action: string, recordId: string | null, detail: string | null, path: string, body: unknown, shape: (x: unknown) => unknown) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", why?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail: [detail, why].filter(Boolean).join(": ") || null });
  try {
    const out = shape(await ask(c, "POST", path, undefined, body));
    await log("ok");
    return c.json(out as object);
  } catch (e) {
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", codeOf(e));
    return fail(c, e);
  }
}

giving.get("/donors", async (c) => {
  const q = new URL(c.req.url).searchParams, year = q.get("year") ?? "";
  if (q.size !== 1 || !/^20\d{2}$/.test(year)) return bad(c);
  try {
    return c.json(cleanDonors(await ask(c, "GET", "donors", { year }), Number(year), org(c)));
  } catch (e) {
    return fail(c, e);
  }
});

/** Search as you type. Nothing is logged: the donor's own page and an email are, when someone opens or sends one. */
giving.post("/find", requireAppWrite, async (c) => {
  const a = checkFind(await jsonObject(c));
  if (!a) return bad(c);
  try {
    return c.json(cleanFound(await ask(c, "POST", "find", undefined, a)));
  } catch (e) {
    return fail(c, e);
  }
});

async function donor(c: C, id: string): Promise<DonorData> {
  const d = cleanDonor(await ask(c, "GET", "donor", { id }), id, org(c));
  if (!d) throw new SalesforceError("upstream", "answer was for a different donor");
  return d;
}

giving.get("/donor/:id", async (c) => {
  const id = idOf(c.req.param("id"));
  if (!id || c.req.url.includes("?")) return bad(c);
  try {
    return c.json(await donor(c, id));
  } catch (e) {
    return fail(c, e);
  }
});

/** The PDF the donor would get. Who made it, for which donor and which year, goes in the activity log. */
giving.get("/donor/:id/:file", async (c) => {
  const id = idOf(c.req.param("id")), year = pdfYear(c.req.param("file"));
  if (!id || !year || c.req.url.includes("?")) return bad(c);
  try {
    const file = givingFile(await donor(c, id), year);
    if (!file) return c.json({ error: "no_gifts" }, 404);
    const s = c.get("session");
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "giving.pdf", recordId: id, outcome: "ok", detail: String(year) });
    return file;
  } catch (e) {
    return fail(c, e);
  }
});

giving.post("/answer", requireAppWrite, async (c) => {
  const a = checkAnswer(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  return write(c, "giving.answer", a.id, a.what || "taken back", "answer", a, () => ({ ok: true }));
});

giving.get("/thanks", async (c) => {
  if (c.req.url.includes("?")) return bad(c);
  try {
    return c.json(cleanThanks(await ask(c, "GET", "thanks")));
  } catch (e) {
    return fail(c, e);
  }
});

giving.post("/thanks", requireAppWrite, async (c) => {
  const a = checkStep(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  return write(c, `thanks.${a.step}`, a.id, null, "thanks", a, cleanThanks);
});

giving.post("/add", requireAppWrite, async (c) => {
  const a = checkAdd(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  const key = saveKey(c);
  return write(c, "thanks.add", a.donor, a.kind, "add", key ? { ...a, key } : a, () => ({ ok: true }));
});

giving.get("/rules", async (c) => {
  if (c.req.url.includes("?")) return bad(c);
  try {
    return c.json(cleanRules(await ask(c, "GET", "rules")));
  } catch (e) {
    return fail(c, e);
  }
});

giving.post("/rules", requireAppWrite, async (c) => {
  const a = checkRule(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  const key = saveKey(c);   // a new rule: a second press never adds a second one, which would thank everyone twice
  return write(c, "thanks.rule", a.id ?? null, `${a.kind}, ${a.active ? "on" : "off"}`, "rule", a.id || !key ? a : { ...a, key }, cleanRules);
});

giving.post("/sample", requireAppWrite, async (c) => {
  const a = checkSample(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  return write(c, "thanks.sample", null, null, "sample", a, () => ({ ok: true }));
});

giving.get("/saved", async (c) => {
  if (c.req.url.includes("?")) return bad(c);
  try {
    return c.json(cleanSaved(await ask(c, "GET", "saved")));
  } catch (e) {
    return fail(c, e);
  }
});

giving.post("/saved", requireAppWrite, async (c) => {
  const a = checkSaved(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  const what = "removed" in a ? (a.removed ? "taken off" : "put back") : a.id ? "changed" : "added";
  return write(c, "thanks.saved", a.id ?? null, what, "saved", a.id ? a : { ...a, key: saveKey(c) }, cleanSaved);
});

giving.post("/note", requireAppWrite, async (c) => {
  const a = checkNote(await jsonObject(c));
  if (isBad(a)) return bad(c, a.error);
  return write(c, "thanks.note", a.donor, null, "note", { ...a, key: saveKey(c) }, cleanThanks);
});
