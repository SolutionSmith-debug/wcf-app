// The leaderboard: /api/member/leaderboard/* (Seth, Dec 24 2026: "a 1 rep max and leaderboard for squat, bench,
// deadlift, and time to run. Valid proof must be submitted to the Warriors Choice team before. Any leaderboard posting is
// approved"). Data from the Apex class WCF_MemberLeaderboard, run by the member service user:
//   GET  /               every event's two lists, best first, and the member's own results
//   POST /photo          {event, list, mark, date, version, jpeg}     a result with a picture as proof
//   POST /video/start    {event, list, mark, date, version, type, size} -> {token, partSize}
//   PUT  /video/part/:n  one piece (X-Upload: the token)
//   POST /video/finish   {token, parts}
//   POST /video/abort    {token}
//   POST /remove         {result: ref}      their own, waiting or posted, and its proof
//
// On with the Fitness page (MEMBER_FITNESS). One leaderboard for everyone with an account, in a program or not (Seth, Dec 24
// 2026: "our leaderboard are visible to everyone"); it never says who is in a program. Nothing shows to anyone else until an admin approves it (leaderboard-staff.ts). The proof sits in R2 (proof-store.ts), only staff can open it, and it is
// deleted once WCF decides or the member takes the result back. A video that still says where it was taken is refused.
//
// The workout log stays private and never feeds this. Others see a first name, last initial, photo, result and day. The
// activity log gets "result sent" and "result removed": never which event or the number. No AI agent tool reads or writes
// this, and none may be added.

// Showing the video (Seth and A.J., Dec 24 2026): picked for each result ("show"), off unless they pick it.
//   GET  /video/:ref    the video of a result on the leaderboard, for whoever sees the leaderboard. Salesforce is asked each time.
//   POST /hide          {result: ref}      their own: the result stays, its video goes
// Someone's results page is /member/fitness/leaderboard/<who>, a code made from the viewer and the person: it opens nothing for anyone else.
// Videos kept this way have a share of the storage of their own (SHOWN_VIDEO_BYTES).

