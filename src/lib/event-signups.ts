// Who signed up for which WCF events, and staff notes on how it went: the shapes the app sends to the staff pages.
// Shared by the Worker (worker/event-signups.ts) and the pages. No email, phone, program or health detail here.
// No browser or Worker globals.

import type { EventKind } from "./member-events";

export const EVENT_KIND_WORDS: Record<EventKind, string> = { volunteer: "Volunteer event", event: "Event", fundraiser: "Fundraiser" };

/** Where someone stands on an event's list. invited = WCF added them in Salesforce, and they haven't answered. */
export const SIGNUP_STATES = ["signed_up", "came", "no_show", "canceled", "invited"] as const;
export type SignupState = (typeof SIGNUP_STATES)[number];

/** Notes are short: what happened, not a history. */
export const NOTE_MAX = 1000;

export interface TrackedEvent { id: string; kind: EventKind; name: string; start: string; end: string | null }
/** signedUp = everyone who said yes, whether or not they have come yet. */
export interface EventCounts extends TrackedEvent { signedUp: number; came: number; noShow: number; canceled: number; hours: number }

/** What the notes about someone add up to: how many, how many say great job or problems, and what to ask them for first. */
export interface NoteFacts { notes: number; great: number; problems: number; types: string[] }

/** own = the signed-in staff member themselves: they never see whether there is a note about them. */
export interface SignupPerson extends NoteFacts {
  personId: string; name: string; state: SignupState; since: string | null; hours: number | null; agreedOn: string | null; own: boolean;
}
/** ratings and types are the choices Salesforce has now, so WCF can change them there. */
export interface NoteChoices { ratings: string[]; types: string[] }

/** GET /api/event-signups. canSee is false for staff without the role. */
export interface SignupEvents { canSee: boolean; today: string; events: EventCounts[] }
export interface SignupEvent extends NoteChoices { today: string; event: TrackedEvent; people: SignupPerson[]; more: boolean }

export interface TrackedPerson extends NoteFacts { personId: string; name: string; events: number; came: number; hours: number; last: string | null; lastDay: string | null; own: boolean }
export interface TrackedPeople { people: TrackedPerson[]; more: boolean; types: string[] }

export interface EventNote { id: string; eventId: string | null; rating: string | null; types: string[]; text: string | null; on: string | null; by: string | null }
export interface PersonEvent { id: string; kind: EventKind; name: string; start: string; state: SignupState; since: string | null; hours: number | null }
export interface PersonSignups extends NoteChoices {
  personId: string; name: string; hours: number; agreedOn: string | null; agreedVersion: string | null; events: PersonEvent[]; notes: EventNote[];
}
export interface NoteInput { personId: string; eventId: string | null; rating: string | null; types: string[]; text: string }

/** Every kind of event someone's notes say to ask them for first, in the list's order. */
export const priorityTypes = (p: Pick<PersonSignups, "notes" | "types">): string[] => p.types.filter((t) => p.notes.some((n) => n.types.includes(t)));
