// The member community: /api/member/forum/*.
//
// Seth, Dec 20 2026: drop Mighty Networks; the community moves into the web app. Dec 23 2026: "with different topics and
// groups", for graduates. Called "forum" in code because "community" already names the graduates' events and Give back
// (worker/community.ts). Data from the Apex class WCF_MemberForum, run by the member service user (rules in WCF_Forum):
//   GET  /             whether it's open, the member's spaces with the newest threads, and a graduate's topics and groups
//   GET  /new          how many replies and private messages are new to them
//   GET  /photo/:ref   the photo on a post they can see
//   GET  /video/:ref   the video on a post from WCF they can see, in the pieces a player asks for
//   POST /about        {post: ref, yes}               a post from WCF about them: yes shows it, no or taking a yes back stops it for good
//   POST /open         {group: ref}, {topic: ref} or {space: ref}   a group they joined, one topic in the graduates' space, or one of their spaces again
//   POST /older        {more: ref}                    older threads in one of their spaces
//   POST /thread       {post: ref}                    open one post: all of it, with every reply under it
//   POST /post         {space: ref, title, text, topic?, photo?, alt?, workout?}   start a thread; photo = a JPEG as base64, workout = one they built (workouts.ts)
//   POST /reply        {post: ref, text}              answer a post, or any reply under one
//   POST /report       {post: ref, reason}            "Report this post"
//   POST /remove       {post: ref}                    take back their own post or reply
//   POST /group        {group: ref, in}               join or leave a group
//   POST /seen         {}                             they have opened the Community page
//   POST /notices      {on}                           the "something new" email, on or off
//
// SWITCHED OFF unless MEMBER_COMMUNITY is "1" (every route answers 503 and the menu has no Community). Even then it
// is closed until a WCF super admin opens it on the staff Member community page, and members can post only while
// somebody holds the Community moderator role. How a worrying post is handled is a setting in Salesforce
// (worker/forum-staff.ts), and so is whether photos, private messages (worker/messages.ts) and the email are on.
//
// The member side's rules hold. Whose post it is comes only from the session. A space, a post, a group and a page are
// named by sealed refs made for this member alone (worker/forum-refs.ts), never by a Salesforce id, and Salesforce
// checks again that the member is in that space. Every answer must name the session's own Contact, and is re-shaped
// field by field here. Other members show by first name and last initial; WCF's own posts never name a staff member. A
// photo is taken apart here (worker/jpeg.ts) on the way in and on the way out. The activity log gets what was done
// ("post", "reply", "join"): never the words, the reason, the group or whose post it was.
//
// "FROM WCF" AND "THE STANDARD" are written by WCF only. Their videos sit in the app's storage (forum-video.ts), and Salesforce is
// asked again each time one is played. A post about a member comes to them first, under asks, and to nobody else before their yes.
//
// A LIST CARRIES POSTS WITHOUT THEIR REPLIES, only how many there are and whether one is new. The replies come when a post is opened, each
// with the ref of the one it answers.
//
// THE BOARD (Seth, Dec 24 2026) is a space whose posts show without their writer's name. Nothing that could say who wrote
// one may leave here, whatever Salesforce sent: no name, photo, handle, topic, picture or workout, and the day, not the
// time. The activity log says "post" or "reply" for it like any other, never that it was on the board.

