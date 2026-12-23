// Salesforce for members' profile photos (Apex class WCF_MemberPhoto, run by the member service user).
//
// A photo is a Salesforce File on the member's Contact, so staff see it on the record. The same rules as the rest of
// the member side hold: the Contact comes only from the session, and Salesforce must name that same Contact back.
// Another member's photo is reached by a sealed ref that opens only for the member it was made for. Salesforce checks
// again that the two may see each other (classmates, or both finished), so a ref passed to someone else opens nothing.
// Every picture is taken apart again here before anyone sees it (cleanJpeg), whoever put it in Salesforce.

import { b64ToBytes, open, seal } from "./crypto";
import { cleanJpeg } from "./jpeg";
import { MemberServiceOff, isRecordId, serviceCall } from "./member-data";
import type { Limit } from "./member-store";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env } from "./types";
import { PHOTO_MAX_BYTES, PHOTO_MAX_PX, PHOTO_MIN_PX } from "../src/lib/photo";

export const PHOTO_BASE = "/services/apexrest/wcfmemberphoto/v1";
/** Saving a photo: a few tries to get one they like, not a stream. */
export const PHOTO_CHANGE_LIMIT: Limit = { free: 12, capS: 3600 };
const REF_S = 12 * 3600;
export const FILE_TIMEOUT_MS = 30_000;
/** A Salesforce File (ContentDocument) Id. The sample data uses the same shape. */
const DOC_ID = /^069[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/;
export const isPhotoId = (x: unknown): x is string => typeof x === "string" && DOC_ID.test(x);

// ── what a member sends ──────────────────────────────────────────────────────

export type PhotoNo = "photo_required" | "no_file" | "bad_file" | "too_big" | "bad_size";

/** The picture and nothing else, or why it can't be a profile photo. */
export function checkPhoto(bytes: Uint8Array): Uint8Array | PhotoNo {
  if (bytes.length === 0) return "no_file";
  if (bytes.length > PHOTO_MAX_BYTES) return "too_big";
  const clean = cleanJpeg(bytes);
  if (!clean) return "bad_file";
  const short = Math.min(clean.width, clean.height), long = Math.max(clean.width, clean.height);
  return short < PHOTO_MIN_PX || long > PHOTO_MAX_PX || long > 3 * short ? "bad_size" : clean.bytes;
}

/** The photo that comes with the create-account form, as base64 in its JSON. */
export function photoField(x: unknown): Uint8Array | PhotoNo {
  if (typeof x !== "string" || x === "") return "photo_required";
  if (x.length > Math.ceil(PHOTO_MAX_BYTES / 3) * 4) return "too_big";
  try {
    return checkPhoto(b64ToBytes(x));
  } catch {
    return "bad_file"; // not base64
  }
}

// ── refs to other members' photos ────────────────────────────────────────────

interface PhotoRef { p: "photo"; c: string; i: string; x: number }

/** A ref the browser can ask for one listed person's photo with. It names no one and opens only for `viewer`. */
export const photoRef = (env: Env, viewer: string, photoId: string): Promise<string> =>
  seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: "photo", c: viewer, i: photoId, x: now() + REF_S } satisfies PhotoRef));

/** The photo a ref points to, or null when it isn't one made for this member, or has run out. */
export async function openPhotoRef(env: Env, viewer: string, ref: unknown): Promise<string | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 400 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<PhotoRef>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<PhotoRef>;
  } catch {
    return null;
  }
  return r && r.p === "photo" && r.c === viewer && typeof r.x === "number" && r.x >= now() && isPhotoId(r.i) ? r.i : null;
}

/** Swap each listed person's photo Id for a ref. People without a photo keep null. */
export async function withPhotoRefs<T extends { photo: string | null }>(env: Env, viewer: string, people: T[]): Promise<T[]> {
  return Promise.all(people.map(async (p) => ({ ...p, photo: p.photo ? await photoRef(env, viewer, p.photo) : null })));
}

