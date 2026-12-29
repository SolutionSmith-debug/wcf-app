// Feedback (Seth, Dec 29 2026: "a feedback tab where people can submit a bug report, feedback, or suggestions", "for all users").
// Members send it at /member/feedback and staff at /feedback; any admin reads it on the staff page. Shared by the Worker and both pages.

export const FEEDBACK_KINDS = [
  { key: "bug", label: "Report a bug", one: "Bug report", many: "Bug reports", ask: "What went wrong?", hint: "Say what you were doing, what you expected, and what happened instead." },
  { key: "feedback", label: "Give feedback", one: "Feedback", many: "Feedback", ask: "What would you like to tell us?", hint: "What works for you, and what doesn’t?" },
  { key: "suggestion", label: "Make a suggestion", one: "Suggestion", many: "Suggestions", ask: "What would make it better?", hint: "Say what you’d like to do, and how it could work." },
] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]["key"];
export const kindInfo = (k: FeedbackKind) => FEEDBACK_KINDS.find((x) => x.key === k)!;
export const isFeedbackKind = (x: unknown): x is FeedbackKind => FEEDBACK_KINDS.some((k) => k.key === x);

/**
 * new: nobody has taken it on. working: someone is on it. closed: WCF is finished with it, whatever came of it. So "closed" never tells
 * the person who sent it that something was fixed, built or turned down.
 */
export const FEEDBACK_STATES = ["new", "working", "closed"] as const;
export type FeedbackState = (typeof FEEDBACK_STATES)[number];
export const isFeedbackState = (x: unknown): x is FeedbackState => (FEEDBACK_STATES as readonly unknown[]).includes(x);
/** What the person who sent it reads. */
export const STATE_SENDER: Record<FeedbackState, string> = { new: "Sent", working: "Being worked on", closed: "Closed" };
/** What an admin reads. */
export const STATE_ADMIN: Record<FeedbackState, string> = { new: "New", working: "Being worked on", closed: "Closed" };

/** Longest text of each part. Keep in step with WCF_Feedback, which also says how many one person or one staff login can send in a day. */
export const FEEDBACK_MAX = { text: 2000, about: 120, device: 60 } as const;

export interface FeedbackSend { kind: FeedbackKind; about: string | null; text: string }
/** One a person sent, as they see it: never who at WCF is on it. */
export interface SentFeedback { kind: FeedbackKind; about: string | null; text: string; state: FeedbackState; on: string }
export interface MyFeedback {
  mine: SentFeedback[];
  /** Older ones the list leaves out. */
  more: number;
}
/** support: what they just wrote had a watch phrase in it, so the page shows the crisis lines. Nothing is kept about it. */
export interface MemberFeedback extends MyFeedback { support: boolean }
/** admin: this person reads what everyone sends. */
export interface StaffFeedback extends MyFeedback { admin: boolean }

/** One as an admin reads it. */
export interface FeedbackItem {
  id: string; kind: FeedbackKind; about: string | null; text: string; state: FeedbackState;
  /** A rough name for the phone or computer ("Safari on iPhone"), kept for a bug report only. */
  device: string | null;
  on: string;
  /** Sent from the member side, by this person. Null when their record is gone. */
  member: boolean; personId: string | null; person: string | null;
  /** Sent from the Team Room, by this staff member. */
  by: string | null;
  /** Who last changed where it stands. */
  changedOn: string | null; changedBy: string | null;
}
export type FeedbackShow = "open" | "closed";
export interface FeedbackList {
  show: FeedbackShow; items: FeedbackItem[];
  /** Ones the list leaves out because it is so long. */
  more: number;
}

/** What is wrong with a form, beside each part of it. */
export function feedbackProblems(f: { kind: FeedbackKind | null; text: string }): { kind?: string; text?: string } {
  return {
    ...(f.kind ? {} : { kind: "Choose what this is." }),
    ...(f.text.trim() ? {} : { text: "Write something before you send it." }),
  };
}
