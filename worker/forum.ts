// The member community: /api/member/forum/*.
//
// Seth, Dec 20 2026: drop Mighty Networks; the community moves into the web app. Called "forum" in code because
// "community" already names the graduates' events and Give back (worker/community.ts). Data from the Apex class
// WCF_MemberForum, run by the member service user (rules in WCF_Forum):
//   GET  /         whether it's open, whether posts are being taken, and the member's spaces with the newest threads
//   POST /older    {more: ref}             older threads in one of their spaces
//   POST /post     {space: ref, text}      start a thread
//   POST /reply    {post: ref, text}       reply under a thread
//   POST /report   {post: ref, reason}     "Report this post"
//   POST /remove   {post: ref}             take back their own post or reply
//
// SWITCHED OFF unless MEMBER_COMMUNITY is "1" (every route answers 503 and the menu has no Community). Even then it
// is closed until a WCF super admin opens it on the staff Member community page, and members can post only while
// somebody holds the Community moderator role. WCF has not yet decided who moderates or how a worrying post is
// handled, so neither is decided here: both are settings in Salesforce (worker/forum-staff.ts).
//
// The member side's rules hold. Whose post it is comes only from the session. A space, a post and a page are named by
// sealed refs made for this member alone, never by a Salesforce id, and Salesforce checks again that the member is in
// that space. Every answer must name the session's own Contact, and is re-shaped field by field here. Other members
// show by first name and last initial; WCF's own posts never name a staff member. The activity log gets "post",
// "reply", "report" or "remove": never the words, the reason or whose post it was.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { communityOpen } from "./forum-switch";
import { sampleFeed, samplePage, samplePost, sampleRemove, sampleReply, sampleReport, SampleStop } from "./forum-sample";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, memberName, mustBeFor, serviceFetch } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { isPhotoId, photoRef } from "./photo-data";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env, MemberVars } from "./types";
import {
  PAGE, POST_MAX, REPLY_MAX, cleanPostText, isReportReason, isSpaceKind,
  type ForumPost, type ForumPosted, type ForumReply, type ForumSpace, type MemberForum, type PostState, type ReportReason, type SpaceKind,
} from "../src/lib/forum";

export const FORUM_BASE = "/services/apexrest/wcfmemberforum/v1";

export { communityOpen };

// ── refs: a space, a post, the next page ─────────────────────────────────────

/** A Salesforce record Id (the sample data uses the same shape). Never sent to the browser. */
const RECORD_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;
const isId = (x: unknown): x is string => typeof x === "string" && RECORD_ID.test(x);
/** Long enough to read, write and send; a stale page just reloads. */
const REF_S = 12 * 3600;
const MAX_REPLIES_SHOWN = 300;

interface SpaceRef { p: "fspace"; c: string; k: SpaceKind; i: string | null; x: number }
interface PostRef { p: "fpost"; c: string; i: string; x: number }
interface MoreRef { p: "fmore"; c: string; k: SpaceKind; i: string | null; a: number; b: string; x: number }
type AnyRef = SpaceRef | PostRef | MoreRef;

const sealed = (env: Env, r: AnyRef): Promise<string> => seal(env.TOKEN_ENC_KEY, JSON.stringify(r));

/** What a ref holds, or null when it wasn't made for this member, is of another kind, or has run out. */
async function openRef<T extends AnyRef>(env: Env, contactId: string, ref: unknown, kind: T["p"]): Promise<T | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 600 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<AnyRef>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<AnyRef>;
  } catch {
    return null;
  }
  return r && r.p === kind && r.c === contactId && typeof r.x === "number" && r.x >= now() ? (r as T) : null;
}
const spaceOk = (r: { k?: unknown; i?: unknown }): boolean => isSpaceKind(r.k) && (r.k === "class" ? isId(r.i) : r.i === null);

