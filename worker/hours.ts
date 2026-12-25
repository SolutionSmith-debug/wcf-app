// A volunteer's own hours for work outside an event: /api/member/hours, and the same steps behind a volunteer's own link
// (hours-link.ts). Seth and A.J., Dec 23 2026: people log their hours, a super admin or community relations approves or
// changes them, and approved hours give a certificate for the volunteer or their employer.
//
//   GET  /hours                          their approved, waiting and not-counted hours
//   POST /hours                          {day, hours, kind, place, details, agree?}: send hours to WCF. They wait for approval
//   POST /hours/undo                     {ref}: take back hours still waiting
//   GET  /hours/certificate/:period.pdf  their certificate for every hour, a year, or two days and all between
//
// Data from the Apex class WCF_MemberHours, run by the member service user. Whose hours they are comes only from the
// session (or the sealed link), every answer must name that same Contact, and is re-shaped field by field. Hours count
// nowhere until WCF approves them. The volunteer is never told who decided, or why hours weren't counted.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { hoursPdf } from "./hours-pdf";
import { mockMyHours, mockSendHours, mockUndoHours } from "./hours-mock";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { agreeOk, agreedNow, line, list, termsFor, ymd } from "./member-events";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import {
  SIGNATURE_MAX, WORK_DETAILS_MAX, WORK_KINDS, WORK_PLACES, checkEntry, hoursIn, periodDays, type ApprovedHours, type MyHours, type SignedHours, type WorkEntry,
} from "../src/lib/volunteer-hours";

const BASE = "/services/apexrest/wcfmemberhours/v1";
/** Approved entries Salesforce sends, newest first. A certificate says so if there are more. */
const APPROVED_MAX = 1000;

// ── refs to one entry ────────────────────────────────────────────────────────

/** A Volunteer Hours record. The sample data uses the same shape. */
const HOURS_ID = /^a[A-Za-z0-9]{14}([A-Za-z0-9]{3})?$/;
export const isHoursId = (x: unknown): x is string => typeof x === "string" && HOURS_ID.test(x);
const hoursRef = (env: Env, c: string, i: string) => seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: "hours", c, i }));

/** The entry a ref points to, or null when it wasn't made for this person. */
async function openRef(env: Env, contactId: string, ref: unknown): Promise<string | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 400 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  try {
    const r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as { p?: unknown; c?: unknown; i?: unknown };
    return r.p === "hours" && r.c === contactId && isHoursId(r.i) ? r.i : null;
  } catch {
    return null;
  }
}

// ── shaping Salesforce's answers ─────────────────────────────────────────────

const hoursNum = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 && x <= 1000 ? Math.round(x * 100) / 100 : 0);
const kindOf = (x: unknown) => WORK_KINDS.find((k) => k === x) ?? null;
const placeOf = (x: unknown) => WORK_PLACES.find((k) => k === x) ?? null;

/** Work outside an event, as sent or as WCF changed it. null when a part is missing. */
export function shapeEntry(r: Record<string, unknown>): WorkEntry | null {
  const day = ymd(r.day), hours = hoursNum(r.hours), kind = kindOf(r.kind), place = placeOf(r.place);
  return day && hours && kind && place ? { day, hours, kind, place, details: line(r.details, WORK_DETAILS_MAX) } : null;
}
export const shapeApproved = (x: unknown): SignedHours[] =>
  list(x).slice(0, APPROVED_MAX).flatMap((r) => {
    const hours = hoursNum(r.hours), kind = kindOf(r.kind);
    return hours ? [{ day: ymd(r.day), hours, event: kind ? null : line(r.event, 120) || null, kind, place: placeOf(r.place), details: kind ? line(r.details, WORK_DETAILS_MAX) || null : null, signedBy: line(r.signedBy, SIGNATURE_MAX) || null, signedOn: ymd(r.signedOn) }] : [];
  });
/** For a page: who signed is on the certificate only. */
export const forPage = (rows: SignedHours[]): ApprovedHours[] => rows.map(({ signedBy: _by, signedOn: _on, ...h }) => h);

