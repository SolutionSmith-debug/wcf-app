// The member community, for staff: /api/forum/*. The page is "Member community".
//
//   GET  /           settings, who moderates, and (moderators only) the posts waiting to be read, the private messages
//                    members have reported, the spaces, and the topics and groups
//   GET  /photo/:id  moderators: the photo on a post
//   POST /space      {kind, cohortId, groupId, before}   moderators: read one space, every thread whatever its state
//   POST /decide     {id, action: show | hide, reason}   moderators: show a post, or take it down with a reason
//   POST /writer     {id}                                moderators: who wrote a post on the board, one at a time; each look is logged
//   POST /message    {id, action: leave | hide, reason}  moderators: a reported private message
//   POST /say        {kind, cohortId, groupId, topic, parent, text}   moderators: post or reply as WCF, and with a post maybe a
//                    title, a photo, and in "From WCF" a spotlight or a reward (WcfExtras). Videos: worker/forum-video.ts
//   POST /coach      {id, on}                            moderators: name a class coach, or take that back
//   POST /group      {id, kind, name, about, active}     moderators: add, change, close or reopen a topic or a group
//   POST /settings   every setting at once (SETTING_KEYS)   super admins
//
// The Apex class WCF_AppForum decides everything, as the signed-in person. WHO moderates is whoever holds the
// Community moderator role (permission set WCF_Community_Moderator, given on the Staff access page): nobody is named
// here. HOW a worrying post is handled is the settings above, changed only by a super admin, because WCF has not
// decided either yet (A.J.'s review, Dec 21 2026). A watch phrase only puts a post in front of a moderator: nothing
// here scores a person, opens a follow-up or tells anyone by itself.
//
// PRIVATE MESSAGES reach a moderator only when one of the two people reported one: that message and the few before it
// (REPORT_CONTEXT). There is no route here to a conversation, and none may be added: members were told so before they
// wrote (src/lib/messages.ts). Each look at a reported message is written to the activity log.
//
// A POST ON THE BOARD comes without its writer (nameless): it was posted to show no name, and a moderator can read and decide
// on it without one. When they need it they ask for that post alone, and the activity log says they looked: never the name.
//
// A POST ABOUT A PERSON waits until that person has said yes in the app (WCF_ForumFeatures). No moderator can show it without that:
// this answers needs_yes.
//
// Salesforce never sends who reported a post, and a moderator can't decide on a post they wrote as a participant or a
// conversation they are part of. The activity log gets the action and its code (show, hide and why, post or reply,
// which settings are on): never a post's or message's words, a watch phrase, a group's name or a member's name. No AI agent tool reads or writes any of this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { communityOpen } from "./forum-switch";
import { samplePicture, sampleStaff, SampleStop } from "./forum-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SAMPLE_JPEG, isPhotoId, photoField, picture, pictureFrom } from "./photo-data";
import { OWN_RECORD, SalesforceError, apex, apexFile } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import {
  ABOUT_MAX, ALT_MAX, DOG_MAX, FEATURES, GIFT_MAX, GROUP_NAME_MAX, HELD_FOR, PAGE, PHRASES_MAX, POST_MAX, REPLY_MAX, SETTING_FLAGS, TITLE_MAX, cleanLine, cleanPhrase, cleanPostText,
  cleanSettings, extrasProblem, isHideReason, isMonth, isOnlyOne, isReportReason, isSpaceKind, isStaffStatus, messageOrder, queueOrder,
  type Coach, type ForumOverview, type ForumSettings, type HideReason, type SpaceKey, type StaffCard, type StaffCursor, type StaffGroup, type StaffMessage, type StaffMessageLine, type StaffPost,
  type StaffSpace, type StaffSpaceData, type StaffThread, type WcfExtras,
} from "../src/lib/forum";
import { readShared } from "../src/lib/member-workouts";
import { MESSAGE_MAX, REPORT_CONTEXT } from "../src/lib/messages";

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
const idOrNull = (x: unknown): string | null | undefined => (x === null || x === undefined ? null : isId(x) ? x : undefined);
/** A space named by its kind and the one Id that goes with it: a class, a group, or neither for the rest. */
function spaceKey(kind: unknown, cohort: unknown, group: unknown): SpaceKey | null {
  const cohortId = idOrNull(cohort), groupId = idOrNull(group);
  if (!isSpaceKind(kind) || cohortId === undefined || groupId === undefined || (kind === "class") !== (cohortId !== null) || (kind === "group") !== (groupId !== null)) return null;
  return { kind, cohortId, groupId };
}
const reportsOn = (x: unknown) => list(x).map(obj).flatMap((r) => (isReportReason(r.reason) ? [{ reason: r.reason, at: iso(r.at) }] : [])).slice(0, 50);
const personIn = (x: unknown) => {
  const a = obj(x);
  return isId(a.personId) ? { personId: a.personId, name: line(a.name, 120) ?? "Unnamed member" } : null;
};

