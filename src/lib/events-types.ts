// Event check-in, volunteer hours and finding volunteers by skill: the shapes the app sends to the browser.
// Shared by the Worker (worker/events-*.ts) and the pages. Names, sign-up status, times and hours only: never an
// email, phone number, note or program. No browser or Worker globals here.

/** How the hours were recorded: a scanned pass, a tapped name, someone who hadn't signed up, or added afterwards. */
import type { NoteFacts } from "./event-signups";

export type CheckInMethod = "Scan" | "Tap" | "Walk-in" | "Entered" | "Logged";
export const CHECKIN_METHODS: readonly CheckInMethod[] = ["Scan", "Tap", "Walk-in", "Entered", "Logged"];

/** A volunteer event (a Volunteers Campaign in Salesforce). */
export interface EventSummary {
  id: string;
  name: string;
  start: string | null;
  end: string | null;
  /** Ticked while the event is on the website. */
  active: boolean;
  /** Check-in is open: from the day before the event to the day after it. */
  open: boolean;
  signedUp: number;
  checkedIn: number;
  hours: number;
  /** People checked in whose hours aren't filled in yet. */
  hoursToFill: number;
}

export interface EventsList {
  asOf: string | null;
  today: string | null;
  events: EventSummary[];
}

export interface EventPerson {
  contactId: string;
  name: string;
  /** Their sign-up status on the event (Confirmed, Completed, Canceled...), or null for someone with hours but no sign-up. */
  signup: string | null;
  /** Checked in (their hours are Completed). */
  came: boolean;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  hours: number | null;
  method: CheckInMethod | null;
  /** This is the signed-in staff member's own record: they can't check themselves in. */
  own: boolean;
  /** An agreement to WCF's volunteer policies and waiver is saved on their record. Null when Salesforce can't say. */
  agreed: boolean | null;
}

/** On the event's list without having signed up for it. */
const NOT_COMING = new Set(["Canceled", "Sent", "Prospect"]);

/** Signed up or here, with no volunteer agreement saved. A reminder for the door, never a stop (Seth, Dec 27 2026). */
export const needsAgreement = (p: EventPerson): boolean => p.agreed === false && (p.came || (p.signup !== null && !NOT_COMING.has(p.signup)));

/** What staff read after checking someone in: what happened, and what to hand them if there's no agreement yet. */
export const checkedInText = (p: EventPerson, what: string): string => (needsAgreement(p) ? `${what} No agreement yet: hand them the app or a paper form.` : what);

export interface EventInfo extends EventSummary {
  /** What the event says about itself (date, time, place). */
  about: string | null;
  /** Skills the event's volunteer job asks for, if any. */
  skills: string[];
  /** Length of today's shift in hours, when the event has one. */
  shiftHours: number | null;
}

export interface EventDetail {
  asOf: string | null;
  today: string | null;
  event: EventInfo;
  people: EventPerson[];
  /** The person just checked in or changed, for the scanner's answer. */
  last: EventPerson | null;
  /** "Set hours for everyone": how many were filled in. */
  updated?: number;
}

export interface HoursRow {
  id: string;
  personId: string | null;
  name: string | null;
  eventId: string | null;
  event: string | null;
  day: string | null;
  hours: number | null;
  method: CheckInMethod | null;
}

/**
 * Whether hours staff just added for an event are in the log now, when they weren't before the press. The answer to a save
 * can be lost after Salesforce kept the hours, and nothing stops the same hours being added a second time: so the page
 * reads the log again before it says the save failed. Only the log's 90 days can be looked at: an older day still says it failed.
 */
export function hoursWentIn(before: HoursLog, after: HoursLog, sent: { personId: string; eventId: string; day: string; hours: number }): boolean {
  const had = new Set(before.rows.map((r) => r.id));
  return after.rows.some((r) => !had.has(r.id) && r.personId === sent.personId && r.eventId === sent.eventId && r.day === sent.day && r.hours === sent.hours && r.method === "Entered");
}

