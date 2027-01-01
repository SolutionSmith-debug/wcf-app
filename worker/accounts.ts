// Staff side of member accounts: /api/accounts/*. Invite one person or several, look after the daily reminders, and settle the
// interest forms that could not be matched safely. Everything runs as the signed-in staff user, so they can
// only invite someone Salesforce lets them see.

import { Hono } from "hono";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, source, validId, type C } from "./guard";
import { sendMail, type BoardFacts } from "./mail";
import { open } from "./crypto";
import { inviteMany } from "./invite-many";
import { remindersOn } from "./invite-reminders";
import { cleanEmail, createInvite, emailMac, listToCall, countToCall, setReminders } from "./member-store";
import { mockToCall } from "./mock";
import { trackNow } from "./my-track";
import { SalesforceError, apex } from "./salesforce";
import { audit, now } from "./session";
import { REMINDER_STEPS, isRemindersEnd, type ToCall, type ToCallData } from "../src/lib/invites";
import type { AccountStatus, Env, ReviewRow, Vars } from "./types";

export const accounts = new Hono<{ Bindings: Env; Variables: Vars }>();

accounts.use("*", requireSession, async (c, next) => {
  if (!c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  await next();
});

const iso = (t: number | null | undefined): string | null => (t ? new Date(t * 1000).toISOString() : null);

export async function accountStatus(env: Env, contactId: string): Promise<AccountStatus> {
  const none: AccountStatus = { state: "none", since: null, lastSignIn: null, codeExpires: null, reason: null, from: null, typedName: null, reminders: null };
  const m = await env.DB.prepare("SELECT created_at, last_signin_at FROM members WHERE contact_id = ?").bind(contactId)
    .first<{ created_at: number; last_signin_at: number | null }>();
  if (m) return { ...none, state: "active", since: iso(m.created_at), lastSignIn: iso(m.last_signin_at) };
  const i = await env.DB.prepare(`SELECT status, source, reason, created_at, code_sent_at, code_expires_at, reminders, reminders_end, typed_name_enc FROM member_invites
      WHERE contact_id = ? AND status IN ('sent', 'review') ORDER BY status DESC, source = 'signup' DESC, created_at LIMIT 1`)
    .bind(contactId).first<{ status: string; source: string; reason: string | null; created_at: number; code_sent_at: number | null; code_expires_at: number | null; reminders: number; reminders_end: string | null; typed_name_enc: string | null }>();
  if (!i) return none;
  if (i.status === "sent") return {
    ...none, state: "invited", since: iso(i.created_at), codeExpires: iso(i.code_expires_at),
    reminders: i.source === "signup" ? null : { on: remindersOn(env), sent: i.reminders, last: iso(i.code_sent_at), end: isRemindersEnd(i.reminders_end) ? i.reminders_end : null },
  };
  return { ...none, state: "review", since: iso(i.created_at), reason: i.reason, from: i.source === "signup" ? "signup" : "form", typedName: await typedName(env, i.typed_name_enc) };
}

/**
 * Invite the person on this Contact, at the email address Salesforce holds for them. This is also how an account that waits
 * is approved, by any staff member (Seth, Dec 23 2026: "Any admin in the web app should be able to approve a donor account").
 */
accounts.post("/invite/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  return invitePerson(c, id, (await jsonObject(c))?.confirm === true);
});
/** board: the invitation to a seat on the board (board-meetings.ts), in its own words and without the daily reminders. Unconfirmed, it says where the email would go. */
export async function invitePerson(c: C, id: string, confirmed: boolean, board?: BoardFacts): Promise<Response> {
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
      // For the board nothing goes before the address has been looked at.
      if (board) return c.json({ to: email, same: others.slice(0, 5).map((p) => p.name) });
      if (others.length > 0) return c.json({ error: "same_email", others: others.slice(0, 5).map((p) => ({ id: p.id, name: p.name })) }, 409);
    }
    const approves = (await accountStatus(c.env, person.id)).state === "review";
    const code = await createInvite(c.env, { contactId: person.id, email, source: "staff" });
    if (!code) return c.json({ error: "email_in_use" }, 409);
    const origin = useMock(c.env, c.req.url) || !c.env.APP_ORIGIN ? new URL(c.req.url).origin : c.env.APP_ORIGIN;
    if (board) await setReminders(c.env, person.id, "stop");
    const sent = await sendMail(c.env, origin, board ? "board" : "invite", email, code, board);
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "account.invite", recordId: person.id, outcome: sent === "failed" ? "error" : "ok", detail: sent === "failed" ? "email not sent" : [board && "to the board", approves && "approved", confirmed && "confirmed"].filter(Boolean).join(", ") || null });
    if (sent === "failed") return c.json({ error: "email_failed" }, 502);
    return c.json({ account: await accountStatus(c.env, person.id), held: sent === "outbox" });
  } catch (e) {
    return handleSfError(c, e);
  }
}

