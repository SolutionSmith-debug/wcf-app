// The member community, for staff: /api/forum/*. The page is "Member community".
//
//   GET  /           settings, who moderates, and (moderators only) the posts waiting to be read and the spaces
//   POST /space      {kind, cohortId, before}          moderators: read one space, every thread whatever its state
//   POST /decide     {id, action: show | hide, reason} moderators: show a post, or take it down with a reason
//   POST /say        {kind, cohortId, parent, text}    moderators: post or reply as WCF
//   POST /settings   {open, posting, reviewFirst, holdWatched, supportNote, reportsToHide, watchPhrases}   super admins
//
// The Apex class WCF_AppForum decides everything, as the signed-in person. WHO moderates is whoever holds the
// Community moderator role (permission set WCF_Community_Moderator, given on the Staff access page): nobody is named
// here. HOW a worrying post is handled is the settings above, changed only by a super admin, because WCF has not
// decided either yet (A.J.'s review, Dec 21 2026). A watch phrase only puts a post in front of a moderator: nothing
// here scores a person, opens a follow-up or tells anyone by itself.
//
// Salesforce never sends who reported a post, and a moderator can't decide on a post they wrote as a participant.
// The activity log gets the action and its code (show, hide and why, post or reply, which settings are on): never a
// post's words, a watch phrase or a member's name. No AI agent tool reads or writes any of this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { communityOpen } from "./forum-switch";
import { sampleDecide, sampleOverview, sampleSay, sampleSettings, sampleSpace, SampleStop } from "./forum-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { OWN_RECORD, SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import {
  HELD_FOR, PAGE, PHRASES_MAX, POST_MAX, REPLY_MAX, cleanPhrase, cleanPostText, cleanSettings, isHideReason, isReportReason, isSpaceKind, isStaffStatus, queueOrder,
  type ForumOverview, type ForumSettings, type HideReason, type SpaceKind, type StaffCursor, type StaffPost, type StaffSpace, type StaffSpaceData, type StaffThread,
} from "../src/lib/forum";