const ANSWERS = ["asked", "yes", "no"] as const;
/** What a post from WCF carries besides its subject and words. */
function cardOf(o: Record<string, unknown>): StaffCard | null {
  const c: StaffCard = {
    feature: FEATURES.find((f) => f === o.feature) ?? null, month: isMonth(o.month) ? o.month : null, about: personIn(o.about),
    answer: ANSWERS.find((a) => a === o.answer) ?? null, dog: line(o.dog, DOG_MAX), gift: line(o.gift, GIFT_MAX), video: o.video === true,
  };
  return Object.values(c).some(Boolean) ? c : null;
}

export function cleanStaffPost(x: unknown): StaffPost | null {
  const o = obj(x);
  const space = spaceKey(o.kind, o.cohort, o.group);
  const text = cleanPostText(o.text, POST_MAX);
  const at = iso(o.at);
  if (!isId(o.id) || !space || !text || !at || !isStaffStatus(o.status)) return null;
  const own = o.own === true, hasPicture = o.picture === true;
  // On the board the writer's name never comes with the post, even if Salesforce sent it.
  const board = space.kind === "board", postedBy = line(o.postedBy, 120);
  const author = board ? null : personIn(o.author);
  const d = obj(o.decided);
  const action = d.action === "show" || d.action === "hide" ? d.action : null;
  return {
    id: o.id, ref: line(o.ref, 20) ?? "", ...space, space: line(o.space, 120), topic: line(o.topic, GROUP_NAME_MAX), picture: hasPicture, alt: hasPicture ? line(o.alt, ALT_MAX) : null, workout: readShared(o.workout), title: line(o.title, TITLE_MAX), card: author || !postedBy ? null : cardOf(o),
    replyTo: isId(o.replyTo) ? { id: o.replyTo, text: cleanPostText(o.replyToText, POST_MAX)?.slice(0, 300) ?? null } : null,
    author, nameless: board && !postedBy, postedBy: author ? null : postedBy, text, at, status: o.status,
    // Nothing about how their own post was handled reaches a moderator who is also a participant.
    heldFor: own ? null : HELD_FOR.find((h) => h === o.heldFor) ?? null, watch: !own && o.watch === true,
    reports: own ? [] : reportsOn(o.reports),
    decided: own || !action ? null : { action, by: line(d.by, 120), on: iso(d.on), reason: isHideReason(d.reason) ? d.reason : null },
    own,
  };
}

function cleanSpace(x: unknown): StaffSpace | null {
  const o = obj(x);
  const space = spaceKey(o.kind, o.cohort, o.group);
  if (!space) return null;
  const name = isOnlyOne(space.kind) ? null : line(o.name, 120) ?? (space.kind === "class" ? "Unnamed class" : "Unnamed group");
  return { ...space, name, posts: count(o.posts), lastPostOn: iso(o.lastPostOn) };
}

function messageLine(x: unknown): StaffMessageLine | null {
  const o = obj(x);
  const text = cleanPostText(o.text, MESSAGE_MAX), at = iso(o.at);
  return text && at && isStaffStatus(o.status) ? { from: personIn(o.from), text, workout: readShared(o.workout), at, status: o.status } : null;
}
/** A reported private message and the few before it. Anything more that Salesforce sent would stop here. */
export function cleanStaffMessage(x: unknown): StaffMessage | null {
  const o = obj(x);
  const top = messageLine(o), reports = reportsOn(o.reports);
  if (!isId(o.id) || !top || !reports.length) return null;
  return { id: o.id, ref: line(o.ref, 20) ?? "", ...top, reports, before: list(o.before).slice(-REPORT_CONTEXT).map(messageLine).filter((m): m is StaffMessageLine => m !== null) };
}

