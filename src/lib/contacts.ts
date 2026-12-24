// "Open to contact": class coaches and alumni who said other members may write to them (Seth and A.J., Dec 24 2026).
// Shared by the Worker (worker/messages.ts) and the pages. The rules are in Salesforce (WCF_ForumContacts).
// No browser or Worker globals here.
//
// Nobody is on the list unless they switched it on themself. A private message in the app is the only way to reach them: never
// an email address, a phone number or a last name. What they can help with is ticked, never typed, so nothing here needs a moderator.

import type { MessagePerson } from "./messages";

/** What someone can say they are glad to talk about. The same values are in WCF_ForumContacts.HELP (a test compares them). */
export const HELP = [
  { value: "class", label: "Getting through the class" },
  { value: "after", label: "Keeping it going afterward" },
  { value: "dogs", label: "Life and training with a dog" },
  { value: "fitness", label: "Working out" },
  { value: "family", label: "Family and friends" },
  { value: "work", label: "Work and school" },
] as const;
export type Help = (typeof HELP)[number]["value"];
export const isHelp = (x: unknown): x is Help => HELP.some((h) => h.value === x);
export const helpLabel = (h: Help): string => HELP.find((x) => x.value === h)!.label;

/** Someone open to contact. coach = WCF named them a class coach. */
export interface OpenPerson extends MessagePerson { coach: boolean; help: Help[] }

/**
 * GET /api/member/messages/contacts. member = they are in a class or have finished; on = private messages are switched on, so
 * there is a way to write. me: may = they can be on the list (they finished, or WCF named them a coach); takes = they have
 * messages on and have read the words as they are now, which being listed needs.
 */
export interface MemberContacts {
  member: boolean; on: boolean; people: OpenPerson[];
  me: { may: boolean; open: boolean; coach: boolean; help: Help[]; takes: boolean };
}