// ── Salesforce ───────────────────────────────────────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Salesforce said no for a reason the member can act on (a file that isn't a photo, too big). */
export class PhotoRefused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function jsonCall(env: Env, path: string, contactId: string, body?: Uint8Array): Promise<Record<string, unknown>> {
  const res = await serviceCall(env, PHOTO_BASE + path, { contact: contactId }, body ? { type: "application/octet-stream", data: body } : undefined, body ? FILE_TIMEOUT_MS : undefined);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 400) {
    const why = obj(await res.json().catch(() => null)).error;
    throw new PhotoRefused(typeof why === "string" && /^[a-z_]{1,30}$/.test(why) ? why : "rejected");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member photo ${res.status}`);
  const o = obj(await res.json());
  if (!isRecordId(o.contactId) || o.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
  }
  return o;
}

/**
 * A picture from Salesforce, only if Salesforce says it answered for `subject` (the member asking, or for staff the
 * record they asked about), and only once it has been taken apart and found to be a JPEG of a sensible size. null = no
 * photo to show. Also used for photos in community posts (worker/forum.ts, worker/forum-staff.ts).
 */
export async function pictureFrom(res: Response, subject: string): Promise<Uint8Array | null> {
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member photo ${res.status}`);
  if (res.headers.get("X-WCF-Contact") !== subject) {
    await res.body?.cancel();
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "photo was for a different record");
  }
  const len = Number(res.headers.get("Content-Length"));
  if (Number.isFinite(len) && len > PHOTO_MAX_BYTES) {
    await res.body?.cancel();
    return null;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > PHOTO_MAX_BYTES) return null;
  return cleanJpeg(bytes)?.bytes ?? null;
}
const pictureCall = async (env: Env, path: string, query: Record<string, string>, contactId: string): Promise<Uint8Array | null> =>
  pictureFrom(await serviceCall(env, PHOTO_BASE + path, query, undefined, FILE_TIMEOUT_MS), contactId);

/** A picture to show in the page. Never kept by the browser (every /api/ answer is no-store). */
export const picture = (bytes: Uint8Array): Response =>
  new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="photo.jpg"', "Content-Length": String(bytes.length) } });

/** Whether the signed-in member has a photo. */
export async function photoStatus(env: Env, contactId: string, mock: boolean): Promise<{ photo: boolean }> {
  if (mock) return { photo: mockPhotos.has(contactId) };
  return { photo: (await jsonCall(env, "/me", contactId)).photo === true };
}

/** The signed-in member's own photo, or null. */
export async function ownPhoto(env: Env, contactId: string, mock: boolean): Promise<Uint8Array | null> {
  if (mock) return mockPhotos.get(contactId) ?? null;
  return pictureCall(env, "/photo", { contact: contactId }, contactId);
}

/** Another member's photo, if Salesforce agrees the signed-in member may see that person. Else null. */
export async function peerPhoto(env: Env, contactId: string, photoId: string, mock: boolean): Promise<Uint8Array | null> {
  if (mock) return photoId.startsWith("069SAMPLE") ? SAMPLE_JPEG() : null;
  return pictureCall(env, "/peer", { contact: contactId, photo: photoId }, contactId);
}

/** Put this photo on the member's Contact in place of any they had. `jpeg` has already been cleaned. */
export async function savePhoto(env: Env, contactId: string, jpeg: Uint8Array, mock: boolean): Promise<void> {
  if (mock) {
    mockPhotos.set(contactId, jpeg);
    return;
  }
  const r = await jsonCall(env, "/photo", contactId, jpeg);
  if (r.photo !== true) throw new SalesforceError("upstream", "photo not saved");
}

export { MemberServiceOff };

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const mockPhotos = new Map<string, Uint8Array>();
/** A made-up head-and-shoulders outline (120 x 120), for sample classmates and graduates. */
const SAMPLE_B64 =
  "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";
let sample: Uint8Array | null = null;
export function SAMPLE_JPEG(): Uint8Array {
  if (!sample) sample = Uint8Array.from(atob(SAMPLE_B64), (ch) => ch.charCodeAt(0));
  return sample;
}
