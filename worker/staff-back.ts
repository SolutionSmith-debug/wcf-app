// Where someone goes after signing in, and whose page an open one is.

import { mac } from "./crypto";
import type { Env, StaffSession } from "./types";

/** Only a page of this app: it starts with one "/", has no spaces, control characters or backslashes, and still points here once a browser reads it. */
export function safeReturn(p: string | undefined | null): string {
  if (!p || typeof p !== "string" || p.length > 300 || !p.startsWith("/") || /[\u0000-\u0020\u007f\\]/.test(p)) return "/";
  const here = "https://app.invalid";
  try {
    return new URL(p, here).origin === here ? p : "/";
  } catch {
    return "/";
  }
}

/**
 * Whose page an open staff page is, so after a quiet sign-out the same person comes back to it and anyone else starts at Home
 * (Seth, Dec 28 2026). It goes to Salesforce and back with the address, kept as "<mark> <address>": an address has no space.
 * Under a shared login it is the person's, not the login's. Pages send it with every call too (guard.ts).
 */
export const staffMark = async (env: Env, s: Pick<StaffSession, "sfUserId" | "profileId">): Promise<string> =>
  (await mac(env.TOKEN_ENC_KEY, "staff-page", s.profileId ? `${s.sfUserId} ${s.profileId}` : s.sfUserId)).slice(0, 32);
export const isMark = (x: string | undefined): x is string => x !== undefined && /^[0-9a-f]{32}$/.test(x);
export async function backFor(env: Env, kept: string, s: Pick<StaffSession, "sfUserId" | "profileId">): Promise<string> {
  const [, whose, path] = /^(?:([0-9a-f]{32}) )?(.*)$/s.exec(kept)!;
  return whose && whose !== (await staffMark(env, s)) ? "/" : safeReturn(path);
}