export async function openSpaceRef(env: Env, contactId: string, ref: unknown): Promise<{ kind: SpaceKind; cohort: string | null } | null> {
  const r = await openRef<SpaceRef>(env, contactId, ref, "fspace");
  return r && spaceOk(r) ? { kind: r.k, cohort: r.i } : null;
}
export async function openPostRef(env: Env, contactId: string, ref: unknown): Promise<string | null> {
  const r = await openRef<PostRef>(env, contactId, ref, "fpost");
  return r && isId(r.i) ? r.i : null;
}
async function openMoreRef(env: Env, contactId: string, ref: unknown): Promise<{ kind: SpaceKind; cohort: string | null; before: { at: number; id: string } } | null> {
  const r = await openRef<MoreRef>(env, contactId, ref, "fmore");
  return r && spaceOk(r) && isId(r.b) && Number.isSafeInteger(r.a) && r.a >= 0 ? { kind: r.k, cohort: r.i, before: { at: r.a, id: r.b } } : null;
}

// ── shaping Salesforce's answers ─────────────────────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "") || null;
const iso = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const STATES: readonly PostState[] = ["shown", "waiting", "hidden", "gone"];

/** A post with its Salesforce ids kept only until they're swapped for refs. */
type RawReply = Omit<ForumReply, "ref" | "photo"> & { id: string; photoId: string | null };
type RawPost = RawReply & { replies: RawReply[] };

/**
 * One post or reply, field by field. A post that is gone keeps nothing but its time. A waiting or hidden post that
 * isn't the member's own, or one with no name or words, is dropped: Salesforce doesn't send those, and if it ever did
 * they would stop here.
 */
function shapeReply(raw: Record<string, unknown>, max: number): RawReply | null {
  const state = STATES.find((s) => s === raw.state);
  const at = iso(raw.at);
  if (!isId(raw.id) || !state || !at) return null;
  if (state === "gone") return { id: raw.id, name: null, photoId: null, wcf: false, mine: false, state, text: null, at };
  const mine = raw.mine === true, wcf = raw.wcf === true && !mine;
  const text = cleanPostText(raw.text, max);
  const name = wcf ? null : memberName(raw);
  // Their own post shows as "You", so it needs no name.
  if (!text || (!wcf && !mine && !name) || (state !== "shown" && !mine)) return null;
  return { id: raw.id, name, photoId: !wcf && !mine && isPhotoId(raw.photo) ? raw.photo : null, wcf, mine, state, text, at };
}

function shapePost(raw: Record<string, unknown>): RawPost | null {
  const top = shapeReply(raw, POST_MAX);
  if (!top) return null;
  const replies = list(raw.replies).map((r) => shapeReply(r, REPLY_MAX)).filter((r): r is RawReply => r !== null && r.state !== "gone").slice(0, MAX_REPLIES_SHOWN);
  return top.state === "gone" && replies.length === 0 ? null : { ...top, replies };
}

async function replyRef(env: Env, contactId: string, r: RawReply): Promise<ForumReply> {
  const { id, photoId, ...rest } = r;
  const x = now() + REF_S;
  return { ref: await sealed(env, { p: "fpost", c: contactId, i: id, x }), photo: photoId ? await photoRef(env, contactId, photoId) : null, ...rest };
}
async function postRef(env: Env, contactId: string, p: RawPost): Promise<ForumPost> {
  const { replies, ...top } = p;
  return { ...(await replyRef(env, contactId, top)), replies: await Promise.all(replies.map((r) => replyRef(env, contactId, r))) };
}

/** One page of a space: its threads, and a ref for the page after it. */
async function shapePage(env: Env, contactId: string, kind: SpaceKind, cohort: string | null, raw: Record<string, unknown>): Promise<{ posts: ForumPost[]; more: string | null }> {
  const posts = list(raw.posts).slice(0, PAGE).map(shapePost).filter((p): p is RawPost => p !== null);
  const m = obj(raw.more);
  const more = isId(m.id) && typeof m.at === "number" && Number.isSafeInteger(m.at) && m.at >= 0
    ? await sealed(env, { p: "fmore", c: contactId, k: kind, i: cohort, a: m.at, b: m.id, x: now() + REF_S }) : null;
  return { posts: await Promise.all(posts.map((p) => postRef(env, contactId, p))), more };
}

