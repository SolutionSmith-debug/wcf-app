// One person, one record: the shapes the Worker sends the app. Mirror of worker/merge-types.ts (client and worker typecheck apart).
export const WHY = ["same_email", "same_phone", "same_birthday", "same_address", "same_name"] as const;
export type Why = (typeof WHY)[number];

/** Where a merge stands. "new": two records side by side, nothing asked yet. */
export const MERGE_STATES = ["new", "waiting", "approved", "board", "expired", "declined", "withdrawn", "merged", "undone"] as const;
export type MergeState = (typeof MERGE_STATES)[number];

/** What staff pick a side for. */
export const PICKS = ["name", "email", "mobile", "home", "work", "birthdate", "address"] as const;
export type PickKey = (typeof PICKS)[number];
export type Side = "keep" | "gone";

/** Why these two can't be merged now. both_accounts is the app's own: it knows who has an account, Salesforce doesn't. */
export const REFUSALS = ["same_record", "own_record", "already_asked", "no_match", "name_only", "two_staff", "keep_other", "both_in_use", "both_accounts"] as const;
export type Refusal = (typeof REFUSALS)[number];
/** Why one record is the one that has to stay. */
export const REASONS = ["app_records", "further_along", "app_account"] as const;
export type Reason = (typeof REASONS)[number];
export const WARNINGS = ["two_intakes", "same_class", "open_checkins", "volunteer_interest", "no_contact", "research_no", "notes_full", "household"] as const;
export type Warning = (typeof WARNINGS)[number];
export const COUNTS = ["classes", "checkins", "applications", "dogs", "hours", "events", "activity", "files", "gifts"] as const;
export type CountKey = (typeof COUNTS)[number];
export const NO_CONTACT = ["HasOptedOutOfEmail", "DoNotCall", "npsp__Do_Not_Contact__c", "npsp__Deceased__c"] as const;
export type NoContact = (typeof NO_CONTACT)[number];

export const REASON_MIN = 10;
export const ASK_REASON_MAX = 2000;
export const UNDO_REASON_MAX = 500;

export interface Match {
  id: string; name: string; added: string | null; source: string | null;
  /** From the October 2026 bulk import. */
  imported: boolean;
  why: Why[]; email: string | null; phone: string | null; city: string | null; status: string | null;
}
export interface PastMerge { id: string; ref: string | null; state: MergeState; kept: boolean; otherName: string; on: string | null }
export interface MergePerson {
  asOf: string | null;
  person: { id: string; name: string };
  matches: Match[];
  /** Matches beyond the ones listed. */
  more: number;
  /** Records from the October 2026 import that only share the name: counted, never listed. */
  lookalikes: number;
  merges: PastMerge[];
}

export interface MergeSide {
  id: string; name: string; added: string | null; source: string | null; imported: boolean; status: string | null; participation: string | null;
  consent: string | null; volunteer: string | null; noContact: NoContact[];
  counts: Partial<Record<CountKey, number>>;
  /** Their account in this app. */
  account: "none" | "invited" | "active" | "review";
}
export interface MergeRow { key: PickKey; keep: string | null; gone: string | null; same: boolean; pick: Side }
export interface Compare {
  keep: MergeSide; gone: MergeSide; rows: MergeRow[]; why: Why[]; refusal: Refusal | null; keepReasons: Reason[]; goneReasons: Reason[];
  /** With already_asked: the merge that is open about one of these records. */
  openId: string | null;
  warnings: Warning[];
  /** Other fields the kept record gets from the other one, by their Salesforce label. */
  carries: string[];
  /** What was on both records when they were compared; the merge stops if it changes. */
  seen: string;
}
interface MergeRule {
  /** False until leadership turns merges on. */
  open: boolean;
  decider: string | null;
  /** Any admin may approve it. */
  anyAdmin: boolean;
  /** The person looking is the one asking, and an admin, so they may approve it alone (Seth, Dec 31 2026). */
  own: boolean;
  /** Nobody can approve it yet: no one is named, or there is no admin. */
  stuck: boolean;
}
export interface MergePair extends MergeRule { asOf: string | null; state: "new"; compare: Compare }
export interface MergeOne extends MergeRule {
  asOf: string | null; id: string; ref: string | null; state: Exclude<MergeState, "new">;
  keepId: string; keepName: string;
  /** Null once merged: that record is gone. */
  goneId: string | null; goneName: string;
  askedBy: string | null; askedOn: string | null; canMerge: boolean; canUndo: boolean;
  request: { id: string; ref: string | null; reason: string | null; note: string | null; decidedBy: string | null; decidedOn: string | null; expiresOn: string | null } | null;
  /** Before the merge: the two records as they are now, and whether they changed since the request. */
  compare: Compare | null;
  changed: boolean;
  /** After the merge: the two records as they were, and what happened. */
  rows: MergeRow[];
  moved: number | null; notesFull: boolean; mergedOn: string | null; mergedBy: string | null;
  undo: {
    on: string | null; by: string | null; reason: string | null; moved: number; remade: boolean;
    left: { what: string; count: number }[]; kept: string[]; notFilled: string[];
  } | null;
}
export interface MergeAsk { keep: string; gone: string; picks: Partial<Record<PickKey, Side>>; reason: string; seen: string }