import { Hono } from "hono";
import { useMock } from "./data";
import { beforeFrom, idIn, isId, moreRef, openMoreRef, openSpaceRef, refTo, spaceBody, spaceRef, type Before, type SpaceAt } from "./forum-refs";
import { sampleMember, samplePicture, SampleStop } from "./forum-sample";
import { communityOpen } from "./forum-switch";
import { healthOpen } from "./health-studies";
import { CLIP_NAME, isClipKey } from "./forum-clips";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { isVideoType } from "./donor-data";
import { serveStored } from "./media";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, memberName, mustBeFor, serviceCall, serviceFetch } from "./member-data";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import { FILE_TIMEOUT_MS, SAMPLE_JPEG, isPhotoId, photoField, photoRef, picture, pictureFrom } from "./photo-data";
import { SalesforceError } from "./salesforce";
import { takeOps } from "./storage-budget";
import type { Env, MemberVars } from "./types";
import {
  ABOUT_MAX, ALT_MAX, DOG_MAX, FEATURES, GIFT_MAX, GROUPS_MAX, GROUP_NAME_MAX, PAGE, POST_MAX, REPLY_MAX, THREAD_MAX, TITLE_MAX, cleanLine, cleanPostText, isMonth, isOnlyOne,
  isReportReason, isSpaceKind, isWcfOnly, withoutGone,
  type ForumGroup, type ForumNew, type ForumPost, type ForumPosted, type ForumReply, type ForumSpace, type ForumThread, type ForumTopic, type MemberForum, type PostCard, type PostState, type ReportReason,
} from "../src/lib/forum";
import { readShared, type BuiltWorkout } from "../src/lib/member-workouts";

export const FORUM_BASE = "/services/apexrest/wcfmemberforum/v1";

export { communityOpen };

// ── shaping Salesforce's answers ─────────────────────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "") || null;
const iso = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? Math.min(x, 1_000_000) : 0);
const STATES: readonly PostState[] = ["shown", "waiting", "hidden", "gone"];

/** A post with its Salesforce ids kept only until they're swapped for refs. */
type RawReply = Omit<ForumReply, "ref" | "to" | "photo" | "person"> & { id: string; toId: string | null; photoId: string | null; personId: string | null };
type RawPost = RawReply & { card: (Omit<PostCard, "video" | "aboutPhoto"> & { hasVideo: boolean; aboutPhotoId: string | null }) | null; title: string | null; count: number; newest: string | null; newReply?: boolean; topic: string | null; hasPicture: boolean; alt: string | null; workout: BuiltWorkout | null };

const EASTERN_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
/** Noon of the day (Eastern) something was written on the board: the exact time could be matched to a person. */
const dayOnly = (at: string): string => `${EASTERN_DAY.format(new Date(at))}T12:00:00.000Z`;

/**
 * One post or reply, field by field. board = it is on the board, whether or not Salesforce said so. A post that is gone keeps nothing but its time and its place. A waiting or hidden post that
 * isn't the member's own, or one with no name or words, is dropped: Salesforce doesn't send those, and if it ever did
 * they would stop here. asking = a post from WCF about this member, waiting for their yes.
 */
function shapeReply(raw: Record<string, unknown>, max: number, board = raw.nameless === true, asking = false): RawReply | null {
  const state = STATES.find((s) => s === raw.state);
  const time = iso(raw.at);
  if (!isId(raw.id) || !state || !time) return null;
  const at = board ? dayOnly(time) : time, toId = isId(raw.to) ? raw.to : null;
  if (state === "gone") return { id: raw.id, toId, name: null, photoId: null, personId: null, wcf: false, mine: false, state, text: null, at, shownOn: null };
  const mine = raw.mine === true, wcf = raw.wcf === true && !mine;
  const text = cleanPostText(raw.text, max);
  const name = wcf || board ? null : memberName(raw);
  // Their own post shows as "You", so it needs no name.
  if (!text || (!wcf && !mine && !board && !name) || (state !== "shown" && !mine && !(asking && wcf && state === "waiting"))) return null;
  if (board) return { id: raw.id, toId, name, photoId: null, personId: null, wcf, mine, state, text, at, shownOn: null, ...(wcf ? {} : { nameless: true }), ...(raw.fresh === true && !mine ? { fresh: true } : {}) };
  const other = !wcf && !mine;
  return {
    id: raw.id, toId, name, photoId: other && isPhotoId(raw.photo) ? raw.photo : null, personId: other && isId(raw.person) ? raw.person : null, wcf, mine, state, text, at,
    shownOn: iso(raw.shownOn),
  };
}

