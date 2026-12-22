// A member's own volunteer pass: the QR code they show at a WCF event so staff can check them in by scanning it.
// Made from the signed-in session's Contact only (no input, no Salesforce call), sealed so it shows no Id
// (event-pass.ts). What the pass does is decided when staff scan it, as themselves, in Salesforce.

import { Hono } from "hono";
import { makePass } from "./event-pass";
import { noInput, requireMember } from "./member";
import type { Env, MemberVars } from "./types";

export const memberPass = new Hono<{ Bindings: Env; Variables: MemberVars }>();

memberPass.get("/", requireMember, noInput, async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ pass: await makePass(c.env.TOKEN_ENC_KEY, c.get("member").contactId) });
});