export const forumStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
forumStaff.use("*", requireSession, async (c, next) => {
  if (Object.keys(c.req.queries()).length) return c.json({ error: "bad_request" }, 400);
  // Off = the Salesforce side may not be in this org yet, so nothing is asked of it.
  if (!communityOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

const BASE = "/services/apexrest/wcfappforum/v1";

// ── shaping Salesforce's answers, field by field ─────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const line = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "") || null;
const iso = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? Math.min(x, 1_000_000) : 0);
const isId = (x: unknown): x is string => typeof x === "string" && (isSfId(x) || isSampleId(x));
const cohortOf = (x: unknown): string | null | undefined => (x === null || x === undefined ? null : isId(x) ? x : undefined);

export function cleanStaffPost(x: unknown): StaffPost | null {
  const o = obj(x);
  const kind = isSpaceKind(o.kind) ? o.kind : null;
  const text = cleanPostText(o.text, POST_MAX);
  const at = iso(o.at);
  const cohortId = cohortOf(o.cohort);
  if (!isId(o.id) || !kind || !text || !at || !isStaffStatus(o.status) || cohortId === undefined) return null;
  const own = o.own === true;
  const a = obj(o.author);
  const author = isId(a.personId) ? { personId: a.personId, name: line(a.name, 120) ?? "Unnamed member" } : null;
  const d = obj(o.decided);
  const action = d.action === "show" || d.action === "hide" ? d.action : null;
  return {
    id: o.id, ref: line(o.ref, 20) ?? "", kind, cohortId, space: line(o.space, 120),
    replyTo: isId(o.replyTo) ? { id: o.replyTo, text: cleanPostText(o.replyToText, POST_MAX)?.slice(0, 300) ?? null } : null,
    author, postedBy: author ? null : line(o.postedBy, 120), text, at, status: o.status,
    // Nothing about how their own post was handled reaches a moderator who is also a participant.
    heldFor: own ? null : HELD_FOR.find((h) => h === o.heldFor) ?? null, watch: !own && o.watch === true,
    reports: own ? [] : list(o.reports).map(obj).flatMap((r) => (isReportReason(r.reason) ? [{ reason: r.reason, at: iso(r.at) }] : [])).slice(0, 50),
    decided: own || !action ? null : { action, by: line(d.by, 120), on: iso(d.on), reason: isHideReason(d.reason) ? d.reason : null },
    own,
  };
}

function cleanSpace(x: unknown): StaffSpace | null {
  const o = obj(x);
  const cohortId = cohortOf(o.cohort);
  if (!isSpaceKind(o.kind) || cohortId === undefined || (o.kind === "class") !== (cohortId !== null)) return null;
  return { kind: o.kind, cohortId, name: o.kind === "class" ? line(o.name, 120) ?? "Unnamed class" : null, posts: count(o.posts), lastPostOn: iso(o.lastPostOn) };
}

/** Settings as Salesforce holds them. Anything out of shape reads as the safest setting: closed, every post read first. */
function settingsFrom(x: unknown): ForumSettings {
  const o = obj(x);
  const n = typeof o.reportsToHide === "number" && Number.isInteger(o.reportsToHide) && o.reportsToHide >= 0 && o.reportsToHide <= 5 ? o.reportsToHide : 1;
  const phrases = [...new Set(list(o.watchPhrases).map(cleanPhrase).filter((p): p is string => p !== null))].slice(0, PHRASES_MAX);
  return {
    open: o.open === true, posting: o.posting !== false, reviewFirst: o.reviewFirst !== false, holdWatched: o.holdWatched !== false,
    supportNote: o.supportNote !== false, reportsToHide: n, watchPhrases: phrases,
  };
}

export function cleanOverview(x: unknown): ForumOverview {
  const o = obj(x);
  const moderator = o.moderator === true;
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(), canSet: o.canSet === true, moderator, settings: settingsFrom(o.settings), builtIn: o.builtIn === true,
    changedBy: line(o.changedBy, 120), changedOn: iso(o.changedOn),
    moderators: list(o.moderators).map((m) => line(m, 120)).filter((m): m is string => m !== null).slice(0, 200),
    queue: moderator ? list(o.queue).slice(0, 400).map(cleanStaffPost).filter((p): p is StaffPost => p !== null && !p.own).sort(queueOrder) : [],
    own: moderator ? count(o.own) : 0,
    spaces: moderator ? list(o.spaces).slice(0, 100).map(cleanSpace).filter((s): s is StaffSpace => s !== null) : [],
  };
}

const cursor = (x: unknown): StaffCursor | null => {
  const o = obj(x);
  return isId(o.id) && typeof o.at === "number" && Number.isSafeInteger(o.at) && o.at >= 0 ? { at: o.at, id: o.id } : null;
};

export function cleanSpaceData(x: unknown, asked: { kind: SpaceKind; cohortId: string | null }): StaffSpaceData {
  const o = obj(x);
  const threads = list(o.threads).slice(0, PAGE).flatMap((t): StaffThread[] => {
    const top = cleanStaffPost(t);
    // Only posts from the space that was asked for.
    if (!top || top.kind !== asked.kind || top.cohortId !== asked.cohortId) return [];
    const replies = list(obj(t).replies).slice(0, 2000).map(cleanStaffPost).filter((r): r is StaffPost => r !== null && r.kind === asked.kind && r.cohortId === asked.cohortId);
    return [{ ...top, replies }];
  });
  return { asOf: iso(o.asOf) ?? new Date().toISOString(), space: { ...asked, name: asked.kind === "class" ? line(obj(o.space).name, 120) : null }, threads, more: cursor(o.more) };
}

// ── what the page may send ───────────────────────────────────────────────────

const keysIn = (b: Record<string, unknown>, allowed: string[]): boolean => Object.keys(b).every((k) => allowed.includes(k));

/** A space named by the page: a class by its Id, or the graduates' space. */
function spaceIn(b: Record<string, unknown>): { kind: SpaceKind; cohortId: string | null } | null {
  const cohortId = cohortOf(b.cohortId);
  if (!isSpaceKind(b.kind) || cohortId === undefined || (b.kind === "class") !== (cohortId !== null)) return null;
  return { kind: b.kind, cohortId };
}

export interface Decision { id: string; action: "show" | "hide"; reason: HideReason | null }
export function checkDecision(b: Record<string, unknown> | null): Decision | null {
  if (!b || !keysIn(b, ["id", "action", "reason"]) || !isId(b.id)) return null;
  if (b.action === "show") return b.reason === undefined || b.reason === null ? { id: b.id, action: "show", reason: null } : null;
  return b.action === "hide" && isHideReason(b.reason) ? { id: b.id, action: "hide", reason: b.reason } : null;
}

// ── Salesforce, or the sample community on localhost ─────────────────────────

const REFUSALS = ["no_moderator", "gone"] as const;
type Refusal = (typeof REFUSALS)[number];
class Refused extends Error {
  constructor(readonly code: Refusal | "bad_text") {
    super(code);
  }
}

async function ask(c: C, method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<unknown> {
  if (!useMock(c.env, c.req.url)) {
    try {
      return await apex<unknown>(c.env, c.get("session"), method, path, undefined, body, BASE);
    } catch (e) {
      if (e instanceof SalesforceError) {
        if (e.message.endsWith("409") && REFUSALS.some((r) => r === e.apexCode)) throw new Refused(e.apexCode as Refusal);
        if (e.code === "bad_request" && e.apexCode === "bad_text") throw new Refused("bad_text");
      }
      throw e;
    }
  }
  const by = c.get("session").displayName;
  try {
    if (path === "/overview") return sampleOverview();
    const b = body ?? {};
    if (path === "/space") return sampleSpace(b as Parameters<typeof sampleSpace>[0]);
    if (path === "/decide") return sampleDecide(b as Parameters<typeof sampleDecide>[0], by);
    if (path === "/say") return sampleSay(b as Parameters<typeof sampleSay>[0], by);
    return sampleSettings(b as unknown as ForumSettings, by);
  } catch (e) {
    if (!(e instanceof SampleStop)) throw e;
    if (e.status === 409 && REFUSALS.some((r) => r === e.code)) throw new Refused(e.code as Refusal);
    throw new SalesforceError(e.status === 404 ? "not_found" : e.status === 403 ? "forbidden" : "bad_request", e.code);
  }
}

function trouble(c: C, e: unknown) {
  if (e instanceof Refused) return c.json({ error: e.code }, e.code === "bad_text" ? 400 : 409);
  return handleSfError(c, e);
}

const log = (c: C, action: string, outcome: "ok" | "denied" | "error", recordId: string | null, detail: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
};
const outcomeOf = (e: unknown): "denied" | "error" =>
  e instanceof Refused || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found")) ? "denied" : "error";
const whyOf = (e: unknown): string => (e instanceof Refused ? e.code : e instanceof SalesforceError ? (e.message === OWN_RECORD ? OWN_RECORD : e.code) : "error");

// ── routes ───────────────────────────────────────────────────────────────────

forumStaff.get("/", async (c) => {
  try {
    return c.json(cleanOverview(await ask(c, "GET", "/overview")));
  } catch (e) {
    return trouble(c, e);
  }
});

forumStaff.post("/space", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const space = b && keysIn(b, ["kind", "cohortId", "before"]) ? spaceIn(b) : null;
  const before = b?.before === undefined || b.before === null ? null : cursor(b.before);
  if (!b || !space || (b.before !== undefined && b.before !== null && !before)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(cleanSpaceData(await ask(c, "POST", "/space", { kind: space.kind, cohort: space.cohortId, before }), space));
  } catch (e) {
    return trouble(c, e);
  }
});

forumStaff.post("/decide", requireAppWrite, async (c) => {
  const v = checkDecision(await jsonObject(c));
  if (!v) return c.json({ error: "bad_request" }, 400);
  const what = v.action === "hide" ? `hide: ${v.reason}` : "show";
  try {
    const r = obj(await ask(c, "POST", "/decide", v.action === "hide" ? { post: v.id, action: v.action, reason: v.reason } : { post: v.id, action: v.action }));
    const post = cleanStaffPost(r.post);
    if (r.ok !== true || !post || post.id !== v.id) throw new SalesforceError("upstream", "decision answer did not match");
    await log(c, "forum.decide", "ok", v.id, what);
    return c.json({ ok: true, post });
  } catch (e) {
    await log(c, "forum.decide", outcomeOf(e), v.id, `${what} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

forumStaff.post("/say", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !keysIn(b, ["kind", "cohortId", "parent", "text"])) return c.json({ error: "bad_request" }, 400);
  const parent = b.parent === undefined || b.parent === null ? null : isId(b.parent) ? b.parent : undefined;
  const space = parent ? null : spaceIn(b);
  if (parent === undefined || (parent ? b.kind !== undefined || b.cohortId !== undefined : !space)) return c.json({ error: "bad_request" }, 400);
  const text = cleanPostText(b.text, parent ? REPLY_MAX : POST_MAX);
  if (!text) return c.json({ error: "bad_text" }, 400);
  const what = parent ? "reply" : "post";
  try {
    const r = obj(await ask(c, "POST", "/say", parent ? { parent, text } : { kind: space!.kind, cohort: space!.cohortId, text }));
    const post = cleanStaffPost(r.post);
    if (r.ok !== true || !post) throw new SalesforceError("upstream", "post answer did not match");
    await log(c, "forum.say", "ok", post.id, what); // never the words
    return c.json({ ok: true, post });
  } catch (e) {
    await log(c, "forum.say", outcomeOf(e), parent, `${what} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

forumStaff.post("/settings", requireAppWrite, async (c) => {
  const v = cleanSettings(await jsonObject(c));
  if (!v) return c.json({ error: "bad_request" }, 400);
  // Which switches are on, and how many phrases: never the phrases themselves.
  const on = (["open", "posting", "reviewFirst", "holdWatched", "supportNote"] as const).filter((k) => v[k]).join(", ") || "none";
  const what = `on: ${on}; reports to hide: ${v.reportsToHide}; phrases: ${v.watchPhrases.length}`;
  try {
    const data = cleanOverview(await ask(c, "POST", "/settings", { ...v }));
    await log(c, "forum.settings", "ok", null, what);
    return c.json({ ok: true, data });
  } catch (e) {
    await log(c, "forum.settings", outcomeOf(e), null, `${what} (${whyOf(e)})`);
    return trouble(c, e);
  }
});
