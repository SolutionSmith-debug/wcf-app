// Staff access: super admins give and take away the app's own roles for other staff. /api/staff-access.
//
//   GET  /   staff, the app roles each one holds, and the last changes
//   POST /   {userId, role, give, reason}   make one change. role: one app role, or a whole track (its group's name)
//
// The Apex class WCF_AppAccess decides everything, as the signed-in person: only a super admin gets an answer, only the
// app's own permission sets can be given, nobody changes their own access. It writes the change down first ("request")
// and makes it second ("apply"), so there is never a change without a line saying who, for whom, what and why.
// The app's own activity log gets who, for whom and which role: never the reason, which stays in Salesforce.
// No AI agent tool uses any of this (agent-tools.ts), and none may be added.

import { Hono } from "hono";
import { endGrant, grantsOf } from "./agent-store";
import { open } from "./crypto";
import { useMock } from "./data";
import { handleSfError, isSfId, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { deliver } from "./mail";
import { SalesforceError, apex, revoke } from "./salesforce";
import { forgetMyTrack } from "./my-track";
import { audit, destroyByHash } from "./session";
import type { Env, Vars } from "./types";
import {
  AGENT_ROLE, APP_ROLE, ROLE_NAMES, TRACK_NAMES, cleanReason, isItem, isRefusal, isRole, isSensitive, isTrack, itemTitle, trackInfo, whyNot,
  type AccessChange, type AccessItem, type ChangeAnswer, type ChangeStatus, type HeldRole, type Refusal, type RoleName, type StaffAccessData, type StaffPerson,
  type TrackName,
} from "../src/lib/staff-access";

export const staffAccess = new Hono<{ Bindings: Env; Variables: Vars }>();
staffAccess.use("*", requireSession);

const BASE = "/services/apexrest/wcfappaccess/v1";

// ── shaping Salesforce's answers, field by field ─────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const line = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "") || null;
const iso = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
/** A Salesforce user, in the 18-character form Salesforce answers with, so two Ids can be compared as they are. */
const isUserId = (x: unknown): x is string => typeof x === "string" && x.length === 18 && isSfId(x) && x.startsWith("005");
const STATUSES: readonly ChangeStatus[] = ["Started", "Done", "Refused", "Failed"];

function cleanPerson(x: unknown): StaffPerson | null {
  const o = obj(x);
  if (!isUserId(o.userId)) return null;
  const roles = new Map<RoleName, HeldRole>();
  for (const r of list(o.roles).map(obj)) if (isRole(r.name)) roles.set(r.name, { name: r.name, via: line(r.via, 120) });
  return {
    userId: o.userId, name: line(o.name, 120) ?? "Unnamed user", title: line(o.title, 80), profile: line(o.profile, 120),
    active: o.active === true, lastLogin: iso(o.lastLogin), sfAdmin: o.sfAdmin === true,
    roles: ROLE_NAMES.flatMap((n) => roles.get(n) ?? []),
    tracks: TRACK_NAMES.filter((t) => list(o.tracks).includes(t)), trackSettled: o.trackSettled !== false, trackFits: o.trackFits === true,
  };
}

/** What a change came to: a rule in plain words is worked out by the page from its code, other text is Salesforce's own. */
function cleanChange(x: unknown): AccessChange | null {
  const o = obj(x);
  const status = STATUSES.find((s) => s === o.status);
  const ref = line(o.ref, 20);
  if (!status || !ref) return null;
  return {
    ref, on: iso(o.on), by: line(o.by, 120), person: line(o.person, 120), role: isItem(o.role) ? o.role : null,
    give: o.give === true, reason: line(o.reason, 500), status, result: line(o.result, 255),
  };
}

export function cleanStaffAccess(x: unknown): StaffAccessData {
  const o = obj(x);
  const ready = new Set([...list(o.roles), ...list(o.tracks)].map(obj).filter((r) => r.ready === true).map((r) => r.name));
  return {
    asOf: iso(o.asOf) ?? new Date().toISOString(),
    me: isUserId(o.me) ? o.me : "",
    notReady: ROLE_NAMES.filter((r) => !ready.has(r)),
    tracksNotReady: TRACK_NAMES.filter((t) => !ready.has(t)),
    people: list(o.people).slice(0, 1000).map(cleanPerson).filter((p): p is StaffPerson => p !== null),
    changes: list(o.changes).slice(0, 50).map(cleanChange).filter((c): c is AccessChange => c !== null),
  };
}

export interface ChangeInput { userId: string; role: AccessItem; give: boolean; reason: string }
export function checkChange(b: Record<string, unknown> | null, okUser: (id: string) => boolean): ChangeInput | "bad_request" | "bad_reason" {
  if (!b || Object.keys(b).some((k) => !["userId", "role", "give", "reason"].includes(k))) return "bad_request";
  if (typeof b.userId !== "string" || !okUser(b.userId) || !isItem(b.role) || typeof b.give !== "boolean") return "bad_request";
  const reason = cleanReason(b.reason);
  return reason ? { userId: b.userId, role: b.role, give: b.give, reason } : "bad_reason";
}

// ── after a change ───────────────────────────────────────────────────────────

/** Someone who no longer has the app is signed out of it now, not at their next click. */
async function signOutEverywhere(env: Env, sfUserId: string): Promise<void> {
  const rows = await env.DB.prepare("SELECT id_hash, access_enc, refresh_enc FROM sessions WHERE sf_user_id = ?")
    .bind(sfUserId).all<{ id_hash: string; access_enc: string; refresh_enc: string | null }>();
  for (const r of rows.results) {
    await destroyByHash(env, r.id_hash);
    try {
      await revoke(env, await open(env.TOKEN_ENC_KEY, r.refresh_enc ?? r.access_enc));
    } catch {
      // best effort: the session is gone from the app regardless
    }
  }
}

/** The app catches up with what Salesforce has just done. Trouble here never turns a finished change into an error. */
async function settle(c: C, v: ChangeInput, also: AccessItem[], person: string | null): Promise<void> {
  const env = c.env;
  const s = c.get("session");
  try {
    const gone = v.give ? [] : [v.role, ...also];
    if (gone.includes(APP_ROLE)) await signOutEverywhere(env, v.userId);
    // Their menu follows the new track at their next click, not in a few minutes.
    if ([v.role, ...also].some(isTrack)) forgetMyTrack(v.userId);
    if (gone.includes(APP_ROLE) || gone.includes(AGENT_ROLE)) for (const g of await grantsOf(env, v.userId)) await endGrant(env, g.id);
    // WCF's admin mailbox hears about every private or powerful role, so a change nobody expected is noticed.
    const told = [v.role, ...also].filter(isSensitive);
    const to = (env.STAFF_ALERT_TO ?? "").trim().toLowerCase();
    if (to && told.length) {
      const roles = told.filter((r) => r !== v.role || !isTrack(r)).map(itemTitle);
      const whom = person ?? "a staff member";
      const does = isTrack(v.role)
        ? `${v.give ? `put ${whom} on` : `took ${whom} off`} ${itemTitle(v.role)}.${roles.length ? ` Also taken away: ${roles.join(", ")}.` : ""}`
        : `${v.give ? "gave" : "took away"} ${roles.length === 1 ? "this role" : "these roles"} ${v.give ? "to" : "from"} ${whom}: ${roles.join(", ")}.`;
      const origin = env.APP_ORIGIN ?? "";
      await deliver(env, "access", to, {
        subject: "WCF app: a staff access change",
        lead: `${s.displayName} ${does}`,
        after: [`Why, and everyone's roles: ${origin}/staff-access`, "If you didn't expect this, check with them, and look at the list of changes on that page."],
      });
    }
  } catch (e) {
    console.error("access_settle_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
  }
}

/** A rule that stopped the change, passed on by its code; anything else as every other route answers it. */
function refusal(e: unknown): Refusal | null {
  return e instanceof SalesforceError && isRefusal(e.apexCode) && (e.code === "bad_request" || e.message.endsWith("409")) ? e.apexCode : null;
}

// ── sample data (localhost with DEV_MOCK=1 only, fictional) ──────────────────

const SAMPLE_USER = /^005SAMPLE[0-9]{9}$/;
const ME = "005SAMPLE000000001";
/** A track's roles as Salesforce lists them: held through the group, by its label. */
const fromTrack = (t: TrackName): HeldRole[] => ROLE_NAMES.filter((r) => trackInfo(t).roles.includes(r)).map((name) => ({ name, via: `WCF ${trackInfo(t).title} track` }));
let mock: StaffAccessData | null = null;
function mockStore(): StaffAccessData {
  if (mock) return mock;
  const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
  const p = (n: number, name: string, title: string | null, roles: RoleName[], over: Partial<StaffPerson> = {}): StaffPerson => ({
    userId: `005SAMPLE${String(n).padStart(9, "0")}`, name, title, profile: "Standard User", active: true, lastLogin: day(n), sfAdmin: false,
    roles: roles.map((r) => ({ name: r, via: null })), tracks: [], trackSettled: true, trackFits: false, ...over,
  });
  const narrow = { profile: "Minimum Access - Salesforce", trackFits: true };
  mock = {
    asOf: day(0), me: ME, notReady: ["WCF_Board_Responder"], tracksNotReady: [],
    people: [
      p(2, "Dana Sample", "Program manager", ["WCF_App_User", "WCF_Safety_Deputy", "WCF_Score_Viewer"]),
      p(4, "Former Sample", null, ["WCF_App_User"], { active: false, lastLogin: day(400) }),
      p(5, "Jordan Sample", "Events", [], { lastLogin: null, ...narrow }),
      p(6, "Morgan Sample", "K9 lead", [], { ...narrow, tracks: ["WCF_Canine_Track"], roles: fromTrack("WCF_Canine_Track") }),
      p(3, "Riley Sample", "K9 trainer", ["WCF_App_User", "WCF_Training_Staff", "WCF_Handler_Uploads"], narrow),
      p(1, "Sample Staff", "Administrator", ["WCF_App_User", "WCF_Spending_Admin", "WCF_Super_Admin"], { profile: "System Administrator", sfAdmin: true, lastLogin: day(0) }),
    ],
    changes: [
      { ref: "ACH-0002", on: day(2), by: "Sample Staff", person: "Riley Sample", role: "WCF_Safety_Lead", give: true, reason: "Sample reason: covering while the lead is away.", status: "Refused", result: "one_person" },
      { ref: "ACH-0001", on: day(9), by: "Sample Staff", person: "Dana Sample", role: "WCF_Score_Viewer", give: true, reason: "Sample reason: approved for this one person.", status: "Done", result: null },
    ],
  };
  return mock;
}
function mockChange(v: ChangeInput, by: string): AccessItem[] | Refusal {
  const d = mockStore();
  const person = d.people.find((x) => x.userId === v.userId);
  if (!person) return "bad_person";
  const no = whyNot(d, person, v.role, v.give);
  if (no) return no;
  const direct = person.roles.filter((h) => h.via === null);
  let also: AccessItem[] = [];
  let have: HeldRole[];
  if (!v.give && (v.role === APP_ROLE || isTrack(v.role))) {
    also = [...person.tracks.filter((t) => t !== v.role), ...(isTrack(v.role) ? [APP_ROLE] as const : []), ...direct.map((h) => h.name).filter((n) => n !== APP_ROLE)];
    person.tracks = [];
    have = [];
  } else if (isTrack(v.role)) {
    person.tracks = [v.role];
    person.trackSettled = true;
    const inIt = fromTrack(v.role);
    have = [...inIt, ...direct.filter((h) => !inIt.some((x) => x.name === h.name))];
  } else {
    const role = v.role;
    have = v.give ? [...person.roles, { name: role, via: null }] : person.roles.filter((h) => h.name !== role);
  }
  person.roles = ROLE_NAMES.flatMap((n) => have.find((h) => h.name === n) ?? []);
  d.changes.unshift({
    ref: `ACH-${String(d.changes.length + 1).padStart(4, "0")}`, on: new Date().toISOString(), by, person: person.name, role: v.role, give: v.give,
    reason: v.reason, status: "Done", result: also.length ? `Also taken away: ${also.join(", ")}` : null,
  });
  d.changes.splice(50);
  return also;
}

// ── routes ───────────────────────────────────────────────────────────────────

const overview = async (c: C): Promise<StaffAccessData> => cleanStaffAccess(await apex<unknown>(c.env, c.get("session"), "GET", "/access", undefined, undefined, BASE));

staffAccess.get("/", async (c) => {
  if (Object.keys(c.req.queries()).length) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json({ ...mockStore(), asOf: new Date().toISOString() });
  try {
    return c.json(await overview(c));
  } catch (e) {
    return handleSfError(c, e);
  }
});

staffAccess.post("/", requireAppWrite, async (c) => {
  const s = c.get("session");
  const sample = useMock(c.env, c.req.url);
  const v = checkChange(await jsonObject(c), (id) => isUserId(id) || (sample && SAMPLE_USER.test(id)));
  if (typeof v === "string") return c.json({ error: v }, 400);
  const log = (outcome: "ok" | "denied" | "error", why?: string) => audit(c.env, {
    sfUserId: s.sfUserId, actorName: s.displayName, action: v.give ? "access.give" : "access.take", recordId: v.userId, outcome,
    detail: itemTitle(v.role).replace(/^the /, "") + (why ? ` (${why})` : ""),
  });
  // Said here first so it reads the same whatever Salesforce is doing; Salesforce refuses it too.
  if (v.userId === s.sfUserId) {
    await log("denied", "own_access");
    return c.json({ error: "own_access" }, 409);
  }

  if (sample) {
    const r = mockChange(v, s.displayName);
    if (typeof r === "string") return c.json({ error: r }, 409);
    await log("ok");
    return c.json({ ok: true, also: r, data: mockStore() } satisfies ChangeAnswer);
  }

  let also: AccessItem[];
  try {
    const asked = obj(await apex<unknown>(c.env, s, "POST", "/request", undefined, v, BASE));
    if (typeof asked.changeId !== "string" || !isSfId(asked.changeId)) throw new SalesforceError("upstream", "no change id");
    const done = obj(await apex<unknown>(c.env, s, "POST", "/apply", undefined, { changeId: asked.changeId }, BASE));
    if (done.ok !== true) throw new SalesforceError("upstream", "not applied");
    also = list(done.also).filter(isItem);
  } catch (e) {
    const no = refusal(e);
    const denied = no !== null || (e instanceof SalesforceError && e.code === "forbidden");
    await log(denied ? "denied" : "error", no ?? (e instanceof SalesforceError ? e.code : "error"));
    if (no) return c.json({ error: no }, no === "bad_reason" ? 400 : 409);
    return handleSfError(c, e);
  }
  await log("ok", also.length ? `and ${also.length} more` : undefined);
  // The change is made. The rest is catching up.
  const data = await overview(c).catch(() => null);
  await settle(c, v, also, data?.people.find((p) => p.userId === v.userId)?.name ?? null);
  return c.json({ ok: true, also, data } satisfies ChangeAnswer);
});