/** What a post from WCF carries besides its subject. A member's own post never has one, whatever Salesforce sent. */
function shapeCard(raw: Record<string, unknown>): RawPost["card"] {
  const c = {
    feature: FEATURES.find((f) => f === raw.feature) ?? null, month: isMonth(raw.month) ? raw.month : null, about: raw.about ? memberName(obj(raw.about)) : null,
    aboutPhotoId: raw.about && raw.aboutMe !== true && isPhotoId(raw.aboutPhoto) ? raw.aboutPhoto : null,
    aboutMe: raw.aboutMe === true, dog: line(raw.dog, DOG_MAX), gift: line(raw.gift, GIFT_MAX), hasVideo: raw.video === true,
  };
  return Object.values(c).some(Boolean) ? c : null;
}

function shapePost(raw: Record<string, unknown>, board = raw.nameless === true, asking = false): RawPost | null {
  const top = shapeReply(raw, POST_MAX, board, asking);
  if (!top) return null;
  const gone = top.state === "gone", bare = gone || board, hasPicture = !bare && raw.picture === true;
  // How many replies, and whether one is new. On the board never when: only that it is.
  return {
    ...top, title: gone ? null : line(raw.title, TITLE_MAX), count: count(raw.count), newest: board ? null : iso(raw.newest), ...(board && raw.newReply === true ? { newReply: true } : {}), topic: bare ? null : line(raw.topic, GROUP_NAME_MAX), hasPicture, alt: hasPicture ? line(raw.alt, ALT_MAX) : null, workout: bare ? null : readShared(raw.workout), card: bare || !top.wcf ? null : shapeCard(raw),
  };
}

/** to = the ref of the reply it answers: the same one that reply came with, so the page can put them together. */
async function withReplyRefs(env: Env, contactId: string, r: RawReply, ref?: string, to: string | null = null): Promise<ForumReply> {
  const { id, toId: _to, photoId, personId, ...rest } = r;
  return {
    ...rest, ref: ref ?? await refTo(env, contactId, "fpost", id), to, photo: photoId ? await photoRef(env, contactId, photoId) : null,
    person: personId ? await refTo(env, contactId, "fperson", personId) : null,
  };
}
async function withPostRefs(env: Env, contactId: string, p: RawPost, ref?: string): Promise<ForumPost> {
  const { title, count: replies, newest, newReply, topic, hasPicture, alt, workout, card, ...top } = p;
  const { hasVideo, aboutPhotoId, ...words } = card ?? { hasVideo: false, aboutPhotoId: null };
  return {
    ...(await withReplyRefs(env, contactId, top, ref)), title, count: replies, newest, ...(newReply ? { newReply } : {}), topic, picture: hasPicture ? await refTo(env, contactId, "fpic", p.id) : null, alt, workout,
    card: card && { ...(words as Omit<PostCard, "video" | "aboutPhoto">), aboutPhoto: aboutPhotoId ? await photoRef(env, contactId, aboutPhotoId) : null, video: hasVideo ? await refTo(env, contactId, "fvid", p.id) : null },
  };
}

/** One post, opened. asked = the ref the page named it by, which it keeps. */
async function shapeThread(env: Env, contactId: string, id: string, asked: string, raw: Record<string, unknown>): Promise<ForumThread> {
  const space = spaceIn(raw), board = space?.kind === "board", rows = obj(raw.post), post = shapePost(rows, board || rows.nameless === true);
  if (!space || !post || post.id !== id) throw new SalesforceError("upstream", "thread was for a different post");
  const all = list(rows.replies).slice(0, THREAD_MAX).map((r) => shapeReply(r, REPLY_MAX, board)).filter((r): r is RawReply => r !== null);
  const kept = withoutGone(all, (r) => r.id, (r) => r.toId, (r) => r.state === "gone");
  if (post.state === "gone" && kept.length === 0) throw new SalesforceError("not_found", "nothing shows");
  const refs = new Map(await Promise.all(kept.map(async (r) => [r.id, await refTo(env, contactId, "fpost", r.id)] as const)));
  return {
    kind: space.kind, name: isOnlyOne(space.kind) ? null : line(raw.name, 120), post: { ...(await withPostRefs(env, contactId, post, asked)), count: kept.filter((r) => r.state !== "gone").length },
    replies: await Promise.all(kept.map((r) => withReplyRefs(env, contactId, r, refs.get(r.id), (r.toId && refs.get(r.toId)) || null))), missing: count(raw.missing),
  };
}