function cleanGroup(x: unknown): StaffGroup | null {
  const o = obj(x);
  const name = line(o.name, GROUP_NAME_MAX), kind = o.kind === "topic" || o.kind === "group" ? o.kind : null;
  return isId(o.id) && kind && name
    ? { id: o.id, kind, name, about: line(o.about, ABOUT_MAX), active: o.active === true, posts: count(o.posts), members: kind === "group" ? count(o.members) : 0 } : null;
}
const cleanGroups = (x: unknown): StaffGroup[] => list(x).slice(0, 500).map(cleanGroup).filter((g): g is StaffGroup => g !== null);

/** Settings as Salesforce holds them. Anything out of shape reads as the safest setting: closed, everything read first, nothing extra on. */
function settingsFrom(x: unknown): ForumSettings {
  const o = obj(x);
  const n = typeof o.reportsToHide === "number" && Number.isInteger(o.reportsToHide) && o.reportsToHide >= 0 && o.reportsToHide <= 5 ? o.reportsToHide : 1;
  const phrases = [...new Set(list(o.watchPhrases).map(cleanPhrase).filter((p): p is string => p !== null))].slice(0, PHRASES_MAX);
  return {
    open: o.open === true, posting: o.posting !== false, reviewFirst: o.reviewFirst !== false, holdWatched: o.holdWatched !== false,
    supportNote: o.supportNote !== false, messages: o.messages === true, photos: o.photos === true, reviewPhotos: o.reviewPhotos !== false, emailNotices: o.emailNotices === true, board: o.board === true,
    reportsToHide: n, watchPhrases: phrases,
  };
}

const cleanCoaches = (x: unknown): Coach[] => list(x).slice(0, 200).flatMap((r) => {
  const p = personIn(r);
  return p ? [{ ...p, listed: obj(r).listed === true }] : [];
});

export function cleanOverview(x: unknown): ForumOverview {
  const o = obj(x);
  const moderator = o.moderator === true;
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(), canSet: o.canSet === true, moderator, settings: settingsFrom(o.settings), builtIn: o.builtIn === true,
    changedBy: line(o.changedBy, 120), changedOn: iso(o.changedOn),
    moderators: list(o.moderators).map((m) => line(m, 120)).filter((m): m is string => m !== null).slice(0, 200),
    queue: moderator ? list(o.queue).slice(0, 400).map(cleanStaffPost).filter((p): p is StaffPost => p !== null && !p.own).sort(queueOrder) : [],
    own: moderator ? count(o.own) : 0,
    spaces: moderator ? list(o.spaces).slice(0, 200).map(cleanSpace).filter((s): s is StaffSpace => s !== null) : [],
    messages: moderator ? list(o.messages).slice(0, 200).map(cleanStaffMessage).filter((m): m is StaffMessage => m !== null).sort(messageOrder) : [],
    groups: moderator ? cleanGroups(o.groups) : [], coaches: moderator ? cleanCoaches(o.coaches) : [],
  };
}

const cursor = (x: unknown): StaffCursor | null => {
  const o = obj(x);
  return isId(o.id) && typeof o.at === "number" && Number.isSafeInteger(o.at) && o.at >= 0 ? { at: o.at, id: o.id } : null;
};

const sameSpace = (a: SpaceKey, b: SpaceKey): boolean => a.kind === b.kind && a.cohortId === b.cohortId && a.groupId === b.groupId;

export function cleanSpaceData(x: unknown, asked: SpaceKey): StaffSpaceData {
  const o = obj(x);
  const threads = list(o.threads).slice(0, PAGE).flatMap((t): StaffThread[] => {
    const top = cleanStaffPost(t);
    // Only posts from the space that was asked for.
    if (!top || !sameSpace(top, asked)) return [];
    const replies = list(obj(t).replies).slice(0, 2000).map(cleanStaffPost).filter((r): r is StaffPost => r !== null && sameSpace(r, asked));
    return [{ ...top, replies }];
  });
  return { asOf: iso(o.asOf) ?? new Date().toISOString(), space: { ...asked, name: isOnlyOne(asked.kind) ? null : line(obj(o.space).name, 120) }, threads, more: cursor(o.more) };
}

// ── what the page may send ───────────────────────────────────────────────────

const keysIn = (b: Record<string, unknown>, allowed: string[]): boolean => Object.keys(b).every((k) => allowed.includes(k));

/** A space named by the page, and what Salesforce calls it. */
export const spaceAsked = (b: Record<string, unknown>): SpaceKey | null => spaceKey(b.kind, b.cohortId, b.groupId);
const spaceBody = (s: SpaceKey) => ({ kind: s.kind, ...(s.cohortId ? { cohort: s.cohortId } : {}), ...(s.groupId ? { group: s.groupId } : {}) });

