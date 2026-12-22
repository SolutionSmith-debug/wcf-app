// Staff: what dog handlers sent. /api/handler-uploads/*.
//
// Runs as the signed-in staff user through the Apex class WCF_AppHandler ("with sharing", user mode),
// so Salesforce decides who may see these records. Photos and videos live in app storage; staff get
// a short-lived ticket for one of them only after Salesforce has shown them that record.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { handleSfError, isSfId, requireAppWrite, requireSession, type C } from "./guard";
import { SF_KIND, isStorageKey } from "./handler-data";
import { serveStored } from "./media";
import { checkStorageAlert, storageUse, takeOps } from "./storage-budget";
import { apex } from "./salesforce";
import { audit, now } from "./session";
import type { Env, StaffSession, Vars } from "./types";
import { NOTE_MAX, VENDOR_MAX, categoriesFor, isAmount, isDay, type StaffUpload, type StaffUploads, type UploadKind } from "../src/lib/handler";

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
    totals: list(o.totals).slice(0, 200).flatMap((t) => {
      const total = typeof t.total === "number" && Number.isFinite(t.total) && t.total >= 0 ? Math.round(t.total * 100) / 100 : null;
      const dogName = str(t.dogName, 80);
      return total !== null && dogName ? [{ dogName, handlerName: str(t.handlerName, 120) ?? "Handler", total, count: typeof t.count === "number" ? Math.max(0, Math.round(t.count)) : 0 }] : [];
    }),
    year,
  };
}

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

function mockStaffUploads(): StaffUploads {
  const y = new Date().getUTCFullYear();
  return {
    year: y,
    items: [
      {
        id: "a0XSAMPLE0000301", kind: "video", handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogName: "Ranger", category: null, date: `${y}-01-12`,
        amount: null, vendor: null, note: "Practicing settle at the hardware store", fileName: "settle.mp4", fileType: "video/mp4", size: 0, sentAt: `${y}-01-12T20:00:00.000Z`,
        seen: false, autofilled: false, changed: false, fileUrl: null,
      },
      {
        id: "a0XSAMPLE0000302", kind: "receipt", handlerId: "003SAMPLE0000001", handlerName: "Sample Member", dogName: "Ranger", category: "Food", date: `${y}-01-09`,
        amount: 64.99, vendor: "Sample Pet Supply", note: null, fileName: "receipt.jpg", fileType: "image/jpeg", size: 18_000, sentAt: `${y}-01-09T15:00:00.000Z`,
        seen: true, autofilled: true, changed: true, fileUrl: null,
      },
    ],
    totals: [{ dogName: "Ranger", handlerName: "Sample Member", total: 64.99, count: 1 }],
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

const SAMPLE_ID = /^a0XSAMPLE[0-9]{7}$/;
const okId = (c: C, id: string) => isSfId(id) || (useMock(c.env, c.req.url) && SAMPLE_ID.test(id));

handlerStaff.get("/", async (c) => {
  const show = c.req.query("show") ?? "new";
  if (show !== "new" && show !== "all") return c.json({ error: "bad_request" }, 400);
  const storage = c.env.MEDIA ? await storageUse(c.env) : null;
  if (useMock(c.env, c.req.url)) {
    const d = mockStaffUploads();
    return c.json({ ...(show === "new" ? { ...d, items: d.items.filter((i) => !i.seen) } : d), storage });
  }
  const s = c.get("session");
  try {
    return c.json({ ...cleanStaffUploads(await apexHandler(c.env, s, "GET", "/uploads", { show }), s.instanceUrl), storage });
  } catch (e) {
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