/** One page of a space: its threads, and a ref for the page after it. */
async function shapePage(env: Env, contactId: string, space: SpaceAt, topic: string | null, raw: Record<string, unknown>): Promise<{ posts: ForumPost[]; more: string | null }> {
  const posts = list(raw.posts).slice(0, PAGE).map((p) => shapePost(p, space.kind === "board")).filter((p): p is RawPost => p !== null && (p.state !== "gone" || p.count > 0));
  const next = beforeFrom(raw.more);
  return { posts: await Promise.all(posts.map((p) => withPostRefs(env, contactId, p))), more: next && (await moreRef(env, contactId, space, topic, next)) };
}

/** Which space Salesforce says an answer is about, or null when that makes no sense. */
function spaceIn(s: Record<string, unknown>): SpaceAt | null {
  const cohort = s.cohort ?? null, group = s.group ?? null;
  if (!isSpaceKind(s.kind) || (s.kind !== "class" && cohort !== null) || (s.kind !== "group" && group !== null)) return null;
  const id = s.kind === "class" ? cohort : s.kind === "group" ? group : null;
  return isOnlyOne(s.kind) ? { kind: s.kind, id: null } : isId(id) ? { kind: s.kind, id } : null;
}
async function shapeSpace(env: Env, contactId: string, space: SpaceAt, topic: string | null, raw: Record<string, unknown>): Promise<ForumSpace> {
  return {
    ref: await spaceRef(env, contactId, space), kind: space.kind, name: isOnlyOne(space.kind) ? null : line(raw.name, 120),
    ...(await shapePage(env, contactId, space, topic, raw)),
  };
}

async function shapeTopics(env: Env, contactId: string, raw: unknown): Promise<ForumTopic[]> {
  const rows = list(raw).slice(0, GROUPS_MAX).flatMap((t) => {
    const name = line(t.name, GROUP_NAME_MAX);
    return isId(t.id) && name ? [{ id: t.id, name, about: line(t.about, ABOUT_MAX) }] : [];
  });
  return Promise.all(rows.map(async ({ id, ...t }) => ({ ref: await refTo(env, contactId, "ftopic", id), ...t })));
}
/** Groups say how many are in them, never who. */
async function shapeGroups(env: Env, contactId: string, raw: unknown): Promise<ForumGroup[]> {
  const rows = list(raw).slice(0, GROUPS_MAX).flatMap((g) => {
    const name = line(g.name, GROUP_NAME_MAX), joined = g.joined === true;
    return isId(g.id) && name ? [{ id: g.id, name, about: line(g.about, ABOUT_MAX), joined, members: count(g.members), fresh: joined && g.fresh === true }] : [];
  });
  return Promise.all(rows.map(async ({ id, ...g }) => ({ ref: await refTo(env, contactId, "fgroup", id), ...g })));
}

