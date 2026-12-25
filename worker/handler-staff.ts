// Staff: what dog handlers sent. /api/handler-uploads/*.
//
// Runs as the signed-in staff user through the Apex class WCF_AppHandler ("with sharing", user mode),
// so Salesforce decides who may see these records. Photos and videos live in app storage; staff get
// a short-lived ticket for one of them only after Salesforce has shown them that record.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, requireAppWrite, requireSession, type C } from "./guard";
import { DogPhotoNo, mockDogPhoto, mockHasPhoto, mockSaveDogPhoto, saveStaffDogPhoto, sentPhoto, staffDogPhoto } from "./dog-photo";
import { picture } from "./photo-data";
import { SF_KIND, etToday, isStorageKey } from "./handler-data";
import { serveStored } from "./media";
import { checkStorageAlert, dropFile, storageUse, takeOps } from "./storage-budget";
import { apex } from "./salesforce";
import { audit, now } from "./session";
import type { Env, StaffSession, Vars } from "./types";
import {
  DUE_FOR_MAX, NOTE_MAX, REMIND_DAYS, VENDOR_MAX, categoriesFor, dueReminders, dueWhat, isAmount, isDay,
  type DueRecord, type StaffDue, type StaffUpload, type StaffUploads, type UploadKind,
} from "../src/lib/handler";
import {
  MINUTES_MAX, PRACTICE_WEEKS, QUIET_DAYS, SKILLS_MAX, SKILL_MAX_LEN, isPercent, practiceWeeks, topSkills, type StaffPractice, type StaffPracticeRow,
} from "../src/lib/practice";
import { SAMPLE_LEVELS } from "./practice-sample";

export const handlerStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
handlerStaff.use("*", requireSession);

const BASE = "/services/apexrest/wcfapphandler/v1";
const TICKET_S = 2 * 3600;

const KIND_OF = Object.fromEntries(Object.entries(SF_KIND).map(([k, v]) => [v, k])) as Record<string, UploadKind>;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object") : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/heic", "video/mp4", "video/quicktime"]);

