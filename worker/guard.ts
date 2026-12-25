// Checks shared by every route: who is signed in, cross-site write protection, input parsing.

import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { isTrackKey } from "../src/lib/tracks";
import { mockSource, salesforceSource, useMock, type DataSource } from "./data";
import { OWN_RECORD, SalesforceError } from "./salesforce";
import { clearCookie, destroyByHash, loadSession } from "./session";
import type { Env, Vars } from "./types";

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

export const requireSession = createMiddleware<{ Bindings: Env; Variables: Vars }>(async (c, next) => {
  const r = await loadSession(c);
  if (!r.ok) {
    // The sign-in couldn't be read: say so and leave it alone, or a moment's trouble would sign everyone out.
    if (r.reason === "down") return c.json({ error: "unavailable" }, 503);
    clearCookie(c);
    return c.json({ error: r.reason === "none" ? "unauthenticated" : r.reason }, 401);
  }
  c.set("session", r.session);
  await next();
});

/** CSRF guard for state-changing calls: custom header (forces a CORS preflight cross-site)
 *  plus an Origin check when the browser sends one. */
export const requireAppWrite = createMiddleware(async (c, next) => {
  if (c.req.header("X-WCF-App") !== "1") return c.json({ error: "forbidden" }, 403);
  const origin = c.req.header("Origin");
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "forbidden" }, 403);
  await next();
});

/** Parse a JSON object body; null when it isn't one. */
export async function jsonObject(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const b: unknown = await c.req.json();
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