export async function shapeFeed(env: Env, contactId: string, raw: Record<string, unknown>): Promise<Omit<MemberForum, "studies">> {
  const isOpen = raw.open === true;
  const spaces: ForumSpace[] = [];
  for (const s of isOpen ? list(raw.spaces).slice(0, 8) : []) {
    const at = spaceIn(s);
    // A group's posts come only when it is opened.
    if (at && at.kind !== "group" && !spaces.some((x) => x.kind === at.kind)) spaces.push(await shapeSpace(env, contactId, at, null, s));
  }
  // Topics and groups belong to the graduates' space: without it there are none. Messages are for anyone in a class or finished.
  const graduate = spaces.some((s) => s.kind === "graduates");
  const asks = (isOpen ? list(raw.asks).slice(0, 20) : []).map((p) => shapePost(p, false, true)).filter((p): p is RawPost => p?.state === "waiting" && p.card?.aboutMe === true);
  const notices = isOpen && raw.notices ? { on: obj(raw.notices).on === true } : null;
  return {
    open: isOpen, posting: isOpen && raw.posting === true, photos: isOpen && raw.photos === true, messages: spaces.some((s) => s.kind === "class" || s.kind === "graduates") && raw.messages === true, spaces,
    asks: await Promise.all(asks.map((p) => withPostRefs(env, contactId, p))),
    topics: graduate ? await shapeTopics(env, contactId, raw.topics) : [], groups: graduate ? await shapeGroups(env, contactId, raw.groups) : [],
    since: isOpen ? iso(raw.since) : null, notices,
  };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

const REFUSALS = ["closed", "paused", "own_post", "wcf_post", "slow_down", "no_topic", "no_photos"] as const;
type Refusal = (typeof REFUSALS)[number];
/** Salesforce said no for a reason the member can be told. */
export class ForumRefused extends Error {
  constructor(readonly code: Refusal | "bad_text" | "bad_file" | "too_big") {
    super(code);
  }
}
const refusal = (status: number, code: unknown): ForumRefused | null => {
  if (status === 409 && REFUSALS.some((r) => r === code)) return new ForumRefused(code as Refusal);
  return status === 400 && (code === "bad_text" || code === "bad_file" || code === "too_big") ? new ForumRefused(code) : null;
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
    return sampleMember(path, contactId, body ?? {});
  } catch (e) {
    if (!(e instanceof SampleStop)) throw e;
    const no = refusal(e.status, e.code);
    if (no) throw no;
    throw new SalesforceError(e.status === 404 ? "not_found" : "bad_request", e.code);
  }
}
const mustBeOk = (r: Record<string, unknown>, what: string): void => {
  if (r.ok !== true) throw new SalesforceError("upstream", what);
};

export async function memberForum(env: Env, contactId: string, mock: boolean): Promise<Omit<MemberForum, "studies">> {
  return shapeFeed(env, contactId, await ask(env, mock, "/feed", contactId));
}

export async function whatsNew(env: Env, contactId: string, mock: boolean): Promise<ForumNew> {
  const r = await ask(env, mock, "/new", contactId);
  return { replies: count(r.replies), messages: count(r.messages), asks: count(r.asks) };
}

async function page(env: Env, contactId: string, space: SpaceAt, topic: string | null, before: Before | null, mock: boolean): Promise<Record<string, unknown>> {
  const raw = await ask(env, mock, "/page", contactId, { ...spaceBody(space), ...(topic ? { topic } : {}), ...(before ? { before } : {}) });
  const got = spaceIn(raw);
  if (!got || got.kind !== space.kind || got.id !== space.id) throw new SalesforceError("upstream", "page was for a different space");
  return raw;
}

/** A new post or reply as its writer now sees it. Salesforce must hand back the member's own post, or nothing is shown. on = the ref a reply was sent to. */
async function posted(env: Env, contactId: string, raw: Record<string, unknown>, on: string | null): Promise<ForumPosted> {
  const p = on === null ? shapePost(obj(raw.post)) : shapeReply(obj(raw.post), REPLY_MAX);
  if (!p || !p.mine || p.state === "gone") throw new SalesforceError("upstream", "post answer did not match");
  const post = on === null ? await withPostRefs(env, contactId, p as RawPost) : await withReplyRefs(env, contactId, p, undefined, p.toId ? on : null);
  return { post, support: raw.support === true };
}

