// When WCF staff are available to follow up (A.J.'s review, Dec 21 2026, question 4): RECOMMENDED wording, NOT approved
// for members yet. Held until WCF has verified it can staff these hours. Nothing in the app shows it while
// COVERAGE_VERIFIED is false; turn it on only with Seth's or A.J.'s go-ahead, and then show it where members ask for a call.
//
// Rules that hold either way: never describe WCF as crisis care or as watching around the clock; the 24-hour
// unclaimed-alert backstop is never stated to members as a response time; the crisis line (988, press 1, or text
// 838255) and 911 for immediate danger are always shown (CrisisLine).

export const COVERAGE_VERIFIED = false;

export const COVERAGE_HOURS =
  "WCF staff follow up on weekdays, 9 AM to 5 PM Eastern, and until 9 PM on class nights. " +
  "Routine follow-up is usually within one business day.";

/** Null while held, so nothing can show it by accident. */
export function coverageText(): string | null {
  return COVERAGE_VERIFIED ? COVERAGE_HOURS : null;
}
