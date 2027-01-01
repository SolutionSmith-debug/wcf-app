// Staff approvals: /api/approvals/*. Ask for an approval, decide one, take one back, record that the approved
// action was done. Runs as the signed-in staff user through the Apex class WCF_AppApprovals ("with sharing",
// USER_MODE); every rule (an admin decides their own request alone, nobody else their own, the alternate, a second person, the amount limit, sending to the
// board, expiry) is enforced in Salesforce by WCF_Approvals whichever way a record changes. The activity log keeps
// what happened (asked, approved, refused) but never the words of a request or a decision note.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { sampleOnce, saveKey } from "./save-key";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { mockAsk, mockDecide, mockDone, mockQueue, mockWithdraw } from "./approvals-mock";
import {
  APPROVAL_STATUSES, APPROVAL_TYPES, ASK_LIMITS, BLOCKED, REQUIRED, SECOND_REVIEW,
  type ApprovalAsk, type ApprovalQueue, type ApprovalRequest, type ApprovalRule,
} from "./approvals-types";
import type { Env, Vars } from "./types";

const BASE = "/services/apexrest/wcfapprovals/v1";

export const approvals = new Hono<{ Bindings: Env; Variables: Vars }>();
approvals.use("*", requireSession);

// ── shaping ──────────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{4})$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^a0XSAMPLE[0-9]{7}$/;

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).flatMap((i) => (obj(i) ? [obj(i)!] : [])) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const num = (x: unknown, min: number, max: number): number | null => (typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? x : null);
const id = (x: unknown): string | null => (typeof x === "string" && (ID.test(x) || SAMPLE_ID.test(x)) ? x : null);
/** Salesforce sends datetimes as 2026-12-21T15:04:05.000+0000; the app gets them as ISO in UTC. */
const iso = (x: unknown): string | null => {
  if (typeof x !== "string" || !ISO.test(x)) return null;
  const d = new Date(x.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const pick = <T extends string>(x: unknown, from: readonly T[]): T | null => from.find((v) => v === x) ?? null;

function shapeRule(t: Record<string, unknown>): ApprovalRule | null {
  const key = pick(t.key, APPROVAL_TYPES), label = str(t.label, 40);
  if (!key || !label) return null;
  return {
    key, label, open: t.open === true,
    approver: str(t.approver, 121), alternate: str(t.alternate, 121), anyAdmin: t.anyAdmin === true,
    secondReview: pick(t.secondReview, SECOND_REVIEW), secondApprover: str(t.secondApprover, 121),
    maxAmount: num(t.maxAmount, 0, 1e9), days: num(t.days, 1, 365),
    status: pick(t.status, ["Recommended", "Ratified"] as const), basis: str(t.basis, 255), requirements: str(t.requirements, 2000),
  };
}

export function shapeRequest(r: Record<string, unknown>): ApprovalRequest | null {
  const rid = id(r.id), type = pick(r.type, APPROVAL_TYPES), status = pick(r.status, APPROVAL_STATUSES), title = str(r.title, ASK_LIMITS.title);
  if (!rid || !type || !status || !title) return null;
  const part = pick(r.part, ["approver", "second"] as const);
  return {
    id: rid, ref: str(r.ref, 20), type, status, title,
    reason: str(r.reason, ASK_LIMITS.reason), before: str(r.before, ASK_LIMITS.before), after: str(r.after, ASK_LIMITS.after),
    touches: num(r.touches, 0, 1e7), audience: str(r.audience, 255), purpose: str(r.purpose, 255), scope: str(r.scope, 255),
    delivery: str(r.delivery, 255), clinical: r.clinical === true, evidence: str(r.evidence, 255), recovery: str(r.recovery, 255),
    amount: num(r.amount, 0, 1e9),
    requestedBy: str(r.requestedBy, 121), requestedOn: iso(r.requestedOn), mine: r.mine === true,
    approvals: list(r.approvals, 2).flatMap((a) => {
      const p = pick(a.part, ["approver", "second"] as const);
      return p ? [{ part: p, by: str(a.by, 121), on: iso(a.on) }] : [];
    }),
    needsSecond: r.needsSecond === true,
    decidedBy: str(r.decidedBy, 121), decidedOn: iso(r.decidedOn), note: str(r.note, ASK_LIMITS.note),
    expiresOn: ymd(r.expiresOn), doneOn: iso(r.doneOn), doneBy: str(r.doneBy, 121), doneEvidence: str(r.doneEvidence, 255),
    boardItemId: id(r.boardItemId), mergeId: id(r.mergeId),
    blocked: pick(r.blocked, BLOCKED), overLimit: r.overLimit === true,
    part, canDecide: r.canDecide === true && part !== null, canRefer: r.canRefer === true && part !== null, needsYes: r.needsYes === true && part !== null,
    canWithdraw: r.canWithdraw === true, canMarkDone: r.canMarkDone === true,
  };
}

export function shapeQueue(raw: unknown): ApprovalQueue {
  const o = obj(raw) ?? {};
  return {
    asOf: iso(o.asOf),
    rules: list(o.types, APPROVAL_TYPES.length).flatMap((t) => (shapeRule(t) ? [shapeRule(t)!] : [])),
    requests: list(o.requests, 300).flatMap((r) => (shapeRequest(r) ? [shapeRequest(r)!] : [])),
    missing: num(o.missing, 0, 1e7) ?? 0,
  };
}

function oneRequest(raw: unknown): ApprovalRequest {
  const r = shapeRequest(obj(raw) ?? {});
  if (!r) throw new SalesforceError("upstream", "request answer without a request");
  return r;
}

// ── input ────────────────────────────────────────────────────────────────────

const TEXT_KEYS = ["before", "after", "audience", "purpose", "scope", "delivery", "evidence", "recovery"] as const;

/** A new request, checked field by field. Anything else in the body is refused. */
export function readAsk(b: Record<string, unknown> | null): ApprovalAsk | "bad_request" | "missing_fields" {
  if (!b) return "bad_request";
  const allowed = new Set<string>(["type", "title", "reason", "touches", "clinical", "amount", ...TEXT_KEYS]);
  if (Object.keys(b).some((k) => !allowed.has(k))) return "bad_request";
  const type = pick(b.type, APPROVAL_TYPES);
  if (!type) return "bad_request";
  const text = (k: keyof typeof ASK_LIMITS): string | null | "bad" => {
    const v = b[k];
    if (v === undefined || v === null || v === "") return null;
    if (typeof v !== "string" || v.length > ASK_LIMITS[k]) return "bad";
    return v.trim() || null;
  };
  const ask: ApprovalAsk = { type, title: "", reason: "" };
  for (const k of ["title", "reason", ...TEXT_KEYS] as const) {
    const v = text(k);
    if (v === "bad") return "bad_request";
    (ask as unknown as Record<string, unknown>)[k] = v;
  }
  if (b.touches !== undefined && b.touches !== null) {
    if (typeof b.touches !== "number" || !Number.isInteger(b.touches) || b.touches < 0 || b.touches > 1_000_000) return "bad_request";
    ask.touches = b.touches;
  }
  if (b.amount !== undefined && b.amount !== null) {
    // Dollars and whole cents. Checked as written to two places: a computer holds 19.99 x 100 as 1998.9999999999998, so multiplying refused real amounts.
    if (typeof b.amount !== "number" || !(b.amount > 0) || b.amount > 10_000_000 || Number(b.amount.toFixed(2)) !== b.amount) return "bad_request";
    ask.amount = b.amount;
  }
  if (b.clinical !== undefined && typeof b.clinical !== "boolean") return "bad_request";
  ask.clinical = b.clinical === true;
  if (!ask.title || !ask.reason) return "missing_fields";
  for (const k of REQUIRED[type]) if (ask[k] === null || ask[k] === undefined) return "missing_fields";
  return ask;
}

// ── routes ───────────────────────────────────────────────────────────────────

const mock = (c: C) => useMock(c.env, c.req.url);
const sf = <T,>(c: C, method: "GET" | "POST", path: string, body?: unknown) => apex<T>(c.env, c.get("session"), method, path, undefined, body, BASE);

/** A refusal by one of Salesforce's rules goes back as its code ("own_request"), so the app can say why in plain words. */
async function answerError(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "bad_request" && e.apexCode) return c.json({ error: e.apexCode }, 400);
  return handleSfError(c, e);
}

function logger(c: C, action: string, recordId?: string) {
  const s = c.get("session");
  return (outcome: "ok" | "error", detail?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
}

/** The authority table and every request this user can see. */
approvals.get("/", async (c) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(shapeQueue(mock(c) ? mockQueue(c.get("session").displayName) : await sf(c, "GET", "/queue")));
  } catch (e) {
    return answerError(c, e);
  }
});