export interface Decision { id: string; action: "show" | "hide"; reason: HideReason | null }
export function checkDecision(b: Record<string, unknown> | null): Decision | null {
  if (!b || !keysIn(b, ["id", "action", "reason"]) || !isId(b.id)) return null;
  if (b.action === "show") return b.reason === undefined || b.reason === null ? { id: b.id, action: "show", reason: null } : null;
  return b.action === "hide" && isHideReason(b.reason) ? { id: b.id, action: "hide", reason: b.reason } : null;
}
/** The same for a reported private message: leave it showing to the two of them, or take it down with a reason. */
export function checkMessageDecision(b: Record<string, unknown> | null): { id: string; action: "leave" | "hide"; reason: HideReason | null } | null {
  const v = checkDecision(b && b.action === "leave" ? { ...b, action: "show" } : b?.action === "show" ? null : b);
  return v && { ...v, action: v.action === "show" ? "leave" : "hide" };
}

/** A topic or a group to add (no id) or change. Its kind never changes: Salesforce refuses that. */
export function checkGroup(b: Record<string, unknown> | null): { id: string | null; kind: "topic" | "group"; name: string; about: string | null; active: boolean } | null {
  if (!b || !keysIn(b, ["id", "kind", "name", "about", "active"]) || typeof b.active !== "boolean" || (b.kind !== "topic" && b.kind !== "group")) return null;
  const id = idOrNull(b.id), name = cleanLine(b.name, GROUP_NAME_MAX);
  const blank = b.about === null || b.about === undefined || b.about === "", about = blank ? null : cleanLine(b.about, ABOUT_MAX);
  return id === undefined || !name || (!blank && !about) ? null : { id, kind: b.kind, name, about, active: b.active };
}

// ── Salesforce, or the sample community on localhost ─────────────────────────

const REFUSALS = ["no_moderator", "gone", "same_name", "too_many", "no_topic", "needs_yes", "not_member"] as const;
type Refusal = (typeof REFUSALS)[number];
class Refused extends Error {
  constructor(readonly code: Refusal | "bad_text") {
    super(code);
  }
}

export async function ask(c: C, method: "GET" | "POST", path: string, body?: Record<string, unknown>, query?: Record<string, string>): Promise<unknown> {
  if (!useMock(c.env, c.req.url)) {
    try {
      return await apex<unknown>(c.env, c.get("session"), method, path, query, body, BASE);
    } catch (e) {
      if (e instanceof SalesforceError) {
        if (e.message.endsWith("409") && REFUSALS.some((r) => r === e.apexCode)) throw new Refused(e.apexCode as Refusal);
        if (e.code === "bad_request" && e.apexCode === "bad_text") throw new Refused("bad_text");
      }
      throw e;
    }
  }
  try {
    return sampleStaff(path, body ?? query ?? {}, c.get("session").displayName);
  } catch (e) {
    if (!(e instanceof SampleStop)) throw e;
    if (e.status === 409 && REFUSALS.some((r) => r === e.code)) throw new Refused(e.code as Refusal);
    throw new SalesforceError(e.status === 404 ? "not_found" : e.status === 403 ? "forbidden" : "bad_request", e.code);
  }
}

export function trouble(c: C, e: unknown) {
  if (e instanceof Refused) return c.json({ error: e.code }, e.code === "bad_text" ? 400 : 409);
  return handleSfError(c, e);
}

export const log = (c: C, action: string, outcome: "ok" | "denied" | "error", recordId: string | null, detail: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome, detail });
};
export const outcomeOf = (e: unknown): "denied" | "error" =>
  e instanceof Refused || (e instanceof SalesforceError && (e.code === "forbidden" || e.code === "not_found")) ? "denied" : "error";
export const whyOf = (e: unknown): string => (e instanceof Refused ? e.code : e instanceof SalesforceError ? (e.message === OWN_RECORD ? OWN_RECORD : e.code) : "error");

// ── routes ───────────────────────────────────────────────────────────────────

forumStaff.get("/", async (c) => {
  try {
    const o = cleanOverview(await ask(c, "GET", "/overview"));
    // Somebody's private words are on this answer only when one of the two reported them. Who looked is written down.
    if (o.messages.length) await log(c, "forum.message", "ok", null, `saw ${o.messages.length} reported`);
    return c.json(o);
  } catch (e) {
    return trouble(c, e);
  }
});

