// A member's profile photo: /api/member/photo/*.
//
// Seth, Dec 21 2026: members add a photo when they create their account ("Not now" allowed). Staff see it on the
// member's Salesforce record, and so does anyone who sees the member's first name and last initial: their classmates
// and, once both have finished, other graduates.
//
// The member side's rules hold here too. Whose photo is saved or shown comes only from the session; another member's
// photo is named by a sealed ref made for this member alone, and Salesforce checks again that the two may see each
// other. The browser sends a redrawn JPEG, and the Worker still takes it apart and keeps only the picture.

import { Hono } from "hono";
import { useMock } from "./data";
import { requireAppWrite, sfAnswer } from "./guard";
import { cleanJpeg } from "./jpeg";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { PhotoRefused, openPhotoRef, ownPhoto, peerPhoto, photoStatus, removePhoto, savePhoto } from "./photo-data";
import type { Env, MemberVars } from "./types";
import { PHOTO_MAX_BYTES, PHOTO_MAX_PX, PHOTO_MIN_PX } from "../src/lib/photo";

export const photo = new Hono<{ Bindings: Env; Variables: MemberVars }>();
photo.use("*", requireMember);

/** Saving or removing: a few tries to get one they like, not a stream. */
const CHANGE_LIMIT: Limit = { free: 12, capS: 3600 };
/** Each picture shown is one Salesforce call. Plenty for a long list looked at many times a day, not enough to wear out Salesforce. */
const READ_LIMIT: Limit = { free: 1500, capS: 600 };

const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof PhotoRefused) return c.json({ error: e.code === "bad_file" || e.code === "too_big" ? e.code : "rejected" }, 400);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_photo_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** A picture to show in the page. Never kept by the browser (every /api/ answer is no-store). */
const picture = (bytes: Uint8Array) =>
  new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="photo.jpg"', "Content-Length": String(bytes.length) } });

/** Whether they have a photo yet. My steps asks, to remind them. */
photo.get("/status", noInput, async (c) => {
  try {
    return c.json(await photoStatus(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "status", e);
  }
});

/** Their own photo. */
photo.get("/", noInput, async (c) => {
  const m = c.get("member");
  const w = await slowDown(c.env, "member-photo-read", m.memberId, READ_LIMIT);
  if (w) return wait(c, w);
  try {
    const bytes = await ownPhoto(c.env, m.contactId, mock(c));
    return bytes ? picture(bytes) : c.json({ error: "no_photo" }, 404);
  } catch (e) {
    return trouble(c, "read", e);
  }
});

/** A classmate's or fellow graduate's photo, by the ref their list gave this member. */
photo.get("/of/:ref", noInput, async (c) => {
  const m = c.get("member");
  const id = await openPhotoRef(c.env, m.contactId, c.req.param("ref"));
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-photo-read", m.memberId, READ_LIMIT);
  if (w) return wait(c, w);
  try {
    const bytes = await peerPhoto(c.env, m.contactId, id, mock(c));
    return bytes ? picture(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, "peer", e);
  }
});

/** A new photo, in place of any they had. The body is the JPEG itself. */
photo.post("/", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  if ((c.req.header("Content-Type") ?? "").split(";")[0].trim().toLowerCase() !== "image/jpeg") return c.json({ error: "bad_file" }, 400);
  const len = Number(c.req.header("Content-Length"));
  if (Number.isFinite(len) && len > PHOTO_MAX_BYTES) return c.json({ error: "too_big" }, 413);
  // Read whatever was sent before trusting its size, so a body that lies about its length is still refused.
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0) return c.json({ error: "no_file" }, 400);
  if (bytes.length > PHOTO_MAX_BYTES) return c.json({ error: "too_big" }, 413);
  const clean = cleanJpeg(bytes);
  if (!clean) return c.json({ error: "bad_file" }, 400);
  const { width, height } = clean;
  if (Math.min(width, height) < PHOTO_MIN_PX || Math.max(width, height) > PHOTO_MAX_PX || Math.max(width, height) > 3 * Math.min(width, height))
    return c.json({ error: "bad_size" }, 400);
  const w = await slowDown(c.env, "member-photo", m.memberId, CHANGE_LIMIT);
  if (w) return wait(c, w);
  try {
    await savePhoto(c.env, m.contactId, clean.bytes, mock(c));
    await log(c, "member.photo", m.contactId, "ok", "added");
    return c.json({ photo: true });
  } catch (e) {
    await log(c, "member.photo", m.contactId, "error", "added");
    return trouble(c, "save", e);
  }
});

/** Take their photo away. It is deleted from Salesforce, not kept in the recycle bin. */
photo.post("/remove", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  // There is nothing to send: a body naming anything is refused.
  const sent = (await c.req.text()).trim();
  if (sent !== "" && sent !== "{}") return c.json({ error: "bad_request" }, 400);
  const w = await slowDown(c.env, "member-photo", m.memberId, CHANGE_LIMIT);
  if (w) return wait(c, w);
  try {
    await removePhoto(c.env, m.contactId, mock(c));
    await log(c, "member.photo", m.contactId, "ok", "removed");
    return c.json({ photo: false });
  } catch (e) {
    await log(c, "member.photo", m.contactId, "error", "removed");
    return trouble(c, "remove", e);
  }
});
