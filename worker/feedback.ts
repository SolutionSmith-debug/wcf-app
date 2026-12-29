// Feedback from the Team Room (/api/feedback; Seth, Dec 29 2026: "a feedback tab where people can submit a bug report, feedback, or
// suggestions", "for all users"). Members send theirs through member-feedback.ts. Records live in Salesforce only (WCF_AppFeedback).
//
//   GET  /                 what this person sent, and whether they read everyone's
//   POST /                 send one (X-WCF-Save: the key of this press)
//   GET  /all/open|closed  what everyone sent, members and staff (any admin; Salesforce decides who that is)
//   POST /:id {was, state} where one stands now (any admin)
//
// Several people can share one Salesforce login. What each of them sent is told apart by the activity log, as in staff-names.ts, so
// nobody finds a colleague's words under "What you sent". The log gets the step and the record: never the words, the page or the kind.
// Never an agent tool, no export, and nothing here is deleted.

import { Hono } from "hono";
import {
  FEEDBACK_MAX as MAX, feedbackProblems, isFeedbackKind, isFeedbackState, type FeedbackItem, type FeedbackKind, type FeedbackList, type FeedbackSend, type SentFeedback, type StaffFeedback,
} from "../src/lib/feedback";
import { useMock } from "./data";
import { sampleAll, sampleMove, sampleStaffMine, sampleStaffSend } from "./feedback-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { details, line, list } from "./member-events";
import { deviceLabel } from "./member-store";
import { SalesforceError, apex } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const feedback = new Hono<{ Bindings: Env; Variables: Vars }>();
feedback.use("*", requireSession);

const PATH = "/feedback";
/** Salesforce's reasons, passed on so the page can say them. */
const REASONS = ["enough", "changed"];
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const time = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T/.test(x) && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : 0);
const mock = (c: C) => useMock(c.env, c.req.url);

// ── shared with the member side ──────────────────────────────────────────────

const has = (b: Raw, keys: string[]) => Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));
/** What the form may send, or null. Both sides send the same three things and nothing else. */
export function cleanFeedback(b: Raw | null): FeedbackSend | null {
  if (!b || !has(b, ["kind", "about", "text"]) || !isFeedbackKind(b.kind) || typeof b.text !== "string" || b.text.length > MAX.text) return null;
  if (b.about !== null && (typeof b.about !== "string" || b.about.length > MAX.about)) return null;
  const f = { kind: b.kind, about: line(b.about, MAX.about) || null, text: details(b.text, MAX.text) ?? "" };
  return Object.keys(feedbackProblems(f)).length ? null : f;
}
/** What someone is on, for a bug report only: "Safari on iPhone", never the browser's whole string. */
export const deviceFor = (kind: FeedbackKind, agent: string | undefined): string | null => (kind === "bug" ? deviceLabel(agent).slice(0, MAX.device) : null);
/** One a person sent, as they see it. Its Id stays in the Worker. */
export function shapeSent(x: unknown): { id: string; sent: SentFeedback } | null {
  const o = obj(x), id = rid(o.id), on = time(o.on), text = details(o.text, MAX.text);
  return id && on && text && isFeedbackKind(o.kind) && isFeedbackState(o.state) ? { id, sent: { kind: o.kind, about: line(o.about, MAX.about) || null, text, state: o.state, on } } : null;
}

function shapeItem(x: unknown): FeedbackItem | null {
  const o = obj(x), s = shapeSent(x);
  return s && {
    ...s.sent, id: s.id, device: line(o.device, MAX.device) || null, member: o.member === true, personId: rid(o.personId), person: line(o.person, 121) || null,
    by: line(o.by, 121) || null, changedOn: time(o.changedOn), changedBy: line(o.changedBy, 121) || null,
  };
}

// ── what this person sent ────────────────────────────────────────────────────