/** name: for the certificate. The pages get the first name only. */
async function shapeMine(env: Env, contactId: string, raw: Record<string, unknown>): Promise<{ mine: MyHours; name: string; approved: SignedHours[] }> {
  const waiting = list(raw.waiting).flatMap((r) => { const e = shapeEntry(r); return e && isHoursId(r.id) ? [{ id: r.id, e }] : []; });
  const approved = shapeApproved(raw.approved);
  return {
    name: line(raw.name, 120), approved,
    mine: {
      firstName: line(raw.firstName, 80) || null, today: todayEt(), agreed: agreedNow(raw),
      waiting: await Promise.all(waiting.map(async ({ id, e }) => ({ ref: await hoursRef(env, contactId, id), ...e }))),
      approved: forPage(approved), declined: list(raw.declined).flatMap((r) => shapeEntry(r) ?? []), more: raw.more === true,
    },
  };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

/** Salesforce said no for a reason the volunteer can act on. */
class HoursNo extends Error {
  constructor(public code: string) { super(code); }
}
const REASONS = ["agree_first", "duplicate", "too_many", "gone"];

async function ask(env: Env, path: string, contactId: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await serviceFetch(env, path, body ? { base: BASE, body: { contact: contactId, ...body } } : { base: BASE, query: { contact: contactId } });
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 409) {
    const why = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    throw typeof why === "string" && REASONS.includes(why) ? new HoursNo(why) : new SalesforceError("upstream", "member hours 409");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member hours ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}
const orNo = (r: Record<string, unknown> | string): Record<string, unknown> => {
  if (typeof r === "string") throw new HoursNo(r);
  return r;
};

const read = async (env: Env, contactId: string, mock: boolean) => shapeMine(env, contactId, mock ? mockMyHours(contactId) : await ask(env, "/mine", contactId));

export function hoursTrouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof HoursNo) return c.json({ error: e.code }, 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_hours_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

// ── the steps, for a signed-in member and for a volunteer's link ─────────────

/** Several entries in one sitting is normal; hundreds aren't. */
const WRITE_LIMIT: Limit = { free: 30, capS: 3600, quietS: NIGHT_S };
const mock = (c: MC) => useMock(c.env, c.req.url);
const slow = (c: MC, contactId: string) => slowDown(c.env, "hours-write", contactId, WRITE_LIMIT);

export async function showHours(c: MC, contactId: string) {
  try {
    return c.json((await read(c.env, contactId, mock(c))).mine);
  } catch (e) {
    return hoursTrouble(c, "read", e);
  }
}

/** by: how the activity log tells a signed-in member from someone using their link. */
export async function sendHours(c: MC, contactId: string, b: Record<string, unknown> | null, by: "account" | "link") {
  if (!b || Object.keys(b).some((k) => !["day", "hours", "kind", "place", "details", "agree"].includes(k)) || !agreeOk(b.agree)) return c.json({ error: "bad_request" }, 400);
  const e = checkEntry(b);
  if (typeof e === "string") return c.json({ error: e }, 400);
  const w = await slow(c, contactId);
  if (w) return wait(c, w);
  const agree = b.agree !== undefined;
  try {
    const raw = mock(c) ? orNo(mockSendHours(contactId, e, agree)) : await ask(c.env, "/log", contactId, { ...e, ...termsFor(agree) });
    // Never the hours, the day or what was done.
    await log(c, "member.hours", contactId, "ok", `sent, ${by}${agree ? ", agreed to the volunteer policies" : ""}`);
    return c.json((await shapeMine(c.env, contactId, raw)).mine);
  } catch (x) {
    return hoursTrouble(c, "send", x);
  }
}

export async function undoHours(c: MC, contactId: string, b: Record<string, unknown> | null, by: "account" | "link") {
  if (!b || Object.keys(b).some((k) => k !== "ref")) return c.json({ error: "bad_request" }, 400);
  const id = await openRef(c.env, contactId, b.ref);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slow(c, contactId);
  if (w) return wait(c, w);
  try {
    const raw = mock(c) ? orNo(mockUndoHours(contactId, id)) : await ask(c.env, "/undo", contactId, { id });
    await log(c, "member.hours", contactId, "ok", `taken back, ${by}`);
    return c.json((await shapeMine(c.env, contactId, raw)).mine);
  } catch (e) {
    return hoursTrouble(c, "undo", e);
  }
}

export const CERTIFICATE_FILE = "WCF-Service-Hours.pdf";
/** The PDF for a period; null when no approved hours are in it. more = hours older than the ones in hand exist, so "all" can't be promised. */
export function certificateFile(name: string, approved: SignedHours[], period: string, more: boolean): Response | null {
  const rows = hoursIn(approved, period), p = periodDays(period);
  if (!p || !rows.length || !name) return null;
  const oldest = approved.reduce((d, h) => (h.day && h.day < d ? h.day : d), "9999");
  return new Response(hoursPdf({ name, rows, from: p.from, to: p.to, made: todayEt(), partial: more && (p.from === null || p.from <= oldest) }), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${CERTIFICATE_FILE}"` },
  });
}
export async function sendCertificate(c: MC, contactId: string, period: unknown) {
  if (typeof period !== "string" || !periodDays(period)) return c.json({ error: "bad_request" }, 400);
  try {
    const { mine, name, approved } = await read(c.env, contactId, mock(c));
    return certificateFile(name, approved, period, mine.more) ?? c.json({ error: "no_hours" }, 404);
  } catch (e) {
    return hoursTrouble(c, "certificate", e);
  }
}
/** "2026.pdf" to "2026". */
export const periodOf = (file: string | undefined): string => (file?.endsWith(".pdf") ? file.slice(0, -4) : "");

// ── a signed-in member ───────────────────────────────────────────────────────

export const memberHours = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberHours.get("/", requireMember, noInput, (c) => showHours(c, c.get("member").contactId));
memberHours.post("/", requireMember, requireAppWrite, noInput, async (c) => sendHours(c, c.get("member").contactId, await jsonObject(c), "account"));
memberHours.post("/undo", requireMember, requireAppWrite, noInput, async (c) => undoHours(c, c.get("member").contactId, await jsonObject(c), "account"));
memberHours.get("/certificate/:file", requireMember, noInput, (c) => sendCertificate(c, c.get("member").contactId, periodOf(c.req.param("file"))));
