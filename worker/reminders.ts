// Dog record reminders by email, once a day.
//
// A handler's dog record can say when the next one is due. The app shows a reminder from 30 days before, on My steps
// and My dog. This run also emails the handler 30 and 7 days before and the day after, if they have an app account.
// The email is neutral like every other app email: it says something is due and when, never the dog, the record or a
// program. Until real sending is switched on (MAIL_MODE=send) it waits in the held emails like the rest.
//
// Salesforce lists who may need an email today, with the address it holds for them. For each one the app asks
// Salesforce for that person's own records (the answer must name them) and works the reminders out itself, so a newer
// record that replaced an old one stops the email. It emails only an account whose sign-in address is that address.

import { dueToday, etToday, remindersFor } from "./handler-data";
import { sendMail } from "./mail";
import { cleanEmail, emailMac } from "./member-store";
import { serviceReady } from "./member-data";
import { audit, now } from "./session";
import type { Env } from "./types";
import { EMAIL_DAYS } from "../src/lib/handler";

/** The day the run last read who is due, so a repeated trigger doesn't email anyone twice. */
const LAST_RUN = "due_reminders_day";

export async function dueRemindersDaily(env: Env, at = Date.now()): Promise<{ sent: number } | null> {
  if (!env.MEMBER_KEY || !env.APP_ORIGIN || !serviceReady(env)) return null;
  const today = etToday(at);
  const last = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(LAST_RUN).first<{ value: string }>();
  if (last?.value === today) return null;

  let people: { contactId: string; email: unknown }[];
  try {
    people = await dueToday(env, today);
  } catch (e) {
    console.error("due_reminders_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    return null; // not marked done, so the hourly run tries again later the same day
  }
  // Marked before anyone is emailed: a run that is cut short part-way must never email the same people again an hour later.
  await env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(LAST_RUN, today, now()).run();
  let sent = 0;
  for (const p of people) {
    try {
      const account = await env.DB.prepare("SELECT email_mac FROM members WHERE contact_id = ?").bind(p.contactId).first<{ email_mac: string }>();
      if (!account) continue; // no app account: nothing to sign in to
      const email = cleanEmail(p.email);
      if (!email || (await emailMac(env, email)) !== account.email_mac) {
        console.warn("due_reminder_address_differs");
        continue;
      }
      const due = (await remindersFor(env, p.contactId, today)).filter((r) => (EMAIL_DAYS as readonly number[]).includes(r.days));
      if (!due.length) continue;
      // One email a day at most, about the soonest.
      const first = due.reduce((a, b) => (b.dueOn < a.dueOn ? b : a));
      const r = await sendMail(env, env.APP_ORIGIN, "reminder", email, "", { dueOn: first.dueOn, past: first.days < 0 }, "k9");
      // The log says an email went; never what it was about.
      await audit(env, { actorName: "Daily reminders", action: "handler.reminder", recordId: p.contactId, outcome: r === "failed" ? "error" : "ok", detail: r });
      if (r !== "failed") sent++;
    } catch (e) {
      console.error("due_reminder_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    }
  }
  return { sent };
}
