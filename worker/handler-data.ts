// Salesforce for dog handlers' uploads (Apex class WCF_MemberHandler, run by the member service user).
//
// The same rules as the rest of the member side: the Contact comes only from the session, every
// answer must name that same Contact, and nothing the browser sees is a Salesforce id. A dog or an
// upload is shown to the browser as a sealed "ref" that only opens for the member it was made for,
// and only for 12 hours.

import { open, seal } from "./crypto";
import { MemberServiceOff, isRecordId, serviceCall } from "./member-data";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env } from "./types";
import {
  AMOUNT_MAX, NAME_MAX, NOTE_MAX, VENDOR_MAX, categoriesFor, isAmount, isDay,
  type HandlerDog, type HandlerInfo, type HandlerUpload, type HandlerUploads, type ReceiptTotals, type UploadKind,
} from "../src/lib/handler";

export const HANDLER_BASE = "/services/apexrest/wcfmemberhandler/v1";
const REF_S = 12 * 3600;
const FILE_TIMEOUT_MS = 60_000;

// ── refs ─────────────────────────────────────────────────────────────────────

const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE = /^a0XSAMPLE[0-9]{7}$/;
const KEY = /^handler\/[0-9a-f-]{36}$/;

interface Ref { p: "dog" | "up"; c: string; i: string; k?: string; t?: string; x: number }
export interface DogRef { id: string }
export interface UploadRef { id: string; storageKey: string | null; type: string | null }

