// The emails about a booked time: when someone books or moves one, when WCF moves or cancels it, and a reminder the day before. Off
// unless BOOKING_MAIL is "1": they reach real people, so turning them on is Seth's own yes.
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

export function bookingNote(what: "booked" | "moved" | "wcf_moved" | "wcf_cancelled" | "soon", b: { startsAt: string; how: BookingHow }, origin: string): Note {
  const go = signInButton(origin), ask = `Questions? Email ${CONTACT_EMAIL}.`, when = momentText(b.startsAt), how = b.how === "zoom" ? "It's on Zoom." : "WCF will call you.";
  if (what === "wcf_cancelled") return { subject: "Your call with WCF is off", lead: `Your call with WCF on ${when} isn't going ahead.`, ...go, after: ["Sign in to pick another time.", ask] };
  const after = [b.how === "zoom" ? "Sign in to get the link to join. You can move or cancel it there too." : "Sign in if you need to move or cancel it.", ask];
  if (what === "wcf_moved") return { subject: "Your call with WCF has a new time", lead: `WCF moved your call to ${when}. ${how}`, ...go, after: [b.how === "zoom" ? "Sign in to get the link to join, or to pick another time." : "If that doesn't work, sign in to pick another time.", ask] };
  return { subject: { booked: "You booked a call with WCF", moved: "Your call with WCF has a new time", soon: "Your call with WCF is coming up" }[what], lead: `Your call with WCF is on ${when}. ${how}`, ...go, after };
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
