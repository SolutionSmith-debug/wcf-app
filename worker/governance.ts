// Systems & Governance for Salesforce admins: /api/governance/*.
//
//   GET  /health   Salesforce limits (API calls, storage, background runs, emails) beside the app's own storage:
//                  dog handlers' photos and videos (R2) and the app's database (D1).
//   GET  /access   the quarterly access review: who holds which permission set, with flags.
//   POST /access   {note?}  record that the signed-in admin reviewed access this quarter: once for each press (save-key.ts).
//
// Every answer comes from the Apex class WCF_AppGovernance as the signed-in user, and Salesforce refuses anyone
// without "Modify All Data". The app's own storage numbers are added only after Salesforce has said yes.
// Nothing here gives or takes away access: changes are made in Salesforce Setup, which each row links to, or, for the
// app's own roles, by a super admin on the Staff access page (staff-access.ts).

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession } from "./guard";
import { apex, SalesforceError } from "./salesforce";
import { sampleOnce, saveKey } from "./save-key";
import { audit } from "./session";
import { storageUse } from "./storage-budget";
import type { Env, Vars } from "./types";
import {
  D1_FREE_BYTES, FLAGS, NOTE_MAX, REASONS, SF_LIMIT_KEYS,
  type AccessData, type AccessGrant, type AccessHolder, type AccessReviewRow, type Flag, type HealthData, type Reason, type SfLimitKey,
} from "../src/lib/governance";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** Printable text on one line. */
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const lineOrNull = (x: unknown, max: number): string | null => line(x, max) || null;
const count = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x) : 0);
const isoOrNull = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const QUARTER = /^\d{4}-Q[1-4]$/;

// ── shaping Salesforce's answers, field by field ─────────────────────────────

export function cleanLimits(x: unknown): HealthData["salesforce"] {
  const o = obj(x);
  const seen = new Set<string>();
  const rows: HealthData["salesforce"]["rows"] = [];
  for (const r of list(o.rows)) {
    const v = obj(r);
    const key = v.key;
    if (typeof key !== "string" || !(SF_LIMIT_KEYS as string[]).includes(key) || seen.has(key)) continue;
    seen.add(key);
    rows.push({ key: key as SfLimitKey, used: count(v.used), max: count(v.max) });
  }
  rows.sort((a, b) => SF_LIMIT_KEYS.indexOf(a.key) - SF_LIMIT_KEYS.indexOf(b.key));
  return { available: o.available === true, rows };
}

const ID_PREFIX = { set: "0PS", group: "0PG", profile: "00e" } as const;
const SETUP_PAGE = { set: "PermSets", group: "PermSetGroups", profile: "EnhancedProfiles" } as const;
const idOf = (x: unknown, prefix: string): string | null => (typeof x === "string" && isSfId(x) && x.startsWith(prefix) ? x : null);
/** A Setup page in the user's own org, built here from an Id so a link can't point anywhere else. */
const setupUrl = (instanceUrl: string, page: string, id: string, extra = ""): string =>
  `${instanceUrl}/lightning/setup/${page}/page?address=${encodeURIComponent(`/${id}${extra}`)}`;

function cleanHolder(x: unknown, instanceUrl: string): AccessHolder | null {
  const o = obj(x);
  const userId = idOf(o.userId, "005");
  if (!userId) return null;
  const type = line(o.type, 40);
  return {
    userId,
    name: line(o.name, 120) || "Unnamed user",
    profile: lineOrNull(o.profile, 120),
    active: o.active === true,
    lastLogin: isoOrNull(o.lastLogin),
    type: type && type !== "Standard" ? type : null,
    expires: isoOrNull(o.expires),
    flags: [...new Set(list(o.flags).filter((f): f is Flag => typeof f === "string" && f in FLAGS))],
    url: setupUrl(instanceUrl, "ManageUsers", userId, "?noredirect=1&isUserEntityOverride=1"),
  };
}

function cleanGrant(x: unknown, instanceUrl: string): AccessGrant | null {
  const o = obj(x);
  const kind = o.kind === "set" || o.kind === "group" || o.kind === "profile" ? o.kind : null;
  if (!kind) return null;
  const id = idOf(o.id, ID_PREFIX[kind]);
  if (!id) return null;
  return {
    id, kind,
    name: kind === "profile" ? null : lineOrNull(o.name, 80),
    label: line(o.label, 120) || "Unnamed",
    wcf: o.wcf === true,
    sensitive: [...new Set(list(o.sensitive).filter((r): r is Reason => typeof r === "string" && r in REASONS))],
    holders: list(o.holders).slice(0, 2000).map((h) => cleanHolder(h, instanceUrl)).filter((h): h is AccessHolder => h !== null),
    url: setupUrl(instanceUrl, SETUP_PAGE[kind], id),
  };
}

