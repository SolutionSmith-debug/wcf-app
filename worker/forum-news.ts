// "Something new in your WCF account": the optional community email, sent by the hourly run.
//
// It goes to a graduate or a class member when somebody has answered them in the community, or written to them
// privately, since their last visit. The email never says which, who wrote or what: only that something is new, how to
// sign in, and that the Community page has the switch for it. At most one goes out until the person has been back, only between 9 AM and
// 8 PM Eastern, and never to someone who switched it off on the Community page.
//
// OFF until a WCF super admin switches it on in the community's settings (Salesforce then lists nobody), and off with
// the community itself (MEMBER_COMMUNITY). Until real sending is on (MAIL_MODE=send) it waits in the held emails.
//
// Salesforce decides who (WCF_ForumNews), with the address it holds. Only an account whose sign-in address is that
// address gets the email. Everyone about to be emailed is marked first, so a run cut short can mean an email that
// never went, but never the same one every hour.

import { communityOpen } from "./forum-switch";
import { FORUM_BASE } from "./forum";
import { isId } from "./forum-refs";
import { sendMail } from "./mail";
import { cleanEmail, emailMac } from "./member-store";
import { serviceCall, serviceReady } from "./member-data";
import { SalesforceError } from "./salesforce";
import { audit } from "./session";
import type { Env } from "./types";

/** Eastern hours the email may go out in: from 9:00 AM up to 8:00 PM. */
const FROM_HOUR = 9, UNTIL_HOUR = 20;
/** Emails in one run. Anyone left over is picked up by the next one. */
const MOST = 100;

/** The hour of the day in Eastern time. */
export const etHour = (at: number): number => Number(new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).slice(0, 2));

async function call(env: Env, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await serviceCall(env, FORUM_BASE + path, {}, body === undefined ? undefined : { type: "application/json", data: JSON.stringify(body) });
  if (!res.ok) throw new SalesforceError("upstream", `community email ${path} answered ${res.status}`);
  const x: unknown = await res.json();
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
}

export async function forumNewsHourly(env: Env, at = Date.now()): Promise<{ sent: number } | null> {
  const hour = etHour(at);
  if (!env.APP_ORIGIN || !env.MEMBER_KEY || !serviceReady(env) || !communityOpen(env, env.APP_ORIGIN) || hour < FROM_HOUR || hour >= UNTIL_HOUR) return null;

  const raw = (await call(env, "/due")).people;
  const ready: { contactId: string; email: string }[] = [];
  for (const p of Array.isArray(raw) ? (raw as { contactId?: unknown; email?: unknown }[]) : []) {
    if (ready.length >= MOST) break;
    const contactId = p?.contactId, email = cleanEmail(p?.email);
    if (!isId(contactId) || !email) continue;
    const account = await env.DB.prepare("SELECT email_mac FROM members WHERE contact_id = ?").bind(contactId).first<{ email_mac: string }>();
    if (account && (await emailMac(env, email)) === account.email_mac) ready.push({ contactId, email });
  }
  if (!ready.length) return { sent: 0 };
  await call(env, "/noticed", { contacts: ready.map((p) => p.contactId) });

  let sent = 0;
  for (const p of ready) {
    try {
      const r = await sendMail(env, env.APP_ORIGIN, "news", p.email);
      // The log says an email went; never what it was about.
      await audit(env, { actorName: "Hourly run", action: "member.news", recordId: p.contactId, outcome: r === "failed" ? "error" : "ok", detail: r });
      if (r !== "failed") sent++;
    } catch (e) {
      console.error("forum_news_failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    }
  }
  return { sent };
}
