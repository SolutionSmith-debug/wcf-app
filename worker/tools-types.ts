// Staff tools (quick search, "since you were last here", one timeline per person, service dog stage moves,
// USPS address check): the shapes the app sends to the browser. Mirrored for the browser in src/lib/tools-types.ts.

import type { SearchRow } from "./types";

/** The quick search key (/ or Ctrl+K): people, cohorts, dogs and events by name. */
export interface FindData {
  query: string;
  people: SearchRow[];
  cohorts: { id: string; name: string; status: string | null; start: string | null }[];
  /** handlerId: the person the dog is with now (open or pending placement). Without one, salesforceUrl opens the dog in Salesforce. */
  dogs: { id: string; name: string; handlerId: string | null; handlerName: string | null; salesforceUrl: string | null }[];
  /** Only for staff who have the Event sign-ups page. Never a Private one. */
  events: { id: string; name: string; start: string | null }[];
  /** Parts this user can't read in Salesforce (left out, not an error). */
  hidden: string[];
}

export const SINCE_KEYS = ["work", "updated", "interest", "intake", "checkins", "apps", "stages", "certificates", "binders", "formErrors"] as const;
export type SinceKey = (typeof SINCE_KEYS)[number];
export interface SinceRow { personId: string | null; name: string; note: string | null }
export interface SinceItem { key: SinceKey; label: string; count: number; href: string; rows: SinceRow[] }
export interface SinceData {
  /** When "since" starts (UTC ISO). */
  since: string;
  /** No earlier visit on record: the last 24 hours instead. */
  first: boolean;
  /** The last visit was longer ago than the app looks back (30 days). */
  capped: boolean;
  items: SinceItem[];
  hidden: string[];
}

export const TIMELINE_KINDS = ["form", "checkin", "class", "dog", "outreach", "email", "volunteer", "gift", "account"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];
/** at: Eastern local time "YYYY-MM-DDTHH:MM", or a day "YYYY-MM-DD". */
/** The app's own pages a line on the timeline can open. */
export const TIMELINE_PAGES = ["dog", "application", "session", "event"] as const;
export type TimelinePage = (typeof TIMELINE_PAGES)[number];
export interface TimelineEvent {
  at: string; kind: TimelineKind; title: string; detail: string | null; by: string | null; upcoming: boolean; cohortId: string | null;
  opens: { page: TimelinePage; id: string } | null;
}
export interface TimelineData {
  asOf: string;
  today: string | null;
  person: { id: string; name: string };
  /** Where the person stands now, e.g. { label: "Service dog", value: "Interview" }. */
  current: { label: string; value: string }[];
  /** Newest first; still to come at the top. */
  events: TimelineEvent[];
  hidden: string[];
}

/** The stage that says yes. It has its own button on the application, never a choice in a list of moves. */
export const APPROVED = "Approved/Placed";
/** Closed without a decision (Seth, Jan 2 2027). Salesforce's word for it is Withdrawn; staff read "Closed". Nothing is deleted, and it can be put back. */
export const CLOSED = "Withdrawn";
export const STARTED = "Registration Started";
const REVIEW = ["Application Submitted", "Fee Paid", "Interview", "Board Review"] as const;
/** Every stage an application can be moved to and from in the app. Which fits which is movesFrom. */
export const STAGE_TO = [STARTED, ...REVIEW, APPROVED, CLOSED] as const;
export const STAGE_FROM = [STARTED, ...REVIEW, APPROVED, "Declined", CLOSED] as const;
/** Why one is closed. The note goes with it on their record. */
export const CLOSE_WHY = ["resolved", "unreached", "deleted"] as const;
export type CloseWhy = (typeof CLOSE_WHY)[number];
/** The same list as WCF_AppTools.movesFrom. One that was never sent can only be closed: moving it on would stop them finishing it. */
export function movesFrom(stage: string): string[] {
  if (stage === STARTED) return [CLOSED];
  if (!(STAGE_FROM as readonly string[]).includes(stage)) return [];
  const review = (REVIEW as readonly string[]).includes(stage);
  return [...(stage === CLOSED ? [STARTED] : []), ...REVIEW.filter((s) => s !== stage), ...(review ? [APPROVED, CLOSED] : [])];
}
export interface StageRules { canMove: boolean; from: string[]; to: string[] }

/**
 * USPS's answer for a binder's mailing address.
 * match: delivers as written. corrected: delivers, USPS writes it differently. missing_unit: the building needs an
 * apartment or suite. bad_unit: USPS doesn't know that apartment or suite. not_found: USPS can't deliver to it.
 */
export type AddressVerdict = "match" | "corrected" | "missing_unit" | "bad_unit" | "not_found";
export interface AddressCheck {
  verdict: AddressVerdict;
  /** The address on the Salesforce record, as checked. */
  onFile: string[];
  /** USPS's version (when it found one). */
  usps: string[] | null;
  /** Plain notes: vacant, business, mailbox service. */
  notes: string[];
}
