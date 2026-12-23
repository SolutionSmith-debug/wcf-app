// Staff side of member accounts: /api/accounts/*. Invite one person, and settle the interest
// forms that could not be matched safely. Everything runs as the signed-in staff user, so they can
// only invite someone Salesforce lets them see.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, source, validId, type C } from "./guard";
import { sendMail } from "./mail";
import { open } from "./crypto";
import { cleanEmail, createInvite, emailMac } from "./member-store";
import { audit, now } from "./session";
import type { AccountStatus, Env, ReviewRow, Vars } from "./types";

export const accounts = new Hono<{ Bindings: Env; Variables: Vars }>();

accounts.use("*", requireSession, async (c, next) => {
  if (!c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  await next();
});

const iso = (t: number | null | undefined): string | null => (t ? new Date(t * 1000).toISOString() : null);

export async function accountStatus(env: Env, contactId: string): Promise<AccountStatus> {
  const none: AccountStatus = { state: "none", since: null, lastSignIn: null, codeExpires: null, reason: null, from: null, typedName: null };
  const m = await env.DB.prepare("SELECT created_at, last_signin_at FROM members WHERE contact_id = ?").bind(contactId)
    .first<{ created_at: number; last_signin_at: number | null }>();
  if (m) return { ...none, state: "active", since: iso(m.created_at), lastSignIn: iso(m.last_signin_at) };
  const i = await env.DB.prepare(`SELECT status, source, reason, created_at, code_expires_at, typed_name_enc FROM member_invites
      WHERE contact_id = ? AND status IN ('sent', 'review') ORDER BY status DESC, source = 'signup' DESC, created_at LIMIT 1`)
    .bind(contactId).first<{ status: string; source: string; reason: string | null; created_at: number; code_expires_at: number | null; typed_name_enc: string | null }>();
  if (!i) return none;
  if (i.status === "sent") return { ...none, state: "invited", since: iso(i.created_at), codeExpires: iso(i.code_expires_at) };
  return { ...none, state: "review", since: iso(i.created_at), reason: i.reason, from: i.source === "signup" ? "signup" : "form", typedName: await typedName(env, i.typed_name_enc) };
}

/**
 * Invite the person on this Contact, at the email address Salesforce holds for them. This is also how an account that waits
 * is approved, by any staff member (Seth, Dec 23 2026: "Any admin in the web app should be able to approve a donor account").
 */
accounts.post("/invite/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const confirmed = (await jsonObject(c))?.confirm === true;
  const s = c.get("session");
  try {
    const { person } = await source(c).person(id);
    const email = cleanEmail(person.email);
    if (!email) return c.json({ error: "no_email" }, 400);
    const taken = await c.env.DB.prepare("SELECT contact_id FROM members WHERE contact_id = ? OR email_mac = ?").bind(person.id, await emailMac(c.env, email)).first<{ contact_id: string }>();
    if (taken) return c.json({ error: taken.contact_id === person.id ? "has_account" : "email_in_use" }, 409);
    if (!confirmed) {
      // The account opens this record and no other, so show look-alikes before anything is sent.
      const others = (await source(c).search(email)).people.filter((p) => p.id !== person.id && cleanEmail(p.email) === email);
      if (others.length > 0) return c.json({ error: "same_email", others: others.slice(0, 5).map((p) => ({ id: p.id, name: p.name })) }, 409);
    }
    const approves = (await accountStatus(c.env, person.id)).state === "review";
    const code = await createInvite(c.env, { contactId: person.id, email, source: "staff" });
    if (!code) return c.json({ error: "email_in_use" }, 409);
    const origin = useMock(c.env, c.req.url) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN;
    const sent = await sendMail(c.env, origin, "invite", email, code);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "account.invite", recordId: person.id, outcome: sent === "failed" ? "error" : "ok", detail: sent === "failed" ? "email not sent" : [approves && "approved", confirmed && "confirmed"].filter(Boolean).join(", ") || null });
    if (sent === "failed") return c.json({ error: "email_failed" }, 502);
    return c.json({ account: await accountStatus(c.env, person.id), held: sent === "outbox" });
  } catch (e) {
    return handleSfError(c, e);
  }
});

/**
 * Interest forms and sign-ups waiting for a person to approve: the oldest 20 of each, since the forms are the Resiliency
 * track's and the sign-ups are everyone's. Names are read from Salesforce as this user, never stored.
 */
accounts.get("/review", async (c) => {
  const rows = await c.env.DB.prepare(`SELECT id, contact_id, source, reason, created_at, typed_name_enc FROM (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY source = 'signup' ORDER BY created_at) AS place FROM member_invites WHERE status = 'review'
    ) WHERE place <= 20 ORDER BY created_at`)
    .all<{ id: string; contact_id: string; source: string; reason: string | null; created_at: number; typed_name_enc: string | null }>();
  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(source = 'signup'), 0) AS signups FROM member_invites WHERE status = 'review'")
    .first<{ n: number; signups: number }>();
  const out = await Promise.all(rows.results.map(async (r): Promise<ReviewRow> => ({
    id: r.id, personId: r.contact_id, reason: r.reason ?? "", at: iso(r.created_at)!, name: await nameOf(c, r.contact_id),
    from: r.source === "signup" ? "signup" : "form", typedName: await typedName(c.env, r.typed_name_enc),
  })));
  return c.json({ count: total?.n ?? 0, signups: total?.signups ?? 0, rows: out });
});

async function nameOf(c: C, contactId: string): Promise<string | null> {
  try {
    return (await source(c).person(contactId)).person.name;
  } catch {
    return null; // this user can't see the record, or Salesforce didn't answer
  }
}

/** The name typed on the sign-up page. */
async function typedName(env: Env, sealed: string | null): Promise<string | null> {
  if (!sealed) return null;
  try {
    return await open(env.TOKEN_ENC_KEY, sealed);
  } catch {
    return null; // written under an older key
  }
}

/** "No account needed": take it off the list without emailing anyone. */
accounts.post("/review/:id/close", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!/^[A-Za-z0-9_-]{43}$/.test(id)) return c.json({ error: "bad_request" }, 400);
  const row = await c.env.DB.prepare("UPDATE member_invites SET status = 'closed', closed_at = ?, typed_name_enc = NULL WHERE id = ? AND status = 'review' RETURNING contact_id")
    .bind(now(), id).first<{ contact_id: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  const s = c.get("session");
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "account.review", recordId: row.contact_id, outcome: "ok", detail: "closed" });
  return c.json({ ok: true });
});
