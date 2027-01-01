// One person, one record: /api/merge/*. Find records that may be the same person, put two side by side, ask for the
// merge, carry it out once it is approved, and undo it. Runs as the signed-in staff user through the Apex class
// WCF_AppMerge; every rule (what counts as a match, which record stays, who may approve, merge and undo, the copy kept
// from before) is enforced in Salesforce by WCF_PersonMerge. Two things only the app knows are added here: who has an
// app account (an account is bound to one record, so that record has to stay), and how long a merge may take.
//
// Never an agent tool. The activity log gets the step, the merge and the two record Ids: never names, contact details,
// the reason or what was picked.

import { Hono } from "hono";
import { accountStatus } from "./accounts";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { mockAskMerge, mockMergePerson, mockOneMerge, mockPair, mockRunMerge, mockUndoMerge } from "./merge-mock";
import {
  ASK_REASON_MAX, COUNTS, MERGE_STATES, NO_CONTACT, PICKS, REASON_MIN, REASONS, REFUSALS, UNDO_REASON_MAX, WARNINGS, WHY,
  type Compare, type MergeAsk, type MergeOne, type MergePair, type MergePerson, type MergeRow, type MergeSide, type Reason, type Refusal,
} from "./merge-types";
import { onlyFor } from "./my-track";
import { OWN_RECORD, SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { AccountStatus, Env, Vars } from "./types";

const BASE = "/services/apexrest/wcfmerge/v1";
/** A merge moves every attached record in one go. Salesforce itself allows a call like this two minutes. */
const MERGE_TIMEOUT_MS = 60_000;

export const merges = new Hono<{ Bindings: Env; Variables: Vars }>();
/** Two records side by side are a person's page twice over, so not for someone who only runs classes: they have no person pages. */
merges.use("*", requireSession, onlyFor((m) => m.track !== "facilitator"));

// ── shaping ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{4})$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^([a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?|(003|a0X)SAMPLE[0-9]{7})$/;
const HEX = /^[0-9a-f]{64}$/;

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const words = (x: unknown, max: number, len: number): string[] => (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (str(i, len) ? [str(i, len)!] : [])) : []);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? Math.min(x, 1_000_000) : 0);
const id = (x: unknown): string | null => (typeof x === "string" && ID.test(x) ? x : null);
const iso = (x: unknown): string | null => {
  if (typeof x !== "string" || !ISO.test(x)) return null;
  const d = new Date(x.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const pick = <T extends string>(x: unknown, from: readonly T[]): T | null => from.find((v) => v === x) ?? null;
const known = <T extends string>(x: unknown, from: readonly T[]): T[] => (Array.isArray(x) ? from.filter((v) => x.includes(v)) : []);
const wrong = (what: string): never => { throw new SalesforceError("upstream", `merge answer without ${what}`); };

export function shapePerson(raw: unknown, asked: string): MergePerson {
  const o = obj(raw) ?? {}, p = obj(o.person) ?? {};
  // Salesforce must have answered for the person asked about.
  if (p.id !== asked) return wrong("the right person");
  return {
    asOf: iso(o.asOf), person: { id: asked, name: str(p.name, 160) ?? "Unknown person" },
    matches: list(o.matches, 10).flatMap((m) => {
      const mid = id(m.id), why = known(m.why, WHY);
      return mid && mid !== asked && why.length ? [{
        id: mid, name: str(m.name, 160) ?? "Unknown person", added: ymd(m.added), source: str(m.source, 80), imported: m.imported === true, why,
        email: str(m.email, 160), phone: str(m.phone, 40), city: str(m.city, 120), status: str(m.status, 60),
      }] : [];
    }),
    more: count(o.more), lookalikes: count(o.lookalikes),
    merges: list(o.merges, 20).flatMap((m) => {
      const mid = id(m.id), state = pick(m.state, MERGE_STATES);
      return mid && state ? [{ id: mid, ref: str(m.ref, 20), state, kept: m.kept === true, otherName: str(m.otherName, 160) ?? "Unknown person", on: iso(m.on) }] : [];
    }),
  };
}

const shapeRows = (x: unknown): MergeRow[] => list(x, PICKS.length).flatMap((r) => {
  const key = pick(r.key, PICKS);
  return key ? [{ key, keep: str(r.keep, 400), gone: str(r.gone, 400), same: r.same === true, pick: r.pick === "gone" ? "gone" as const : "keep" as const }] : [];
});

function shapeSide(x: unknown, account: AccountStatus["state"]): MergeSide {
  const s = obj(x) ?? {}, n = obj(s.counts) ?? {};
  const sid = id(s.id) ?? wrong("a record");
  return {
    id: sid, name: str(s.name, 160) ?? "Unknown person", added: ymd(s.added), source: str(s.source, 80), imported: s.imported === true,
    status: str(s.status, 60), participation: str(s.participation, 60), consent: str(s.consent, 40), volunteer: str(s.volunteer, 60),
    noContact: known(s.noContact, NO_CONTACT), counts: Object.fromEntries(COUNTS.flatMap((k) => (count(n[k]) ? [[k, count(n[k])]] : []))), account,
  };
}

/** Salesforce's answer about a pair, with the app accounts taken into account. */
export function withAccounts(refusal: Refusal | null, keepReasons: Reason[], goneReasons: Reason[], keep: AccountStatus["state"], gone: AccountStatus["state"]) {
  const k = keep === "none" ? keepReasons : [...keepReasons, "app_account" as const];
  const g = gone === "none" ? goneReasons : [...goneReasons, "app_account" as const];
  let r = refusal;
  if (r === null || r === "keep_other" || r === "both_in_use") {
    r = keep !== "none" && gone !== "none" ? "both_accounts" : g.length === 0 ? null : k.length === 0 ? "keep_other" : "both_in_use";
  }
  return { refusal: r, keepReasons: k, goneReasons: g };
}

async function shapeCompare(env: Env, x: unknown): Promise<Compare> {
  const c = obj(x) ?? {};
  const keepId = id(obj(c.keep)?.id) ?? wrong("a record"), goneId = id(obj(c.gone)?.id) ?? wrong("a record");
  const [a, b] = await Promise.all([accountStatus(env, keepId), accountStatus(env, goneId)]);
  const refusal = c.refusal === null || c.refusal === undefined ? null : pick(c.refusal, REFUSALS) ?? wrong("a known refusal");
  return {
    keep: shapeSide(c.keep, a.state), gone: shapeSide(c.gone, b.state), rows: shapeRows(c.rows), why: known(c.why, WHY),
    ...withAccounts(refusal, known(c.keepReasons, REASONS), known(c.goneReasons, REASONS), a.state, b.state),
    openId: refusal === "already_asked" ? id(c.openId) : null,
    warnings: known(c.warnings, WARNINGS), carries: words(c.carries, 60, 80),
    seen: typeof c.seen === "string" && HEX.test(c.seen) ? c.seen : wrong("a fingerprint"),
  };
}

const shapeRule = (o: Record<string, unknown>) => ({
  open: o.open === true, decider: str(o.decider, 121), anyAdmin: o.anyAdmin === true, own: o.own === true, stuck: o.blocked !== null && o.blocked !== undefined,
});

async function shapePair(env: Env, raw: unknown, keep: string, gone: string): Promise<MergePair> {
  const o = obj(raw) ?? {};
  const compare = await shapeCompare(env, o.compare);
  if (compare.keep.id !== keep || compare.gone.id !== gone) return wrong("the right people");
  return { asOf: iso(o.asOf), state: "new", ...shapeRule(o), compare };
}

export async function shapeOne(env: Env, raw: unknown): Promise<MergeOne> {
  const o = obj(raw) ?? {}, r = obj(o.request), u = obj(o.undo);
  const mid = id(o.id), state = pick(o.state, MERGE_STATES), keepId = id(o.keepId);
  if (!mid || !state || state === "new" || !keepId) return wrong("a merge");
  const compare = obj(o.compare) ? await shapeCompare(env, o.compare) : null;
  return {
    asOf: iso(o.asOf), id: mid, ref: str(o.ref, 20), state, ...shapeRule(o),
    keepId, keepName: str(o.keepName, 160) ?? "Unknown person", goneId: state === "merged" ? null : id(o.goneId), goneName: str(o.goneName, 160) ?? "Unknown person",
    askedBy: str(o.askedBy, 121), askedOn: iso(o.askedOn), canMerge: o.canMerge === true && state === "approved", canUndo: o.canUndo === true && state === "merged",
    request: r && id(r.id) ? {
      id: id(r.id)!, ref: str(r.ref, 20), reason: str(r.reason, ASK_REASON_MAX), note: str(r.note, 2000), decidedBy: str(r.decidedBy, 121), decidedOn: iso(r.decidedOn), expiresOn: ymd(r.expiresOn),
    } : null,
    compare, changed: o.changed === true, rows: shapeRows(o.rows),
    moved: typeof o.moved === "number" ? count(o.moved) : null, notesFull: o.notesFull === true, mergedOn: iso(o.mergedOn), mergedBy: str(o.mergedBy, 121),
    undo: u ? {
      on: iso(u.on), by: str(u.by, 121), reason: str(u.reason, UNDO_REASON_MAX), moved: count(u.moved), remade: u.remade === true,
      left: list(u.left, 40).flatMap((x) => (str(x.what, 80) && count(x.count) ? [{ what: str(x.what, 80)!, count: count(x.count) }] : [])),
      kept: words(u.kept, 60, 80), notFilled: words(u.notFilled, 60, 80),
    } : null,
  };
}

// ── input ────────────────────────────────────────────────────────────────────

/** The reason as one line, or null when it is too short or too long to say why. */
function readReason(x: unknown, max: number): string | null {
  if (typeof x !== "string" || x.length > max + 200) return null;
  const s = x.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return s.length >= REASON_MIN && s.length <= max ? s : null;
}

export function readMergeAsk(c: C, b: Record<string, unknown> | null): MergeAsk | "bad_request" | "reason_required" {
  if (!b || Object.keys(b).some((k) => !["keep", "gone", "picks", "reason", "seen"].includes(k))) return "bad_request";
  if (typeof b.keep !== "string" || typeof b.gone !== "string" || !validId(c, b.keep) || !validId(c, b.gone) || b.keep === b.gone) return "bad_request";
  // The long form only: app accounts are looked up by it.
  if (b.keep.length === 15 || b.gone.length === 15) return "bad_request";
  if (typeof b.seen !== "string" || !HEX.test(b.seen)) return "bad_request";
  const raw = b.picks === undefined ? {} : obj(b.picks);
  if (!raw) return "bad_request";
  const picks: MergeAsk["picks"] = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = pick(k, PICKS), side = pick(v, ["keep", "gone"] as const);
    if (!key || !side) return "bad_request";
    picks[key] = side;
  }
  const reason = readReason(b.reason, ASK_REASON_MAX);
  return reason ? { keep: b.keep, gone: b.gone, picks, reason, seen: b.seen } : "reason_required";
}

// ── routes ───────────────────────────────────────────────────────────────────

const mock = (c: C) => useMock(c.env, c.req.url);
const sf = (c: C, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown, timeout?: number) =>
  apex<unknown>(c.env, c.get("session"), method, path, query, body, BASE, timeout);

const log = (c: C, action: string, recordId: string | undefined, outcome: "ok" | "denied" | "error", detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
};
const codeOf = (e: unknown): string => (e instanceof SalesforceError ? (e.apexCode ?? e.code) : e instanceof Error && e.name === "TimeoutError" ? "timeout" : "error");

/** A refusal by one of Salesforce's rules goes back as its code ("changed_since"), so the app can say why in plain words. */
async function answerError(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "bad_request" && e.apexCode) return c.json({ error: e.apexCode }, 400);
  if (e instanceof SalesforceError && e.code === "forbidden" && e.apexCode === "not_yours") return c.json({ error: "not_yours" }, 403);
  return handleSfError(c, e);
}
async function lookError(c: C, recordId: string, e: unknown) {
  if (e instanceof SalesforceError && e.message === OWN_RECORD) await log(c, "merge.view", recordId, "denied", OWN_RECORD);
  return answerError(c, e);
}
const plainUrl = (c: C) => !c.req.url.includes("?");

