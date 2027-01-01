// Salesforce for dog handlers' uploads (Apex class WCF_MemberHandler, run by the member service user).
//
// The same rules as the rest of the member side: the Contact comes only from the session, every
// answer must name that same Contact, and nothing the browser sees is a Salesforce id. A dog or an
// upload is shown to the browser as a sealed "ref" that only opens for the member it was made for,
// and only for 12 hours.

import { open, seal } from "./crypto";
import { MemberServiceOff, isRecordId, serviceCall } from "./member-data";
import { isSampleSupporter } from "./member-me";
import { SAMPLE_APPROVED, SAMPLE_NEW } from "./mock";
import { SalesforceError } from "./salesforce";
import { sampleOnce } from "./save-key";
import { now } from "./session";
import { sampleWeather, shapeWhere, type WhereSaved } from "./training-weather";
import type { Env } from "./types";
import type { DogHandbook, HandbookFile } from "../src/lib/dog-handbook";
import {
  AMOUNT_MAX, DUE_FOR_MAX, NAME_MAX, NOTE_MAX, VENDOR_MAX, categoriesFor, dueReminders, dueWhat, isAmount, isDay,
  type DueRecord, type DueReminder, type HandlerDog, type Expense, type ExpensePeriod, type HandlerInfo, type HandlerUpload, type HandlerUploads, type ReceiptTotals, type UploadKind,
} from "../src/lib/handler";
import {
  MINUTES_MAX, REMOVE_DAYS, SKILLS_MAX, SKILL_MAX_LEN, isPercent, type CommandInfo, type CommandLevel, type PracticeDog, type PracticeLog, type PracticeSession,
} from "../src/lib/practice";
import { handbookDownload, mockHandbook, mockHandbookFile, shapeHandbook } from "./dog-handbook";
import { mockHasPhoto } from "./dog-photo";
import { SAMPLE_COMMANDS, SAMPLE_LESSON, SAMPLE_LEVELS } from "./practice-sample";
import { MAX_MODULE } from "./training";
import { shapeLesson } from "./training-lesson";
import type { Lesson } from "./training-types";

export const HANDLER_BASE = "/services/apexrest/wcfmemberhandler/v1";
const REF_S = 12 * 3600;
const FILE_TIMEOUT_MS = 60_000;

// ── refs ─────────────────────────────────────────────────────────────────────

const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE = /^a0XSAMPLE[0-9]{7}$/;
const KEY = /^handler\/[0-9a-f-]{36}$/;

interface Ref { p: "dog" | "up" | "pr" | "os" | "ht" | "bk" | "bd"; c: string; i: string; k?: string; t?: string; x: number }
export interface DogRef { id: string }
export interface UploadRef { id: string; storageKey: string | null; type: string | null }

export async function makeRef(env: Env, r: Omit<Ref, "x">): Promise<string> {
  return seal(env.TOKEN_ENC_KEY, JSON.stringify({ ...r, x: now() + REF_S }));
}

async function readRef(env: Env, p: Ref["p"], contactId: string, ref: unknown): Promise<Ref | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 600 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<Ref>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<Ref>;
  } catch {
    return null;
  }
  if (!r || r.p !== p || r.c !== contactId || typeof r.x !== "number" || r.x < now()) return null;
  if (typeof r.i !== "string" || !(SF_ID.test(r.i) || SAMPLE.test(r.i))) return null;
  if (r.k !== undefined && (typeof r.k !== "string" || !KEY.test(r.k))) return null;
  return r as Ref;
}

/** A dog ref from this member's own list, or null. */
export async function openDogRef(env: Env, contactId: string, ref: unknown): Promise<DogRef | null> {
  const r = await readRef(env, "dog", contactId, ref);
  return r ? { id: r.i } : null;
}
/** An upload ref from this member's own list, or null. */
export async function openUploadRef(env: Env, contactId: string, ref: unknown): Promise<UploadRef | null> {
  const r = await readRef(env, "up", contactId, ref);
  return r ? { id: r.i, storageKey: r.k ?? null, type: r.t ?? null } : null;
}

/** A practice session ref from this member's own log, or null. */
export async function openPracticeRef(env: Env, contactId: string, ref: unknown): Promise<{ id: string } | null> {
  const r = await readRef(env, "pr", contactId, ref);
  return r ? { id: r.i } : null;
}

/** One-on-one training (worker/training-sessions.ts): a dog to ask about, and one of their own sessions. */
export const sessionDogRef = (env: Env, contactId: string, dogId: string): Promise<string> => makeRef(env, { p: "dog", c: contactId, i: dogId });
export const sessionRef = (env: Env, contactId: string, id: string): Promise<string> => makeRef(env, { p: "os", c: contactId, i: id });
export async function openSessionRef(env: Env, contactId: string, ref: unknown): Promise<{ id: string } | null> {
  const r = await readRef(env, "os", contactId, ref);
  return r ? { id: r.i } : null;
}

/** A ref for a heat this member marked, or null (dog-health.ts). */
export async function openHeatRef(env: Env, contactId: string, ref: unknown): Promise<{ id: string } | null> {
  const r = await readRef(env, "ht", contactId, ref);
  return r ? { id: r.i } : null;
}

/** Booking a time with WCF (member-booking.ts): something they can book, and one of their own bookings with what kind it is. */
export const bookingKindRef = (env: Env, contactId: string, id: string): Promise<string> => makeRef(env, { p: "bk", c: contactId, i: id });
export const bookingRef = (env: Env, contactId: string, id: string, kindId: string): Promise<string> => makeRef(env, { p: "bd", c: contactId, i: id, t: kindId });
export async function openBookingKindRef(env: Env, contactId: string, ref: unknown): Promise<{ id: string } | null> {
  const r = await readRef(env, "bk", contactId, ref);
  return r ? { id: r.i } : null;
}
export async function openBookingRef(env: Env, contactId: string, ref: unknown): Promise<{ id: string; kindId: string } | null> {
  const r = await readRef(env, "bd", contactId, ref);
  return r && typeof r.t === "string" && (SF_ID.test(r.t) || SAMPLE.test(r.t)) ? { id: r.i, kindId: r.t } : null;
}