interface NewPost { space: SpaceAt; title: string; text: string; topic: string | null; jpeg: Uint8Array | null; alt: string | null; workout: string | null }
/** The photo goes to Salesforce first, on no record, and the post that follows takes it. One that is never taken is swept away there. */
async function newPost(env: Env, contactId: string, v: NewPost, mock: boolean): Promise<ForumPosted> {
  let photo: string | null = null;
  if (v.jpeg) {
    const r = mock ? await ask(env, mock, "/photo", contactId, { jpeg: v.jpeg })
      : await answer(await serviceCall(env, `${FORUM_BASE}/photo`, { contact: contactId }, { type: "application/octet-stream", data: v.jpeg }, FILE_TIMEOUT_MS), contactId);
    if (!isPhotoId(r.photo)) throw new SalesforceError("upstream", "photo not saved");
    photo = r.photo;
  }
  const body = { ...spaceBody(v.space), title: v.title, text: v.text, ...(v.topic ? { topic: v.topic } : {}), ...(photo ? { photo, ...(v.alt ? { alt: v.alt } : {}) } : {}), ...(v.workout ? { workout: v.workout } : {}) };
  return posted(env, contactId, await ask(env, mock, "/post", contactId, body), null);
}

// ── routes ───────────────────────────────────────────────────────────────────

export const forum = new Hono<{ Bindings: Env; Variables: MemberVars }>();
forum.use("*", requireMember, noInput, async (c, next) => {
  if (!communityOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

/** Plenty for a conversation; a stuck button or a script can't flood a space or the moderators. Salesforce keeps a daily cap too. */
const POST_LIMIT: Limit = { free: 12, capS: 3600, quietS: NIGHT_S };
const REPORT_LIMIT: Limit = { free: 10, capS: 3600 };
const GROUP_LIMIT: Limit = { free: 60, capS: 3600 };
/** Each photo shown is one Salesforce call. */
const PICTURE_LIMIT: Limit = { free: 1000, capS: 600, quietS: NIGHT_S };
/** Each piece of a video a player asks for is one Salesforce call and up to two reads of the app's storage. */
const VIDEO_LIMIT: Limit = { free: 300, capS: 600, quietS: NIGHT_S };
const mock = (c: MC) => useMock(c.env, c.req.url);
/** Exactly these keys, and maybe these others, nothing else: anything naming a record is refused. */
const only = (b: Record<string, unknown> | null, keys: string[], maybe: string[] = []): b is Record<string, unknown> =>
  b !== null && keys.every((k) => Object.hasOwn(b, k)) && Object.keys(b).every((k) => keys.includes(k) || maybe.includes(k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof ForumRefused) return e.code === "slow_down" ? wait(c, 3600) : c.json({ error: e.code }, ["bad_text", "bad_file", "too_big"].includes(e.code) ? 400 : 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_forum_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

forum.get("/", async (c) => {
  try {
    return c.json({ ...await memberForum(c.env, c.get("member").contactId, mock(c)), studies: healthOpen(c.env, c.req.url) } satisfies MemberForum);
  } catch (e) {
    return trouble(c, "feed", e);
  }
});

/** Two numbers for My steps. */
forum.get("/new", async (c) => {
  try {
    return c.json(await whatsNew(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "new", e);
  }
});

/** The photo on a post, by the ref the post came with. Salesforce checks again that the post shows to this member. */
forum.get("/photo/:ref", async (c) => {
  const m = c.get("member");
  const id = await idIn(c.env, m.contactId, "fpic", c.req.param("ref"));
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-picture", m.memberId, PICTURE_LIMIT);
  if (w) return wait(c, w);
  try {
    const bytes = mock(c) ? samplePicture(m.contactId, id, SAMPLE_JPEG)
      : await pictureFrom(await serviceCall(c.env, `${FORUM_BASE}/photo`, { contact: m.contactId, post: id }, undefined, FILE_TIMEOUT_MS), m.contactId);
    return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, "photo", e);
  }
});

/** The video on a post, by the ref the post came with. Salesforce checks again that the post shows to this member, or is waiting for their yes. */
forum.get("/video/:ref", async (c) => {
  const m = c.get("member");
  const id = await idIn(c.env, m.contactId, "fvid", c.req.param("ref"));
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-video", m.memberId, VIDEO_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = mock(c) ? await ask(c.env, true, "/video", m.contactId, { post: id })
      : await answer(await serviceFetch(c.env, "/video", { base: FORUM_BASE, query: { contact: m.contactId, post: id } }), m.contactId);
    if (!isClipKey(r.key) || !isVideoType(r.type)) return c.json({ error: "not_found" }, 404);
    if (!c.env.MEDIA) return c.json({ error: "not_connected" }, 503);
    if (!(await takeOps(c.env, 0, 2))) return c.json({ error: "storage_full" }, 507);
    return await serveStored(c.env.MEDIA, r.key, r.type, CLIP_NAME, c.req.header("Range"));
  } catch (e) {
    return trouble(c, "video", e);
  }
});

/** {post: ref, yes}: WCF asked before showing a post about them. A yes can be taken back at any time. */
forum.post("/about", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["post", "yes"]) || typeof b.yes !== "boolean") return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "fpost", b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    const r = await ask(c.env, mock(c), "/about", m.contactId, { post: id, yes: b.yes });
    if (r.yes !== b.yes) throw new SalesforceError("upstream", "answer did not match");
    await log(c, "member.forum", m.contactId, "ok", b.yes ? "yes to a post about them" : "no to a post about them"); // never what it says
    return c.json({ yes: b.yes });
  } catch (e) {
    return trouble(c, "about", e);
  }
});

