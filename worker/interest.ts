// New Resiliency interest forms send an account invitation.
//
// The form writes a Contact, and Salesforce opens a "New Interest" outreach record for that exact
// Contact within a minute. While the label WCF_Intake_In_App is on there, Salesforce marks that record for the app
// (App_Invite_On__c) instead of emailing the old questionnaire, so a person gets one or the other: never both, never neither.
// Every minute this asks Salesforce for the records marked since the last look and invites each person, bound to that
// Contact. Anything that could attach an account to the wrong record waits for staff instead (Participants > Accounts to
// approve), and the person hears that WCF got the form.

import { MAIL_LIMIT, createInvite, cleanEmail, emailMac, slowDown } from "./member-store";
import { isRecordId, serviceGet, serviceReady } from "./member-data";
import { type ProgramFacts, sendMail } from "./mail";
import { randomToken } from "./crypto";
import { audit, now } from "./session";
import type { Env } from "./types";

const CURSOR = "interest_cursor";
/** When this was switched on. Nobody who filled the form before then is emailed. */
const START = "interest_start";
/** While a rush is read page by page: the last record read, which the next page starts after. */
const AFTER = "interest_after";
/** Look back a little each time: a record can become visible just after a newer one. Repeats are skipped. */
const OVERLAP_S = 600;
/**
 * The same person sent the form again while the follow-up from the first time was still open: Salesforce marks that one record again. A mark this much
 * newer than the invitation is a new form. Anything closer is the same one, read again by the look-back or by two clocks that differ a little.
 */
const AGAIN_S = 120;
/** WCF_MemberApi's page size. */
const PAGE = 50;

export type ReviewReason = "no_email" | "same_email" | "has_records" | "has_account" | "email_in_use" | "other_name" | "email_failed";

interface Row { outreachId: string; contactId: string; email: string | null; sameEmail: number; hasRecords: boolean; fromForm: boolean; openedOn: string }

function clean(x: unknown): Row | null {
  const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  if (typeof r.outreachId !== "string" || !/^[A-Za-z0-9]{18}$/.test(r.outreachId) || !isRecordId(r.contactId)) return null;
  if (typeof r.openedOn !== "string" || Number.isNaN(Date.parse(r.openedOn))) return null;
  return {
    outreachId: r.outreachId, contactId: r.contactId, email: cleanEmail(r.email),
    // Missing or odd values count as "more than one" so they go to a person, not to an email.
    sameEmail: typeof r.sameEmail === "number" ? r.sameEmail : 99, hasRecords: r.hasRecords !== false, fromForm: r.fromForm === true, openedOn: r.openedOn,
  };
}

/** Whole percents and counts only, or null for each one that isn't there. */
export function programFacts(x: unknown): ProgramFacts {
  const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>, whole = (v: unknown, most: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= most ? v : null);
  return {
    followUps: whole(r.followUps, 1e6), asOf: typeof r.asOf === "string" && /^[A-Z][a-z]{2,8} \d{4}$/.test(r.asOf) ? r.asOf : null,
    improved: { ptsd: whole(r.ptsd, 100), regulation: whole(r.regulation, 100), wellbeing: whole(r.wellbeing, 100) },
  };
}

export async function pollInterest(env: Env): Promise<void> {
  if (env.INTEREST_INVITES !== "1") {
    // Switched off: forget the place, so switching on later doesn't email everyone in between.
    await env.DB.prepare("DELETE FROM app_state WHERE key IN (?, ?, ?)").bind(CURSOR, START, AFTER).run();
    return;
  }
  if (!env.MEMBER_KEY || !env.APP_ORIGIN || !serviceReady(env)) return;
  const t = now();
  const saved = await env.DB.prepare("SELECT key, value FROM app_state WHERE key IN (?, ?, ?)").bind(CURSOR, START, AFTER).all<{ key: string; value: string }>();
  const at = (k: string) => Number(saved.results.find((r) => r.key === k)?.value ?? 0);
  const after = saved.results.find((r) => r.key === AFTER)?.value ?? null;
  if (!at(CURSOR) || !at(START)) {
    await env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?1, ?3, ?4), (?2, ?3, ?4)").bind(CURSOR, START, String(t), t).run();
    return;
  }

  let answer: unknown;
  try {
    const since = after ? at(CURSOR) : Math.max(at(START), at(CURSOR) - OVERLAP_S);
    answer = await serviceGet(env, "/interest", { since: new Date(since * 1000).toISOString(), ...(after ? { after } : {}) });
  } catch (e) {
    console.error("interest_poll_failed", e instanceof Error ? e.message : "unknown");
    return; // the place hasn't moved, so the next run picks up the same records
  }
  const items = (answer as { items?: unknown } | null)?.items;
  const rows = Array.isArray(items) ? items : [], program = programFacts((answer as { program?: unknown } | null)?.program);
  let last = at(CURSOR), read = after, stopped = false;
  for (const x of rows) {
    const r = clean(x);
    if (!r) { console.error("interest_row_skipped"); continue; }
    try {
      if (r.fromForm) await handle(env, r, program);
    } catch (e) {
      console.error("interest_invite_failed", e instanceof Error ? e.message : "unknown");
      stopped = true;
      break; // try this one again next time
    }
    last = Math.floor(Date.parse(r.openedOn) / 1000);
    read = r.outreachId;
  }
  // A full page means more are waiting: the next look starts right after the last record read, with no look-back. The time
  // alone won't do: an import can open more than a page in one second, and the same page would come back forever.
  const more = (stopped ? after !== null : rows.length >= PAGE) && read !== null;
  await env.DB.batch([
    env.DB.prepare("UPDATE app_state SET value = ?, updated_at = ? WHERE key = ?").bind(String(more ? last : Math.max(last, at(CURSOR))), t, CURSOR),
    more ? env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(AFTER, read, t)
      : env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(AFTER),
  ]);
}

