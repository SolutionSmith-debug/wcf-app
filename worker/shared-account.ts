// Made-up members whose sign-ins WCF can hand to people who want to see the member side (Seth, Dec 23 2026: "get that
// resiliency and dog program member account up so I can share it"). Several, so each person trying the app can have their own.
//
// The development site emails nobody, so nobody but staff could ever read the code a new device asks for. For these
// accounts the right password is enough. That is safe only where everyone is made up, so it needs all of these:
//  - SHARED_MEMBER names that Contact (a Worker secret, commas between them: record Ids never go in the public repo),
//  - the member side reads a Salesforce sandbox,
//  - real email is off.
// Production has none of them. Many people may hold a password, so no such account can be locked, taken over or used to alert staff.

import { createMiddleware } from "hono/factory";
import type { Env, MemberVars } from "./types";

/** Does this address belong to a Salesforce sandbox, where everyone is made up? */
export const inSandbox = (url: string | undefined): boolean => {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && u.hostname.endsWith(".sandbox.my.salesforce.com");
  } catch {
    return false;
  }
};

/** The most accounts the setting may name. A longer list is a mistake, so none of it counts. */
export const SHARED_MAX = 20;

export function isShared(env: Env, contactId: string): boolean {
  const ids = (env.SHARED_MEMBER ?? "").split(",").map((s) => s.trim());
  return ids.length <= SHARED_MAX && ids.some((id) => /^003[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id) && id.slice(0, 15) === contactId.slice(0, 15))
    && inSandbox(env.SF_MEMBER_URL) && env.MAIL_MODE !== "send";
}

/**
 * After requireMember: what a shared account may not do. Its photo, passkeys and other people's sign-ins belong to
 * everyone using it, and a call request or a check-in could send a real notice to WCF's safety team about nobody.
 */
export const notShared = createMiddleware<{ Bindings: Env; Variables: MemberVars }>(async (c, next) => {
  if (isShared(c.env, c.get("member").contactId)) return c.json({ error: "shared_account" }, 403);
  await next();
});