approvals.post("/request", requireAppWrite, async (c) => {
  const ask = readAsk(await jsonObject(c)), key = saveKey(c), me = c.get("session").displayName;
  if (typeof ask === "string") return c.json({ error: ask }, 400);
  const log = logger(c, "approvals.request");
  try {
    const r = oneRequest(mock(c) ? sampleOnce(`approval:${me}`, key, () => mockAsk(me, ask)) : await sf(c, "POST", "/request", key ? { ...ask, saveKey: key } : ask));
    await audit(c.env, { sfUserId: c.get("session").sfUserId, actorName: c.get("session").displayName, action: "approvals.request", recordId: r.id, outcome: "ok", detail: ask.type });
    return c.json(r);
  } catch (e) {
    await log("error", e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return answerError(c, e);
  }
});

const DECISIONS = ["approve", "decline", "board"] as const;

approvals.post("/:id/decide", requireAppWrite, async (c) => {
  const rid = c.req.param("id");
  const b = await jsonObject(c);
  const decision = pick(b?.decision, DECISIONS);
  const note = b?.note === undefined || b?.note === null ? null : typeof b.note === "string" && b.note.length <= ASK_LIMITS.note ? b.note.trim() || null : undefined;
  if (!validId(c, rid) || !b || !decision || note === undefined || Object.keys(b).some((k) => k !== "decision" && k !== "note")) {
    return c.json({ error: "bad_request" }, 400);
  }
  if (decision !== "approve" && !note) return c.json({ error: "note_required" }, 400);
  const log = logger(c, "approvals.decide", rid);
  try {
    const r = oneRequest(mock(c) ? mockDecide(c.get("session").displayName, rid, decision, note) : await sf(c, "POST", "/decide", { id: rid, decision, note }));
    await log("ok", decision);
    return c.json(r);
  } catch (e) {
    await log("error", `${decision}: ${e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error"}`);
    return answerError(c, e);
  }
});

approvals.post("/:id/withdraw", requireAppWrite, async (c) => {
  const rid = c.req.param("id");
  const b = await jsonObject(c);
  if (!validId(c, rid) || !b || Object.keys(b).length) return c.json({ error: "bad_request" }, 400);
  const log = logger(c, "approvals.withdraw", rid);
  try {
    const r = oneRequest(mock(c) ? mockWithdraw(c.get("session").displayName, rid) : await sf(c, "POST", "/withdraw", { id: rid }));
    await log("ok");
    return c.json(r);
  } catch (e) {
    await log("error", e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return answerError(c, e);
  }
});

approvals.post("/:id/done", requireAppWrite, async (c) => {
  const rid = c.req.param("id");
  const b = await jsonObject(c);
  const evidence = typeof b?.evidence === "string" && b.evidence.length <= ASK_LIMITS.doneEvidence ? b.evidence.trim() : "";
  if (!validId(c, rid) || !b || Object.keys(b).some((k) => k !== "evidence")) return c.json({ error: "bad_request" }, 400);
  if (!evidence) return c.json({ error: "evidence_required" }, 400);
  const log = logger(c, "approvals.done", rid);
  try {
    const r = oneRequest(mock(c) ? mockDone(c.get("session").displayName, rid, evidence) : await sf(c, "POST", "/done", { id: rid, evidence }));
    await log("ok");
    return c.json(r);
  } catch (e) {
    await log("error", e instanceof SalesforceError ? (e.apexCode ?? e.code) : "error");
    return answerError(c, e);
  }
});