/** Under a shared login, only what this person sent: the log has their name beside the record. */
async function mineOf(c: C, raw: unknown): Promise<StaffFeedback> {
  const o = obj(raw), s = c.get("session");
  if (!Array.isArray(o.mine)) throw new SalesforceError("upstream", "could not read the feedback");
  const all = list(o.mine).flatMap((x) => shapeSent(x) ?? []), more = count(o.more), admin = o.admin === true;
  if (!s.profileId) return { admin, mine: all.map((x) => x.sent), more };
  const theirs = new Set((await c.env.DB.prepare("SELECT DISTINCT record_id FROM audit_log WHERE sf_user_id = ? AND actor_name = ? AND action = 'feedback.send' AND outcome = 'ok' AND record_id IS NOT NULL")
    .bind(s.sfUserId, s.displayName).all<{ record_id: string }>()).results.map((r) => r.record_id));
  const mine = all.filter((x) => theirs.has(x.id)).map((x) => x.sent);
  return { admin, mine, more: more ? Math.max(0, theirs.size - mine.length) : 0 };
}

feedback.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await mineOf(c, mock(c) ? sampleStaffMine() : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/mine`)));
  } catch (e) {
    return handleSfError(c, e);
  }
});

const log = (c: C, step: "send" | "state", outcome: "ok" | "denied" | "error", recordId: string | null, detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `feedback.${step}`, recordId, outcome, detail });
};
async function refused(c: C, step: "send" | "state", recordId: string | null, e: unknown) {
  const code = e instanceof SalesforceError ? e.apexCode ?? e.code : "error";
  await log(c, step, e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", recordId, code);
  return REASONS.includes(code) ? c.json({ error: code }, 409) : handleSfError(c, e);
}

feedback.post("/", requireAppWrite, async (c) => {
  const f = cleanFeedback(await jsonObject(c)), key = saveKey(c), s = c.get("session");
  if (!f || !key) return c.json({ error: "bad_request" }, 400);
  const body = { ...f, device: deviceFor(f.kind, c.req.header("User-Agent")) };
  let raw: Raw;
  try {
    raw = obj(mock(c) ? sampleOnce(`feedback:${s.sfUserId}`, key, () => sampleStaffSend(body)) : await apex<unknown>(c.env, s, "POST", `${PATH}/send`, undefined, { ...body, key }));
  } catch (e) {
    return refused(c, "send", null, e);
  }
  // First, because the list below goes by it.
  await log(c, "send", "ok", rid(raw.id));
  try {
    return c.json(await mineOf(c, raw));
  } catch (e) {
    return handleSfError(c, e);
  }
});

// ── what everyone sent (any admin) ───────────────────────────────────────────

feedback.get("/all/:show", async (c) => {
  const show = c.req.param("show");
  if ((show !== "open" && show !== "closed") || c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  try {
    const o = obj(mock(c) ? sampleAll(show) : await apex<unknown>(c.env, c.get("session"), "GET", `${PATH}/all`, { show }));
    if (!Array.isArray(o.items)) throw new SalesforceError("upstream", "could not read the feedback");
    return c.json({ show, items: list(o.items).flatMap((x) => shapeItem(x) ?? []), more: count(o.more) } satisfies FeedbackList);
  } catch (e) {
    return handleSfError(c, e);
  }
});

feedback.post("/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!validId(c, id) || !b || !has(b, ["was", "state"]) || !isFeedbackState(b.was) || !isFeedbackState(b.state) || b.was === b.state) return c.json({ error: "bad_request" }, 400);
  let item: FeedbackItem | null;
  try {
    item = shapeItem(obj(mock(c) ? sampleMove(id, b.was, b.state) : await apex<unknown>(c.env, c.get("session"), "POST", `${PATH}/state`, undefined, { id, was: b.was, state: b.state })).item);
    if (!item) throw new SalesforceError("upstream", "could not read the feedback");
  } catch (e) {
    return refused(c, "state", id, e);
  }
  await log(c, "state", "ok", id, item.state);
  return c.json(item);
});