/** {group: ref} for a group they joined, {topic: ref} for one topic in the graduates' space, or {space: ref from their own page} to read that one again. */
forum.post("/open", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!b || (!only(b, ["group"]) && !only(b, ["topic"]) && !only(b, ["space"]))) return c.json({ error: "bad_request" }, 400);
  const group = b.group === undefined ? null : await idIn(c.env, m.contactId, "fgroup", b.group);
  const topic = b.topic === undefined ? null : await idIn(c.env, m.contactId, "ftopic", b.topic);
  const space: SpaceAt | null = group ? { kind: "group", id: group } : topic ? { kind: "graduates", id: null } : await openSpaceRef(c.env, m.contactId, b.space);
  if (!space) return c.json({ error: "not_found" }, 404);
  try {
    return c.json(await shapeSpace(c.env, m.contactId, space, topic, await page(c.env, m.contactId, space, topic, null, mock(c))));
  } catch (e) {
    return trouble(c, "open", e);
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
    return c.json(await shapePage(c.env, m.contactId, at.space, at.topic, await page(c.env, m.contactId, at.space, at.topic, at.before, mock(c))));
  } catch (e) {
    return trouble(c, "older", e);
  }
});

/** {post: ref from their own page}: all of it, and the replies. */
forum.post("/thread", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["post"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "fpost", b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    return c.json(await shapeThread(c.env, m.contactId, id, b.post as string, await ask(c.env, mock(c), "/thread", m.contactId, { post: id })));
  } catch (e) {
    return trouble(c, "thread", e);
  }
});

