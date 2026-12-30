/**
 * "Ask WCF to call me", for the page and the Worker: the optional note (Seth, Dec 29 2026: "a details box where you can enter free
 * text if you want to include a note on why you are requesting") and a member's own phone number ("if a phone number is not stored,
 * it should be able to be added directly from the web app"). WCF_MemberApi has the same length and the same form of a number.
 */
import { phoneDigits, phoneShown } from "./buddies";

/** The most a note holds. */
export const ASK_NOTE_MAX = 1000;

/** What to say beside the box when a number can't be read. */
export const PHONE_WORDS = "Type your phone number with its area code, such as 352-555-0100. Outside the U.S. and Canada, start with + and the country code.";

/** A number the way WCF's records keep it: "(352) 555-0100", or + and digits for one outside the U.S. and Canada. null = can't be read. */
export function ownPhone(typed: string): string | null {
  const s = typed.trim();
  if (s.startsWith("+") && !/^\+[\s().-]*1/.test(s)) {
    const d = s.replace(/\D/g, "");
    return /^\+[\d\s().-]{8,24}$/.test(s) && /^[2-9]\d{7,14}$/.test(d) ? `+${d}` : null;
  }
  const us = phoneDigits(s);
  return us && phoneShown(us);
}
