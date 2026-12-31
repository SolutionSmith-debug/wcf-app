// Dog handlers: /api/member/handler/*. Training photos and videos (kept in app storage, R2),
// dog expense receipts and dog records (kept as Salesforce Files on the handler's Contact).
//
// The member-side rules hold here too. The Contact comes only from the session. Dogs and uploads are
// named by sealed refs that open only for the member they were made for. Salesforce checks again that
// the member is a handler and the dog is theirs, and every answer must name the same Contact.
// A file's type comes from its first bytes, never from its name or what the browser says.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { handlersMayLook, lessonList } from "./dog-lessons";
import { DogPhotoNo, dogPhoto, saveDogPhoto, sentPhoto } from "./dog-photo";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import {
  MemberServiceOff, Refused, addPractice, amendUpload, createUpload, etToday, handlerInfo, handlerUploads, isStorageKey, newStorageKey, openDogRef, handlerExpenses,
  commandLesson, handlerHandbook, handlerHandbookFile, openPracticeRef, openUploadRef, practiceLog, removePractice, removeUpload, renameDog, setLevel, uploadFile, type UploadFields,
} from "./handler-data";
import { expensePdf } from "./expense-pdf";
import { dogRecord } from "./dog-tag-data";
import { trainingHistoryPdf } from "./training-history-pdf";
import { PlaceNo, cleanPoint, findWhere, openWhere } from "./training-weather";
import { asItComes, cleanFileName, fileHeaders, serveStored, sniff, storedHead } from "./media";
import { PHOTO_CHANGE_LIMIT, picture } from "./photo-data";
import { log, noInput, requireMember, wait } from "./member";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import { saveKey } from "./save-key";
import { checkStorageAlert, released, reserve, roomForPhoto, storageUse, stored, takeOps, unreserve } from "./storage-budget";
import { askLater, maybeSaved } from "./storage-unsure";
import { now } from "./session";
import type { Env, MemberVars } from "./types";
import {
  AMOUNT_MAX, DOC_TYPES, DUE_FOR_MAX, DUE_MAX_YEARS, MAX_DOC_BYTES, MAX_PARTS, MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, NOTE_MAX, PART_BYTES, PHOTO_TYPES, VENDOR_MAX, VIDEO_TYPES,
  addYears, categoriesFor, daysBetween, dogNameFrom, expenseFile, expensePeriod, isAmount, isDay, type UploadKind,
} from "../src/lib/handler";
import { isHandbookFile } from "../src/lib/dog-handbook";
import { typedAmount } from "../src/lib/format";
import { BACK_DAYS, MINUTES_MAX, SKILLS_MAX, SKILL_MAX_LEN, hasLevel, historyAsk, isPercent } from "../src/lib/practice";
import { PLACE_MAX, PLACE_NAME_MAX, isTime } from "../src/lib/training-weather";

export const handler = new Hono<{ Bindings: Env; Variables: MemberVars }>();
handler.use("*", requireMember);

/** New uploads per member: plenty for a busy week, not enough to fill storage. Changes are cheaper. */
const UPLOAD_LIMIT: Limit = { free: 40, capS: 3600, quietS: NIGHT_S };
/**
 * Pieces sent, counted for the member. All of the app's storage is about 1,150 pieces, so nobody uploading real files gets near this,
 * even with pieces sent again after a lost connection. Every piece is a counted write, and that count is one for the whole app.
 */
const PIECES: Limit = { free: 1200, capS: 600, quietS: NIGHT_S };
const slowPieces = (c: MC) => slowDown(c.env, "handler-pieces", c.get("member").memberId, PIECES);
const CHANGE_LIMIT: Limit = { free: 60, capS: 600, quietS: NIGHT_S };
/** A dog's name changes once or twice, not all day: each change is kept on its record. */
const NAME_LIMIT: Limit = { free: 10, capS: 3600, quietS: NIGHT_S };
/** Practice sessions: a few a day is normal; this only stops a script. */
const PRACTICE_LIMIT: Limit = { free: 30, capS: 3600, quietS: NIGHT_S };
/** Looking up a place and its weather: a few tries for one practice is normal. */
const WHERE_LIMIT: Limit = { free: 30, capS: 600, quietS: NIGHT_S };
const HISTORY_LIMIT: Limit = { free: 10, capS: 600, quietS: NIGHT_S };
/** The sliders save by themselves, so someone going down the whole list sends one for each command. */
const LEVEL_LIMIT: Limit = { free: 120, capS: 600, quietS: NIGHT_S };
const MEDIA_TOKEN_S = 6 * 3600;