import { Hono } from "hono";
import { b64ToBytes, mac, open, seal } from "./crypto";
import { useMock } from "./data";
import { isVideoType } from "./donor-data";
import { fitnessOpen, list, obj, unreadable } from "./fitness-data";
import { SampleStop } from "./fitness-sample";
import { idIn, isId, refTo } from "./forum-refs";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { sampleBoard, sampleHide, sampleRemove, sampleRoom, sampleSend, sampleVideo } from "./leaderboard-sample";
import { log, noInput, requireMember, wait } from "./member";
import { asItComes, serveStored } from "./media";
import { MemberServiceOff, memberName, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { checkPhoto, withPhotoRefs } from "./photo-data";
import { LEADER_BASE, dropProof, isProofKey, newProofKey, roomToShow } from "./proof-store";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import { checkStorageAlert, released, reserve, stored, takeOps, unreserve } from "./storage-budget";
import { maybeSaved } from "./storage-unsure";
import type { Env, MemberVars } from "./types";
import { isClean } from "./video-check";
import { isDay } from "../src/lib/donor-pages";
import { PART_BYTES } from "../src/lib/handler";
import {
  LEADER_BACK_DAYS, LEADER_EVENTS, LEADER_LISTS, LEADER_TERMS, PROOF_VIDEO_BYTES, eventOf, isBackReason, isLeaderRefusal, markOk, placed,
  type LeaderBoard, type LeaderList, type LeaderRefusal, type LeaderState, type MemberLeaders, type MyResult,
} from "../src/lib/leaderboard";
import { TOP_MAX } from "../src/lib/mp4";
import { PHOTO_MAX_BYTES } from "../src/lib/photo";

const STATES: Record<string, LeaderState> = { Waiting: "waiting", Posted: "posted", "Sent back": "back" };
export const listIn = (x: unknown): LeaderList | null => LEADER_LISTS.find((l) => l === x) ?? null;

export async function shapeLeaders(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberLeaders> {
  const codes = new Map<string, string>(), videos = new Map<string, string>();
  for (const o of list(raw.rows, 5000)) {
    if (isId(o.member) && !codes.has(o.member)) codes.set(o.member, (await mac(env.TOKEN_ENC_KEY, "leader-who", `${contactId} ${o.member}`)).slice(0, 16));
    if (isId(o.video)) videos.set(o.video, await refTo(env, contactId, "lvideo", o.video));
  }
  const rows = list(raw.rows, 5000).flatMap((o) => {
    const e = eventOf(o.event), on = listIn(o.list), name = memberName(o), photo = typeof o.photo === "string" && isId(o.photo) ? o.photo : null;
    const who = codes.get(String(o.member));
    return e && on && name && who && markOk(e, o.mark) && isDay(o.date) ? [{ event: e.key, list: on, who, video: videos.get(String(o.video)) ?? null, name, photo, mark: o.mark, date: o.date, me: o.me === true }] : [];
  });
  const boards: LeaderBoard[] = [];
  for (const e of LEADER_EVENTS) {
    for (const on of LEADER_LISTS) {
      const best = placed(e, rows.filter((r) => r.event === e.key && r.list === on)).map(({ place, who, name, photo, mark, date, me, video }) => ({ place, who, name, photo, mark, date, me, video }));
      if (best.length) boards.push({ event: e.key, list: on, rows: best });
    }
  }
  // One ref for each person's photo, however many lists they are on.
  const photos = [...new Set(rows.flatMap((r) => r.photo ?? []))].map((photo) => ({ id: photo, photo: photo as string | null }));
  const refs = new Map((await withPhotoRefs(env, contactId, photos)).map((p) => [p.id, p.photo]));
  for (const b of boards) for (const r of b.rows) r.photo = r.photo && !r.me ? refs.get(r.photo) ?? null : null;
  const mine = await Promise.all(list(raw.mine, 200).flatMap((o): Promise<MyResult>[] => {
    const e = eventOf(o.event), on = listIn(o.list), state = STATES[String(o.state)], mark = o.mark, date = o.date;
    if (!isId(o.id) || !e || !on || !state || !markOk(e, mark) || !isDay(date)) return [];
    const reason = state === "back" && isBackReason(o.reason) ? o.reason : null;
    return [refTo(env, contactId, "leader", o.id).then((ref) => ({ ref, event: e.key, list: on, mark, date, state, shows: o.shows === true, reason }))];
  }));
  const isOpen = raw.open === true;
  return { open: isOpen, boards: isOpen ? boards : [], mine };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

class Refused extends Error {
  constructor(readonly code: LeaderRefusal | "bad_details") {
    super(code);
  }
}
function refuse(status: number, code: unknown): never {
  if (code === "bad_details" || isLeaderRefusal(code)) throw new Refused(code);
  throw new SalesforceError(status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 400 ? "bad_request" : "upstream", `member leaderboard ${status}`);
}
async function ask(c: MC, sample: () => Record<string, unknown>, path: string, how: { query?: Record<string, string>; body?: Record<string, unknown> }): Promise<Record<string, unknown>> {
  const contact = c.get("member").contactId;
  if (useMock(c.env, c.req.url)) {
    try {
      return sample();
    } catch (e) {
      if (e instanceof SampleStop) refuse(e.status, e.code);
      throw e;
    }
  }
  const res = await serviceFetch(c.env, path, how.body ? { base: LEADER_BASE, body: { contact, ...how.body } } : { base: LEADER_BASE, query: { contact, ...how.query } });
  if (!res.ok) refuse(res.status, obj(await res.json().catch(() => null)).error);
  const answer: unknown = await res.json();
  try {
    return mustBeFor(answer, contact);
  } catch {
    throw new SalesforceError("upstream", "answer was for a different record", "wrong_record");   // a code of its own: no proof is kept on the word of it
  }
}

// ── routes ───────────────────────────────────────────────────────────────────

export const leaderboard = new Hono<{ Bindings: Env; Variables: MemberVars }>();
leaderboard.use("*", requireMember, noInput, async (c, next) => {
  if (!fitnessOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

const LIMIT: Limit = { free: 20, capS: 3600 };
const slow = (c: MC) => slowDown(c.env, "member-leaderboard", c.get("member").memberId, LIMIT);
/**
 * A 100 MB video is 13 pieces, and a piece that fails is sent again twice. Every piece is a counted write, and the count is one for
 * the whole app and the month: without this, one account sending a piece over and over would stop every upload until the month ends.
 */
const PIECES: Limit = { free: 300, capS: 600, quietS: 6 * 3600 };
const slowPieces = (c: MC) => slowDown(c.env, "member-leader-pieces", c.get("member").memberId, PIECES);
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> =>
  b !== null && Object.keys(b).length === keys.length && keys.every((k) => Object.hasOwn(b, k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) return c.json({ error: e.code }, e.code === "bad_details" ? 400 : e.code === "no_board" ? 403 : 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_leaderboard_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

leaderboard.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shapeLeaders(c.env, id, await ask(c, () => sampleBoard(id), "/board", {})));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

interface Sent { event: string; list: LeaderList; mark: number; date: string; show: boolean; version: string }
const FIELDS = ["event", "list", "mark", "date", "show", "version"];
/** What was sent, checked: the event's own limits, a day in the last 90, and the words as they are today. */
function sentIn(b: Record<string, unknown>): Sent | "bad_details" | "changed" {
  const e = eventOf(b.event), on = listIn(b.list), today = todayEt(), first = new Date(Date.parse(`${today}T12:00:00Z`) - LEADER_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (b.version !== LEADER_TERMS.version) return "changed";
  return e && on && markOk(e, b.mark) && isDay(b.date) && b.date <= today && b.date >= first && typeof b.show === "boolean" ? { event: e.key, list: on, mark: b.mark, date: b.date, show: b.show, version: LEADER_TERMS.version } : "bad_details";
}
/** Salesforce says first whether this could be sent, so nobody uploads a video for nothing. */
const room = async (c: MC, s: Sent) => {
  const r = await ask(c, () => sampleRoom(c.get("member").contactId, s), "/room", { query: { event: s.event, list: s.list, mark: String(s.mark), date: s.date } });
  if (r.room !== true) throw unreadable("the answer");
};
/** Puts the result in Salesforce to wait for WCF. If Salesforce says no, its proof goes too. */
async function save(c: MC, s: Sent, key: string, type: string) {
  try {
    const r = await ask(c, () => sampleSend(c.get("member").contactId, s, key, type), "/send", { body: { ...s, key, type } });
    if (r.sent !== true) throw unreadable("the answer");
    await log(c, "member.leaderboard", c.get("member").contactId, "ok", "result sent"); // never which, or the number
    await checkStorageAlert(c.env);
    return c.json({ ok: true });
  } catch (e) {
    // Salesforce may have saved the result and only its answer was lost: then the proof has to stay, or WCF has a result
    // nobody can check. The daily run deletes a file no result names (sweepProofs).
    if (!maybeSaved(e)) await dropProof(c.env, key);
    return trouble(c, "send", e);
  }
}
async function full(c: MC) {
  await checkStorageAlert(c.env);
  return c.json({ error: "storage_full" }, 507);
}
function storageTrouble(c: MC, what: string, e: unknown) {
  console.error(`proof_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  return c.json({ error: "storage_unavailable" }, 502);
}

leaderboard.post("/photo", requireAppWrite, async (c) => {
  const b = Number(c.req.header("Content-Length") ?? 0) > Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4000 ? null : await jsonObject(c), bucket = c.env.MEDIA;
  if (!only(b, [...FIELDS, "jpeg"]) || typeof b.jpeg !== "string") return c.json({ error: "bad_request" }, 400);
  const s = sentIn(b);
  if (typeof s === "string") return c.json({ error: s }, s === "changed" ? 409 : 400);
  if (eventOf(s.event)!.proof === "video") return c.json({ error: "needs_video" }, 400);
  // Only a video is ever shown: a picture of a watch or a score sheet can say more than its sender noticed.
  if (s.show) return c.json({ error: "bad_details" }, 400);
  let jpeg: Uint8Array | string;
  try {
    jpeg = checkPhoto(b64ToBytes(b.jpeg));
  } catch {
    jpeg = "bad_file";
  }
  if (typeof jpeg === "string") return c.json({ error: jpeg }, 400);
  if (!bucket) return c.json({ error: "storage_unavailable" }, 503);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    await room(c, s);
  } catch (e) {
    return trouble(c, "room", e);
  }
  const key = newProofKey();
  if (!(await reserve(c.env, key, jpeg.byteLength))) return full(c);
  if (!(await takeOps(c.env, 1, 0))) {
    await released(c.env, key);
    return full(c);
  }
  try {
    await bucket.put(key, jpeg, { httpMetadata: { contentType: "image/jpeg" } });
    await stored(c.env, key, jpeg.byteLength);
  } catch (e) {
    await dropProof(c.env, key);
    return storageTrouble(c, "photo", e);
  }
  return save(c, s, key, "image/jpeg");
});

// ── a video, in pieces ───────────────────────────────────────────────────────

const TOKEN_S = 3 * 3600;
interface ProofToken { p: "leader-proof"; c: string; r: Sent; k: string; m: string; s: number; x: number }
async function readToken(c: MC, raw: unknown): Promise<ProofToken | null> {
  if (typeof raw !== "string" || raw.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const t = JSON.parse(await open(c.env.TOKEN_ENC_KEY, raw)) as ProofToken;
    return t.p === "leader-proof" && t.c === c.get("member").contactId && t.x > now() && isProofKey(t.k) ? t : null;
  } catch {
    return null;
  }
}

leaderboard.post("/video/start", requireAppWrite, async (c) => {
  const b = await jsonObject(c), bucket = c.env.MEDIA;
  if (!only(b, [...FIELDS, "type", "size"]) || typeof b.size !== "number" || !Number.isInteger(b.size) || b.size <= 0) return c.json({ error: "bad_request" }, 400);
  const s = sentIn(b);
  if (typeof s === "string") return c.json({ error: s }, s === "changed" ? 409 : 400);
  if (!isVideoType(b.type)) return c.json({ error: "bad_video" }, 400);
  if (b.size > PROOF_VIDEO_BYTES) return c.json({ error: "video_too_big" }, 413);
  if (!bucket) return c.json({ error: "storage_unavailable" }, 503);
  const w = await slow(c);
  if (w) return wait(c, w);
  try {
    await room(c, s);
  } catch (e) {
    return trouble(c, "room", e);
  }
  if (s.show && !(await roomToShow(c.env, b.size))) return c.json({ error: "show_full" }, 409);
  const key = newProofKey();
  if (!(await reserve(c.env, key, b.size))) return full(c);
  if (!(await takeOps(c.env, 1, 0, Math.ceil(b.size / PART_BYTES) + 1))) {
    await released(c.env, key);
    return full(c);
  }
  try {
    const up = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: b.type } });
    const t: ProofToken = { p: "leader-proof", c: c.get("member").contactId, r: s, k: key, m: up.uploadId, s: b.size, x: now() + TOKEN_S };
    return c.json({ token: await seal(c.env.TOKEN_ENC_KEY, JSON.stringify(t)), partSize: PART_BYTES });
  } catch (e) {
    await released(c.env, key);
    return storageTrouble(c, "start", e);
  }
});

leaderboard.put("/video/part/:n", requireAppWrite, async (c) => {
  const t = await readToken(c, c.req.header("X-Upload")), bucket = c.env.MEDIA, n = Number(c.req.param("n")), len = Number(c.req.header("Content-Length"));
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  if (!/^\d{1,3}$/.test(c.req.param("n")) || n < 1 || n > Math.ceil(t.s / PART_BYTES) || !Number.isFinite(len) || len <= 0 || len > PART_BYTES) return c.json({ error: "bad_request" }, 400);
  const w = await slowPieces(c);
  if (w) return wait(c, w);
  if (!c.req.raw.body) return c.json({ error: "bad_request" }, 400);
  if (!(await takeOps(c.env, 1, 0))) return full(c);
  try {
    return c.json({ etag: (await bucket.resumeMultipartUpload(t.k, t.m).uploadPart(n, asItComes(c.req.raw.body, len))).etag });
  } catch (e) {
    return storageTrouble(c, "part", e);
  }
});

leaderboard.post("/video/finish", requireAppWrite, async (c) => {
  const b = await jsonObject(c), t = only(b, ["token", "parts"]) ? await readToken(c, b.token) : null, bucket = c.env.MEDIA;
  if (!b || !t || !bucket) return c.json({ error: "bad_upload" }, 400);
  const parts = list(b.parts, 200).flatMap((p, i): R2UploadedPart[] => (p.n === i + 1 && typeof p.etag === "string" && p.etag && p.etag.length <= 200 ? [{ partNumber: i + 1, etag: p.etag }] : []));
  if (parts.length !== Math.ceil(t.s / PART_BYTES)) return c.json({ error: "bad_request" }, 400);
  // Putting the pieces together is a counted write too, and can be asked for again and again with one token.
  const w = await slowPieces(c);
  if (w) return wait(c, w);
  const drop = async () => {
    await bucket.resumeMultipartUpload(t.k, t.m).abort().catch(() => undefined);
    await dropProof(c.env, t.k);
  };
  // One write to put the pieces together; the reads are the ones isClean can make.
  if (!(await takeOps(c.env, 1, TOP_MAX + 2))) {
    await drop();
    return full(c);
  }
  let type: string | null;
  try {
    const o = await bucket.resumeMultipartUpload(t.k, t.m).complete(parts);
    await stored(c.env, t.k, o.size);
    type = o.size === t.s ? await isClean(bucket, t.k, o.size) : null;
  } catch (e) {
    // Sent twice: the first one may be a result by now, so its file stays. The daily run clears it if it isn't.
    return storageTrouble(c, "finish", e);
  }
  if (!type) {
    await drop();
    return c.json({ error: "bad_video" }, 400);
  }
  return save(c, t.r, t.k, type);
});

leaderboard.post("/video/abort", requireAppWrite, async (c) => {
  const b = await jsonObject(c), t = only(b, ["token"]) ? await readToken(c, b.token) : null, bucket = c.env.MEDIA;
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  await bucket.resumeMultipartUpload(t.k, t.m).abort().catch(() => undefined);   // finished, or thrown away already
  await unreserve(c.env, t.k);
  return c.json({ ok: true });
});

// ── the video on someone's results page ──────────────────────────────────────

/** A player asks for one video in many pieces. Someone who watches a few every day never has a quiet day, so this count clears after six quiet hours. */
const PLAYS: Limit = { free: 600, capS: 3600, quietS: 6 * 3600 };
leaderboard.get("/video/:ref", async (c) => {
  const m = c.get("member"), id = await idIn(c.env, m.contactId, "lvideo", c.req.param("ref"));
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-leader-video", m.memberId, PLAYS);
  if (w) return wait(c, w);
  try {
    const p = await ask(c, () => sampleVideo(m.contactId, id), "/video", { query: { result: id } });
    if (!isProofKey(p.key) || !isVideoType(p.type)) throw unreadable("the video");
    if (!c.env.MEDIA) return c.json({ error: "storage_unavailable" }, 503);
    if (!(await takeOps(c.env, 0, 2))) return c.json({ error: "storage_full" }, 507);
    return await serveStored(c.env.MEDIA, p.key, p.type, "leaderboard-video", c.req.header("Range"));
  } catch (e) {
    return trouble(c, "video", e);
  }
});

/** Taking a result back, or its video, is never slowed down. */
leaderboard.post("/hide", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["result"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "leader", b.result);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    const r = await ask(c, () => sampleHide(m.contactId, id), "/hide", { body: { result: id } });
    if (r.hidden !== true) throw unreadable("the answer");
    await dropProof(c.env, r.key);
    await log(c, "member.leaderboard", m.contactId, "ok", "result video hidden");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "hide", e);
  }
});

leaderboard.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c), m = c.get("member");
  if (!only(b, ["result"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "leader", b.result);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    const r = await ask(c, () => sampleRemove(m.contactId, id), "/remove", { body: { result: id } });
    if (r.removed !== true) throw unreadable("the answer");
    await dropProof(c.env, r.key);
    await log(c, "member.leaderboard", m.contactId, "ok", "result removed");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});
