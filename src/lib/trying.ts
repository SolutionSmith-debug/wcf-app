// People staff couldn't reach (Seth, Dec 24 2026: "they should move to their own group, but not fall off reporting entirely", with
// automatic emails "every 2 days"). Salesforce decides who is in the group, sends the emails and ends them (WCF_OutreachRetry).
// Shared by the Worker and the pages. No browser or Worker globals here.

/** Why the emails ended, when they ended by themselves or someone stopped them. */
export const TRYING_WHY = ["max", "touch", "no_email", "opted_out", "do_not_contact", "failed", "staff"] as const;
export type TryingWhy = (typeof TRYING_WHY)[number];

/** Where someone in the group stands. null on every follow-up that isn't in it. */
export interface Trying {
  /** emailing: emails go out by themselves. stopped: staff stopped them. decide: they ended, and staff decide what's next. */
  state: "emailing" | "stopped" | "decide";
  why: TryingWhy | null;
  since: string | null;
  /** Automatic emails so far, the most there will be, and the days between two. */
  sent: number; most: number; days: number;
  /** false: automatic emails are switched off in Salesforce, so none go out to anyone. */
  on: boolean;
  /** YYYY-MM-DD */
  lastOn: string | null; nextOn: string | null;
}

export const UNREACHED = "Couldn\u2019t reach them";
/** The emails ended, so it is back with staff. */
export const mustDecide = (t: Trying | null | undefined): boolean => t?.state === "decide";

const ENDED: Record<TryingWhy, string> = {
  max: "They haven\u2019t answered. Decide what to do next: try another way, or record it as done.",
  touch: "They\u2019ve been in touch since, or someone reached them about something else. Check, then record what happened.",
  no_email: "There\u2019s no email address on file, so no automatic emails go out. Decide what to do next.",
  opted_out: "They asked not to get email from WCF, so no automatic emails go out. Decide what to do next.",
  do_not_contact: "They\u2019re marked do not contact, so no automatic emails go out. Record it as done.",
  failed: "The last automatic email didn\u2019t go out. Check the address, then start the emails again or try another way.",
  staff: "Emails stopped by staff. They stay stopped until someone starts them again.",
};
const some = (n: number, most: number) => (n === 0 ? "No automatic email yet" : `${n} of ${most} automatic emails sent`);

/** One or two short sentences for staff. day() writes a date the way the page does. */
export function tryingWords(t: Trying, day: (ymd: string | null) => string): string {
  if (t.state !== "emailing") {
    const why = t.why ? ENDED[t.why] : "The automatic emails have ended.";
    return t.sent === 0 ? why : `${some(t.sent, Math.max(t.most, t.sent))}. ${why}`;
  }
  if (!t.on) return "Automatic emails are switched off, so none go out.";
  if (t.sent >= t.most) return `${some(t.sent, t.most)}. If they don\u2019t answer, this comes back to you ${day(t.nextOn)}.`;
  return `${some(t.sent, t.most)}. The next goes out ${day(t.nextOn)}.`;
}