/** A new key for a photo or video in app storage. It says nothing about who sent it. */
export const newStorageKey = (): string => `handler/${crypto.randomUUID()}`;
export const isStorageKey = (x: unknown): x is string => typeof x === "string" && KEY.test(x);

// ── Salesforce's words for things ────────────────────────────────────────────

export const SF_KIND: Record<UploadKind, string> = { photo: "Training photo", video: "Training video", receipt: "Receipt", document: "Dog document" };
const KIND_OF = Object.fromEntries(Object.entries(SF_KIND).map(([k, v]) => [v, k])) as Record<string, UploadKind>;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object") : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Salesforce's answer, refused unless it names the signed-in member. */
export function own(raw: unknown, contactId: string): Record<string, unknown> {
  const o = obj(raw);
  if (!isRecordId(o.contactId) || o.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record", "wrong_record");   // a code of its own: nothing is kept on the word of it
  }
  return o;
}

async function call(env: Env, path: string, query: Record<string, string>, body?: { type: string; data: string | Uint8Array }): Promise<unknown> {
  const res = await serviceCall(env, HANDLER_BASE + path, query, body, body && body.type !== "application/json" ? FILE_TIMEOUT_MS : undefined);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 400) {
    const why = str(obj(await res.json().catch(() => null)).error, 40);
    throw new Refused(why ?? "rejected");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member handler ${res.status}`);
  return res.json();
}

/** Salesforce said no for a reason the member can act on (not a handler, already seen by staff, bad dog). */
export class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

// ── who is a handler ─────────────────────────────────────────────────────────

/** Today's day in Eastern time (WCF's day), YYYY-MM-DD. */
export const etToday = (at = Date.now()): string => new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

interface Me { handler: boolean; approved: boolean; dogs: { id: string; name: string; photo: boolean }[]; reminders: DueReminder[]; handbook: boolean }

/** Salesforce's "me" answer, re-shaped: their dogs (with Salesforce ids, never sent to the browser) and their reminders today. */
async function me(env: Env, contactId: string, mock: boolean, today = etToday()): Promise<Me> {
  const raw = mock ? mockMe(contactId) : own(await call(env, "/me", { contact: contactId }), contactId);
  const dogs: { id: string; name: string; photo: boolean }[] = [];
  for (const d of list(raw.dogs).slice(0, 10)) {
    const id = typeof d.id === "string" && (SF_ID.test(d.id) || (mock && SAMPLE.test(d.id))) ? d.id : null;
    const name = str(d.name, 80);
    if (id && name) dogs.push({ id, name, photo: d.photo === true });
  }
  const handler = raw.handler === true && dogs.length > 0;
  const names = new Map(dogs.map((d) => [d.id, d.name]));
  const records: DueRecord[] = [];
  for (const r of list(raw.records).slice(0, 300)) {
    // Only records of the dogs they have now, of a kind the app knows.
    const cat = str(r.category, 40);
    if (typeof r.dogId !== "string" || !names.has(r.dogId) || !cat || !categoriesFor("document").includes(cat)) continue;
    const sentAt = typeof r.createdDate === "string" && !Number.isNaN(Date.parse(r.createdDate)) ? new Date(r.createdDate).toISOString() : null;
    if (!sentAt) continue;
    records.push({ dogKey: r.dogId, category: cat, date: isDay(r.takenOn) ? r.takenOn : null, dueOn: isDay(r.dueOn) ? r.dueOn : null, dueFor: str(r.dueFor, DUE_FOR_MAX), sentAt });
  }
  const reminders = handler ? dueReminders(records, today).map((r) => ({ dog: names.get(r.dogKey)!, what: dueWhat(r), category: r.category!, dueFor: r.dueFor, dueOn: r.dueOn, days: r.days })) : [];
  return { handler, approved: raw.approved === true, dogs, reminders, handbook: raw.handbook === true };
}

/** A handler is a member who is the recipient on a pending or active placement. Their dogs come from those placements. */
export async function handlerInfo(env: Env, contactId: string, mock: boolean): Promise<HandlerInfo> {
  const m = await me(env, contactId, mock);
  const dogs: HandlerDog[] = [];
  for (const d of m.dogs) dogs.push({ ref: await makeRef(env, { p: "dog", c: contactId, i: d.id }), name: d.name, photo: d.photo });
  return m.handler ? { handler: true, dogs, reminders: m.reminders, handbook: m.handbook } : { handler: false, ...(m.approved ? { approved: true } : {}), dogs };
}

/** For the daily reminder run: this handler's reminders on that day (nothing for someone who isn't a handler now). */
export async function remindersFor(env: Env, contactId: string, today: string): Promise<DueReminder[]> {
  const m = await me(env, contactId, false, today);
  return m.handler ? m.reminders : [];
}

/** For the daily reminder run: handlers Salesforce says may need an email that day, with the address it holds for them. */
export async function dueToday(env: Env, today: string): Promise<{ contactId: string; email: unknown }[]> {
  const raw = obj(await call(env, "/due", { day: today }));
  if (raw.day !== today) throw new SalesforceError("upstream", "due answer was for a different day");
  return list(raw.people).slice(0, 500).flatMap((p) => (isRecordId(p.contactId) ? [{ contactId: p.contactId, email: p.email }] : []));
}

/** A new name for their dog. The answer has to be about that dog and that name. */
export async function renameDog(env: Env, contactId: string, dogId: string, name: string, mock: boolean): Promise<string> {
  const raw = mock
    ? mockRename(contactId, dogId, name)
    : own(await call(env, "/dog-name", {}, { type: "application/json", data: JSON.stringify({ contact: contactId, dog: dogId, name }) }), contactId);
  if (raw.dogId !== dogId || raw.name !== name) throw new SalesforceError("upstream", "bad name answer");
  return name;
}

// ── what they sent ───────────────────────────────────────────────────────────

/** Today's year and month in Eastern time. */
function etYearMonth(at = Date.now()): [number, number] {
  const [y, m] = new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" }).split("-").map(Number);
  return [y, m];
}
const cents = (n: number) => Math.round(n * 100);

/** Running totals from Salesforce's per year, month and category sums. */
export function receiptTotals(rows: Record<string, unknown>[], at = Date.now()): ReceiptTotals {
  const [year, month] = etYearMonth(at);
  const byCat = new Map<string, { total: number; count: number }>();
  const none = () => ({ total: 0, count: 0 });
  const byYear = new Map<number, { total: number; count: number; quarters: { total: number; count: number }[] }>();
  let monthTotal = 0;
  for (const r of rows.slice(0, 2000)) {
    const y = num(r.year), m = num(r.month), amt = num(r.amount), count = num(r.count) ?? 0;
    if (y === null || amt === null || y < 2000 || y > 2100 || amt < 0 || amt > AMOUNT_MAX * 10_000) continue;
    const cat = str(r.category, 40);
    const yr = byYear.get(y) ?? { ...none(), quarters: [none(), none(), none(), none()] };
    yr.total += cents(amt);
    yr.count += count;
    const q = m === null ? undefined : yr.quarters[Math.ceil(m / 3) - 1];
    if (q) { q.total += cents(amt); q.count += count; }
    byYear.set(y, yr);
    if (y !== year) continue;
    if (m === month) monthTotal += cents(amt);
    const key = cat && (categoriesFor("receipt") as readonly string[]).includes(cat) ? cat : "Other";
    const c = byCat.get(key) ?? { total: 0, count: 0 };
    c.total += cents(amt);
    c.count += count;
    byCat.set(key, c);
  }
  const yr = byYear.get(year) ?? none();
  return {
    year,
    yearTotal: yr.total / 100,
    yearCount: yr.count,
    monthTotal: monthTotal / 100,
    byCategory: [...byCat].map(([category, v]) => ({ category, total: v.total / 100, count: v.count })).sort((a, b) => b.total - a.total),
    years: [...byYear].map(([y, v]) => ({ year: y, total: v.total / 100, count: v.count, quarters: v.quarters.map((q) => ({ total: q.total / 100, count: q.count })) })).sort((a, b) => b.year - a.year),
  };
}

const TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/heic", "video/mp4", "video/quicktime"]);

/** One upload as the member sees it. Anything odd is dropped rather than shown. */
async function shapeUpload(env: Env, contactId: string, u: Record<string, unknown>, dogNames: Map<string, string>, mock: boolean): Promise<HandlerUpload | null> {
  const id = typeof u.id === "string" && (SF_ID.test(u.id) || (mock && SAMPLE.test(u.id))) ? u.id : null;
  const kind = typeof u.kind === "string" ? KIND_OF[u.kind] : undefined;
  if (!id || !kind) return null;
  const media = kind === "photo" || kind === "video";
  const storageKey = media && isStorageKey(u.storageKey) ? u.storageKey : null;
  if (media && !storageKey) return null;
  const fileType = typeof u.fileType === "string" && TYPES.has(u.fileType) ? u.fileType : "application/octet-stream";
  const cat = str(u.category, 40);
  const sentAt = typeof u.createdDate === "string" && !Number.isNaN(Date.parse(u.createdDate)) ? new Date(u.createdDate).toISOString() : null;
  if (!sentAt) return null;
  return {
    ref: await makeRef(env, { p: "up", c: contactId, i: id, ...(storageKey ? { k: storageKey, t: fileType } : {}) }),
    kind,
    dog: typeof u.dogId === "string" ? dogNames.get(u.dogId) ?? str(u.dogName, 80) : null,
    category: cat && categoriesFor(kind).includes(cat) ? cat : null,
    date: isDay(u.takenOn) ? u.takenOn : null,
    amount: kind === "receipt" && isAmount(u.amount) ? u.amount : null,
    vendor: kind === "receipt" ? str(u.vendor, VENDOR_MAX) : null,
    note: str(u.note, NOTE_MAX),
    dueOn: kind === "document" && isDay(u.dueOn) ? u.dueOn : null,
    dueFor: kind === "document" ? str(u.dueFor, DUE_FOR_MAX) : null,
    fileName: str(u.fileName, NAME_MAX) ?? "File",
    fileType,
    size: Math.max(0, Math.round(num(u.fileSize) ?? 0)),
    sentAt,
    canRemove: u.seen !== true,
  };
}

/** Everything the handler sent (newest first, up to 300) and their receipt totals. */
export async function handlerUploads(env: Env, contactId: string, mock: boolean): Promise<HandlerUploads> {
  const raw = mock ? mockUploads(contactId) : own(await call(env, "/uploads", { contact: contactId }), contactId);
  const names = new Map<string, string>();
  for (const d of list(raw.dogs)) if (typeof d.id === "string" && typeof d.name === "string") names.set(d.id, d.name.slice(0, 80));
  const uploads: HandlerUpload[] = [];
  for (const u of list(raw.uploads).slice(0, 300)) {
    const s = await shapeUpload(env, contactId, u, names, mock);
    if (s) uploads.push(s);
  }
  const missing = typeof raw.missing === "number" && Number.isInteger(raw.missing) && raw.missing > 0 ? Math.min(raw.missing, 100_000) : 0;
  return { uploads, missing, totals: receiptTotals(list(raw.totals)) };
}

/** Every receipt of theirs dated in the period, oldest first, and their name, for the report they give their tax preparer. */
export async function handlerExpenses(env: Env, contactId: string, p: ExpensePeriod, mock: boolean): Promise<{ name: string; items: Expense[] }> {
  const raw = mock ? mockExpenses(contactId, p) : own(await call(env, "/expenses", { contact: contactId, from: p.from, to: p.to }), contactId);
  // A report with something missing would be wrong without saying so, so anything odd stops it.
  if (raw.more === true || !Array.isArray(raw.items)) throw new SalesforceError("upstream", "expenses incomplete");
  const items = list(raw.items).map((r): Expense => {
    if (!isDay(r.date) || r.date < p.from || r.date > p.to || !isAmount(r.amount)) throw new SalesforceError("upstream", "bad expense");
    const cat = str(r.category, 40);
    return {
      date: r.date, amount: r.amount, vendor: str(r.vendor, VENDOR_MAX), note: str(r.note, NOTE_MAX), dog: str(r.dog, 80),
      category: cat && categoriesFor("receipt").includes(cat) ? cat : "Other",
    };
  });
  if (items.length !== raw.items.length) throw new SalesforceError("upstream", "bad expense");
  return { name: str(raw.name, 120) ?? "", items };
}

/** The fields a handler gives with an upload, already checked by the Worker. */
export interface UploadFields {
  kind: UploadKind;
  dogId: string;
  category: string | null;
  date: string | null;
  amount: number | null;
  vendor: string | null;
  note: string | null;
  /** Dog records: when the next one is due and what is due. */
  due: string | null;
  dueFor: string | null;
  fileName: string;
  fileType: string;
  size: number;
  /** The receipt reader filled the fields in, and whether the handler then changed any. */
  autofilled: boolean;
  changed: boolean;
}

function fieldParams(f: { category: string | null; date: string | null; amount: number | null; vendor: string | null; note: string | null; due: string | null; dueFor: string | null; changed: boolean }): Record<string, string> {
  return {
    category: f.category ?? "",
    date: f.date ?? "",
    amount: f.amount === null ? "" : f.amount.toFixed(2),
    vendor: f.vendor ?? "",
    note: f.note ?? "",
    due: f.due ?? "",
    dueFor: f.dueFor ?? "",
    changed: f.changed ? "1" : "0",
  };
}

/**
 * Make the Salesforce record (under the member's Contact). A receipt or dog record carries its file,
 * which Salesforce keeps as a File on the record and on the Contact. A photo or video stays in app
 * storage under storageKey.
 */
export async function createUpload(env: Env, contactId: string, f: UploadFields, file: Uint8Array | null, storageKey: string | null, mock: boolean, saveKey: string | null = null): Promise<HandlerUpload> {
  const raw = mock
    ? sampleOnce(`upload:${contactId}`, saveKey ?? storageKey, () => mockCreate(contactId, f, storageKey, file))
    : own(await call(env, "/upload", {
      contact: contactId, kind: SF_KIND[f.kind], dog: f.dogId, ...fieldParams(f),
      name: f.fileName, type: f.fileType, size: String(f.size), key: storageKey ?? "", autofilled: f.autofilled ? "1" : "0", saveKey: saveKey ?? "",
    }, { type: "application/octet-stream", data: file ?? new Uint8Array(0) }), contactId);
  const shaped = await shapeUpload(env, contactId, obj(raw.upload), new Map(list(raw.dogs).map((d) => [String(d.id), String(d.name)])), mock);
  if (!shaped) throw new SalesforceError("upstream", "bad upload answer");
  return shaped;
}

/** Correct a receipt's or record's details. Salesforce keeps that it was changed after the reader filled it in. */
export async function amendUpload(
  env: Env, contactId: string, id: string,
  f: { category: string | null; date: string | null; amount: number | null; vendor: string | null; note: string | null; due: string | null; dueFor: string | null }, mock: boolean,
): Promise<HandlerUpload> {
  const raw = mock
    ? mockAmend(contactId, id, f)
    : own(await call(env, "/amend", {}, { type: "application/json", data: JSON.stringify({ contact: contactId, upload: id, ...f }) }), contactId);
  const shaped = await shapeUpload(env, contactId, obj(raw.upload), new Map(list(raw.dogs).map((d) => [String(d.id), String(d.name)])), mock);
  if (!shaped) throw new SalesforceError("upstream", "bad upload answer");
  return shaped;
}

/** Take back something staff haven't looked at yet. Gives the app-storage key to delete, if any. */
export async function removeUpload(env: Env, contactId: string, id: string, mock: boolean): Promise<string | null> {
  const raw = mock
    ? mockRemove(contactId, id)
    : own(await call(env, "/remove", {}, { type: "application/json", data: JSON.stringify({ contact: contactId, upload: id }) }), contactId);
  if (raw.removed !== true) throw new SalesforceError("upstream", "not removed");
  return isStorageKey(raw.storageKey) ? raw.storageKey : null;
}

/** A receipt's or record's file from Salesforce, refused unless Salesforce says it belongs to this member. */
export async function uploadFile(env: Env, contactId: string, id: string, mock: boolean): Promise<{ body: ReadableStream | Uint8Array | null; type: string; size: number | null }> {
  if (mock) {
    const row = mockFind(contactId, id), bytes = mockFiles.get(id);
    if (!bytes) throw new SalesforceError("not_found", "no file");
    return { body: bytes, type: String(row.fileType), size: bytes.length };
  }
  const res = await serviceCall(env, HANDLER_BASE + "/file", { contact: contactId, upload: id }, undefined, FILE_TIMEOUT_MS);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member handler file ${res.status}`);
  if (res.headers.get("X-WCF-Contact") !== contactId) {
    await res.body?.cancel();
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "file was for a different record");
  }
  const type = res.headers.get("Content-Type")?.split(";")[0].trim() ?? "";
  const len = Number(res.headers.get("Content-Length"));
  return { body: res.body, type: TYPES.has(type) ? type : "application/octet-stream", size: Number.isFinite(len) && len > 0 ? len : null };
}

