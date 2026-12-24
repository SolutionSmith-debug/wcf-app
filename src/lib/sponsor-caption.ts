// A caption for a sponsor to post with photos from a WCF event (A.J. and Seth, Dec 23 2026: "auto-generate a caption for
// their business to be able to use"). A fill-in template in the browser: nothing is sent anywhere, and it says only what
// staff typed. No claims about the sponsor's business, and no social media names we'd have to guess.

export const CHANNELS = { social: "Facebook or Instagram", linkedin: "LinkedIn", short: "Short (X or a text)" } as const;
export type Channel = keyof typeof CHANNELS;
export type Voice = "sponsor" | "wcf";
export interface CaptionInput {
  sponsor: string;
  event: string;
  /** YYYY-MM-DD, or empty. */
  date: string;
  /** What they provided, like "lunch for 120 guests". */
  gave: string;
  channel: Channel;
  /** Who posts it: the sponsor, or WCF thanking them. */
  voice: Voice;
}
export const CAPTION_MAX = { sponsor: 80, event: 100, gave: 120, short: 280 } as const;

const WHAT = "Warriors Choice Foundation helps veterans and first responders with service dogs and a seven-week Resiliency Program.";
const SITE = "warriorschoice.org", TAGS = "#WarriorsChoiceFoundation #Veterans #FirstResponders";
const on = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ` on ${new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" })}` : "");
/** Without the full stop someone may have typed, so the sentence around it ends once. */
const tidy = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");

/** Every version of the caption, in the order "Another version" goes through them. today: YYYY-MM-DD, for "are" or "were". */
export function captions(v: CaptionInput, today: string): string[] {
  const sponsor = tidy(v.sponsor) || "[Sponsor]", event = tidy(v.event) || "[event]", gave = tidy(v.gave), date = on(v.date), ahead = v.date > today;
  const ours = !gave ? "" : ahead ? ` We're providing ${gave}.` : ` We provided ${gave}.`;
  const theirs = !gave ? "" : ahead ? ` They're providing ${gave}.` : ` They provided ${gave}.`;
  if (v.channel === "short") {
    return v.voice === "sponsor"
      ? [`Proud to sponsor ${event} with Warriors Choice Foundation${date}.${ours} ${SITE}`, `${sponsor} ${ahead ? "is" : "was"} glad to support veterans and first responders at ${event}${date}.${ours} ${SITE}`]
      : [`Thank you, ${sponsor}, for sponsoring ${event}${date}.${theirs} ${SITE}`, `${event} ${ahead ? "has" : "had"} help from ${sponsor}. Thank you for supporting veterans and first responders.${theirs} ${SITE}`];
  }
  const end = v.channel === "linkedin" ? `Learn more: https://${SITE}` : `Learn more at ${SITE}\n\n${TAGS}`;
  const say = (...p: string[]) => [...p, end].join("\n\n");
  return v.voice === "sponsor"
    ? [
      say(`${ahead ? "We're" : "We were"} proud to sponsor ${event} with Warriors Choice Foundation${date}.${ours}`, WHAT, `Thank you to everyone who ${ahead ? "is making" : "made"} it possible.`),
      say(`Supporting veterans and first responders matters to all of us at ${sponsor}. That's why we ${ahead ? "are sponsoring" : "sponsored"} ${event}${date}.${ours}`, WHAT),
      say(`${event}${date}: ${ahead ? "we'll be there" : "we were there"}, and ${sponsor} is glad to be a sponsor.${ours}`, WHAT, "Want to help too? Volunteers, donors and sponsors are all welcome."),
    ]
    : [
      say(`Thank you to ${sponsor} for sponsoring ${event}${date}.${theirs}`, "Sponsors like them help us support veterans and first responders with service dogs and our seven-week Resiliency Program."),
      say(`${event} ${ahead ? "is" : "was"} possible with help from ${sponsor}.${theirs}`, "To everyone who gives their time, their gifts or their support to veterans and first responders: thank you."),
    ];
}