/** Other records that may be this person, and the merges this record was in. */
merges.get("/person/:id", async (c) => {
  const pid = c.req.param("id");
  if (!validId(c, pid) || !plainUrl(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapePerson(mock(c) ? mockMergePerson(pid) : await sf(c, "GET", "/person", { id: pid }), pid));
  } catch (e) {
    return lookError(c, pid, e);
  }
});

/** Two records side by side: "keep" stays, "gone" is the one merged into it. */
merges.get("/pair/:keep/:gone", async (c) => {
  const keep = c.req.param("keep"), gone = c.req.param("gone");
  if (!validId(c, keep) || !validId(c, gone) || !plainUrl(c)) return c.json({ error: "bad_request" }, 400);
  if (keep === gone) return c.json({ error: "same_record" }, 400);
  try {
    return c.json(await shapePair(c.env, mock(c) ? mockPair(keep, gone) : await sf(c, "GET", "/pair", { keep, gone }), keep, gone));
  } catch (e) {
    return lookError(c, keep, e);
  }
});

const readOne = async (c: C, mid: string): Promise<MergeOne> => {
  const m = await shapeOne(c.env, mock(c) ? mockOneMerge(c.get("session").displayName, mid) : await sf(c, "GET", "/one", { id: mid }));
  return m.id === mid || mid.length === 15 ? m : wrong("the right merge");
};