// ── practice log ─────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/** One session as the handler sees it. Anything odd is dropped rather than shown. */
async function shapeSession(env: Env, contactId: string, x: Record<string, unknown>, dogNames: Map<string, string>, mock: boolean, at = Date.now()): Promise<PracticeSession | null> {
  const id = typeof x.id === "string" && (SF_ID.test(x.id) || (mock && SAMPLE.test(x.id))) ? x.id : null;
  const minutes = num(x.minutes);
  const loggedAt = typeof x.createdDate === "string" && !Number.isNaN(Date.parse(x.createdDate)) ? new Date(x.createdDate).toISOString() : null;
  if (!id || !isDay(x.date) || minutes === null || !Number.isInteger(minutes) || minutes < 1 || minutes > MINUTES_MAX || !loggedAt) return null;
  const skills = Array.isArray(x.skills) ? x.skills.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= SKILL_MAX_LEN).slice(0, SKILLS_MAX) : [];
  return {
    ref: await makeRef(env, { p: "pr", c: contactId, i: id }),
    dog: typeof x.dogId === "string" ? dogNames.get(x.dogId) ?? null : null,
    date: x.date,
    minutes,
    skills,
    note: str(x.note, NOTE_MAX),
    where: shapeWhere(x.where),
    loggedAt,
    canRemove: at - Date.parse(loggedAt) < REMOVE_DAYS * DAY_MS,
  };
}