export async function shapeFeed(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberForum> {
  const isOpen = raw.open === true;
  const spaces: ForumSpace[] = [];
  for (const s of isOpen ? list(raw.spaces).slice(0, 2) : []) {
    const kind = isSpaceKind(s.kind) ? s.kind : null;
    const cohort = s.cohort === null || s.cohort === undefined ? null : isId(s.cohort) ? s.cohort : undefined;
    if (!kind || cohort === undefined || (kind === "class") !== (cohort !== null) || spaces.some((x) => x.kind === kind)) continue;
    spaces.push({
      ref: await sealed(env, { p: "fspace", c: contactId, k: kind, i: cohort, x: now() + REF_S }), kind,
      name: kind === "class" ? line(s.name, 120) : null, ...(await shapePage(env, contactId, kind, cohort, s)),
    });
  }
  return { open: isOpen, posting: isOpen && raw.posting === true, spaces };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

const REFUSALS = ["closed", "paused", "own_post", "wcf_post", "slow_down"] as const;
type Refusal = (typeof REFUSALS)[number];
/** Salesforce said no for a reason the member can be told. */
export class ForumRefused extends Error {
  constructor(readonly code: Refusal | "bad_text") {
    super(code);
  }
}
const refusal = (status: number, code: unknown): ForumRefused | null => {
  if (status === 409 && REFUSALS.some((r) => r === code)) return new ForumRefused(code as Refusal);
  return status === 400 && code === "bad_text" ? new ForumRefused("bad_text") : null;
};

async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 409 || res.status === 400) {
    const no = refusal(res.status, obj(await res.json().catch(() => null)).error);
    if (no) throw no;
    throw new SalesforceError(res.status === 400 ? "bad_request" : "upstream", `member forum ${res.status}`);
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member forum ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}

/** One call: Salesforce as the member service user, or the sample community on localhost. */
async function ask(env: Env, mock: boolean, path: string, contactId: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!mock) {
    return answer(await serviceFetch(env, path, body ? { base: FORUM_BASE, body: { contact: contactId, ...body } } : { base: FORUM_BASE, query: { contact: contactId } }), contactId);
  }
  try {
    if (path === "/feed") return sampleFeed(contactId);
    if (path === "/page") return samplePage(contactId, body as Parameters<typeof samplePage>[1]);
    if (path === "/post") return samplePost(contactId, body as Parameters<typeof samplePost>[1]);
    if (path === "/reply") return sampleReply(contactId, body as Parameters<typeof sampleReply>[1]);
    if (path === "/report") return sampleReport(contactId, body as Parameters<typeof sampleReport>[1]);
    return sampleRemove(contactId, body as Parameters<typeof sampleRemove>[1]);
  } catch (e) {
    if (!(e instanceof SampleStop)) throw e;
    const no = refusal(e.status, e.code);
    if (no) throw no;
    throw new SalesforceError(e.status === 404 ? "not_found" : "bad_request", e.code);
  }
}

export async function memberForum(env: Env, contactId: string, mock: boolean): Promise<MemberForum> {
  return shapeFeed(env, contactId, await ask(env, mock, "/feed", contactId));
}

export async function olderThreads(env: Env, contactId: string, at: { kind: SpaceKind; cohort: string | null; before: { at: number; id: string } }, mock: boolean) {
  const raw = await ask(env, mock, "/page", contactId, at);
  return shapePage(env, contactId, at.kind, at.cohort, raw);
}

/** A new post or reply as its writer now sees it. Salesforce must hand back the member's own post, or nothing is shown. */
async function posted(env: Env, contactId: string, raw: Record<string, unknown>, thread: boolean): Promise<ForumPosted> {
  const p = thread ? shapePost(obj(raw.post)) : shapeReply(obj(raw.post), REPLY_MAX);
  if (!p || !p.mine || p.state === "gone") throw new SalesforceError("upstream", "post answer did not match");
  const post = thread ? await postRef(env, contactId, p as RawPost) : await replyRef(env, contactId, p);
  return { post, support: raw.support === true };
}

