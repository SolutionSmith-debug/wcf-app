// The emails about a call with WCF: when staff set its day and time, move it, call it off or have no time that works, and a reminder the
// day before. None for what the person did themselves. Off unless BOOKING_MAIL is "1": they reach real people (Seth's yes, Dec 31 2026).
//
// Neutral, like every email of the app: someone who sees the phone learns that there is a call with WCF and when. Never which kind of
// booking, a program, the note or who at WCF. The address comes from Salesforce, which gives none for someone who opted out of email, is
// marked do not contact or has died, and it never goes to a browser.

import { CONTACT_EMAIL } from "../src/legal/links";
import { isHow, isMoment, momentText, type BookingHow, type BookingTold } from "../src/lib/booking";
import { bookingMail, bookingOpen } from "./booking-open";
import { deliver, signInButton, type Note } from "./mail";
import { serviceFetch, serviceReady } from "./member-data";
import { list } from "./member-events";
import { cleanEmail } from "./member-store";
import { SalesforceError } from "./salesforce";
import { audit } from "./session";
import type { Env } from "./types";

export type BookingNews = "set" | "moved" | "cancelled" | "none" | "soon";
/** startsAt: null only for "none", when WCF found no time that works. */
export function bookingNote(what: BookingNews, b: { startsAt: string | null; how: BookingHow }, origin: string): Note {
  const go = signInButton(origin), ask = `Questions? Email ${CONTACT_EMAIL}.`, when = b.startsAt ? momentText(b.startsAt) : "", how = b.how === "zoom" ? "It's on Zoom." : "WCF will call you.";
  if (what === "none") return { subject: "Your call with WCF", lead: "WCF couldn't find a time for your call that fits what you picked.", ...go, after: ["Sign in to ask again with other times.", ask] };
  if (what === "cancelled") return { subject: "Your call with WCF is off", lead: `Your call with WCF on ${when} isn't going ahead.`, ...go, after: ["Sign in to ask for another time.", ask] };
  const after = [b.how === "zoom" ? "Sign in to get the link to join. You can ask for another time or cancel it there too." : "Sign in if you need another time, or to cancel it.", ask];
  if (what === "moved") return { subject: "Your call with WCF has a new time", lead: `WCF moved your call to ${when}. ${how}`, ...go, after };
  return { subject: what === "set" ? "Your call with WCF is set" : "Your call with WCF is coming up", lead: `Your call with WCF is on ${when}. ${how}`, ...go, after };
}

/** null: the emails are off. Trouble with one is told as that, and never as a booking that didn't save. */
export async function mailBooking(env: Env, email: unknown, note: Note): Promise<Exclude<BookingTold, null>> {
  if (!bookingMail(env)) return "off";
  const to = cleanEmail(email);
  if (!to) return "none";
  const went = await deliver(env, "booking", to, note).catch(() => "failed" as const);
  return went === "outbox" ? "held" : went;
}

/** Hourly: each booking gets one reminder, in the day before it. Salesforce marks them as it hands them out, so a lost answer can mean none, never two. */
export async function bookingReminders(env: Env): Promise<void> {
  if (!bookingMail(env) || !bookingOpen(env, env.APP_ORIGIN || "https://wcf.invalid/") || !env.APP_ORIGIN || !serviceReady(env)) return;
  const res = await serviceFetch(env, "/remind", { base: "/services/apexrest/wcfmemberbookings/v1", body: {} });
  if (!res.ok) throw new SalesforceError("upstream", `booking reminders ${res.status}`);
  let sent = 0, failed = 0;
  for (const r of list(((await res.json()) as { reminders?: unknown }).reminders)) {
    if (!isMoment(r.startsAt) || !isHow(r.how)) continue;
    const went = await mailBooking(env, r.email, bookingNote("soon", { startsAt: r.startsAt, how: r.how }, env.APP_ORIGIN));
    if (went === "failed") failed++;
    else if (went !== "none") sent++;
  }
  if (sent || failed) await audit(env, { actorName: "Hourly run", action: "booking.reminders", outcome: failed ? "error" : "ok", detail: `${sent} sent${failed ? `, ${failed} not sent` : ""}` });
}
