// Checks shared by every route: who is signed in, cross-site write protection, input parsing.

import { putNames } from "./staff-names";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { isTrackKey } from "../src/lib/tracks";
import { mockSource, salesforceSource, useMock, type DataSource } from "./data";
import { under } from "./counter";
import { sameHex } from "./crypto";
import { OWN_RECORD, SalesforceError } from "./salesforce";
import { clearCookie, destroyByHash, loadSession } from "./session";
import { staffMark } from "./staff-back";
import type { Env, StaffSession, Vars } from "./types";
import { PAGE_MARK } from "../src/lib/page-mark";

export type C = Context<{ Bindings: Env; Variables: Vars }>;

const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const SAMPLE_ID = /^(003|a0X)SAMPLE[0-9]{7}$/;

export const isSfId = (id: string): boolean => SF_ID.test(id);
/** Sample ids, for DEV_MOCK data on localhost only. */
export const isSampleId = (id: string): boolean => SAMPLE_ID.test(id);
export function validId(c: C, id: string): boolean {
  return SF_ID.test(id) || (useMock(c.env, c.req.url) && SAMPLE_ID.test(id));
}

export function source(c: C): DataSource {
  return useMock(c.env, c.req.url) ? mockSource(isTrackKey(c.env.DEV_MOCK_TRACK) ? c.env.DEV_MOCK_TRACK : null) : salesforceSource(c.env, c.get("session"));
}

export async function handleSfError(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "auth") {
    // Salesforce no longer accepts this sign-in (revoked, user frozen, password reset).
    await destroyByHash(c.env, c.get("session").idHash);
    clearCookie(c);
    return c.json({ error: "signin_required" }, 401);
  }
  const a = sfAnswer(e);
  return c.json({ error: a.error }, a.status);
}

/** Salesforce trouble as a plain answer. Anything that isn't Salesforce trouble is thrown on. */
export function sfAnswer(e: unknown): { error: string; status: 400 | 403 | 404 | 502 | 504 } {
  if (e instanceof SalesforceError) {
    if (e.code === "forbidden") return { error: e.message === OWN_RECORD ? OWN_RECORD : "forbidden", status: 403 };
    if (e.code === "not_found") return { error: "not_found", status: 404 };
    if (e.code === "bad_request") return { error: "rejected", status: 400 };
    return { error: "salesforce_unavailable", status: 502 };
  }
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return { error: "salesforce_unavailable", status: 504 };
  throw e;
}

/** What went wrong, for the log only. Unlike sfAnswer it never throws, so a dropped connection still gets the page's own answer. */
export function troubleName(e: unknown): string {
  try {
    return sfAnswer(e).error;
  } catch {
    return e instanceof Error ? e.name : "unknown";
  }
}

export const profilesOn = (env: Env): boolean => env.STAFF_PROFILES === "1";
/** Signed in with Salesforce, but nobody has said who they are yet. */
export const needsProfile = (env: Env, s: StaffSession): boolean => profilesOn(env) && !s.profileId;

/** The person at the screen, for a form that asks for a typed name. null when only the login is known, and several people may share it. */
export const signerOf = (c: C): string | null => { const s = c.get("session"); return s.profileId ? s.displayName : null; };

/** Signed in with Salesforce. Only for the check a page opens with and the PIN screen: everything else takes requireSession. */
export const requireLogin = createMiddleware<{ Bindings: Env; Variables: Vars }>(async (c, next) => {
  const r = await loadSession(c);
  if (!r.ok) {
    // The sign-in couldn't be read: say so and leave it alone, or a moment's trouble would sign everyone out.
    if (r.reason === "down") return c.json({ error: "unavailable" }, 503);
    clearCookie(c);
    return c.json({ error: r.reason === "none" ? "unauthenticated" : r.reason }, 401);
  }
  // One person asking for far too much, such as a page stuck in a loop (flood.ts).
  if (!useMock(c.env, c.req.url) && !(await under(c.env.PERSON_LIMIT, `staff ${r.session.sfUserId}`))) return c.json({ error: "busy", seconds: 60 }, 429, { "Retry-After": "60" });
  c.set("session", r.session);
  await next();
});

/** Signed in, and the person using the login has given their PIN. */
export const requireSession = createMiddleware<{ Bindings: Env; Variables: Vars }>((c, next) => requireLogin(c, async () => {
  const s = c.get("session");
  if (needsProfile(c.env, s)) { c.res = c.json({ error: "profile_needed" }, 401); return; }
  // A page one person left open, after the next one signed in on the same browser: only that page is refused.
  const mark = c.req.header(PAGE_MARK);
  if (mark !== undefined && !sameHex(mark, await staffMark(c.env, s))) { c.res = c.json({ error: "someone_else" }, 401); return; }
  await next();
  // What Salesforce has under the shared login, with the person's own name on it.
  if (s.profileId) await putNames(c);
}));

/** CSRF guard for state-changing calls: custom header (forces a CORS preflight cross-site)
 *  plus an Origin check when the browser sends one. */
export const requireAppWrite = createMiddleware(async (c, next) => {
  if (c.req.header("X-WCF-App") !== "1") return c.json({ error: "forbidden" }, 403);
  const origin = c.req.header("Origin");
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "forbidden" }, 403);
  await next();
});

/** Reads at most `max` bytes of a body as text ("" when there is none); null when longer. */
export async function readSmall(res: { body: ReadableStream<Uint8Array> | null }, max: number): Promise<string | null> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** The most any form in the app sends: a join form with its photo, or a full set of slides, with room to spare. */
const MAX_JSON = 3_000_000;

/** Parse a JSON object body; null when it isn't one, or is longer than anything the app sends. */
export async function jsonObject(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const text = await readSmall(c.req.raw, MAX_JSON);
    if (text === null) return null;
    const b: unknown = JSON.parse(text);
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