function cleanItem(x: Record<string, unknown>, instanceUrl: string): StaffUpload | null {
  const id = typeof x.id === "string" && isSfId(x.id) ? x.id : null;
  const kind = typeof x.kind === "string" ? KIND_OF[x.kind] : undefined;
  const handlerId = typeof x.handlerId === "string" && isSfId(x.handlerId) ? x.handlerId : null;
  const sentAt = typeof x.createdDate === "string" && !Number.isNaN(Date.parse(x.createdDate)) ? new Date(x.createdDate).toISOString() : null;
  if (!id || !kind || !handlerId || !sentAt) return null;
  const cat = str(x.category, 40);
  const doc = typeof x.documentId === "string" && /^069[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/.test(x.documentId) ? x.documentId : null;
  return {
    id, kind, handlerId,
    handlerName: str(x.handlerName, 120) ?? "Handler",
    dogName: str(x.dogName, 80),
    category: cat && categoriesFor(kind).includes(cat) ? cat : null,
    date: isDay(x.takenOn) ? x.takenOn : null,
    amount: kind === "receipt" && isAmount(x.amount) ? x.amount : null,
    vendor: kind === "receipt" ? str(x.vendor, VENDOR_MAX) : null,
    note: str(x.note, NOTE_MAX),
    dueOn: kind === "document" && isDay(x.dueOn) ? x.dueOn : null,
    dueFor: kind === "document" ? str(x.dueFor, DUE_FOR_MAX) : null,
    fileName: str(x.fileName, 120) ?? "File",
    fileType: typeof x.fileType === "string" && TYPES.has(x.fileType) ? x.fileType : "application/octet-stream",
    size: typeof x.fileSize === "number" && x.fileSize > 0 ? Math.round(x.fileSize) : 0,
    sentAt,
    seen: x.seen === true,
    autofilled: x.autofilled === true,
    changed: x.changed === true,
    fileUrl: doc ? new URL(`/lightning/r/ContentDocument/${doc}/view`, instanceUrl).href : null,
  };
}

export function cleanStaffUploads(x: unknown, instanceUrl: string): StaffUploads {
  const o = obj(x);
  const year = typeof o.year === "number" && o.year > 2000 && o.year < 2100 ? o.year : new Date().getUTCFullYear();
  return {
    items: list(o.items).slice(0, 300).flatMap((i) => cleanItem(i, instanceUrl) ?? []),
    missing: typeof o.missing === "number" && Number.isInteger(o.missing) && o.missing > 0 ? Math.min(o.missing, 100_000) : 0,
    totals: list(o.totals).slice(0, 200).flatMap((t) => {
      const total = typeof t.total === "number" && Number.isFinite(t.total) && t.total >= 0 ? Math.round(t.total * 100) / 100 : null;
      const dogName = str(t.dogName, 80);
      return total !== null && dogName ? [{ dogName, handlerName: str(t.handlerName, 120) ?? "Handler", total, count: typeof t.count === "number" ? Math.max(0, Math.round(t.count)) : 0 }] : [];
    }),
    year,
  };
}

const DOC_ID = /^069[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/;
export const docUrl = (x: unknown, instanceUrl: string) => (typeof x === "string" && DOC_ID.test(x) ? new URL(`/lightning/r/ContentDocument/${x}/view`, instanceUrl).href : null);

/** A Salesforce id (or, for sample data on localhost, a sample id). */
const idOf = (x: unknown, sample: boolean): string | null => (typeof x === "string" && (isSfId(x) || (sample && isSampleId(x))) ? x : null);

/** Dog records coming due (or past due) for handlers with an open placement, worked out the same way as the handler's own reminders. */
export function cleanStaffDue(x: unknown, instanceUrl: string, today = etToday(), sample = false): StaffDue {
  type R = DueRecord & { handlerId: string; handlerName: string; dogName: string; documentId: unknown };
  const records: R[] = [];
  for (const r of list(obj(x).records).slice(0, 2000)) {
    const handlerId = idOf(r.handlerId, sample), dogId = idOf(r.dogId, sample);
    const cat = str(r.category, 40);
    const sentAt = typeof r.createdDate === "string" && !Number.isNaN(Date.parse(r.createdDate)) ? new Date(r.createdDate).toISOString() : null;
    if (!handlerId || !dogId || !sentAt || !cat || !categoriesFor("document").includes(cat)) continue;
    records.push({
      dogKey: `${handlerId}:${dogId}`, category: cat, date: isDay(r.takenOn) ? r.takenOn : null, dueOn: isDay(r.dueOn) ? r.dueOn : null,
      dueFor: str(r.dueFor, DUE_FOR_MAX), sentAt, handlerId, handlerName: str(r.handlerName, 120) ?? "Handler", dogName: str(r.dogName, 80) ?? "Dog", documentId: r.documentId,
    });
  }
  const items = dueReminders(records, today).map((r) => ({
    handlerId: r.handlerId, handlerName: r.handlerName, dogName: r.dogName, what: dueWhat(r), date: r.date, dueOn: r.dueOn, days: r.days, fileUrl: docUrl(r.documentId, instanceUrl),
  }));
  return { items, remindDays: REMIND_DAYS };
}

/** Each handler with an open placement and their last weeks of practice. Quiet ones (nothing for 14 days) first. */
export function cleanStaffPractice(x: unknown, weeks: number, today = etToday(), sample = false): StaffPractice {
  const o = obj(x);
  const rows = new Map<string, StaffPracticeRow & { sessions: { date: string; minutes: number; skills: string[]; note: string | null }[] }>();
  for (const h of list(o.handlers).slice(0, 1000)) {
    const handlerId = idOf(h.handlerId, sample), dogId = idOf(h.dogId, sample);
    if (!handlerId || !dogId || rows.has(`${handlerId}:${dogId}`)) continue;
    rows.set(`${handlerId}:${dogId}`, {
      handlerId, handlerName: str(h.handlerName, 120) ?? "Handler", dogName: str(h.dogName, 80) ?? "Dog", dogRef: dogId, dogPhoto: h.photo === true, weeks: [], lastOn: null, topSkills: [], levels: [], recent: [], quiet: true, sessions: [],
    });
  }
  for (const s of list(o.sessions).slice(0, 5000)) {
    const row = rows.get(`${String(s.handlerId)}:${String(s.dogId)}`);
    const minutes = typeof s.minutes === "number" && Number.isInteger(s.minutes) && s.minutes >= 1 && s.minutes <= MINUTES_MAX ? s.minutes : null;
    if (!row || !isDay(s.date) || s.date > today || minutes === null) continue;
    const skills = Array.isArray(s.skills) ? s.skills.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= SKILL_MAX_LEN).slice(0, SKILLS_MAX) : [];
    row.sessions.push({ date: s.date, minutes, skills, note: str(s.note, NOTE_MAX) });
  }
  // Newest first, so an older answer for the same command (left by a merge) is passed over.
  for (const l of list(o.levels).slice(0, 10_000)) {
    const row = rows.get(`${String(l.handlerId)}:${String(l.dogId)}`), skill = str(l.skill, SKILL_MAX_LEN);
    if (!row || !skill || !isPercent(l.percent) || !isDay(l.on) || row.levels.some((x) => x.skill === skill)) continue;
    row.levels.push({ skill, percent: l.percent, on: l.on });
  }
  for (const r of rows.values()) r.levels.sort((a, b) => b.percent - a.percent || a.skill.localeCompare(b.skill));
  const quietFrom = new Date(Date.parse(`${today}T12:00:00Z`) - QUIET_DAYS * 86_400_000).toISOString().slice(0, 10);
  const out: StaffPracticeRow[] = [...rows.values()].map(({ sessions, ...r }) => {
    sessions.sort((a, b) => b.date.localeCompare(a.date));
    const lastOn = sessions[0]?.date ?? null;
    return { ...r, weeks: practiceWeeks(sessions, today, weeks), lastOn, topSkills: topSkills(sessions), recent: sessions.slice(0, 5), quiet: !lastOn || lastOn <= quietFrom };
  });
  out.sort((a, b) => Number(b.quiet) - Number(a.quiet) || a.handlerName.localeCompare(b.handlerName) || a.dogName.localeCompare(b.dogName));
  return { weeks, quietDays: QUIET_DAYS, rows: out };
}

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const mockDay = (n: number) => new Date(Date.parse(`${etToday()}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function mockStaffDue(): unknown {
  const at = (n: number) => `${mockDay(n)}T15:00:00.000Z`;
  return {
    records: [
      { id: "a0XSAMPLE0000501", handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogId: "a0XSAMPLE0000101", dogName: "Ranger", category: "Vaccination record", takenOn: mockDay(-345), dueOn: mockDay(20), dueFor: "Rabies", createdDate: at(-345) },
      { id: "a0XSAMPLE0000502", handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogId: "a0XSAMPLE0000101", dogName: "Ranger", category: "License or registration", takenOn: mockDay(-368), dueOn: mockDay(-3), dueFor: "County license", createdDate: at(-368) },
      { id: "a0XSAMPLE0000503", handlerId: "003SAMPLE0000002", handlerName: "Sample Handler", dogId: "a0XSAMPLE0000102", dogName: "Scout", category: "Vaccination record", takenOn: mockDay(-700), dueOn: mockDay(25), dueFor: "Rabies", createdDate: at(-700) },
      { id: "a0XSAMPLE0000504", handlerId: "003SAMPLE0000002", handlerName: "Sample Handler", dogId: "a0XSAMPLE0000102", dogName: "Scout", category: "Vaccination record", takenOn: mockDay(-5), dueOn: mockDay(1090), dueFor: "Rabies", createdDate: at(-5) },
    ],
  };
}

function mockStaffPractice(): unknown {
  return {
    handlers: [
      { handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogId: "a0XSAMPLE0000101", dogName: "Ranger", photo: mockHasPhoto("a0XSAMPLE0000101") },
      { handlerId: "003SAMPLE0000002", handlerName: "Sample Handler", dogId: "a0XSAMPLE0000102", dogName: "Scout", photo: mockHasPhoto("a0XSAMPLE0000102") },
    ],
    sessions: [
      { handlerId: "003SAMPLE0000001", dogId: "a0XSAMPLE0000101", date: mockDay(-1), minutes: 25, skills: ["Heel", "Settle"], note: "Calm at the hardware store" },
      { handlerId: "003SAMPLE0000001", dogId: "a0XSAMPLE0000101", date: mockDay(-3), minutes: 15, skills: ["Recall", "Leave it"], note: null },
      { handlerId: "003SAMPLE0000001", dogId: "a0XSAMPLE0000101", date: mockDay(-9), minutes: 40, skills: ["Public places", "Heel"], note: null },
      { handlerId: "003SAMPLE0000002", dogId: "a0XSAMPLE0000102", date: mockDay(-20), minutes: 30, skills: ["Place"], note: "Short one, it was hot" },
    ],
    levels: SAMPLE_LEVELS.map(([skill, percent, back]) => ({ handlerId: "003SAMPLE0000001", dogId: "a0XSAMPLE0000101", skill, percent, on: mockDay(-back) })),
  };
}

function mockStaffUploads(): StaffUploads {
  const y = new Date().getUTCFullYear();
  return {
    year: y,
    items: [
      {
        id: "a0XSAMPLE0000301", kind: "video", handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogName: "Ranger", category: null, date: `${y}-01-12`,
        amount: null, vendor: null, note: "Practicing settle at the hardware store", dueOn: null, dueFor: null, fileName: "settle.mp4", fileType: "video/mp4", size: 48_000_000, sentAt: `${y}-01-12T20:00:00.000Z`,
        seen: false, autofilled: false, changed: false, fileUrl: null,
      },
      {
        id: "a0XSAMPLE0000302", kind: "receipt", handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogName: "Ranger", category: "Food", date: `${y}-01-09`,
        amount: 64.99, vendor: "Sample Pet Supply", note: null, dueOn: null, dueFor: null, fileName: "receipt.jpg", fileType: "image/jpeg", size: 18_000, sentAt: `${y}-01-09T15:00:00.000Z`,
        seen: true, autofilled: true, changed: true, fileUrl: null,
      },
    ],
    missing: 0,
    totals: [{ dogName: "Ranger", handlerName: "Sample Member", total: 64.99, count: 1 }],
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

const SAMPLE_ID = /^a0XSAMPLE[0-9]{7}$/;
const okId = (c: C, id: string) => isSfId(id) || (useMock(c.env, c.req.url) && SAMPLE_ID.test(id));

handlerStaff.get("/", async (c) => {
  const show = c.req.query("show") ?? "new";
  if (show !== "new" && show !== "all" && show !== "media") return c.json({ error: "bad_request" }, 400);
  const storage = c.env.MEDIA ? await storageUse(c.env) : null;
  if (useMock(c.env, c.req.url)) {
    const d = mockStaffUploads();
    return c.json({ ...(show === "new" ? { ...d, items: d.items.filter((i) => !i.seen) } : show === "media" ? { ...d, items: d.items.filter((i) => i.kind === "photo" || i.kind === "video") } : d), storage });
  }
  const s = c.get("session");
  try {
    return c.json({ ...cleanStaffUploads(await apexHandler(c.env, s, "GET", "/uploads", { show }), s.instanceUrl), storage });
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Dog records coming due or past due, for handlers with an open placement. Also on My work (todo.ts). */
export async function staffDue(c: C): Promise<StaffDue> {
  if (useMock(c.env, c.req.url)) return cleanStaffDue(mockStaffDue(), "https://example.my.salesforce.com", etToday(), true);
  const s = c.get("session");
  return cleanStaffDue(await apexHandler(c.env, s, "GET", "/due"), s.instanceUrl);
}
handlerStaff.get("/due", async (c) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  try {
    return c.json(await staffDue(c));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Staff get a ref that opens one dog's photo, for them alone. Also on a dog's own page (dogs.ts). */
interface DogTicket { p: "staffdog"; u: string; i: string; x: number }
const DOG_REF_S = 12 * 3600;
export const sealDog = (c: C, id: string): Promise<string> =>
  seal(c.env.TOKEN_ENC_KEY, JSON.stringify({ p: "staffdog", u: c.get("session").sfUserId, i: id, x: now() + DOG_REF_S } satisfies DogTicket));
const sealDogs = async (c: C, d: StaffPractice): Promise<StaffPractice> => ({
  ...d,
  rows: await Promise.all(d.rows.map(async (r) => ({ ...r, dogRef: await sealDog(c, r.dogRef) }))),
});
async function openDog(c: C): Promise<string | null> {
  const ref = c.req.param("ref") ?? "";
  if (!/^[A-Za-z0-9_-]{20,400}$/.test(ref)) return null;
  try {
    const t = JSON.parse(await open(c.env.TOKEN_ENC_KEY, ref)) as Partial<DogTicket>;
    return t.p === "staffdog" && t.u === c.get("session").sfUserId && typeof t.x === "number" && t.x >= now() && typeof t.i === "string" && okId(c, t.i) ? t.i : null;
  } catch {
    return null;
  }
}

/** Each handler's practice over the last weeks. */
handlerStaff.get("/practice", async (c) => {
  const w = c.req.query("weeks") ?? String(PRACTICE_WEEKS);
  if (!/^\d{1,2}$/.test(w) || Number(w) < 1 || Number(w) > 26 || [...new URL(c.req.url).searchParams.keys()].some((k) => k !== "weeks")) return c.json({ error: "bad_request" }, 400);
  const weeks = Number(w);
  if (useMock(c.env, c.req.url)) return c.json(await sealDogs(c, cleanStaffPractice(mockStaffPractice(), weeks, etToday(), true)));
  const s = c.get("session");
  try {
    return c.json(await sealDogs(c, cleanStaffPractice(await apexHandler(c.env, s, "GET", "/practice", { weeks: String(weeks) }), weeks)));
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** A dog's photo, for staff who can see the dog in Salesforce. */
handlerStaff.get("/dog/:ref/photo", async (c) => {
  const id = await openDog(c);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    const bytes = useMock(c.env, c.req.url) ? mockDogPhoto(id) : await staffDogPhoto(c.env, c.get("session"), id);
    return bytes ? picture(bytes) : c.json({ error: "no_photo" }, 404);
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** A new photo of a dog, from staff. Salesforce allows it to whoever looks after handlers' uploads. */
handlerStaff.post("/dog/:ref/photo", requireAppWrite, async (c) => {
  const id = await openDog(c);
  if (!id) return c.json({ error: "not_found" }, 404);
  const jpeg = await sentPhoto(c.req.raw);
  if (typeof jpeg === "string") return c.json({ error: jpeg }, jpeg === "too_big" ? 413 : 400);
  if (useMock(c.env, c.req.url)) {
    mockSaveDogPhoto(id, jpeg);
    return c.json({ photo: true });
  }
  const s = c.get("session");
  try {
    await saveStaffDogPhoto(c.env, s, id, jpeg);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "dog.photo", recordId: id, outcome: "ok" });
    return c.json({ photo: true });
  } catch (e) {
    if (e instanceof DogPhotoNo) return c.json({ error: e.code }, 400);
    return handleSfError(c, e);
  }
});

handlerStaff.post("/:id/seen", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!okId(c, id)) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json({ ok: true });
  const s = c.get("session");
  try {
    await apexHandler(c.env, s, "POST", "/seen", undefined, { id });
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "handler_upload.seen", recordId: id, outcome: "ok" });
    return c.json({ ok: true });
  } catch (e) {
    return handleSfError(c, e);
  }
});

/**
 * Delete one photo or video for good, to make room or because it shouldn't be kept. Salesforce decides who may, deletes its record
 * first and says where the file is. Receipts and dog records are never deleted here.
 */
handlerStaff.post("/:id/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!okId(c, id)) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json({ ok: true });
  if (!c.env.MEDIA) return c.json({ error: "not_connected" }, 503);
  const s = c.get("session");
  try {
    const r = obj(await apexHandler(c.env, s, "POST", "/remove", undefined, { id }));
    if (isStorageKey(r.storageKey)) {
      await dropFile(c.env, r.storageKey);
      await checkStorageAlert(c.env);
    } else console.error("handler_remove_no_key", id);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "handler_upload.remove", recordId: id, outcome: "ok" });
    return c.json({ ok: true });
  } catch (e) {
    return handleSfError(c, e);
  }
});

interface Ticket { p: "staffmedia"; u: string; k: string; t: string; x: number }

/** A ticket to play one photo or video, given only once Salesforce has shown this user the record. */
handlerStaff.get("/:id/play", async (c) => {
  const id = c.req.param("id");
  if (!okId(c, id)) return c.json({ error: "bad_request" }, 400);
  if (!c.env.MEDIA) return c.json({ error: "not_connected" }, 503);
  if (useMock(c.env, c.req.url)) return c.json({ error: "not_found" }, 404);
  const s = c.get("session");
  try {
    const r = obj(await apexHandler(c.env, s, "GET", "/media", { id }));
    const type = typeof r.fileType === "string" && TYPES.has(r.fileType) && /^(image|video)\//.test(r.fileType) ? r.fileType : null;
    if (r.id !== id || !isStorageKey(r.storageKey) || !type) return c.json({ error: "not_found" }, 404);
    const t: Ticket = { p: "staffmedia", u: s.sfUserId, k: r.storageKey, t: type, x: now() + TICKET_S };
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "handler_upload.view", recordId: id, outcome: "ok" });
    return c.json({ url: `/api/handler-uploads/media/${await seal(c.env.TOKEN_ENC_KEY, JSON.stringify(t))}`, type });
  } catch (e) {
    return handleSfError(c, e);
  }
});

handlerStaff.get("/media/:ticket", async (c) => {
  const raw = c.req.param("ticket");
  if (!c.env.MEDIA) return c.json({ error: "not_connected" }, 503);
  if (raw.length > 1000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return c.json({ error: "not_found" }, 404);
  let t: Ticket;
  try {
    t = JSON.parse(await open(c.env.TOKEN_ENC_KEY, raw)) as Ticket;
  } catch {
    return c.json({ error: "not_found" }, 404);
  }
  if (t.p !== "staffmedia" || t.u !== c.get("session").sfUserId || t.x < now() || !isStorageKey(t.k)) return c.json({ error: "not_found" }, 404);
  if (!(await takeOps(c.env, 0, 2))) {
    await checkStorageAlert(c.env);
    return c.json({ error: "storage_full" }, 507);
  }
  return serveStored(c.env.MEDIA, t.k, t.t, t.t.startsWith("video/") ? "training-video" : "training-photo", c.req.header("Range"));
});

/** WCF_AppHandler, as the signed-in staff user. */
async function apexHandler(env: Env, s: StaffSession, method: "GET" | "POST", path: string, query?: Record<string, string>, body?: unknown): Promise<unknown> {
  return apex<unknown>(env, s, method, path, query, body, BASE);
}

