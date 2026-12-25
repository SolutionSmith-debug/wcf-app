// Videos on posts from WCF in the member community: /api/forum/video/* (Seth and A.J., Dec 24 2026).
//
//   POST /start       {kind, cohortId, groupId, type, size} -> {token, partSize}
//   PUT  /part/:n     one piece (X-Upload: the token)
//   POST /finish      {token, parts, ...the post, as /api/forum/say takes it}   photo = the picture shown before it plays
//   POST /abort       {token}
//   GET  /:id         the video on a post, in the pieces a player asks for
//   POST /:id/remove  take the video off its post for good
//
// Who may: the Apex class WCF_AppForum decides, as the signed-in person: moderators only. A video sits in the app's storage (R2)
// beside the others and counts against the same free allowance (storage-budget.ts); its post in Salesforce is what makes it exist, so
// the post is saved in the same step that finishes the file, and a file whose post isn't saved is deleted (storage-unsure.ts when nobody can tell). A video that still says where it was
// taken is refused (video-check.ts). The activity log gets the post and what was done, never the words. Never an agent tool.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { isVideoType } from "./donor-data";
import { CLIP_NAME, isClipKey, newClipKey } from "./forum-clips";
import { SAY_KEYS, ask, checkSay, log, outcomeOf, sayAsWcf, sayWhat, spaceAsked, trouble, whyOf } from "./forum-staff";
import { communityOpen } from "./forum-switch";
import { isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { serveStored } from "./media";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import { checkStorageAlert, released, reserve, stored, takeOps, unreserve } from "./storage-budget";
import { askLater, maybeSaved } from "./storage-unsure";
import type { Env, Vars } from "./types";
import { isClean } from "./video-check";
import { SPONSOR_VIDEO_BYTES } from "../src/lib/donor-pages";
import { PART_BYTES } from "../src/lib/handler";
import { TOP_MAX } from "../src/lib/mp4";

export const forumVideo = new Hono<{ Bindings: Env; Variables: Vars }>();
forumVideo.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  if (!communityOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

const TOKEN_S = 3 * 3600;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => b !== null && Object.keys(b).every((k) => keys.includes(k));
const isId = (x: unknown): x is string => typeof x === "string" && (isSfId(x) || isSampleId(x));

interface ClipToken { p: "community-video"; u: string; k: string; m: string; t: string; s: number; x: number }
async function readToken(c: C, raw: unknown): Promise<ClipToken | null> {
  if (typeof raw !== "string" || raw.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const t = JSON.parse(await open(c.env.TOKEN_ENC_KEY, raw)) as ClipToken;
    return t.p === "community-video" && t.u === c.get("session").sfUserId && t.x > now() && isClipKey(t.k) ? t : null;
  } catch {
    return null;
  }
}
async function full(c: C) {
  await checkStorageAlert(c.env);
  return c.json({ error: "storage_full" }, 507);
}
const storageTrouble = (c: C, what: string, e: unknown) => {
  console.error(`community_video_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  return c.json({ error: "storage_unavailable" }, 502);
};

forumVideo.post("/start", requireAppWrite, async (c) => {
  const b = await jsonObject(c), space = only(b, ["kind", "cohortId", "groupId", "type", "size"]) ? spaceAsked(b) : null;
  if (!b || !space || space.kind === "board" || typeof b.size !== "number" || !Number.isInteger(b.size) || b.size <= 0) return c.json({ error: "bad_request" }, 400);
  if (!isVideoType(b.type)) return c.json({ error: "bad_video" }, 400);
  if (b.size > SPONSOR_VIDEO_BYTES) return c.json({ error: "video_too_big" }, 413);
  const bucket = c.env.MEDIA;
  if (!bucket) return c.json({ error: "storage_unavailable" }, 503);
  // Salesforce says first whether this person moderates and the space is there: nothing is sent for nothing.
  try {
    await ask(c, "POST", "/space", { kind: space.kind, ...(space.cohortId ? { cohort: space.cohortId } : {}), ...(space.groupId ? { group: space.groupId } : {}) });
  } catch (e) {
    return trouble(c, e);
  }
  const key = newClipKey();
  if (!(await reserve(c.env, key, b.size))) return full(c);
  if (!(await takeOps(c.env, 1, 0, Math.ceil(b.size / PART_BYTES) + 1))) {
    await released(c.env, key);
    return full(c);
  }
  try {
    const up = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: b.type } });
    const t: ClipToken = { p: "community-video", u: c.get("session").sfUserId, k: key, m: up.uploadId, t: b.type, s: b.size, x: now() + TOKEN_S };
    return c.json({ token: await seal(c.env.TOKEN_ENC_KEY, JSON.stringify(t)), partSize: PART_BYTES });
  } catch (e) {
    await released(c.env, key);
    return storageTrouble(c, "start", e);
  }
});

forumVideo.put("/part/:n", requireAppWrite, async (c) => {
  const t = await readToken(c, c.req.header("X-Upload")), bucket = c.env.MEDIA, n = Number(c.req.param("n")), len = Number(c.req.header("Content-Length"));
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  if (!/^\d{1,3}$/.test(c.req.param("n")) || n < 1 || n > Math.ceil(t.s / PART_BYTES) || !Number.isFinite(len) || len <= 0 || len > PART_BYTES) return c.json({ error: "bad_request" }, 400);
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength !== len) return c.json({ error: "bad_request" }, 400);
  if (!(await takeOps(c.env, 1, 0))) return full(c);
  try {
    return c.json({ etag: (await bucket.resumeMultipartUpload(t.k, t.m).uploadPart(n, buf)).etag });
  } catch (e) {
    return storageTrouble(c, "part", e);
  }
});

forumVideo.post("/finish", requireAppWrite, async (c) => {
  const b = await jsonObject(c), t = await readToken(c, b?.token), bucket = c.env.MEDIA;
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  if (!only(b, ["token", "parts", ...SAY_KEYS])) return c.json({ error: "bad_request" }, 400);
  const { token: _, parts: sent, ...words } = b;
  const v = checkSay(words);
  if (typeof v === "string") return c.json({ error: v }, 400);
  if (!v.jpeg) return c.json({ error: "no_file" }, 400);
  const parts = (Array.isArray(sent) ? sent : []).map(obj).flatMap((p, i): R2UploadedPart[] =>
    p.n === i + 1 && typeof p.etag === "string" && p.etag && p.etag.length <= 200 ? [{ partNumber: i + 1, etag: p.etag }] : []);
  if (parts.length !== Math.ceil(t.s / PART_BYTES)) return c.json({ error: "bad_request" }, 400);
  const drop = async () => {
    await bucket.delete(t.k).catch(() => undefined);
    await bucket.resumeMultipartUpload(t.k, t.m).abort().catch(() => undefined);
    await released(c.env, t.k);
  };
  // One write to put the pieces together; the reads are the ones isClean can make.
  if (!(await takeOps(c.env, 1, TOP_MAX + 3))) {
    await drop();
    return full(c);
  }
  let type: string | null;
  try {
    const o = await bucket.resumeMultipartUpload(t.k, t.m).complete(parts);
    await stored(c.env, t.k, o.size);
    type = o.size === t.s ? await isClean(bucket, t.k, o.size) : null;
  } catch (e) {
    // Finished before, by a try whose answer was lost: that file may have its record.
    if (await bucket.head(t.k).catch(() => null)) await askLater(c.env, t.k);
    else await drop();
    return storageTrouble(c, "finish", e);
  }
  if (!type) {
    await drop();
    return c.json({ error: "bad_video" }, 400);
  }
  try {
    const post = await sayAsWcf(c, v, { key: t.k, type, bytes: t.s });
    await log(c, "forum.say", "ok", post.id, sayWhat(v, true));
    await checkStorageAlert(c.env);
    return c.json({ ok: true, post });
  } catch (e) {
    // Salesforce may have saved it and only the answer was lost: then the file has to stay.
    if (maybeSaved(e)) await askLater(c.env, t.k);
    else await drop();
    await log(c, "forum.say", outcomeOf(e), null, `${sayWhat(v, true)} (${whyOf(e)})`);
    return trouble(c, e);
  }
});

forumVideo.post("/abort", requireAppWrite, async (c) => {
  const b = await jsonObject(c), t = only(b, ["token"]) ? await readToken(c, b.token) : null, bucket = c.env.MEDIA;
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  await bucket.resumeMultipartUpload(t.k, t.m).abort().catch(() => undefined);   // finished, or thrown away already
  await unreserve(c.env, t.k);
  return c.json({ ok: true });
});

forumVideo.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!isId(id)) return c.json({ error: "bad_request" }, 400);
  try {
    const v = obj(await ask(c, "GET", "/video", undefined, { post: id }));
    if (!isClipKey(v.key) || !isVideoType(v.type)) throw new SalesforceError("not_found", "no video");
    if (!c.env.MEDIA) return c.json({ error: "storage_unavailable" }, 503);
    if (!(await takeOps(c.env, 0, 2))) return await full(c);
    return await serveStored(c.env.MEDIA, v.key, v.type, CLIP_NAME, c.req.header("Range"));
  } catch (e) {
    return trouble(c, e);
  }
});

forumVideo.post("/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!isId(id) || !only(await jsonObject(c), [])) return c.json({ error: "bad_request" }, 400);
  try {
    const r = obj(await ask(c, "POST", "/unvideo", { post: id }));
    if (isClipKey(r.key) && c.env.MEDIA) {
      // Members can't reach it any more. If the file itself won't go now, say so in the log and leave it counted.
      try {
        await c.env.MEDIA.delete(r.key);
        await released(c.env, r.key);
      } catch {
        console.error("community_video_delete_failed", id);
      }
    }
    await log(c, "forum.video", "ok", id, "remove");
    return c.json({ ok: true });
  } catch (e) {
    await log(c, "forum.video", outcomeOf(e), id, `remove (${whyOf(e)})`);
    return trouble(c, e);
  }
});