/** The photo on a post. Taken apart again before a moderator sees it. */
forumStaff.get("/photo/:id", async (c) => {
  const id = c.req.param("id");
  if (!isId(id)) return c.json({ error: "bad_request" }, 400);
  try {
    const bytes = useMock(c.env, c.req.url) ? samplePicture(null, id, SAMPLE_JPEG)
      : await pictureFrom(await apexFile(c.env, c.get("session"), "GET", "/photo", { post: id }, BASE), id);
    return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, e);
  }
});

forumStaff.post("/space", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const space = b && keysIn(b, ["kind", "cohortId", "groupId", "before"]) ? spaceAsked(b) : null;
  const before = b?.before === undefined || b.before === null ? null : cursor(b.before);
  if (!b || !space || (b.before !== undefined && b.before !== null && !before)) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(cleanSpaceData(await ask(c, "POST", "/space", { ...spaceBody(space), before }), space));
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

/** Who wrote one post on the board. The look is written down, never the name. */
forumStaff.post("/writer", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !keysIn(b, ["id"]) || !isId(b.id)) return c.json({ error: "bad_request" }, 400);
  const { id } = b;
  try {
    const r = obj(await ask(c, "POST", "/writer", { post: id }));
    if (r.ok !== true || r.post !== id) throw new SalesforceError("upstream", "writer answer did not match");
    await log(c, "forum.writer", "ok", id, "saw who wrote a post without a name");
    return c.json({ ok: true, author: personIn(r.author) });
  } catch (e) {
    await log(c, "forum.writer", outcomeOf(e), id, whyOf(e));
    return trouble(c, e);
  }
});