function cleanReview(x: unknown): AccessReviewRow | null {
  const o = obj(x);
  const quarter = typeof o.quarter === "string" && QUARTER.test(o.quarter) ? o.quarter : null;
  if (!quarter) return null;
  const note = typeof o.note === "string" ? o.note.replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, NOTE_MAX) : "";
  return { on: isoOrNull(o.on), by: lineOrNull(o.by, 120), quarter, people: count(o.people), flagged: count(o.flagged), note: note || null };
}

export function cleanAccess(x: unknown, instanceUrl: string): AccessData {
  const o = obj(x);
  return {
    asOf: isoOrNull(o.asOf) ?? new Date().toISOString(),
    quarter: typeof o.quarter === "string" && QUARTER.test(o.quarter) ? o.quarter : "",
    dueBy: typeof o.dueBy === "string" && YMD.test(o.dueBy) ? o.dueBy : "",
    staleDays: count(o.staleDays) || 90,
    people: count(o.people),
    flagged: count(o.flagged),
    grants: list(o.grants).slice(0, 500).map((g) => cleanGrant(g, instanceUrl)).filter((g): g is AccessGrant => g !== null),
    done: o.done ? cleanReview(o.done) : null,
    history: list(o.history).slice(0, 8).map(cleanReview).filter((r): r is AccessReviewRow => r !== null),
  };
}

/** The app's database size, from the answer to the smallest query there is. */
export async function databaseSize(env: Env): Promise<HealthData["database"]> {
  try {
    const r = await env.DB.prepare("SELECT 1").run();
    const bytes = r.meta?.size_after;
    return typeof bytes === "number" && bytes > 0 ? { bytes, maxBytes: D1_FREE_BYTES } : null;
  } catch {
    return null;
  }
}

/** A review note: text the admin typed, nothing else. Null when the body is anything but {note?}. */
export function reviewNote(b: Record<string, unknown> | null): { note: string } | { error: "bad_request" | "note_too_long" } {
  if (!b || Object.keys(b).some((k) => k !== "note")) return { error: "bad_request" };
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return { error: "bad_request" };
  const note = typeof b.note === "string" ? b.note.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").trim() : "";
  if (note.length > NOTE_MAX) return { error: "note_too_long" };
  return { note };
}

// ── sample data (localhost only, fictional) ─────────────────────────────────

