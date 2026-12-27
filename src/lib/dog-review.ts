// One service dog application as staff review it (/service-dog/application/<id>), and the contact log for its references.
// Shared by the page and worker/dog-review.ts. The values match the picklists in Salesforce (WCF_Reference_Contact__c).

export const CONTACT_METHODS = ["Phone", "Email", "Text", "In person or video"] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];

/** What happened, and what each one means. The newest entry is where that reference stands. */
export const CONTACT_OUTCOMES = {
  "Confirmed": "You reached them, and they confirmed who they are and that they wrote the letter.",
  "Talk again": "You reached them and need to talk again.",
  "Waiting to hear back": "You left a message or wrote to them.",
  "No answer": "Nobody picked up and you couldn't leave a message.",
  "Wrong contact details": "The phone number or email doesn't work.",
  "Declined": "They don't want to give a reference.",
  "Concern to discuss": "Something they said needs a conversation before a decision.",
} as const;
export type ContactOutcome = keyof typeof CONTACT_OUTCOMES;
export const OUTCOME_LIST = Object.keys(CONTACT_OUTCOMES) as ContactOutcome[];
/** A concern always says what it is. */
export const NEEDS_NOTE: ContactOutcome = "Concern to discuss";
export const CONTACT_NOTE_MAX = 1000;
/** How far back an entry can be dated. */
export const CONTACT_DAYS_BACK = 365;

export type AnswerKind = "text" | "date" | "tel" | "email";
export interface AnswerRow { label: string; value: string; kind: AnswerKind }
export interface AnswerSection { title: string; rows: AnswerRow[] }

export interface ReferenceContact { id: string; on: string; method: ContactMethod; outcome: ContactOutcome; note: string | null; by: string | null }
export interface ReviewReference {
  id: string; name: string; relationship: string | null; phone: string | null; email: string | null; years: string | null;
  /** When the applicant said they were last in contact, in their words. */
  last: string | null;
  /** null: nobody has tried yet (or this person can't see the log). */
  status: ContactOutcome | null;
  log: ReferenceContact[];
  letter: ReviewFile | null;
}
export interface ReviewFile { id: string; title: string; type: string | null; size: number; url: string | null }
export interface ReviewDog { name: string; breed: string | null; age: string | null; weight: string | null; temperament: string | null }

export interface DogReview {
  asOf: string; id: string; ref: string; personId: string | null; name: string; stage: string; submittedOn: string | null; feePaid: boolean; feeWaived: boolean;
  sections: AnswerSection[];
  dogs: ReviewDog[];
  /** May this person ask for the health answers? They are never part of this answer. */
  healthAvailable: boolean;
  referencesAvailable: boolean;
  references: ReviewReference[];
  logAvailable: boolean;
  canLog: boolean;
  /** Every file but the provider's letter and the VA letter: those come with the health answers. */
  files: ReviewFile[];
  /** How many files are with the health answers. */
  healthFiles: number;
}
/** Opening one of these files goes through the app, which logs it like a look at the answers. */
export interface DogHealth { id: string; sections: AnswerSection[]; files: ReviewFile[] }

/** Under the other files: where the health ones are. Null when there are none. */
export function healthFilesText(n: number, mine: boolean): string | null {
  if (n < 1) return null;
  const files = n === 1 ? "One more file is" : `${n === 2 ? "Two" : n} more files are`;
  return `${files} with the health answers${mine ? ", at the end of this page" : ", which only the people who review applications can open"}.`;
}

export interface NewContact { on: string; method: ContactMethod; outcome: ContactOutcome; note: string }

/** On the board: how many references, and how far contacting them has got. */
export interface ReferenceCounts { total: number; tried: number; confirmed: number; concern: number }
export function referenceText(r: ReferenceCounts | null): string {
  if (!r) return "–";
  if (r.total === 0) return "None listed";
  if (r.tried === 0) return "Not contacted yet";
  return `${r.confirmed} of ${r.total} confirmed`;
}
export const countReferences = (refs: Pick<ReviewReference, "status">[]): ReferenceCounts => ({
  total: refs.length, tried: refs.filter((r) => r.status).length, confirmed: refs.filter((r) => r.status === "Confirmed").length,
  concern: refs.filter((r) => r.status === NEEDS_NOTE).length,
});
