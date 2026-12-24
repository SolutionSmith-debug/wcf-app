// One made-up member whose sign-in WCF can hand to people who want to see the member side (Seth, Dec 23 2026: "get that
// resiliency and dog program member account up so I can share it").
//
// The development site emails nobody, so nobody but staff could ever read the code a new device asks for. For this one
// account the right password is enough. That is safe only where everyone is made up, so it needs all of these:
//  - SHARED_MEMBER names that one Contact (a Worker secret: record Ids never go in the public repo),
//  - the member side reads a Salesforce sandbox,
//  - real email is off.
// Production has none of them. Many people hold this password, so the account can't be locked, taken over or used to alert staff.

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

export function isShared(env: Env, contactId: string): boolean {
  const id = (env.SHARED_MEMBER ?? "").trim();
  return /^003[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id) && id.slice(0, 15) === contactId.slice(0, 15)
    && inSandbox(env.SF_MEMBER_URL) && env.MAIL_MODE !== "send";
}

/**
 * After requireMember: what the shared account may not do. Its photo, passkeys and other people's sign-ins belong to
 * everyone using it, and a call request or a check-in could send a real notice to WCF's safety team about nobody.
 */
export const notShared = createMiddleware<{ Bindings: Env; Variables: MemberVars }>(async (c, next) => {
  if (isShared(c.env, c.get("member").contactId)) return c.json({ error: "shared_account" }, 403);
  await next();
});
