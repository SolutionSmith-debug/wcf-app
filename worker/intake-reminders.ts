// "Your next step is waiting": an email to someone who made an account and hasn't answered the first questions (the intake).
//
// The website's interest form used to email a questionnaire, with reminders 3, 5 and 7 days later. Now it sends an invitation to
// the app (worker/interest.ts), so the reminders come from here: 3, 5 and 7 days after the account was made. Someone with no
// account yet gets the invitation's own daily reminder instead, so nobody gets both.
//
// Salesforce says whether the questions are still open and whether WCF may email the person, by the same rule as the To do line
// in the app (WCF_MemberApi.intakeOpen). The email names no program, and goes only to the account's own address.

import { etHour } from "./forum-news";
import { etToday } from "./handler-data";
import { sendMail } from "./mail";
import { ownRecord, serviceReady } from "./member-data";
import { cleanEmail, emailMac } from "./member-store";
import { audit, now } from "./session";
import type { Env } from "./types";

export const INTAKE_DAYS: readonly number[] = [3, 5, 7];
/** The day the run last went out, so a repeated trigger emails nobody twice. */
const LAST_RUN = "intake_reminders_day";
/** Eastern hours the emails may go out in: from 9:00 AM up to 8:00 PM, like the other hourly email. */
const FROM_HOUR = 9, UNTIL_HOUR = 20;
const DAY_S = 86_400;

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / (DAY_S * 1000));

export async function intakeRemindersDaily(env: Env, at = Date.now()): Promise<{ sent: number } | null> {
  const hour = etHour(at);
  if (env.INTEREST_INVITES !== "1" || !env.MEMBER_KEY || !env.APP_ORIGIN || !serviceReady(env) || hour < FROM_HOUR || hour >= UNTIL_HOUR) return null;
  const today = etToday(at);
  const last = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(LAST_RUN).first<{ value: string }>();
  if (last?.value === today) return null;

  const t = Math.floor(at / 1000), most = Math.max(...INTAKE_DAYS);
  const rows = await env.DB.prepare("SELECT contact_id, email_mac, created_at FROM members WHERE created_at > ? AND created_at < ? ORDER BY created_at")
    .bind(t - (most + 2) * DAY_S, t - DAY_S).all<{ contact_id: string; email_mac: string; created_at: number }>();
  const due = rows.results.filter((m) => INTAKE_DAYS.includes(daysBetween(etToday(m.created_at * 1000), today)));
  const open: { contactId: string; email: string }[] = [];
  let read = 0;
  for (const m of due) {
    try {
      const r = await ownRecord(env, "/intake", m.contact_id), email = cleanEmail(r.email);
      read++;
      if (r.remind === true && email && (await emailMac(env, email)) === m.email_mac) open.push({ contactId: m.contact_id, email });
    } catch (e) {
      console.error("intake_reminder_unread", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    }
  }
  if (due.length && !read) return null; // Salesforce isn't answering: not marked done, so the next hour tries again
  // Marked before anyone is emailed: a run that is cut short must never email the same people again an hour later.
  await env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(LAST_RUN, today, now()).run();

  let sent = 0;
  for (const p of open) {
    try {
      const how = await sendMail(env, env.APP_ORIGIN, "intake", p.email);
      await audit(env, { actorName: "Daily reminders", action: "account.intake", recordId: p.contactId, outcome: how === "failed" ? "error" : "ok", detail: how });
      if (how !== "failed") sent++;
    } catch (e) {
      console.error("intake_reminder_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    }
  }
  return { sent };
}