const cleanSkills = (x: unknown): string[] => (Array.isArray(x) ? x.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= SKILL_MAX_LEN).slice(0, 60) : []);

const isSkill = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= SKILL_MAX_LEN;
const whole = (x: unknown, min: number, max: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);

/** Salesforce's newest answer for a command comes first, so an older one left by a merge never wins. */
export function cleanLevels(rows: unknown): Map<string, Record<string, CommandLevel>> {
  const out = new Map<string, Record<string, CommandLevel>>();
  for (const l of list(rows).slice(0, 2000)) {
    if (typeof l.dogId !== "string" || !isSkill(l.skill) || !isPercent(l.percent) || !isDay(l.on)) continue;
    const of = out.get(l.dogId) ?? Object.create(null) as Record<string, CommandLevel>;
    of[l.skill] ??= { percent: l.percent, on: l.on };
    out.set(l.dogId, of);
  }
  return out;
}

/** Descriptions and videos nobody has approved are left out, unless drafts may be seen (handlersMayLook). */
export function cleanCommands(rows: unknown, skills: string[], drafts: boolean): Record<string, CommandInfo> {
  const out: Record<string, CommandInfo> = {};
  for (const c of list(rows)) {
    if (!isSkill(c.skill) || !skills.includes(c.skill)) continue;
    const module = whole(c.module, 0, MAX_MODULE);
    out[c.skill] = { lesson: c.lesson === true, module, part: module === null ? null : whole(c.part, 1, 200), about: null, video: null, draft: false };
    if (c.approved !== true && !drafts) continue;
    const about = str(c.about, 1000), title = str(c.videoTitle, 150), by = str(c.videoBy, 80);
    const video = typeof c.videoId === "string" && /^[\w-]{11}$/.test(c.videoId) && title && by ? { id: c.videoId, title, by } : null;
    out[c.skill] = { ...out[c.skill], about, video, draft: c.approved !== true && !!(about || video) };
  }
  return out;
}

