// Inviting people to the app: what the Worker (worker/invite-many.ts, invite-reminders.ts) and the pages both go by.

/** People in one request. The page sends the next few when these are done, so a long list never waits on one answer. */
export const INVITE_BATCH = 5;

/** Why someone wasn't sent an invitation, in the words staff read. */
export const INVITE_WHY = {
  has_account: "Already has an account.",
  already_invited: "Already invited.",
  review: "Waits under Accounts to approve.",
  no_email: "No email address on the record.",
  same_email: "Another record has the same email address. Invite them from their own page.",
  email_in_use: "Their email address belongs to another person's account or invitation.",
  do_not_contact: "Marked do not contact in Salesforce.",
  email_opt_out: "Asked not to get email from WCF.",
  not_participant: "Not a participant.",
  own_record: "Your own record. Another staff member can invite you.",
  not_found: "Not found, or your Salesforce access doesn't include them.",
  not_yet: "The app can't email this address yet, so no invitation was made.",
  email_failed: "The email didn't go out. Try again in a minute.",
  unsure: "The email may or may not have gone out. The invitation is open, so ask them before you send another.",
  error: "Something went wrong. Check their page before you try again.",
} as const;
export type InviteWhy = keyof typeof INVITE_WHY;
/** held: real email is off here, so the invitation waits with the held emails. */
export interface InviteResult { id: string; said: InviteWhy | "sent" | "held" }

/** The daily reminder: how many, then staff call (Seth, Dec 31 2026). */
export const REMINDERS_MOST = 14;
/** From when in the day it goes out, Eastern. */
export const REMINDER_HOUR = 10;

/** Why the reminders ended before an account was made. */
export const REMINDERS_END = {
  asked: "They asked us to stop the reminders.",
  staff: "Staff stopped the reminders.",
  limit: `They had ${REMINDERS_MOST} reminders and still have no account. Call them.`,
  called: "Staff called them after the last reminder.",
  do_not_contact: "Reminders stopped: they are marked do not contact.",
  email_opt_out: "Reminders stopped: they asked not to get email.",
  address: "Reminders stopped: the email address on their record changed. Send a new invitation.",
  gone: "Reminders stopped: their record isn't in Salesforce any more.",
} as const;
export type RemindersEnd = keyof typeof REMINDERS_END;
export const isRemindersEnd = (x: unknown): x is RemindersEnd => typeof x === "string" && Object.hasOwn(REMINDERS_END, x);
/** Someone to call: REMINDERS_MOST reminders and still no account. name: null when this staff member can't open the record. */
export interface ToCall { personId: string; name: string | null; phone: string | null; doNotContact: boolean; invited: string; last: string | null }
/** total: how many there are, when the list stops short. */
export interface ToCallData { asOf: string; total: number; rows: ToCall[] }
/** What staff can do about one person's reminders. */
export const REMINDER_STEPS = ["stop", "start", "called"] as const;
export type ReminderStep = (typeof REMINDER_STEPS)[number];
/** One person's reminders, as staff see them. on: they go out at all here. last: the last email with a code. */
export interface Reminders { on: boolean; sent: number; last: string | null; end: RemindersEnd | null }

/** What a link that stops the reminders looks like. */
export const stopLinkToken = (hash: string): string | null => /^#([A-Za-z0-9_-]{43}\.[0-9a-f]{32})$/.exec(hash)?.[1] ?? null;