async function handle(env: Env, r: Row, program: ProgramFacts): Promise<void> {
  const eMac = r.email ? await emailMac(env, r.email) : "";
  const seen = await env.DB.prepare("SELECT status, created_at FROM member_invites WHERE outreach_id = ?").bind(r.outreachId).first<{ status: string; created_at: number }>();
  if (seen) {
    // Already with staff, or the same form read again.
    if (seen.status === "review" || Date.parse(r.openedOn) / 1000 <= seen.created_at + AGAIN_S) return;
    // Sent again and again: the invitation they have still works.
    if (r.email && (await slowDown(env, "form-again", eMac, MAIL_LIMIT)) > 0) return;
    await env.DB.prepare("UPDATE member_invites SET outreach_id = NULL WHERE outreach_id = ?").bind(r.outreachId).run();
  }
  const byEmail = r.email ? await env.DB.prepare("SELECT contact_id FROM members WHERE email_mac = ?").bind(eMac).first<{ contact_id: string }>() : null;
  const byContact = await env.DB.prepare("SELECT 1 FROM members WHERE contact_id = ?").bind(r.contactId).first();

  // This address already has an account: remind the person how to sign in (not over and over if the form repeats).
  if (r.email && byEmail && (await slowDown(env, "mail-form", eMac, MAIL_LIMIT)) === 0) await sendMail(env, env.APP_ORIGIN!, "exists", r.email);
  if (byEmail?.contact_id === r.contactId) return note(env, r, eMac, "closed", null);

  const reason: ReviewReason | null = !r.email ? "no_email" : byEmail ? "email_in_use" : byContact ? "has_account"
    : r.sameEmail > 1 ? "same_email" : r.hasRecords ? "has_records" : null;
  if (reason) {
    await note(env, r, eMac, "review", reason);
    // Whoever has an account at this address was just told how to sign in. Anyone else would otherwise hear nothing.
    if (r.email && !byEmail) await sendMail(env, env.APP_ORIGIN!, "held", r.email);
    return;
  }

  const code = await createInvite(env, { contactId: r.contactId, email: r.email!, source: "form", outreachId: r.outreachId });
  if (!code) return note(env, r, eMac, "review", "email_in_use");
  const sent = await sendMail(env, env.APP_ORIGIN!, "interest", r.email!, code, program);
  // Nobody is at the screen to see that it failed, so it goes on the list staff work from, where Approve sends a new one.
  if (sent === "failed") {
    await env.DB.prepare("UPDATE member_invites SET status = 'review', reason = 'email_failed', code_mac = NULL WHERE outreach_id = ? AND status = 'sent'").bind(r.outreachId).run();
  }
  await audit(env, { actorName: "Interest form", action: "account.invite", recordId: r.contactId, outcome: sent === "failed" ? "error" : "ok", detail: sent === "failed" ? "email not sent" : "sent" });
}

/** Remember the record so it is handled once: waiting for staff, or nothing more to do. */
async function note(env: Env, r: Row, eMac: string, status: "review" | "closed", reason: ReviewReason | null): Promise<void> {
  const t = now();
  await env.DB.prepare("INSERT OR IGNORE INTO member_invites (id, contact_id, email_mac, source, outreach_id, status, reason, created_at, closed_at) VALUES (?, ?, ?, 'form', ?, ?, ?, ?, ?)")
    .bind(randomToken(), r.contactId, eMac, r.outreachId, status, reason, t, status === "closed" ? t : null).run();
  if (status === "review") await audit(env, { actorName: "Interest form", action: "account.review", recordId: r.contactId, outcome: "ok", detail: reason });
}