/** Their practice sessions (the last 13 weeks, newest first), the skills to choose from, and how each dog does with each command. */
export async function practiceLog(env: Env, contactId: string, mock: boolean, drafts = false): Promise<PracticeLog> {
  const raw = mock ? mockPractice(contactId) : own(await call(env, "/practice", { contact: contactId }), contactId);
  const names = new Map<string, string>(), photos = new Set<string>();
  for (const d of list(raw.dogs)) {
    if (typeof d.id !== "string" || typeof d.name !== "string") continue;
    names.set(d.id, d.name.slice(0, 80));
    if (d.photo === true) photos.add(d.id);
  }
  const sessions: PracticeSession[] = [];
  for (const x of list(raw.sessions).slice(0, 500)) {
    const s = await shapeSession(env, contactId, x, names, mock);
    if (s) sessions.push(s);
  }
  const skills = cleanSkills(raw.skills), levels = cleanLevels(raw.levels);
  const dogs: PracticeDog[] = [];
  for (const [id, name] of names) {
    if (SF_ID.test(id) || (mock && SAMPLE.test(id))) dogs.push({ ref: await makeRef(env, { p: "dog", c: contactId, i: id }), name, photo: photos.has(id), levels: levels.get(id) ?? {} });
  }
  return { skills, commands: cleanCommands(raw.commands, skills, drafts), dogs, sessions };
}

/** The fields of one practice session, already checked by the Worker. */
export interface PracticeFields { dogId: string; date: string; minutes: number; skills: string[]; note: string; where: WhereSaved }

export async function addPractice(env: Env, contactId: string, f: PracticeFields, mock: boolean, saveKey: string | null = null): Promise<PracticeSession> {
  const raw = mock
    ? sampleOnce(`practice:${contactId}`, saveKey, () => mockAddPractice(contactId, f))
    : own(await call(env, "/practice", {}, { type: "application/json", data: JSON.stringify({ contact: contactId, dog: f.dogId, date: f.date, minutes: f.minutes, skills: f.skills, note: f.note, where: f.where, saveKey }) }), contactId);
  const names = new Map(list(raw.dogs).map((d) => [String(d.id), String(d.name).slice(0, 80)]));
  const shaped = await shapeSession(env, contactId, obj(raw.session), names, mock);
  if (!shaped) throw new SalesforceError("upstream", "bad practice answer");
  return shaped;
}