// ── helpers ──────────────────────────────────────────────────────────────────

const mock = (c: MC) => useMock(c.env, c.req.url);

/** Salesforce or storage trouble as a plain answer. A reason the member can act on is passed on as it is. */
function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) {
    const known = ["not_handler", "not_your_dog", "bad_dog_name", "same_name", "already_seen", "not_editable", "bad_request", "bad_file", "too_old"];
    return c.json({ error: known.includes(e.code) ? e.code : "rejected" }, 400);
  }
  console.error(`handler_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  try {
    const a = sfAnswer(e);
    return c.json({ error: a.status === 404 ? "not_found" : "salesforce_unavailable" }, a.status === 404 ? 404 : 502);
  } catch {
    return c.json({ error: "storage_unavailable" }, 502);
  }
}

/** Plain text a member typed: no control characters except new lines, trimmed, null when empty. */
function text(x: unknown, max: number): string | null | "bad" {
  if (x === undefined || x === null || x === "") return null;
  if (typeof x !== "string") return "bad";
  const t = x.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim();
  if (t.length > max) return "bad";
  return t || null;
}

/** A day from 2000 up to tomorrow (a receipt can't be from next week). */
function pastDay(x: unknown): string | null | "bad" {
  if (x === undefined || x === null || x === "") return null;
  if (!isDay(x)) return "bad";
  const t = Date.parse(`${x}T12:00:00Z`);
  return t < Date.UTC(2000, 0, 1) || t > Date.now() + 2 * 86_400_000 ? "bad" : x;
}

function money(x: unknown): number | null | "bad" {
  if (x === undefined || x === null || x === "") return null;
  const n = typeof x === "string" ? typedAmount(x) : x;
  if (typeof n !== "number" || !Number.isFinite(n)) return "bad";
  const r = Math.round(n * 100) / 100;
  return isAmount(r) && r > 0 && r <= AMOUNT_MAX ? r : "bad";
}

/** When a dog record is next due: a day from 2000 up to ten years ahead. */
function dueDay(x: unknown): string | null | "bad" {
  if (x === undefined || x === null || x === "") return null;
  if (!isDay(x)) return "bad";
  return x < "2000-01-01" || x > addYears(etToday(), DUE_MAX_YEARS) ? "bad" : x;
}

const blank = (x: unknown) => x === undefined || x === null || x === "";

interface Details { category: string | null; date: string | null; amount: number | null; vendor: string | null; note: string | null; due: string | null; dueFor: string | null }

/**
 * The details of a receipt or dog record. A receipt needs a date, an amount and what it was for; a record needs its type
 * and date, and can say when the next one is due and what is due.
 */
function details(kind: UploadKind, b: Record<string, unknown>): Details | null {
  const category = typeof b.category === "string" && categoriesFor(kind).includes(b.category) ? b.category : null;
  const date = pastDay(b.date), note = text(b.note, NOTE_MAX);
  if (!category || date === "bad" || !date || note === "bad") return null;
  if (kind === "receipt") {
    const amount = money(b.amount), vendor = text(b.vendor, VENDOR_MAX);
    if (amount === "bad" || amount === null || vendor === "bad" || !blank(b.due) || !blank(b.dueFor)) return null;
    return { category, date, amount, vendor, note, due: null, dueFor: null };
  }
  if (!blank(b.amount) || !blank(b.vendor)) return null;
  const due = dueDay(b.due), dueFor = text(b.dueFor, DUE_FOR_MAX);
  // The next one falls due after the date on this record.
  if (due === "bad" || dueFor === "bad" || (due !== null && due <= date)) return null;
  return { category, date, amount: null, vendor: null, note, due, dueFor };
}

const flag = (x: unknown) => x === true || x === "1" || x === "true";

/** Each picture is one Salesforce call. */
const PHOTO_READ_LIMIT: Limit = { free: 600, capS: 600, quietS: NIGHT_S };

/** Their dog's photo. Salesforce checks again that the dog is placed with them. */
handler.get("/dog/:ref/photo", noInput, async (c) => {
  const m = c.get("member");
  const dog = await openDogRef(c.env, m.contactId, c.req.param("ref"));
  if (!dog) return c.json({ error: "not_found" }, 404);
  const wait_s = await slowDown(c.env, "dog-photo-read", m.memberId, PHOTO_READ_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const bytes = await dogPhoto(c.env, m.contactId, dog.id, mock(c));
    return bytes ? picture(bytes) : c.json({ error: "no_photo" }, 404);
  } catch (e) {
    return trouble(c, "dog_photo", e);
  }
});

/** A new photo of their dog, in place of any it had. The body is the JPEG itself. */
handler.post("/dog/:ref/photo", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const dog = await openDogRef(c.env, m.contactId, c.req.param("ref"));
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const jpeg = await sentPhoto(c.req.raw);
  if (typeof jpeg === "string") return c.json({ error: jpeg }, jpeg === "too_big" ? 413 : 400);
  const wait_s = await slowDown(c.env, "dog-photo", m.memberId, PHOTO_CHANGE_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    await saveDogPhoto(c.env, m.contactId, dog.id, jpeg, mock(c));
    await log(c, "handler.dog_photo", m.contactId, "ok");
    return c.json({ photo: true });
  } catch (e) {
    await log(c, "handler.dog_photo", m.contactId, "error");
    return e instanceof DogPhotoNo ? c.json({ error: e.code }, 400) : trouble(c, "dog_photo", e);
  }
});

/** A new name for their dog. Salesforce checks again that the dog is placed with them, and keeps the name before. The log never gets a name. */
handler.post("/dog/:ref/name", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => k !== "name")) return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, m.contactId, c.req.param("ref"));
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const name = dogNameFrom(b.name);
  if (!name) return c.json({ error: "bad_dog_name" }, 400);
  const wait_s = await slowDown(c.env, "dog-name", m.memberId, NAME_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    await renameDog(c.env, m.contactId, dog.id, name, mock(c));
    await log(c, "handler.dog_name", m.contactId, "ok");
    return c.json({ name });
  } catch (e) {
    await log(c, "handler.dog_name", m.contactId, "error");
    return trouble(c, "dog_name", e);
  }
});

// ── what the member is and what they sent ────────────────────────────────────

/** Whether this member is a dog handler, and their dogs. The menu shows handler pages only when handler is true. */
handler.get("/", noInput, async (c) => {
  try {
    const info = await handlerInfo(c.env, c.get("member").contactId, mock(c));
    if (!info.handler) return c.json(info);
    return c.json({ ...info, mediaOpen: !!c.env.MEDIA && roomForPhoto(await storageUse(c.env)) });
  } catch (e) {
    return trouble(c, "info", e);
  }
});

/** The 3D dog lessons, for handlers only, and only where drafts may be seen (dog-lessons.ts). */
handler.get("/dog-lessons", noInput, async (c) => {
  if (!handlersMayLook(c.env, c.req.url)) return c.json({ error: "not_found" }, 404);
  try {
    if (!(await handlerInfo(c.env, c.get("member").contactId, mock(c))).handler) return c.json({ error: "not_handler" }, 403);
    return c.json(await lessonList(c.env, c.req.url));
  } catch (e) {
    return trouble(c, "dog_lessons", e);
  }
});

handler.get("/uploads", noInput, async (c) => {
  try {
    return c.json(await handlerUploads(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "uploads", e);
  }
});

/** Their own dog expenses for a year or a quarter, as a PDF for their taxes: "2026.pdf" or "2026-q3.pdf". Made on the spot, not kept. */
handler.get("/expenses/:file", noInput, async (c) => {
  const file = c.req.param("file"), p = file.endsWith(".pdf") ? expensePeriod(file.slice(0, -4)) : null;
  if (!p) return c.json({ error: "not_found" }, 404);
  try {
    const { name, items } = await handlerExpenses(c.env, c.get("member").contactId, p, mock(c));
    if (!items.length) return c.json({ error: "no_receipts" }, 404);
    return new Response(expensePdf({ name, items, period: p, made: etToday() }), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${expenseFile(p.key)}"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    return trouble(c, "expenses", e);
  }
});

// ── receipts and dog records (Salesforce Files) ──────────────────────────────

handler.post("/file", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const len = Number(c.req.header("Content-Length"));
  if (!Number.isFinite(len) || len <= 0) return c.json({ error: "bad_request" }, 400);
  if (len > MAX_DOC_BYTES + 64_000) return c.json({ error: "too_big" }, 413);
  if (!(c.req.header("Content-Type") ?? "").startsWith("multipart/form-data")) return c.json({ error: "bad_request" }, 400);
  let form: FormData;
  try {
    form = await c.req.raw.formData();
  } catch {
    return c.json({ error: "bad_request" }, 400);
  }
  const get = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : undefined);
  const kind = get("kind");
  if (kind !== "receipt" && kind !== "document") return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, m.contactId, get("dog"));
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const d = details(kind, { category: get("category"), date: get("date"), amount: get("amount"), vendor: get("vendor"), note: get("note"), due: get("due"), dueFor: get("dueFor") });
  if (!d) return c.json({ error: "bad_details" }, 400);
  const file = form.get("file") as unknown as File | string | null;
  if (!file || typeof file === "string") return c.json({ error: "no_file" }, 400);
  if (file.size === 0 || file.size > MAX_DOC_BYTES) return c.json({ error: file.size ? "too_big" : "no_file" }, file.size ? 413 : 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes.subarray(0, 64));
  if (!type || !(DOC_TYPES as readonly string[]).includes(type)) return c.json({ error: "bad_file" }, 400);

  const wait_s = await slowDown(c.env, "handler-upload", m.memberId, UPLOAD_LIMIT);
  if (wait_s) return wait(c, wait_s);
  const f: UploadFields = {
    kind, dogId: dog.id, ...d, fileName: cleanFileName(file.name, kind === "receipt" ? "Receipt" : "Dog record"), fileType: type, size: bytes.length,
    autofilled: kind === "receipt" && flag(get("autofilled")), changed: kind === "receipt" && flag(get("changed")),
  };
  try {
    const upload = await createUpload(c.env, m.contactId, f, bytes, null, mock(c), saveKey(c));
    await log(c, "handler.upload", m.contactId, "ok", kind);
    return c.json({ upload });
  } catch (e) {
    await log(c, "handler.upload", m.contactId, "error", kind);
    return trouble(c, "file", e);
  }
});

// ── training photos and videos (app storage, in pieces) ──────────────────────

interface MediaToken {
  p: "media"; c: string; k: string; u: string; kind: "photo" | "video"; t: string; s: number; x: number;
  dog: string; date: string; note: string | null; name: string;
}

async function readToken(c: MC, raw: unknown): Promise<MediaToken | null> {
  if (typeof raw !== "string" || raw.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const t = JSON.parse(await open(c.env.TOKEN_ENC_KEY, raw)) as MediaToken;
    return t.p === "media" && t.c === c.get("member").contactId && t.x > now() && isStorageKey(t.k) ? t : null;
  } catch {
    return null;
  }
}

const storage = (c: MC): R2Bucket | null => c.env.MEDIA ?? null;

/** Start sending a photo or video. The details are checked now, before anything is sent. */
handler.post("/media/start", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const bucket = storage(c);
  if (!bucket) return c.json({ error: "not_connected" }, 503);
  const b = await jsonObject(c);
  if (!b) return c.json({ error: "bad_request" }, 400);
  const kind = b.kind;
  if (kind !== "photo" && kind !== "video") return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, m.contactId, b.dog);
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const date = pastDay(b.date), note = text(b.note, NOTE_MAX);
  if (!date || date === "bad" || note === "bad") return c.json({ error: "bad_details" }, 400);
  const types: readonly string[] = kind === "photo" ? PHOTO_TYPES : VIDEO_TYPES;
  if (typeof b.type !== "string" || !types.includes(b.type)) return c.json({ error: "bad_file" }, 400);
  const max = kind === "photo" ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES;
  if (typeof b.size !== "number" || !Number.isInteger(b.size) || b.size <= 0) return c.json({ error: "bad_request" }, 400);
  if (b.size > max) return c.json({ error: "too_big" }, 413);

  const wait_s = await slowDown(c.env, "handler-upload", m.memberId, UPLOAD_LIMIT);
  if (wait_s) return wait(c, wait_s);
  // Inside the free allowance or not at all: hold room for the whole file and its writes before anything is sent.
  const key = newStorageKey();
  if (!(await reserve(c.env, key, b.size))) return full(c, "space");
  if (!(await takeOps(c.env, 1, 0, Math.ceil(b.size / PART_BYTES) + 1))) {
    await released(c.env, key);
    return full(c, "writes");
  }
  try {
    const up = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: b.type } });
    const t: MediaToken = {
      p: "media", c: m.contactId, k: key, u: up.uploadId, kind, t: b.type, s: b.size, x: now() + MEDIA_TOKEN_S,
      dog: dog.id, date, note, name: cleanFileName(b.name, kind === "photo" ? "Training photo" : "Training video"),
    };
    return c.json({ token: await seal(c.env.TOKEN_ENC_KEY, JSON.stringify(t)), partSize: PART_BYTES });
  } catch (e) {
    await released(c.env, key);
    return trouble(c, "media_start", e);
  }
});

/** Storage is at the app's line, below what Cloudflare starts charging for. Staff have been emailed. */
async function full(c: MC, why: "space" | "writes" | "reads") {
  console.warn("storage_full", why);
  await checkStorageAlert(c.env);
  return c.json({ error: "storage_full" }, 507);
}

/** One piece of a photo or video, numbered from 1. Every piece but the last is exactly partSize. */
handler.put("/media/part/:n", noInput, requireAppWrite, async (c) => {
  const t = await readToken(c, c.req.header("X-Upload"));
  const bucket = storage(c);
  if (!t || !bucket) return c.json({ error: t ? "not_connected" : "bad_upload" }, t ? 503 : 400);
  const n = Number(c.req.param("n"));
  if (!/^\d{1,3}$/.test(c.req.param("n")) || n < 1 || n > Math.min(MAX_PARTS, Math.ceil(t.s / PART_BYTES))) return c.json({ error: "bad_request" }, 400);
  const len = Number(c.req.header("Content-Length"));
  if (!Number.isFinite(len) || len <= 0 || len > PART_BYTES) return c.json({ error: "bad_request" }, 400);
  if (!c.req.raw.body) return c.json({ error: "bad_request" }, 400);
  const wait_s = await slowPieces(c);
  if (wait_s) return wait(c, wait_s);
  if (!(await takeOps(c.env, 1, 0))) return full(c, "writes");
  try {
    const part = await bucket.resumeMultipartUpload(t.k, t.u).uploadPart(n, asItComes(c.req.raw.body, len));
    return c.json({ etag: part.etag });
  } catch (e) {
    return trouble(c, "media_part", e);
  }
});

/** All pieces are in: put them together, check what the file really is, then record it in Salesforce. */
handler.post("/media/finish", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const b = await jsonObject(c);
  const t = await readToken(c, b?.token);
  const bucket = storage(c);
  if (!t || !bucket) return c.json({ error: t ? "not_connected" : "bad_upload" }, t ? 503 : 400);
  const raw = Array.isArray(b?.parts) ? (b!.parts as unknown[]) : [];
  const parts: R2UploadedPart[] = [];
  for (const [i, p] of raw.entries()) {
    const o = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
    if (o.n !== i + 1 || typeof o.etag !== "string" || !o.etag || o.etag.length > 200) return c.json({ error: "bad_request" }, 400);
    parts.push({ partNumber: i + 1, etag: o.etag });
  }
  if (parts.length !== Math.ceil(t.s / PART_BYTES)) return c.json({ error: "bad_request" }, 400);
  const wait_s = await slowPieces(c);
  if (wait_s) return wait(c, wait_s);

  const drop = async () => {
    await bucket.delete(t.k).catch(() => undefined);
    await bucket.resumeMultipartUpload(t.k, t.u).abort().catch(() => undefined);
    await released(c.env, t.k);
  };
  // Putting the pieces together is a write; checking the first bytes is a read, and so is looking for a file finished before.
  if (!(await takeOps(c.env, 1, 2))) {
    // Only the pieces go: a file an earlier try finished may already have its record.
    await bucket.resumeMultipartUpload(t.k, t.u).abort().catch(() => undefined);
    await unreserve(c.env, t.k);
    return full(c, "writes");
  }
  let again = false;   // this file was finished by an earlier try whose answer never arrived
  try {
    const obj = await bucket.resumeMultipartUpload(t.k, t.u).complete(parts).catch(async (e: unknown) => {
      const had = await bucket.head(t.k).catch(() => null);
      if (!had) throw e;
      again = true;
      return had;
    });
    await stored(c.env, t.k, obj.size);
    const head = obj.size === t.s ? await storedHead(bucket, t.k) : null;
    const type = head ? sniff(head) : null;
    const allowed: readonly string[] = t.kind === "photo" ? PHOTO_TYPES : VIDEO_TYPES;
    if (!type || !allowed.includes(type)) {
      await drop();
      return c.json({ error: "bad_file" }, 400);
    }
    const f: UploadFields = {
      kind: t.kind, dogId: t.dog, category: null, date: t.date, amount: null, vendor: null, note: t.note, due: null, dueFor: null,
      fileName: t.name, fileType: type, size: obj.size, autofilled: false, changed: false,
    };
    // Asking twice is safe: the file's own name is the key, and Salesforce answers with the record it already made.
    const record = () => createUpload(c.env, m.contactId, f, null, t.k, mock(c), t.k.slice(t.k.indexOf("/") + 1));
    const upload = await record().catch((e: unknown) => {
      if (!maybeSaved(e)) throw e;
      again = true;
      return record();
    });
    await log(c, "handler.upload", m.contactId, "ok", t.kind);
    await checkStorageAlert(c.env);
    return c.json({ upload });
  } catch (e) {
    // The record may be there even though the answer isn't, and then the file must be too.
    if (again || maybeSaved(e)) await askLater(c.env, t.k);
    else await drop();
    await log(c, "handler.upload", m.contactId, "error", t.kind);
    return trouble(c, "media_finish", e);
  }
});

/** The member stopped sending: throw the pieces away. */
handler.post("/media/abort", noInput, requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const t = await readToken(c, b?.token);
  const bucket = storage(c);
  if (!t || !bucket) return c.json({ error: "bad_upload" }, 400);
  try {
    await bucket.resumeMultipartUpload(t.k, t.u).abort();
  } catch {
    // already finished or already thrown away; the bucket drops unfinished uploads after a day anyway
  }
  // Give the room back unless the file was finished (then the member takes it back with "remove").
  await unreserve(c.env, t.k);
  return c.json({ ok: true });
});

// ── one upload: see it, correct it, take it back ─────────────────────────────

handler.get("/uploads/:ref/file", noInput, async (c) => {
  const m = c.get("member");
  const u = await openUploadRef(c.env, m.contactId, c.req.param("ref"));
  if (!u) return c.json({ error: "not_found" }, 404);
  if (u.storageKey) {
    const bucket = storage(c);
    if (!bucket || !u.type) return c.json({ error: "not_connected" }, 503);
    if (!(await takeOps(c.env, 0, 2))) return full(c, "reads");
    return serveStored(bucket, u.storageKey, u.type, u.type.startsWith("video/") ? "training-video" : "training-photo", c.req.header("Range"));
  }
  try {
    const f = await uploadFile(c.env, m.contactId, u.id, mock(c));
    const h = fileHeaders(f.type, f.type === "application/pdf" ? "dog-record.pdf" : "dog-record");
    if (f.size) h.set("Content-Length", String(f.size));
    return new Response(f.body, { status: 200, headers: h });
  } catch (e) {
    return trouble(c, "file_read", e);
  }
});

handler.post("/uploads/:ref/amend", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const u = await openUploadRef(c.env, m.contactId, c.req.param("ref"));
  if (!u) return c.json({ error: "not_found" }, 404);
  if (u.storageKey) return c.json({ error: "not_editable" }, 400);
  const b = await jsonObject(c);
  if (!b || (b.kind !== "receipt" && b.kind !== "document")) return c.json({ error: "bad_request" }, 400);
  const d = details(b.kind, b);
  if (!d) return c.json({ error: "bad_details" }, 400);
  const wait_s = await slowDown(c.env, "handler-change", m.memberId, CHANGE_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const upload = await amendUpload(c.env, m.contactId, u.id, d, mock(c));
    if (upload.kind !== b.kind) return c.json({ error: "rejected" }, 400);
    await log(c, "handler.amend", m.contactId, "ok", upload.kind);
    return c.json({ upload });
  } catch (e) {
    return trouble(c, "amend", e);
  }
});

handler.post("/uploads/:ref/remove", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const u = await openUploadRef(c.env, m.contactId, c.req.param("ref"));
  if (!u) return c.json({ error: "not_found" }, 404);
  const wait_s = await slowDown(c.env, "handler-change", m.memberId, CHANGE_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const key = await removeUpload(c.env, m.contactId, u.id, mock(c));
    if (key && c.env.MEDIA) {
      await c.env.MEDIA.delete(key);
      await released(c.env, key);
    }
    await log(c, "handler.remove", m.contactId, "ok");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

// ── practice log ─────────────────────────────────────────────────────────────

/** Their practice sessions (the last 13 weeks) and the skills to choose from. */
handler.get("/practice", noInput, async (c) => {
  try {
    return c.json(await practiceLog(c.env, c.get("member").contactId, mock(c), handlersMayLook(c.env, c.req.url)));
  } catch (e) {
    return trouble(c, "practice", e);
  }
});

const PRACTICE_KEYS = ["dog", "date", "minutes", "skills", "note", "where", "placeName"];
/** A day a practice can be logged for: today or up to 30 days back. */
const practiceDay = (x: unknown): string | null => { const today = etToday(); return isDay(x) && x <= today && daysBetween(x, today) <= BACK_DAYS ? x : null; };

/** Where they trained, from the browser's location or a typed address or ZIP code, and the weather there at that time. Saves nothing. */
handler.post("/practice/weather", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => !["date", "time", "place", "lat", "lng"].includes(k))) return c.json({ error: "bad_request" }, 400);
  const date = practiceDay(b.date), typed = text(b.place, PLACE_MAX), here = "lat" in b || "lng" in b, at = here ? cleanPoint(b.lat, b.lng) : null;
  if (!date || !isTime(b.time) || typed === "bad" || (here ? !at || typed : !typed)) return c.json({ error: "bad_place" }, 400);
  const wait_s = await slowDown(c.env, "handler-where", m.memberId, WHERE_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    return c.json(await findWhere(c.env, m.contactId, { date, time: b.time, typed, at }, mock(c)));
  } catch (e) {
    if (e instanceof PlaceNo) return c.json({ error: e.code }, e.code === "place_down" ? 502 : 400);
    return trouble(c, "practice_where", e);
  }
});

/**
 * Log one session: which dog, the day (up to 30 days back), whole minutes, the skills, a note about how the
 * dog did, and where they trained (the sealed answer from the route above), with what they call the place if they like.
 * The place and the note are always needed (Seth, Dec 28 2026). The weather isn't: some days have none.
 */
handler.post("/practice", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => !PRACTICE_KEYS.includes(k))) return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, m.contactId, b.dog);
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const date = practiceDay(b.date);
  const minutes = typeof b.minutes === "number" && Number.isInteger(b.minutes) && b.minutes >= 1 && b.minutes <= MINUTES_MAX ? b.minutes : null;
  const raw = Array.isArray(b.skills) ? (b.skills as unknown[]) : null;
  const skills = raw?.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= SKILL_MAX_LEN) ?? [];
  const note = text(b.note, NOTE_MAX);
  if (!date || minutes === null || !raw || skills.length !== raw.length || !skills.length || skills.length > SKILLS_MAX
    || new Set(skills).size !== skills.length || !note || note === "bad" || b.where === undefined) return c.json({ error: "bad_details" }, 400);
  const placeName = text(b.placeName, PLACE_NAME_MAX);
  if (placeName === "bad") return c.json({ error: "bad_details" }, 400);
  const found = await openWhere(c.env, m.contactId, date, b.where);
  if (!found) return c.json({ error: "place_again" }, 400);
  const where = { ...found, name: placeName };
  const wait_s = await slowDown(c.env, "handler-practice", m.memberId, PRACTICE_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const session = await addPractice(c.env, m.contactId, { dogId: dog.id, date, minutes, skills, note, where }, mock(c), saveKey(c));
    await log(c, "handler.practice", m.contactId, "ok");
    return c.json({ session });
  } catch (e) {
    await log(c, "handler.practice", m.contactId, "error");
    return trouble(c, "practice_add", e);
  }
});

const skillName = (x: unknown): string | null => (typeof x === "string" && x.trim() === x && x.length > 0 && x.length <= SKILL_MAX_LEN ? x : null);

/** How often one of their dogs does a command when asked, 0 to 100. Saved apart from any session. */
handler.post("/practice/level", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const b = await jsonObject(c);
  if (!b || Object.keys(b).some((k) => !["dog", "skill", "percent"].includes(k))) return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, m.contactId, b.dog);
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const skill = skillName(b.skill);
  if (!skill || !hasLevel(skill) || !isPercent(b.percent)) return c.json({ error: "bad_details" }, 400);
  const wait_s = await slowDown(c.env, "handler-level", m.memberId, LEVEL_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const level = await setLevel(c.env, m.contactId, { dogId: dog.id, skill, percent: b.percent }, mock(c));
    await log(c, "handler.practice_level", m.contactId, "ok");
    return c.json({ level });
  } catch (e) {
    await log(c, "handler.practice_level", m.contactId, "error");
    return trouble(c, "practice_level", e);
  }
});

/** One command's lesson. The name is a command from WCF's list, never a record. */
handler.get("/practice/lesson/:skill", noInput, async (c) => {
  const skill = skillName(c.req.param("skill"));
  if (!skill) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json({ lesson: await commandLesson(c.env, c.get("member").contactId, skill, mock(c)) });
  } catch (e) {
    return trouble(c, "practice_lesson", e);
  }
});

// ── WCF's nutrition handbook (dog-handbook.ts) ───────────────────────────────

handler.get("/handbook", noInput, async (c) => {
  try {
    return c.json(await handlerHandbook(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "handbook", e);
  }
});

handler.get("/handbook/:file", noInput, async (c) => {
  const f = c.req.param("file");
  if (!isHandbookFile(f)) return c.json({ error: "not_found" }, 404);
  try {
    return await handlerHandbookFile(c.env, c.get("member").contactId, f, mock(c));
  } catch (e) {
    return trouble(c, "handbook_file", e);
  }
});

/** The training history for one of their dogs, as a PDF made now and kept nowhere. The file's name says the days, and whether their notes go in. */
handler.get("/practice/history/:dog/:file", noInput, async (c) => {
  const m = c.get("member"), dog = await openDogRef(c.env, m.contactId, c.req.param("dog")), today = etToday(), want = historyAsk(c.req.param("file"), today);
  if (!dog || !want) return c.json({ error: "not_found" }, 404);
  const wait_s = await slowDown(c.env, "handler-history", m.memberId, HISTORY_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const bytes = trainingHistoryPdf(await dogRecord(c.env, m.contactId, dog.id, mock(c), want), want, today);
    await log(c, "handler.training_history", m.contactId, "ok");
    return new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="WCF-dog-training-history.pdf"', "Content-Length": String(bytes.length) } });
  } catch (e) {
    return trouble(c, "practice_history", e);
  }
});

/** Take a session back (for 14 days after logging it). */
handler.post("/practice/:ref/remove", noInput, requireAppWrite, async (c) => {
  const m = c.get("member");
  const p = await openPracticeRef(c.env, m.contactId, c.req.param("ref"));
  if (!p) return c.json({ error: "not_found" }, 404);
  const wait_s = await slowDown(c.env, "handler-change", m.memberId, CHANGE_LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    await removePractice(c.env, m.contactId, p.id, mock(c));
    await log(c, "handler.practice_remove", m.contactId, "ok");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "practice_remove", e);
  }
});