async function makeRef(env: Env, r: Omit<Ref, "x">): Promise<string> {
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
function own(raw: unknown, contactId: string): Record<string, unknown> {
  const o = obj(raw);
  if (!isRecordId(o.contactId) || o.contactId !== contactId) {
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "answer was for a different record");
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

/** A handler is a member who is the recipient on a pending or active placement. Their dogs come from those placements. */
export async function handlerInfo(env: Env, contactId: string, mock: boolean): Promise<HandlerInfo> {
  const raw = mock ? mockMe(contactId) : own(await call(env, "/me", { contact: contactId }), contactId);
  const dogs: HandlerDog[] = [];
  for (const d of list(raw.dogs).slice(0, 10)) {
    const id = typeof d.id === "string" && (SF_ID.test(d.id) || (mock && SAMPLE.test(d.id))) ? d.id : null;
    const name = str(d.name, 80);
    if (id && name) dogs.push({ ref: await makeRef(env, { p: "dog", c: contactId, i: id }), name });
  }
  return { handler: raw.handler === true && dogs.length > 0, dogs };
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
  const byYear = new Map<number, { total: number; count: number }>();
  let monthTotal = 0;
  for (const r of rows.slice(0, 2000)) {
    const y = num(r.year), m = num(r.month), amt = num(r.amount), count = num(r.count) ?? 0;
    if (y === null || amt === null || y < 2000 || y > 2100 || amt < 0 || amt > AMOUNT_MAX * 10_000) continue;
    const cat = str(r.category, 40);
    const yr = byYear.get(y) ?? { total: 0, count: 0 };
    yr.total += cents(amt);
    yr.count += count;
    byYear.set(y, yr);
    if (y !== year) continue;
    if (m === month) monthTotal += cents(amt);
    const key = cat && (categoriesFor("receipt") as readonly string[]).includes(cat) ? cat : "Other";
    const c = byCat.get(key) ?? { total: 0, count: 0 };
    c.total += cents(amt);
    c.count += count;
    byCat.set(key, c);
  }
  const yr = byYear.get(year) ?? { total: 0, count: 0 };
  return {
    year,
    yearTotal: yr.total / 100,
    yearCount: yr.count,
    monthTotal: monthTotal / 100,
    byCategory: [...byCat].map(([category, v]) => ({ category, total: v.total / 100, count: v.count })).sort((a, b) => b.total - a.total),
    years: [...byYear].map(([y, v]) => ({ year: y, total: v.total / 100, count: v.count })).sort((a, b) => b.year - a.year),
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
  return { uploads, totals: receiptTotals(list(raw.totals)) };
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
  fileName: string;
  fileType: string;
  size: number;
  /** The receipt reader filled the fields in, and whether the handler then changed any. */
  autofilled: boolean;
  changed: boolean;
}

function fieldParams(f: { category: string | null; date: string | null; amount: number | null; vendor: string | null; note: string | null; changed: boolean }): Record<string, string> {
  return {
    category: f.category ?? "",
    date: f.date ?? "",
    amount: f.amount === null ? "" : f.amount.toFixed(2),
    vendor: f.vendor ?? "",
    note: f.note ?? "",
    changed: f.changed ? "1" : "0",
  };
}

/**
 * Make the Salesforce record (under the member's Contact). A receipt or dog record carries its file,
 * which Salesforce keeps as a File on the record and on the Contact. A photo or video stays in app
 * storage under storageKey.
 */
export async function createUpload(env: Env, contactId: string, f: UploadFields, file: Uint8Array | null, storageKey: string | null, mock: boolean): Promise<HandlerUpload> {
  const raw = mock
    ? mockCreate(contactId, f, storageKey, file)
    : own(await call(env, "/upload", {
      contact: contactId, kind: SF_KIND[f.kind], dog: f.dogId, ...fieldParams(f),
      name: f.fileName, type: f.fileType, size: String(f.size), key: storageKey ?? "", autofilled: f.autofilled ? "1" : "0",
    }, { type: "application/octet-stream", data: file ?? new Uint8Array(0) }), contactId);
  const shaped = await shapeUpload(env, contactId, obj(raw.upload), new Map(list(raw.dogs).map((d) => [String(d.id), String(d.name)])), mock);
  if (!shaped) throw new SalesforceError("upstream", "bad upload answer");
  return shaped;
}

/** Correct a receipt's or record's details. Salesforce keeps that it was changed after the reader filled it in. */
export async function amendUpload(
  env: Env, contactId: string, id: string, f: { category: string | null; date: string | null; amount: number | null; vendor: string | null; note: string | null }, mock: boolean,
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

export { MemberServiceOff };

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const SAMPLE_DOG = { id: "a0XSAMPLE0000101", name: "Ranger" };
interface MockRow extends Record<string, unknown> { id: string }
const mockStore = new Map<string, MockRow[]>();
const mockFiles = new Map<string, Uint8Array>();
let mockSeq = 200;

function mockMe(contactId: string): Record<string, unknown> {
  return { contactId, handler: true, dogs: [SAMPLE_DOG] };
}
function mockRows(contactId: string): MockRow[] {
  let rows = mockStore.get(contactId);
  if (!rows) {
    const y = etYearMonth()[0];
    rows = [
      { id: "a0XSAMPLE0000102", kind: "Receipt", dogId: SAMPLE_DOG.id, category: "Food", takenOn: `${y}-01-09`, amount: 64.99, vendor: "Sample Pet Supply", note: null, fileName: "receipt.jpg", fileType: "image/jpeg", fileSize: 18_000, createdDate: `${y}-01-09T15:00:00.000Z`, seen: true },
      { id: "a0XSAMPLE0000103", kind: "Dog document", dogId: SAMPLE_DOG.id, category: "Vaccination record", takenOn: `${y}-01-05`, amount: null, vendor: null, note: "Rabies booster", fileName: "rabies.pdf", fileType: "application/pdf", fileSize: 52_000, createdDate: `${y}-01-05T15:00:00.000Z`, seen: false },
    ];
    mockStore.set(contactId, rows);
  }
  return rows;
}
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
function mockCreate(contactId: string, f: UploadFields, storageKey: string | null, file: Uint8Array | null): Record<string, unknown> {
  const row: MockRow = {
    id: `a0XSAMPLE${String(mockSeq++).padStart(7, "0")}`, kind: SF_KIND[f.kind], dogId: f.dogId, category: f.category, takenOn: f.date, amount: f.amount,
    vendor: f.vendor, note: f.note, fileName: f.fileName, fileType: f.fileType, fileSize: f.size, storageKey, createdDate: new Date().toISOString(), seen: false,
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
  Object.assign(row, { category: f.category, takenOn: f.date, note: f.note, ...(row.kind === "Receipt" ? { amount: f.amount, vendor: f.vendor } : {}) });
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