export async function newPost(env: Env, contactId: string, space: { kind: SpaceKind; cohort: string | null }, text: string, mock: boolean): Promise<ForumPosted> {
  return posted(env, contactId, await ask(env, mock, "/post", contactId, { ...space, text }), true);
}
export async function newReply(env: Env, contactId: string, postId: string, text: string, mock: boolean): Promise<ForumPosted> {
  return posted(env, contactId, await ask(env, mock, "/reply", contactId, { post: postId, text }), false);
}
export async function reportPost(env: Env, contactId: string, postId: string, reason: ReportReason, mock: boolean): Promise<void> {
  if ((await ask(env, mock, "/report", contactId, { post: postId, reason })).ok !== true) throw new SalesforceError("upstream", "report not saved");
}
export async function removePost(env: Env, contactId: string, postId: string, mock: boolean): Promise<void> {
  if ((await ask(env, mock, "/remove", contactId, { post: postId })).ok !== true) throw new SalesforceError("upstream", "not removed");
}

// ── routes ───────────────────────────────────────────────────────────────────

export const forum = new Hono<{ Bindings: Env; Variables: MemberVars }>();
forum.use("*", requireMember, noInput, async (c, next) => {
  if (!communityOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

/** Plenty for a conversation; a stuck button or a script can't flood a space or the moderators. Salesforce keeps a daily cap too. */
const POST_LIMIT: Limit = { free: 12, capS: 3600 };
const REPORT_LIMIT: Limit = { free: 10, capS: 3600 };
const mock = (c: MC) => useMock(c.env, c.req.url);
/** Exactly these keys, nothing else: anything naming a record is refused. */
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> =>
  b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof ForumRefused) return e.code === "slow_down" ? wait(c, 3600) : c.json({ error: e.code }, e.code === "bad_text" ? 400 : 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_forum_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

forum.get("/", async (c) => {
  try {
    return c.json(await memberForum(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "feed", e);
  }
});

/** {more: ref from their own page}. */
forum.post("/older", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["more"])) return c.json({ error: "bad_request" }, 400);
  const at = await openMoreRef(c.env, m.contactId, b.more);
  if (!at) return c.json({ error: "not_found" }, 404);
  try {
    return c.json(await olderThreads(c.env, m.contactId, at, mock(c)));
  } catch (e) {
    return trouble(c, "older", e);
  }
});

/** {space: ref from their own page, text}. */
forum.post("/post", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["space", "text"])) return c.json({ error: "bad_request" }, 400);
  const text = cleanPostText(b.text, POST_MAX);
  if (!text) return c.json({ error: "bad_text" }, 400);
  const space = await openSpaceRef(c.env, m.contactId, b.space);
  if (!space) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-post", m.memberId, POST_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await newPost(c.env, m.contactId, space, text, mock(c));
    await log(c, "member.forum", m.contactId, "ok", "post");
    return c.json(r);
  } catch (e) {
    return trouble(c, "post", e);
  }
});

/** {post: ref from their own page, text}. */
forum.post("/reply", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["post", "text"])) return c.json({ error: "bad_request" }, 400);
  const text = cleanPostText(b.text, REPLY_MAX);
  if (!text) return c.json({ error: "bad_text" }, 400);
  const id = await openPostRef(c.env, m.contactId, b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-post", m.memberId, POST_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await newReply(c.env, m.contactId, id, text, mock(c));
    await log(c, "member.forum", m.contactId, "ok", "reply");
    return c.json(r);
  } catch (e) {
    return trouble(c, "reply", e);
  }
});

/** {post: ref, reason}. The answer is the same whatever happens to the post. */
forum.post("/report", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["post", "reason"]) || !isReportReason(b.reason)) return c.json({ error: "bad_request" }, 400);
  const id = await openPostRef(c.env, m.contactId, b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-report", m.memberId, REPORT_LIMIT);
  if (w) return wait(c, w);
  try {
    await reportPost(c.env, m.contactId, id, b.reason, mock(c));
    await log(c, "member.forum", m.contactId, "ok", "report"); // never the reason or whose post
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "report", e);
  }
});

/** {post: ref}: their own post or reply. */
forum.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["post"])) return c.json({ error: "bad_request" }, 400);
  const id = await openPostRef(c.env, m.contactId, b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    await removePost(c.env, m.contactId, id, mock(c));
    await log(c, "member.forum", m.contactId, "ok", "remove");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});