/** Set how often a dog does a command when asked. The answer has to be about that dog, that command and that number. */
export async function setLevel(env: Env, contactId: string, f: { dogId: string; skill: string; percent: number }, mock: boolean): Promise<CommandLevel> {
  const raw = mock
    ? mockSetLevel(contactId, f)
    : own(await call(env, "/practice/level", {}, { type: "application/json", data: JSON.stringify({ contact: contactId, dog: f.dogId, skill: f.skill, percent: f.percent }) }), contactId);
  const level = cleanLevels([raw.level]).get(f.dogId)?.[f.skill];
  if (!level || level.percent !== f.percent) throw new SalesforceError("upstream", "bad level answer");
  return level;
}

/** A command's own lesson, or null while WCF doesn't show one. */
export async function commandLesson(env: Env, contactId: string, skill: string, mock: boolean): Promise<Lesson | null> {
  const raw = mock ? mockLesson(contactId, skill) : own(await call(env, "/practice/lesson", { contact: contactId, skill }), contactId);
  return shapeLesson(raw.lesson);
}

/** WCF's nutrition handbook (dog-handbook.ts): for handlers, and the same for each of them. */
export async function handlerHandbook(env: Env, contactId: string, mock: boolean): Promise<DogHandbook> {
  return shapeHandbook(mock ? mockHandbook() : own(await call(env, "/handbook", { contact: contactId }), contactId));
}
export async function handlerHandbookFile(env: Env, contactId: string, f: HandbookFile, mock: boolean): Promise<Response> {
  if (mock) return handbookDownload(mockHandbookFile(f), f);
  const res = await serviceCall(env, HANDLER_BASE + "/handbook/file", { contact: contactId, file: f }, undefined, FILE_TIMEOUT_MS);
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 400) throw new Refused(str(obj(await res.json().catch(() => null)).error, 40) ?? "rejected");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `handbook file ${res.status}`);
  if (res.headers.get("X-WCF-Contact") !== contactId) {
    await res.body?.cancel();
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "file was for a different record");
  }
  return handbookDownload(res, f);
}

export async function removePractice(env: Env, contactId: string, id: string, mock: boolean): Promise<void> {
  const raw = mock
    ? mockRemovePractice(contactId, id)
    : own(await call(env, "/practice/remove", {}, { type: "application/json", data: JSON.stringify({ contact: contactId, session: id }) }), contactId);
  if (raw.removed !== true) throw new SalesforceError("upstream", "not removed");
}

export { MemberServiceOff };

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

export const SAMPLE_DOG = { id: "a0XSAMPLE0000101", name: "Ranger", get photo() { return mockHasPhoto("a0XSAMPLE0000101"); } };
/** What the sample dog was called before, as Salesforce keeps it: the last day of the name, then the name. */
export const sampleEarlierNames: string[] = [];
function mockRename(contactId: string, dogId: string, name: string): Record<string, unknown> {
  if (dogId !== SAMPLE_DOG.id) throw new Refused("not_your_dog");
  if (name !== SAMPLE_DOG.name) sampleEarlierNames.unshift(`${etToday()} ${SAMPLE_DOG.name}`);
  SAMPLE_DOG.name = name;
  return { contactId, dogId, name };
}
interface MockRow extends Record<string, unknown> { id: string }
const mockStore = new Map<string, MockRow[]>();
const mockFiles = new Map<string, Uint8Array>();
let mockSeq = 200;