const mockReviews: AccessReviewRow[] = [
  { on: "2026-10-02T14:10:00.000Z", by: "Sample Staff", quarter: "2026-Q4", people: 3, flagged: 1, note: "Sample note: nothing to change." },
];
function etQuarter(ms = Date.now()): { quarter: string; dueBy: string } {
  const [y, m] = new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" }).split("-").map(Number);
  const n = Math.ceil(m / 3);
  const end = new Date(Date.UTC(y, n * 3, 0));
  return { quarter: `${y}-Q${n}`, dueBy: end.toISOString().slice(0, 10) };
}
function mockAccess(): AccessData {
  const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
  const u = (n: number, name: string, profile: string, lastLogin: string | null, flags: Flag[] = [], active = true, type: string | null = null) =>
    ({ userId: `005SAMPLE00000${n}`.padEnd(18, "A").slice(0, 18), name, profile, active, lastLogin, type, expires: null, flags, url: null });
  const staff = u(1, "Sample Staff", "System Administrator", day(0));
  const dana = u(2, "Dana Sample", "Standard User", day(3));
  const riley = u(3, "Riley Sample", "Standard User", day(120), ["stale"]);
  const old = u(4, "Former Sample", "Standard User", day(400), ["inactive"], false);
  const morgan = u(5, "Morgan Sample", "Minimum Access - Salesforce", day(1));
  const site = u(6, "Sample Website Guest User", "Sample Website Profile", null, ["never"], true, "Guest");
  const g = (n: number, kind: AccessGrant["kind"], name: string | null, label: string, sensitive: Reason[], holders: AccessHolder[]): AccessGrant =>
    ({ id: `${ID_PREFIX[kind]}SAMPLE0000${n}`, kind, name, label, wcf: !!name?.startsWith("WCF_"), sensitive, holders, url: null });
  const { quarter, dueBy } = etQuarter();
  const reviews = mockReviews.filter((r) => r.quarter === quarter);
  return {
    asOf: new Date().toISOString(), quarter, dueBy, staleDays: 90, people: 5, flagged: 3,
    grants: [
      g(1, "profile", null, "System Administrator", ["manageUsers", "modifyAll", "viewAll", "viewSetup"], [staff]),
      g(2, "set", "WCF_Score_Viewer", "WCF Score Viewer", ["scores"], [dana]),
      g(3, "set", "WCF_Safety_Responder", "WCF Safety Responder", ["safety"], [dana, riley]),
      g(7, "profile", null, "Standard User", ["viewSetup"], [dana, old, riley]),
      g(4, "set", "WCF_App_User", "WCF App User", [], [dana, old, riley, staff]),
      g(8, "group", "WCF_Community_Track", "WCF Community Track", [], [morgan]),
      g(5, "set", "WCF_Handler_Uploads", "WCF Handler Uploads", [], [dana]),
      g(9, "set", "WCF_Training_Staff", "WCF Training Staff", [], [dana, staff]),
      g(10, "set", "WCF_Store_Orders", "WCF Store Orders", [], [staff]),
      g(11, "set", "WCF_Website_Events", "WCF Website Events", [], [staff]),
      g(6, "set", "Sample_Other_Set", "Sample package access", [], [site, staff]),
    ],
    done: reviews[0] ?? null,
    history: [...mockReviews],
  };
}
async function mockHealth(env: Env): Promise<HealthData> {
  return {
    asOf: new Date().toISOString(),
    salesforce: { available: true, rows: [
      { key: "DailyApiRequests", used: 1_840, max: 115_000 },
      { key: "DataStorageMB", used: 812, max: 1_024 },
      { key: "FileStorageMB", used: 96, max: 1_024 },
      { key: "DailyAsyncApexExecutions", used: 310, max: 250_000 },
      { key: "SingleEmail", used: 4_620, max: 5_000 },
      { key: "DailyWorkflowEmails", used: 41, max: 15_000 },
    ] },
    media: await storageUse(env),
    database: await databaseSize(env),
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

export const governance = new Hono<{ Bindings: Env; Variables: Vars }>();
governance.use("*", requireSession);

governance.get("/health", async (c) => {
  if (Object.keys(c.req.queries()).length) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(await mockHealth(c.env));
  try {
    const salesforce = cleanLimits(await apex<unknown>(c.env, c.get("session"), "GET", "/governance/limits"));
    // Salesforce answered, so this person is an admin: add the app's own storage.
    const media = c.env.MEDIA ? await storageUse(c.env) : null;
    const data: HealthData = { asOf: new Date().toISOString(), salesforce, media, database: await databaseSize(c.env) };
    return c.json(data);
  } catch (e) {
    return handleSfError(c, e);
  }
});

governance.get("/access", async (c) => {
  if (Object.keys(c.req.queries()).length) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(mockAccess());
  try {
    const s = c.get("session");
    return c.json(cleanAccess(await apex<unknown>(c.env, s, "GET", "/governance/access"), s.instanceUrl));
  } catch (e) {
    return handleSfError(c, e);
  }
});

governance.post("/access", requireAppWrite, async (c) => {
  const r = reviewNote(await jsonObject(c));
  if ("error" in r) return c.json({ error: r.error }, 400);
  const s = c.get("session"), key = saveKey(c);
  if (useMock(c.env, c.req.url)) {
    const { quarter } = etQuarter();
    const d = mockAccess();
    sampleOnce(`access-review:${s.sfUserId}`, key, () => {
      mockReviews.unshift({ on: new Date().toISOString(), by: s.displayName, quarter, people: d.people, flagged: d.flagged, note: r.note || null });
      mockReviews.splice(8);
      return true;
    });
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "access.review", outcome: "ok", detail: `${d.people} people, ${d.flagged} flagged` });
    return c.json(mockAccess());
  }
  try {
    const data = cleanAccess(await apex<unknown>(c.env, s, "POST", "/governance/access", undefined, { ...(r.note ? { note: r.note } : {}), ...(key ? { key } : {}) }), s.instanceUrl);
    // Counts only: never the note or anyone's name in the app's own log.
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "access.review", outcome: "ok", detail: `${data.people} people, ${data.flagged} flagged` });
    return c.json(data);
  } catch (e) {
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "access.review", outcome: e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error" });
    return handleSfError(c, e);
  }
});
