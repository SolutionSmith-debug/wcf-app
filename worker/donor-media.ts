// Photos and videos of what a sponsorship's gifts pay for, kept by staff: /api/donor-pages/media/*. A.J. and Seth, Dec 23
// 2026: "a photo video upload link to what donors are actually donating for".
//
//   GET  /:id/photo               the photo, or a video's still picture
//   GET  /:id/video               the video, in the pieces a player asks for
//   POST /                        {listing, caption, jpeg}   a photo
//   POST /video/start             {listing, caption, type, size} -> {token, partSize}
//   PUT  /video/part/:n           one piece (X-Upload: the token)
//   POST /video/finish            {token, parts, jpeg}   jpeg = the still picture
//   POST /video/abort             {token}
//   POST /:id/remove
//
// Who may: the Apex class WCF_AppDonorPages decides, as the signed-in person, like the rest of Donor pages. A video sits in
// the app's storage (R2) beside dog handlers' videos and counts against the same free allowance (storage-budget.ts); its
// record in Salesforce is what makes it exist. Pictures are taken apart again here (jpeg.ts), and a video that still says
// where it was taken is refused. The activity log gets the listing or record and what was done, never the caption.

import { Hono } from "hono";
import { b64ToBytes, open, seal } from "./crypto";
import { isVideoKey, isVideoType, line, newVideoKey, obj } from "./donor-data";
import { BASE, ask, isId, log, picture, shapeStaffListing, trouble } from "./donor-pages";
import { sampleMediaAdd, sampleMediaPhoto, sampleMediaRemove, sampleMediaRoom, sampleMediaVideo } from "./donor-pages-sample";
import { jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { serveStored, sniff } from "./media";
import { checkPhoto } from "./photo-data";
import { SalesforceError, apex } from "./salesforce";
import { now } from "./session";
import { checkStorageAlert, released, reserve, stored, takeOps, unreserve } from "./storage-budget";
import type { Env, Vars } from "./types";
import { MEDIA_MAX, SPONSOR_VIDEO_BYTES, type MediaKind } from "../src/lib/donor-pages";
import { PART_BYTES } from "../src/lib/handler";
import { TELLS, TOP_MAX, details, topBoxes } from "../src/lib/mp4";
import { PHOTO_MAX_BYTES } from "../src/lib/photo";

export const donorMedia = new Hono<{ Bindings: Env; Variables: Vars }>();
donorMedia.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

const TOKEN_S = 3 * 3600;
const JSON_MAX = Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 40_000;
const only = (b: Record<string, unknown>, keys: string[]) => Object.keys(b).every((k) => keys.includes(k));
async function readBody(c: C, keys: string[]): Promise<Record<string, unknown> | null> {
  const b = Number(c.req.header("Content-Length") ?? 0) > JSON_MAX ? null : await jsonObject(c);
  return b && only(b, keys) ? b : null;
}
/** What it shows, in one line. Required: it is also what a screen reader says. */
const caption = (x: unknown): string | null => (typeof x === "string" && x.trim().length <= MEDIA_MAX.caption ? line(x, MEDIA_MAX.caption) : null);

/** The picture as base64 in the JSON, taken apart here: its bytes, or why not. */
function jpegOf(x: unknown): Uint8Array | string {
  if (typeof x !== "string" || !x) return "no_file";
  try {
    return checkPhoto(b64ToBytes(x));
  } catch {
    return "bad_file";
  }
}
function toB64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

interface Added { listing: string; kind: MediaKind; caption: string; key: string | null; type: string | null; size: number | null }
/** Puts the record and its picture in Salesforce, and gives back the listing as it now stands. */
async function save(c: C, m: Added, jpeg: Uint8Array) {
  const raw = await ask<unknown>(c, () => sampleMediaAdd(m, jpeg),
    () => apex(c.env, c.get("session"), "POST", "/media/save", undefined, { ...m, jpeg: toB64(jpeg) }, BASE));
  return shapeStaffListing(obj(raw).listing);
}

donorMedia.post("/", requireAppWrite, async (c) => {
  const b = await readBody(c, ["listing", "caption", "jpeg"]), words = caption(b?.caption);
  if (!b || !isId(b.listing) || !words) return c.json({ error: "bad_request" }, 400);
  const jpeg = jpegOf(b.jpeg);
  if (typeof jpeg === "string") return c.json({ error: jpeg }, jpeg === "too_big" ? 413 : 400);
  try {
    const l = await save(c, { listing: b.listing, kind: "photo", caption: words, key: null, type: null, size: null }, jpeg);
    await log(c, "donorpages.media", b.listing, "add photo");
    return c.json(l);
  } catch (e) {
    await log(c, "donorpages.media", b.listing, "add photo", e);
    return trouble(c, e);
  }
});

// ── a video, in pieces ───────────────────────────────────────────────────────

interface VideoToken { p: "sponsor-video"; u: string; l: string; w: string; k: string; m: string; t: string; s: number; x: number }

async function readToken(c: C, raw: unknown): Promise<VideoToken | null> {
  if (typeof raw !== "string" || raw.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const t = JSON.parse(await open(c.env.TOKEN_ENC_KEY, raw)) as VideoToken;
    return t.p === "sponsor-video" && t.u === c.get("session").sfUserId && t.x > now() && isVideoKey(t.k) ? t : null;
  } catch {
    return null;
  }
}
async function full(c: C) {
  await checkStorageAlert(c.env);
  return c.json({ error: "storage_full" }, 507);
}
const storageTrouble = (c: C, what: string, e: unknown) => {
  console.error(`donor_video_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  return c.json({ error: "storage_unavailable" }, 502);
};

donorMedia.post("/video/start", requireAppWrite, async (c) => {
  const b = await readBody(c, ["listing", "caption", "type", "size"]), words = caption(b?.caption);
  if (!b || !isId(b.listing) || !words || typeof b.size !== "number" || !Number.isInteger(b.size) || b.size <= 0) return c.json({ error: "bad_request" }, 400);
  if (!isVideoType(b.type)) return c.json({ error: "bad_video" }, 400);
  if (b.size > SPONSOR_VIDEO_BYTES) return c.json({ error: "video_too_big" }, 413);
  const bucket = c.env.MEDIA;
  if (!bucket) return c.json({ error: "storage_unavailable" }, 503);
  // Salesforce says first whether this person may, and whether there is room on the listing: nothing is sent for nothing.
  try {
    await ask(c, () => sampleMediaRoom(b.listing as string), () => apex(c.env, c.get("session"), "GET", "/media/room", { listing: b.listing as string }, undefined, BASE));
  } catch (e) {
    return trouble(c, e);
  }
  const key = newVideoKey();
  if (!(await reserve(c.env, key, b.size))) return full(c);
  if (!(await takeOps(c.env, 1, 0, Math.ceil(b.size / PART_BYTES) + 1))) {
    await released(c.env, key);
    return full(c);
  }
  try {
    const up = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: b.type } });
    const t: VideoToken = { p: "sponsor-video", u: c.get("session").sfUserId, l: b.listing, w: words, k: key, m: up.uploadId, t: b.type, s: b.size, x: now() + TOKEN_S };
    return c.json({ token: await seal(c.env.TOKEN_ENC_KEY, JSON.stringify(t)), partSize: PART_BYTES });
  } catch (e) {
    await released(c.env, key);
    return storageTrouble(c, "start", e);
  }
});

donorMedia.put("/video/part/:n", requireAppWrite, async (c) => {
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

/** Whether the stored file is a video with its hidden details gone. The browser takes them out; this makes sure. */
async function isClean(bucket: R2Bucket, key: string, size: number): Promise<string | null> {
  const read = async (offset: number, length: number) => {
    const o = await bucket.get(key, { range: { offset, length } });
    if (!o) throw new Error("the video is gone");
    return new Uint8Array(await o.arrayBuffer());
  };
  const type = sniff(await read(0, Math.min(64, size)));
  if (!isVideoType(type)) return null;
  const top = await topBoxes(size, read), moov = top?.find((x) => x.type === "moov");
  if (!top || !moov || top.some((x) => TELLS.has(x.type))) return null;
  return details(await read(moov.start, moov.end - moov.start))?.length === 0 ? type : null;
}

donorMedia.post("/video/finish", requireAppWrite, async (c) => {
  const b = await readBody(c, ["token", "parts", "jpeg"]), t = await readToken(c, b?.token), bucket = c.env.MEDIA;
  if (!b || !t || !bucket) return c.json({ error: "bad_upload" }, 400);
  const parts = (Array.isArray(b.parts) ? b.parts : []).map(obj).flatMap((p, i): R2UploadedPart[] =>
    p.n === i + 1 && typeof p.etag === "string" && p.etag && p.etag.length <= 200 ? [{ partNumber: i + 1, etag: p.etag }] : []);
  if (parts.length !== Math.ceil(t.s / PART_BYTES)) return c.json({ error: "bad_request" }, 400);
  const jpeg = jpegOf(b.jpeg);
  if (typeof jpeg === "string") return c.json({ error: jpeg }, 400);
  const drop = async () => {
    await bucket.delete(t.k).catch(() => undefined);
    await bucket.resumeMultipartUpload(t.k, t.m).abort().catch(() => undefined);
    await released(c.env, t.k);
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
    await drop();
    return storageTrouble(c, "finish", e);
  }
  if (!type) {
    await drop();
    return c.json({ error: "bad_video" }, 400);
  }
  try {
    const l = await save(c, { listing: t.l, kind: "video", caption: t.w, key: t.k, type, size: t.s }, jpeg);
    await log(c, "donorpages.media", t.l, "add video");
    await checkStorageAlert(c.env);
    return c.json(l);
  } catch (e) {
    await drop();
    await log(c, "donorpages.media", t.l, "add video", e);
    return trouble(c, e);
  }
});

donorMedia.post("/video/abort", requireAppWrite, async (c) => {
  const t = await readToken(c, (await readBody(c, ["token"]))?.token), bucket = c.env.MEDIA;
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  await bucket.resumeMultipartUpload(t.k, t.m).abort().catch(() => undefined);   // finished, or thrown away already
  await unreserve(c.env, t.k);
  return c.json({ ok: true });
});

// ── seeing one, and taking it off ────────────────────────────────────────────

donorMedia.get("/:id/photo", (c) => picture(c, "/media", c.req.param("id"), () => sampleMediaPhoto(c.req.param("id"))));

donorMedia.get("/:id/video", async (c) => {
  const id = c.req.param("id");
  if (!isId(id)) return c.json({ error: "bad_request" }, 400);
  try {
    const v = obj(await ask<unknown>(c, () => sampleMediaVideo(id), () => apex(c.env, c.get("session"), "GET", "/media/video", { id }, undefined, BASE)));
    if (!isVideoKey(v.key) || !isVideoType(v.type)) throw new SalesforceError("not_found", "no video");
    if (!c.env.MEDIA) return c.json({ error: "storage_unavailable" }, 503);
    if (!(await takeOps(c.env, 0, 2))) return await full(c);
    return await serveStored(c.env.MEDIA, v.key, v.type, "sponsorship-video", c.req.header("Range"));
  } catch (e) {
    return trouble(c, e);
  }
});

donorMedia.post("/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await readBody(c, []);
  if (!isId(id) || !b) return c.json({ error: "bad_request" }, 400);
  try {
    const r = obj(await ask<unknown>(c, () => sampleMediaRemove(id), () => apex(c.env, c.get("session"), "POST", "/media/remove", undefined, { id }, BASE)));
    if (isVideoKey(r.key) && c.env.MEDIA) {
      // Donors can't reach it any more. If the file itself won't go now, say so in the log and leave it counted.
      try {
        await c.env.MEDIA.delete(r.key);
        await released(c.env, r.key);
      } catch {
        console.error("donor_video_delete_failed", id);
      }
    }
    const l = shapeStaffListing(r.listing);
    await log(c, "donorpages.media", l.id, "remove");
    return c.json(l);
  } catch (e) {
    await log(c, "donorpages.media", id, "remove", e);
    return trouble(c, e);
  }
});
