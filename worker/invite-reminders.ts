// The daily reminder to people who were invited and have no account yet (Seth, Dec 31 2026: "reminder emails that go out once a day. Pretty much
// every day after the initial invite goes out. For people who have not made an account until they make the account." and "14 days, then staff call").
//
// OFF unless INVITE_REMINDERS is "1", or a day that has come ("2027-01-05"). From 10 AM Eastern, a few people a minute, so a long list never goes out in one burst and none goes out at
// night. Everyone invited by staff or from the interest form gets it, never someone who is signing up by themselves.
//
//   - One email with a code a day at most: whoever got one today, the invitation itself too, waits for tomorrow.
//   - Salesforce is asked for each person's address the moment before. Do not contact, an email opt-out, a changed address or a record that is gone
//     ends them. So do an account, the link in the email, and staff (App account on the person's page).
//   - The day is taken before the email goes (takeReminder), so two runs at once can't both send it. One that fails isn't tried again that day.
//   - After the last one the person goes on "Call them about their account" (Participants, and Everything waiting).
//   - Nobody is counted as reminded where the app can't email them: only a site where everyone is made up holds these emails.
//
//   POST /api/stop-reminders {token, stop}   the link in the email, without a sign-in. The token is the invitation's Id and a signature, after the #
//                                            in the address, so it never reaches a server log. It stops or starts the reminders and says nothing else.

import { Hono } from "hono";
import { REMINDER_HOUR, REMINDERS_MOST, type RemindersEnd } from "../src/lib/invites";
import { jsonObject, requireAppWrite } from "./guard";
import { canReach, sendMail } from "./mail";
import { network, noInput, wait } from "./member";
import { clockEt, servicePost, serviceReady, todayEt } from "./member-data";
import { askedToStop, cleanEmail, dueReminders, emailMac, endAfter, endReminders, readStopToken, slowDown, stopToken, takeReminder, type Limit } from "./member-store";
import { SalesforceError } from "./salesforce";
import { audit } from "./session";
import { inSandbox } from "./shared-account";
import type { Env, MemberVars } from "./types";

/** Emails in one minute, and people looked up for them: more, because some of those turn out to need none. */
const A_MINUTE = 10, LOOK_UP = 50;
/** The last Eastern hour one goes out in is the one before this. */
const UNTIL_HOUR = 18;

export const remindersOn = (env: Env, at = Date.now()): boolean =>
  env.INVITE_REMINDERS === "1" || (/^\d{4}-\d{2}-\d{2}$/.test(env.INVITE_REMINDERS ?? "") && env.INVITE_REMINDERS! <= todayEt(at));

/** When today began in Eastern time, in Unix seconds. */
export function etMidnight(at: number): number {
  const [h, m] = clockEt(at).split(":").map(Number);
  return Math.floor(at / 60_000) * 60 - (h * 60 + m) * 60;
}

type Answer = { email: string | null; stop: RemindersEnd | null };
async function addresses(env: Env, contacts: string[]): Promise<Map<string, Answer>> {
  const raw = ((await servicePost(env, "/invited", { contacts })) as { people?: unknown } | null)?.people;
  // An answer that can't be read must never look like people who are gone.
  if (!Array.isArray(raw)) throw new SalesforceError("upstream", "could not read who to remind");
  return new Map((raw as Record<string, unknown>[]).filter((p) => typeof p?.contactId === "string").map((p) => [p.contactId as string,
    { email: cleanEmail(p.email), stop: p.stop === null || p.stop === undefined ? null : p.stop === "email_opt_out" ? "email_opt_out" : "do_not_contact" }]));
}

export async function inviteReminders(env: Env, at = Date.now()): Promise<{ sent: number } | null> {
  const hour = Number(clockEt(at).slice(0, 2));
  if (!remindersOn(env, at) || !env.APP_ORIGIN || !env.MEMBER_KEY || !serviceReady(env) || hour < REMINDER_HOUR || hour >= UNTIL_HOUR) return null;
  const today = etMidnight(at);
  await endAfter(env, REMINDERS_MOST, today);
  const due = await dueReminders(env, today, LOOK_UP);
  if (!due.length) return { sent: 0 };

  const now = await addresses(env, [...new Set(due.map((d) => d.contact_id))]), practice = inSandbox(env.SF_MEMBER_URL);
  let sent = 0;
  for (const d of due) {
    if (sent >= A_MINUTE) break;
    const p = now.get(d.contact_id);
    const over: RemindersEnd | null = !p ? "gone" : p.stop ? p.stop : !p.email || (await emailMac(env, p.email)) !== d.email_mac ? "address" : null;
    if (over) { await endReminders(env, d.id, over); continue; }
    if (!practice && !(await canReach(env, p!.email!))) continue;
    const code = await takeReminder(env, d, today);
    if (!code) continue;
    const r = await sendMail(env, env.APP_ORIGIN, "waiting", p!.email!, code, { stop: `${env.APP_ORIGIN}/stop-reminders#${await stopToken(env, d.id)}` });
    await audit(env, { actorName: "Daily reminder", action: "account.reminder", recordId: d.contact_id, outcome: r === "failed" ? "error" : "ok", detail: r });
    // The mail service is in trouble, or this one address is: the next minute goes on with the next person.
    if (r === "failed") break;
    sent++;
  }
  return { sent };
}

/** Every call from one network, a bad token included. An office can share one. */
const STOP_LIMIT: Limit = { free: 60, capS: 300 };

export const stopReminders = new Hono<{ Bindings: Env; Variables: MemberVars }>();
stopReminders.post("/", requireAppWrite, noInput, async (c) => {
  const w = await slowDown(c.env, "stop-reminders", network(c), STOP_LIMIT);
  if (w) return wait(c, w);
  const b = await jsonObject(c);
  const id = c.env.MEMBER_KEY ? await readStopToken(c.env, b?.token) : null;
  if (!b || !id) return c.json({ error: "bad_link" }, 404);
  if (typeof b.stop !== "boolean" || Object.keys(b).some((k) => k !== "token" && k !== "stop")) return c.json({ error: "bad_request" }, 400);
  // The same answer whether or not there was anything left to stop: the link says nothing about an account.
  const who = await askedToStop(c.env, id, b.stop);
  if (who) await audit(c.env, { actorName: "Reminder email", action: "account.reminders", recordId: who, outcome: "ok", detail: b.stop ? "stopped by them" : "started by them" });
  return c.json({ stopped: b.stop });
});