/** {space: ref from their own page, title, text}, and with it maybe a topic's ref (graduates), a photo and what's in it, and one of their own workouts. */
forum.post("/post", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["space", "title", "text"], ["topic", "photo", "alt", "workout"]) || (b.alt !== undefined && b.photo === undefined)) return c.json({ error: "bad_request" }, 400);
  const title = cleanLine(b.title, TITLE_MAX), text = cleanPostText(b.text, POST_MAX);
  const alt = b.alt === undefined ? null : cleanLine(b.alt, ALT_MAX);
  if (!title || !text || (b.alt !== undefined && !alt)) return c.json({ error: "bad_text" }, 400);
  const space = await openSpaceRef(c.env, m.contactId, b.space);
  const topic = b.topic === undefined ? null : await idIn(c.env, m.contactId, "ftopic", b.topic);
  const workout = b.workout === undefined ? null : await idIn(c.env, m.contactId, "fitmine", b.workout);
  if (!space || (b.topic !== undefined && (!topic || space.kind !== "graduates")) || (b.workout !== undefined && !workout)) return c.json({ error: "not_found" }, 404);
  if (isWcfOnly(space.kind)) return c.json({ error: "not_found" }, 404);
  // Words only on the board: a photo, a topic or a workout could give its writer away.
  if (space.kind === "board" && (b.photo !== undefined || workout)) return c.json({ error: "bad_request" }, 400);
  const jpeg = b.photo === undefined ? null : photoField(b.photo);
  if (typeof jpeg === "string") return c.json({ error: jpeg === "photo_required" ? "no_file" : jpeg }, 400);
  const w = await slowDown(c.env, "member-forum-post", m.memberId, POST_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await newPost(c.env, m.contactId, { space, title, text, topic, jpeg, alt, workout }, mock(c));
    await log(c, "member.forum", m.contactId, "ok", workout ? "post with a workout" : jpeg ? "post with a photo" : "post"); // never which workout
    return c.json(r);
  } catch (e) {
    return trouble(c, "post", e);
  }
});

/** {post: ref from their own page, text}: the post itself, or any reply under it. */
forum.post("/reply", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["post", "text"])) return c.json({ error: "bad_request" }, 400);
  const text = cleanPostText(b.text, REPLY_MAX);
  if (!text) return c.json({ error: "bad_text" }, 400);
  const id = await idIn(c.env, m.contactId, "fpost", b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-post", m.memberId, POST_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await posted(c.env, m.contactId, await ask(c.env, mock(c), "/reply", m.contactId, { post: id, text }), b.post as string);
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
  const id = await idIn(c.env, m.contactId, "fpost", b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-report", m.memberId, REPORT_LIMIT);
  if (w) return wait(c, w);
  try {
    mustBeOk(await ask(c.env, mock(c), "/report", m.contactId, { post: id, reason: b.reason satisfies ReportReason }), "report not saved");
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
  const id = await idIn(c.env, m.contactId, "fpost", b.post);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    mustBeOk(await ask(c.env, mock(c), "/remove", m.contactId, { post: id }), "not removed");
    await log(c, "member.forum", m.contactId, "ok", "remove");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

/** {group: ref, in: true | false}. */
forum.post("/group", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["group", "in"]) || typeof b.in !== "boolean") return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "fgroup", b.group);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-forum-group", m.memberId, GROUP_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await ask(c.env, mock(c), "/group", m.contactId, { group: id, in: b.in });
    if (r.group !== id || r.joined !== b.in) throw new SalesforceError("upstream", "group answer did not match");
    await log(c, "member.forum", m.contactId, "ok", b.in ? "join" : "leave"); // never which group
    return c.json({ joined: b.in, members: count(r.members) });
  } catch (e) {
    return trouble(c, "group", e);
  }
});

/** They have opened the Community page: what was new has been seen. Not worth a line in the activity log. */
forum.post("/seen", requireAppWrite, async (c) => {
  if (!only(await jsonObject(c), [])) return c.json({ error: "bad_request" }, 400);
  try {
    mustBeOk(await ask(c.env, mock(c), "/seen", c.get("member").contactId, {}), "not marked");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "seen", e);
  }
});

/** {on}: "Email me when something new is in my account". */
forum.post("/notices", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["on"]) || typeof b.on !== "boolean") return c.json({ error: "bad_request" }, 400);
  try {
    const r = await ask(c.env, mock(c), "/notices", m.contactId, { on: b.on });
    if (r.on !== b.on) throw new SalesforceError("upstream", "notices answer did not match");
    await log(c, "member.forum", m.contactId, "ok", b.on ? "email on" : "email off");
    return c.json({ on: b.on });
  } catch (e) {
    return trouble(c, "notices", e);
  }
});