/** Send the approval request for one pair. Nothing is merged. */
merges.post("/ask", requireAppWrite, async (c) => {
  const ask = readMergeAsk(c, await jsonObject(c));
  if (typeof ask === "string") return c.json({ error: ask }, 400);
  try {
    // The account rule first: Salesforce doesn't know about accounts, so it can't refuse for one.
    const [a, b] = await Promise.all([accountStatus(c.env, ask.keep), accountStatus(c.env, ask.gone)]);
    if (b.state !== "none") {
      const error = a.state !== "none" ? "both_accounts" : "keep_other";
      await log(c, "merge.ask", ask.keep, "error", error);
      return c.json({ error }, 400);
    }
    const m = await shapeOne(c.env, mock(c) ? mockAskMerge(c.get("session").displayName, ask) : await sf(c, "POST", "/ask", undefined, ask));
    await log(c, "merge.ask", m.id, "ok", `${ask.gone} into ${ask.keep}`);
    return c.json(m);
  } catch (e) {
    await log(c, "merge.ask", ask.keep, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", codeOf(e));
    return answerError(c, e);
  }
});

merges.get("/:id", async (c) => {
  const mid = c.req.param("id");
  if (!validId(c, mid) || !plainUrl(c)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await readOne(c, mid));
  } catch (e) {
    return lookError(c, mid, e);
  }
});