/** A private message a member reported: leave it, or take it down. Either way the reports on it are closed. */
forumStaff.post("/message", requireAppWrite, async (c) => {
  const v = checkMessageDecision(await jsonObject(c));
  if (!v) return c.json({ error: "bad_request" }, 400);
  const what = v.action === "hide" ? `hide: ${v.reason}` : "leave";
  try {
    const r = obj(await ask(c, "POST", "/message", v.action === "hide" ? { message: v.id, action: v.action, reason: v.reason } : { message: v.id, action: v.action }));
    if (r.ok !== true) throw new SalesforceError("upstream", "decision answer did not match");
    await log(c, "forum.message", "ok", v.id, what);
    return c.json({ ok: true });
  } catch (e) {
    await log(c, "forum.message", outcomeOf(e), v.id, `${what} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

forumStaff.post("/group", requireAppWrite, async (c) => {
  const v = checkGroup(await jsonObject(c));
  if (!v) return c.json({ error: "bad_request" }, 400);
  const what = `${v.id ? (v.active ? "change" : "close") : "add"} a ${v.kind}`; // never its name
  try {
    const r = obj(await ask(c, "POST", "/group", { ...v }));
    if (r.ok !== true) throw new SalesforceError("upstream", "group answer did not match");
    await log(c, "forum.group", "ok", v.id, what);
    return c.json({ ok: true, groups: cleanGroups(r.groups) });
  } catch (e) {
    await log(c, "forum.group", outcomeOf(e), v.id, `${what} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

/** A post from WCF, ready to send: where, the words, what goes with them, and its photo (or its video's first picture). */
export interface WcfPost { space: SpaceKey; topic: string | null; text: string; extras: WcfExtras; jpeg: Uint8Array | null }
export const SAY_KEYS = ["kind", "cohortId", "groupId", "topic", "text", "title", "feature", "month", "about", "dog", "gift", "alt", "photo"];
/** A post from WCF as the page sent it, or the code to answer with. */
export function checkSay(b: Record<string, unknown>): WcfPost | string {
  const topic = idOrNull(b.topic), space = spaceAsked(b), about = idOrNull(b.about), feature = b.feature ?? null, month = b.month ?? null;
  if (!keysIn(b, SAY_KEYS) || !space || topic === undefined || about === undefined || (topic && space.kind !== "graduates")) return "bad_request";
  const f = FEATURES.find((x) => x === feature) ?? null;
  if ((feature !== null && !f) || (month !== null && !isMonth(month))) return "bad_request";
  const text = cleanPostText(b.text, POST_MAX);
  const words = (x: unknown, max: number) => (x === undefined || x === null ? null : cleanLine(x, max) ?? undefined);
  const title = words(b.title, TITLE_MAX), dog = words(b.dog, DOG_MAX), gift = words(b.gift, GIFT_MAX), alt = words(b.alt, ALT_MAX);
  if (!text || title === undefined || dog === undefined || gift === undefined || alt === undefined) return "bad_text";
  const jpeg = b.photo === undefined ? null : photoField(b.photo);
  if (typeof jpeg === "string") return jpeg === "photo_required" ? "no_file" : jpeg;
  const extras: WcfExtras = { title, feature: f, month: month as string | null, about, dog, gift, alt };
  return extrasProblem(space.kind, extras, jpeg !== null) ? "bad_request" : { space, topic, text, extras, jpeg };
}

/** Sends it: the photo first, on no record, and the post that follows takes it. One that is never taken is swept away in Salesforce. */
export async function sayAsWcf(c: C, v: WcfPost, video?: { key: string; type: string; bytes: number }): Promise<StaffPost> {
  let photo: string | null = null;
  if (v.jpeg) {
    const r = obj(useMock(c.env, c.req.url) ? await ask(c, "POST", "/photo") : await (await apexFile(c.env, c.get("session"), "POST", "/photo", {}, BASE, v.jpeg)).json());
    if (!isPhotoId(r.photo)) throw new SalesforceError("upstream", "photo not saved");
    photo = r.photo;
  }
  const extras = Object.fromEntries(Object.entries(v.extras).filter(([, x]) => x !== null));
  const r = obj(await ask(c, "POST", "/say", {
    ...spaceBody(v.space), ...(v.topic ? { topic: v.topic } : {}), text: v.text, ...extras, ...(photo ? { photo } : {}),
    ...(video ? { video: video.key, videoType: video.type, videoBytes: video.bytes } : {}),
  }));
  const post = cleanStaffPost(r.post);
  if (r.ok !== true || !post) throw new SalesforceError("upstream", "post answer did not match");
  return post;
}
/** What the activity log says was posted: never the words, or who it is about. */
export const sayWhat = (v: WcfPost, video = false): string => `${v.extras.feature ?? "post"}${video ? " with a video" : v.jpeg ? " with a photo" : ""}`;

forumStaff.post("/say", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b) return c.json({ error: "bad_request" }, 400);
  if (b.parent !== undefined) {
    if (!keysIn(b, ["parent", "text"]) || !isId(b.parent)) return c.json({ error: "bad_request" }, 400);
    const parent = b.parent, text = cleanPostText(b.text, REPLY_MAX);
    if (!text) return c.json({ error: "bad_text" }, 400);
    try {
      const r = obj(await ask(c, "POST", "/say", { parent, text }));
      const post = cleanStaffPost(r.post);
      if (r.ok !== true || !post) throw new SalesforceError("upstream", "post answer did not match");
      await log(c, "forum.say", "ok", post.id, "reply"); // never the words
      return c.json({ ok: true, post });
    } catch (e) {
      await log(c, "forum.say", outcomeOf(e), parent, `reply (${whyOf(e)})`);
      return trouble(c, e);
    }
  }
  const v = checkSay(b);
  if (typeof v === "string") return c.json({ error: v }, 400);
  try {
    const post = await sayAsWcf(c, v);
    await log(c, "forum.say", "ok", post.id, sayWhat(v));
    return c.json({ ok: true, post });
  } catch (e) {
    await log(c, "forum.say", outcomeOf(e), null, `${sayWhat(v)} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

/** {id, on}: names someone a class coach. It never lists them: only they can switch that on. */
forumStaff.post("/coach", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !keysIn(b, ["id", "on"]) || !isId(b.id) || typeof b.on !== "boolean") return c.json({ error: "bad_request" }, 400);
  const { id, on } = b, what = on ? "name a coach" : "take a coach off";
  try {
    const r = obj(await ask(c, "POST", "/coach", { person: id, on }));
    if (r.ok !== true) throw new SalesforceError("upstream", "coach answer did not match");
    await log(c, "forum.coach", "ok", id, what);
    return c.json({ ok: true, coaches: cleanCoaches(r.coaches) });
  } catch (e) {
    await log(c, "forum.coach", outcomeOf(e), id, `${what} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

forumStaff.post("/settings", requireAppWrite, async (c) => {
  const v = cleanSettings(await jsonObject(c));
  if (!v) return c.json({ error: "bad_request" }, 400);
  // Which switches are on, and how many phrases: never the phrases themselves.
  const on = SETTING_FLAGS.filter((k) => v[k]).join(", ") || "none";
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