function mockMe(contactId: string): Record<string, unknown> {
  if (isSampleSupporter(contactId) || contactId === SAMPLE_NEW || contactId === SAMPLE_APPROVED) return { contactId, handler: false, approved: contactId === SAMPLE_APPROVED, dogs: [], records: [] };
  const records = mockRows(contactId).filter((r) => r.kind === "Dog document")
    .map((r) => ({ dogId: r.dogId, category: r.category, takenOn: r.takenOn, dueOn: r.dueOn ?? null, dueFor: r.dueFor ?? null, createdDate: r.createdDate }));
  return { contactId, handler: true, dogs: [SAMPLE_DOG], records, handbook: true };
}
/** Last year's, so a whole year is there to look at whatever day it is: years back, day, category, amount, store, note. */
const SAMPLE_RECEIPTS: [number, string, string, number, string | null, string | null][] = [
  [1, "02-11", "Vet care", 186.5, "Sample Animal Clinic", "Yearly exam and blood work"], [1, "03-20", "Food", 71.25, "Sample Pet Supply", null],
  [1, "05-06", "Medicine", 94, "Sample Animal Clinic", "Heartworm and flea prevention"], [1, "08-14", "Gear", 58.75, null, "Harness"],
  [1, "11-02", "Grooming", 65, "Sample Groomer", null], [1, "12-09", "Food", 71.25, "Sample Pet Supply", null],
];
function mockRows(contactId: string): MockRow[] {
  let rows = mockStore.get(contactId);
  if (!rows) {
    const y = etYearMonth()[0];
    rows = [
      { id: "a0XSAMPLE0000102", kind: "Receipt", dogId: SAMPLE_DOG.id, category: "Food", takenOn: `${y}-01-09`, amount: 64.99, vendor: "Sample Pet Supply", note: null, fileName: "receipt.jpg", fileType: "image/jpeg", fileSize: 18_000, createdDate: `${y}-01-09T15:00:00.000Z`, seen: true },
      ...SAMPLE_RECEIPTS.map(([back, day, category, amount, vendor, note], i) => ({
        id: `a0XSAMPLE${String(110 + i).padStart(7, "0")}`, kind: "Receipt", dogId: SAMPLE_DOG.id, category, takenOn: `${y - back}-${day}`, amount, vendor, note,
        fileName: "receipt.jpg", fileType: "image/jpeg", fileSize: 18_000, createdDate: `${y - back}-${day}T15:00:00.000Z`, seen: true,
      })),
      { id: "a0XSAMPLE0000103", kind: "Dog document", dogId: SAMPLE_DOG.id, category: "Vaccination record", takenOn: `${y}-01-05`, amount: null, vendor: null, note: "Rabies booster", fileName: "rabies.pdf", fileType: "application/pdf", fileSize: 52_000, createdDate: `${y}-01-05T15:00:00.000Z`, seen: false, dueOn: mockDay(20), dueFor: "Rabies" },
      { id: "a0XSAMPLE0000104", kind: "Dog document", dogId: SAMPLE_DOG.id, category: "License or registration", takenOn: `${y - 1}-02-01`, amount: null, vendor: null, note: null, fileName: "license.jpg", fileType: "image/jpeg", fileSize: 30_000, createdDate: `${y - 1}-02-01T15:00:00.000Z`, seen: true, dueOn: mockDay(-3), dueFor: "County license" },
      { id: "a0XSAMPLE0000105", kind: "Dog document", dogId: SAMPLE_DOG.id, category: "Lab result", takenOn: `${y - 1}-11-12`, amount: null, vendor: null, note: null, fileName: "blood-test.pdf", fileType: "application/pdf", fileSize: 41_000, createdDate: `${y - 1}-11-12T15:00:00.000Z`, seen: true },
    ];
    mockStore.set(contactId, rows);
  }
  return rows;
}
/** A day this many days from today (sample data only). */
function mockDay(n: number): string {
  return new Date(Date.parse(`${etToday()}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** One made-up handler's whole training record, for the sample data of worker/dog-tag-data.ts. Someone without a dog has none. */
export function sampleRecord(contactId: string): Record<string, unknown> {
  if (isSampleSupporter(contactId)) return {};
  return {
    dogId: SAMPLE_DOG.id, handler: "Alex Example", dogName: SAMPLE_DOG.name, breed: "Belgian Malinois", sex: "Male", born: mockDay(-1100), microchip: "000000000000000", programId: "SAMPLE-01", placedOn: mockDay(-120),
    passed: [{ kind: "Public Access Test", test: "Sample public access test", passedOn: mockDay(-130), until: null }, { kind: "Temperament", test: null, passedOn: mockDay(-400), until: null }],
    training: [{ kind: "Task Training", earned: null, earnedOn: null, until: null, startedOn: mockDay(-300), endedOn: mockDay(-150), hours: 120 }],
    modules: [{ n: 0, title: "Safety first (sample)", passedOn: mockDay(-110), signedOn: mockDay(-110) }, { n: 1, title: "Leash and heel (sample)", passedOn: mockDay(-80), signedOn: null }],
    papers: mockRows(contactId).filter((r) => r.kind === "Dog document").map((r) => ({ kind: r.category, what: r.dueFor, dated: r.takenOn, due: r.dueOn })),
    sessions: mockSessionRows(contactId).map((s) => ({ day: s.date, minutes: s.minutes, skills: s.skills, note: s.note, where: s.where, loggedAt: s.createdDate })), more: false,
    levels: mockLevels(contactId).map((l) => ({ skill: l.skill, percent: l.percent, setOn: l.on })),
  };
}

/** The sample handler's dog records, for the "Health and travel" page (dog-health.ts). */
export const mockPapers = (contactId: string) => (isSampleSupporter(contactId) ? [] : mockRows(contactId).filter((r) => r.kind === "Dog document"));

function mockTotals(rows: MockRow[]) {
  const sums = new Map<string, { year: number; month: number; category: string; amount: number; count: number }>();
  for (const r of rows) {
    if (r.kind !== "Receipt" || typeof r.amount !== "number" || typeof r.takenOn !== "string") continue;
    const [y, m] = r.takenOn.split("-").map(Number);
    const k = `${y}-${m}-${r.category}`;
    const s = sums.get(k) ?? { year: y, month: m, category: String(r.category ?? "Other"), amount: 0, count: 0 };
    s.amount = Math.round((s.amount + r.amount) * 100) / 100;
    s.count += 1;
    sums.set(k, s);
  }
  return [...sums.values()];
}
function mockUploads(contactId: string): Record<string, unknown> {
  const rows = mockRows(contactId);
  return { contactId, dogs: [SAMPLE_DOG], uploads: [...rows].reverse(), totals: mockTotals(rows) };
}
function mockExpenses(contactId: string, p: ExpensePeriod): Record<string, unknown> {
  const items = mockRows(contactId).filter((r) => r.kind === "Receipt" && String(r.takenOn) >= p.from && String(r.takenOn) <= p.to)
    .sort((a, b) => String(a.takenOn).localeCompare(String(b.takenOn)))
    .map((r) => ({ date: r.takenOn, vendor: r.vendor, category: r.category, note: r.note, dog: SAMPLE_DOG.name, amount: r.amount }));
  return { contactId, name: "Jordan Sample", items };
}
function mockCreate(contactId: string, f: UploadFields, storageKey: string | null, file: Uint8Array | null): Record<string, unknown> {
  const row: MockRow = {
    id: `a0XSAMPLE${String(mockSeq++).padStart(7, "0")}`, kind: SF_KIND[f.kind], dogId: f.dogId, category: f.category, takenOn: f.date, amount: f.amount,
    vendor: f.vendor, note: f.note, dueOn: f.due, dueFor: f.dueFor, fileName: f.fileName, fileType: f.fileType, fileSize: f.size, storageKey, createdDate: new Date().toISOString(), seen: false,
  };
  mockRows(contactId).push(row);
  if (file?.length) mockFiles.set(row.id, file);
  return { contactId, dogs: [SAMPLE_DOG], upload: row };
}
function mockFind(contactId: string, id: string): MockRow {
  const row = mockRows(contactId).find((r) => r.id === id);
  if (!row) throw new SalesforceError("not_found", "not found");
  return row;
}
function mockAmend(contactId: string, id: string, f: Record<string, unknown>): Record<string, unknown> {
  const row = mockFind(contactId, id);
  if (row.kind !== "Receipt" && row.kind !== "Dog document") throw new Refused("not_editable");
  Object.assign(row, { category: f.category, takenOn: f.date, note: f.note, ...(row.kind === "Receipt" ? { amount: f.amount, vendor: f.vendor } : { dueOn: f.due, dueFor: f.dueFor }) });
  return { contactId, dogs: [SAMPLE_DOG], upload: row };
}
function mockRemove(contactId: string, id: string): Record<string, unknown> {
  const row = mockFind(contactId, id);
  if (row.seen) throw new Refused("already_seen");
  const rows = mockRows(contactId);
  rows.splice(rows.indexOf(row), 1);
  mockFiles.delete(id);
  return { contactId, removed: true, storageKey: row.storageKey ?? null };
}

const MOCK_SKILLS = ["Focus and name", "Sit", "Down", "Stand", "Stay or wait", "Recall", "Heel", "Loose-leash walking", "Place", "Settle",
  "Leave it", "Out or drop", "Under", "Crate", "Public places", "Handling and grooming", "Service tasks", "Other"];
const sampleWhere = (day: string) => ({ time: "15:30", zone: "America/New_York", place: "Near Sampletown, FL", name: "Hardware store", weather: sampleWeather(Date.parse(`${day}T20:30:00Z`)) });
const mockSessions = new Map<string, MockRow[]>();
function mockSessionRows(contactId: string): MockRow[] {
  let rows = mockSessions.get(contactId);
  if (!rows) {
    const at = (n: number) => `${mockDay(-n)}T22:00:00.000Z`;
    rows = [
      { id: "a0XSAMPLE0000401", dogId: SAMPLE_DOG.id, date: mockDay(-1), minutes: 25, skills: ["Heel", "Settle"], note: "Calm at the hardware store", where: sampleWhere(mockDay(-1)), createdDate: at(1) },
      { id: "a0XSAMPLE0000402", dogId: SAMPLE_DOG.id, date: mockDay(-3), minutes: 15, skills: ["Recall", "Leave it"], note: "Came back every time but one, when a squirrel ran past.", createdDate: at(3) },
      { id: "a0XSAMPLE0000403", dogId: SAMPLE_DOG.id, date: mockDay(-9), minutes: 40, skills: ["Public places", "Heel"], note: "Pulled toward the carts at first. Better after ten minutes.", createdDate: at(9) },
      { id: "a0XSAMPLE0000404", dogId: SAMPLE_DOG.id, date: mockDay(-16), minutes: 20, skills: ["Place", "Stay or wait"], note: null, createdDate: at(16) },
    ];
    mockSessions.set(contactId, rows);
  }
  return rows;
}
function mockPractice(contactId: string): Record<string, unknown> {
  const rows = [...mockSessionRows(contactId)].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdDate).localeCompare(String(a.createdDate)));
  return { contactId, dogs: [SAMPLE_DOG], skills: MOCK_SKILLS, commands: SAMPLE_COMMANDS, levels: mockLevels(contactId), sessions: rows };
}
interface MockLevel { dogId: string; skill: string; percent: number; on: string }
const mockLevelRows = new Map<string, MockLevel[]>();
function mockLevels(contactId: string): MockLevel[] {
  const rows = mockLevelRows.get(contactId) ?? SAMPLE_LEVELS.map(([skill, percent, back]) => ({ dogId: SAMPLE_DOG.id, skill, percent, on: mockDay(-back) }));
  mockLevelRows.set(contactId, rows);
  return rows;
}
function mockSetLevel(contactId: string, f: { dogId: string; skill: string; percent: number }): Record<string, unknown> {
  if (f.dogId !== SAMPLE_DOG.id) throw new Refused("not_your_dog");
  if (!MOCK_SKILLS.includes(f.skill)) throw new Refused("bad_request");
  const level = { ...f, on: mockDay(0) };
  mockLevelRows.set(contactId, [level, ...mockLevels(contactId).filter((l) => l.skill !== f.skill)]);
  return { contactId, level };
}
function mockLesson(contactId: string, skill: string): Record<string, unknown> {
  if (!MOCK_SKILLS.includes(skill)) throw new Refused("bad_request");
  return { contactId, lesson: SAMPLE_COMMANDS.some((c) => c.skill === skill && c.lesson) ? SAMPLE_LESSON : null };
}
function mockAddPractice(contactId: string, f: PracticeFields): Record<string, unknown> {
  if (f.dogId !== SAMPLE_DOG.id) throw new Refused("not_your_dog");
  if (f.skills.some((k) => !MOCK_SKILLS.includes(k))) throw new Refused("bad_request");
  const row: MockRow = { id: `a0XSAMPLE${String(mockSeq++).padStart(7, "0")}`, dogId: f.dogId, date: f.date, minutes: f.minutes, skills: f.skills, note: f.note, where: f.where, createdDate: new Date().toISOString() };
  mockSessionRows(contactId).push(row);
  return { contactId, dogs: [SAMPLE_DOG], session: row };
}
function mockRemovePractice(contactId: string, id: string): Record<string, unknown> {
  const rows = mockSessionRows(contactId);
  const i = rows.findIndex((r) => r.id === id);
  if (i < 0) throw new SalesforceError("not_found", "not found");
  rows.splice(i, 1);
  return { contactId, removed: true };
}