/** Carry out an approved merge. */
merges.post("/:id/run", requireAppWrite, async (c) => {
  const mid = c.req.param("id");
  const b = await jsonObject(c);
  if (!validId(c, mid) || !b || Object.keys(b).length) return c.json({ error: "bad_request" }, 400);
  try {
    // An account may have been opened, or an invitation sent, since the merge was approved.
    const before = await readOne(c, mid);
    if (before.state === "approved" && !before.compare) return wrong("the two records");
    if (before.compare?.refusal) {
      await log(c, "merge.run", mid, "error", before.compare.refusal);
      return c.json({ error: before.compare.refusal }, 400);
    }
    const m = await shapeOne(c.env, mock(c) ? mockRunMerge(c.get("session").displayName, mid) : await sf(c, "POST", "/run", undefined, { id: mid }, MERGE_TIMEOUT_MS));
    if (m.id !== before.id || m.state !== "merged") return wrong("the merge");
    await log(c, "merge.run", mid, "ok", `${before.goneId ?? ""} into ${before.keepId}`);
    return c.json(m);
  } catch (e) {
    await log(c, "merge.run", mid, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", codeOf(e));
    return answerError(c, e);
  }
});

/** Take a merge back: the other person returns with what was attached to them. */
merges.post("/:id/undo", requireAppWrite, async (c) => {
  const mid = c.req.param("id");
  const b = await jsonObject(c);
  if (!validId(c, mid) || !b || Object.keys(b).some((k) => k !== "reason")) return c.json({ error: "bad_request" }, 400);
  const reason = readReason(b.reason, UNDO_REASON_MAX);
  if (!reason) return c.json({ error: "reason_required" }, 400);
  try {
    const m = await shapeOne(c.env, mock(c) ? mockUndoMerge(c.get("session").displayName, mid, reason) : await sf(c, "POST", "/undo", undefined, { id: mid, reason }, MERGE_TIMEOUT_MS));
    await log(c, "merge.undo", mid, "ok", m.goneId ?? undefined);
    return c.json(m);
  } catch (e) {
    await log(c, "merge.undo", mid, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", codeOf(e));
    return answerError(c, e);
  }
});