export interface HoursLog {
  asOf: string | null;
  today: string | null;
  /** Last 12 months and last 30 days. */
  totals: { hoursYear: number; hoursMonth: number; volunteersYear: number; hoursToFill: number };
  top: { personId: string; name: string | null; hours: number }[];
  /** Hours given in the last 90 days, newest first. */
  rows: HoursRow[];
  /** Events hours can be added to: the last year's, and open-ended ones. */
  events: { id: string; name: string; start: string | null }[];
}

export interface Volunteer {
  id: string;
  name: string;
  skills: string[];
  groups: string[];
  availability: string[];
  status: string | null;
  hours: number;
  lastDay: string | null;
  /** How many of the skills (and skill groups) asked for this person has. */
  matched: number;
  matchedGroups: number;
  /** The wide area they are in (volunteer-areas.ts), and what that comes from. Null when Salesforce didn't say. */
  area: string | null;
  areaBy: "address" | "phone" | null;
  /** Their county's id, from the ZIP code on their record; null without one. Its name is in `names`. */
  county: string | null;
}

/** Someone on the People list: a volunteer, or anyone who signed up for an event. What staff notes add up to, never the notes. */
export interface VolunteerPerson extends Volunteer, NoteFacts {
  /** Events in the last two years, and how many they came to. */
  events: number;
  came: number;
  lastEvent: string | null;
  lastEventDay: string | null;
  /** The signed-in staff member themselves: they never see whether there is a note about them. */
  own: boolean;
}

export interface VolunteerOptions {
  skills: { skill: string; group: string | null }[];
  groups: string[];
  availability: string[];
}

/** What the People list is narrowed by. q: part of a name. type: the kind of event to ask them first for. */
export interface PeopleAsk { q: string; type: string | null; skills: string[]; groups: string[]; availability: string[]; area: string | null }

export interface VolunteerMatches {
  asOf: string | null;
  /** Volunteers looked at, and how many are shown (200 at most). */
  total: number;
  shown: number;
  more: boolean;
  people: VolunteerPerson[];
  options: VolunteerOptions;
  /** The kinds of event staff can say to ask someone first for. */
  types: string[];
  /** Where the matches are, most first, before the area asked for is applied. Empty when Salesforce didn't say. */
  areas: { id: string; n: number }[];
  /** The same by county, with "no-county" for whoever has no ZIP code to go by. */
  counties: { id: string; n: number }[];
  /** What the counties here are called, by id. */
  names: Record<string, string>;
}

/** One area on the skills map: counts only, never who. */
export interface VolunteerArea {
  id: string;
  people: number;
  /** How many of them an address placed here; the rest a phone's area code did. */
  byAddress: number;
  groups: Record<string, number>;
  skills: Record<string, number>;
}

export interface VolunteerMap {
  asOf: string | null;
  total: number;
  /** There are more volunteers than Salesforce sends at once, so the counts are short. */
  more: boolean;
  /** Most people first; "none" for those with no usable address or phone number. */
  areas: VolunteerArea[];
  /** Everyone again, by county: from ZIP codes only, with "no-county" for whoever has none to go by. */
  counties: VolunteerArea[];
  /** What those counties are called, by id. */
  names: Record<string, string>;
  /** How many of "no-county" do have a ZIP code, but one with no homes in it (PO boxes), so it says no county. */
  oddZip: number;
  options: VolunteerOptions;
}

/** Every volunteer pass (the QR code a volunteer shows at an event) starts with this. */
export const PASS_PREFIX = "WCFP1.";
/** A pass is never longer than this. */
export const MAX_PASS = 200;

// ── adding a volunteer or donor (/volunteers?tab=add) ────────────────────────

/** seen: records staff looked at and said are someone else. */
export interface NewPerson { firstName: string; lastName: string; email: string | null; phone: string | null; volunteer: boolean; invite: boolean; seen: string[] }
/** Someone WCF may already have. name is null when this staff member's Salesforce access doesn't reach the record. */
export interface SamePerson { id: string; name: string | null; by: "email" | "phone" | "name" }
/** What became of the invitation: no = not asked for, held = kept here because nobody gets real email, not_yet = the app can't email that address yet. */
export const INVITE_ENDS = ["no", "sent", "held", "not_yet", "failed"] as const;
export type InviteEnd = (typeof INVITE_ENDS)[number];
export type AddAnswer = { same: SamePerson[] } | { added: string; invite: InviteEnd };