// Several people at once (invite-many.ts).
accounts.post("/invite-many", requireAppWrite, inviteMany);

/** Stop or start one person's daily reminders (invite-reminders.ts), or say that they were called after the last one. */
accounts.post("/reminders/:id", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c), step = REMINDER_STEPS.find((x) => x === b?.do);
  if (!validId(c, id) || !b || !step || Object.keys(b).length !== 1) return c.json({ error: "bad_request" }, 400);
  const s = c.get("session");
  try {
    // Only someone whose record this staff member can open.
    const { person } = await source(c).person(id);
    if (await setReminders(c.env, person.id, step))
      await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "account.reminders", recordId: person.id, outcome: "ok", detail: { stop: "stopped", start: "started", called: "called them" }[step] });
    return c.json({ account: await accountStatus(c.env, person.id) });
  } catch (e) {
    return handleSfError(c, e);
  }
});

/** Salesforce answers for this many at once (WCF_AppInvites.MAX_REACH). */
const TO_CALL_MOST = 50;
/** People to call: every reminder went out and they still have no account. Names and numbers are read from Salesforce as this user, never stored. */
accounts.get("/to-call", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const mock = useMock(c.env, c.req.url), s = c.get("session");
  const [rows, { n }] = await Promise.all([listToCall(c.env, TO_CALL_MOST), countToCall(c.env)]);
  try {
    // Their own record is closed to them, and would close the whole list (own-record.ts): it shows without a name.
    const ids = rows.map((r) => r.contact_id).filter((id) => !s.ownContact || id.slice(0, 15) !== s.ownContact.slice(0, 15));
    const raw = !ids.length ? { people: [] } : mock ? mockToCall(ids) : await apex<{ people?: unknown }>(c.env, s, "POST", "/invites/who", undefined, { ids });
    if (!Array.isArray(raw?.people)) throw new SalesforceError("upstream", "could not read who to call");
    const known = new Map((raw.people as Record<string, unknown>[]).filter((p) => typeof p?.id === "string").map((p) => [(p.id as string).slice(0, 15), p]));
    const text = (x: unknown, most: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, most) : null);
    const out: ToCallData = {
      asOf: new Date().toISOString(), total: n,
      rows: rows.map((r): ToCall => {
        const p = known.get(r.contact_id.slice(0, 15));
        return { personId: r.contact_id, name: text(p?.name, 121), phone: text(p?.phone, 40), doNotContact: p?.stop === true, invited: iso(r.created_at)!, last: iso(r.code_sent_at) };
      }),
    };
    return c.json(out);
  } catch (e) {
    return handleSfError(c, e);
  }
});

/**
 * Which of the waiting ones this person settles. They are in the app's own database, so nothing in Salesforce would refuse: it is asked who this
 * is. A sign-up is any staff member's (Seth, Dec 23 2026), an interest form the Resiliency track's and leadership's. Someone who only runs classes has neither.
 */
async function sees(c: C): Promise<{ forms: boolean } | Response> {
  try {
    const { track } = await trackNow(c);
    return track === "facilitator" ? c.json({ error: "forbidden" }, 403) : { forms: !track || track === "resiliency" };
  } catch (e) {
    return handleSfError(c, e);
  }
}

/**
 * Interest forms and sign-ups waiting for a person to approve: the oldest 20 of each, since the forms are the Resiliency
 * track's and the sign-ups are everyone's. Names are read from Salesforce as this user, never stored.
 */
accounts.get("/review", async (c) => {
  const may = await sees(c);
  if (may instanceof Response) return may;
  const rows = await c.env.DB.prepare(`SELECT id, contact_id, source, reason, created_at, typed_name_enc FROM (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY source = 'signup' ORDER BY created_at) AS place FROM member_invites WHERE status = 'review' AND (source = 'signup' OR ?)
    ) WHERE place <= 20 ORDER BY created_at`).bind(may.forms ? 1 : 0)
    .all<{ id: string; contact_id: string; source: string; reason: string | null; created_at: number; typed_name_enc: string | null }>();
  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(source = 'signup'), 0) AS signups FROM member_invites WHERE status = 'review' AND (source = 'signup' OR ?)").bind(may.forms ? 1 : 0)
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
  const may = await sees(c);
  if (may instanceof Response) return may;
  const row = await c.env.DB.prepare("UPDATE member_invites SET status = 'closed', closed_at = ?, typed_name_enc = NULL WHERE id = ? AND status = 'review' AND (source = 'signup' OR ?) RETURNING contact_id")
    .bind(now(), id, may.forms ? 1 : 0).first<{ contact_id: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  const s = c.get("session");
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "account.review", recordId: row.contact_id, outcome: "ok", detail: "closed" });
  return c.json({ ok: true });
});
