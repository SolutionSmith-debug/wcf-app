// Reaching someone straight from a follow-up: what can be sent, what is logged, and what must never be in an email.
// Shared by the Worker (worker/reach.ts, worker/member-from-wcf.ts) and the pages. The rules on who may send, and to whom,
// are in Salesforce (WCF_AppReach). No browser or Worker globals here.

import type { WorkItem } from "./types";

export const REACH_MAX = 1000;
export const CALL_NOTE_MAX = 500;

export type ReachWay = "email" | "app";
export const isReachWay = (x: unknown): x is ReachWay => x === "email" || x === "app";

/** What stands in the way of a message, if anything. */
export type ReachStop = "do_not_contact" | "email_opt_out" | "no_email" | "no_account";

/** GET /api/outreach/:id/ways */
export interface ReachWays {
  firstName: string | null; phone: string | null; email: string | null;
  /** They asked WCF not to contact them at all: no message of any kind. */
  stop: boolean;
  /** null = this way is open. */
  emailStop: ReachStop | null; appStop: ReachStop | null;
  doNotCall: boolean;
  /** Not a website, partner or volunteer inquiry, so an email may not say what it is about. */
  sensitive: boolean;
}

/** POST /api/outreach/:id/message */
export interface ReachSent {
  way: ReachWay;
  /** held = real email is switched off on this copy of the app, so it was logged but not delivered. */
  state: "sent" | "held";
  /** For a message in the app: what became of the email that says there is one. */
  notice: "sent" | "held" | "none" | null;
  logged: boolean;
  item: WorkItem | null;
}

/** A call that didn't get through. Reaching them is recorded with "Record what happened", which can close the follow-up. */
export const CALL_RESULTS = [
  { value: "voicemail", label: "Left a voicemail" },
  { value: "no_answer", label: "No answer" },
] as const;
export type CallResult = (typeof CALL_RESULTS)[number]["value"];
export const isCallResult = (x: unknown): x is CallResult => CALL_RESULTS.some((r) => r.value === x);

/** Where the box starts. It says nothing about why. */
export const REACH_STARTER = "I'm reaching out from Warriors Choice Foundation and would like to connect with you. What day and time work best for a call?";

/**
 * Words that would tell someone else reading the person's email what WCF is helping with. An email about anything but a public inquiry is
 * stopped while one is in it. A plain list can't catch everything, so the page also says what to leave out.
 */
const PRIVATE: [RegExp, string][] = [
  [/\bhigh[\s-]*risk\b/i, "high-risk"], [/\b(?:at|your)[\s-]+risk\b/i, "risk"], [/\bscor(?:e|es|ed|ing)\b/i, "score"], [/\bassessments?\b/i, "assessment"],
  [/\bcheck[\s-]*ins?\b/i, "check-in"], [/\bflagged\b/i, "flagged"], [/\bPTSD\b/i, "PTSD"], [/\bPCL(?:-?5)?\b/i, "PCL-5"], [/\bPHQ(?:-?9)?\b/i, "PHQ-9"], [/\bGAD(?:-?7)?\b/i, "GAD-7"],
  [/\bsuicid\w*/i, "suicide"], [/\bself[\s-]*harm\w*/i, "self-harm"], [/\bdepress\w*/i, "depression"], [/\banxiety\b/i, "anxiety"], [/\btrauma\w*/i, "trauma"], [/\bmental\b/i, "mental health"],
  [/\bdiagnos\w*/i, "diagnosis"], [/\bdisabilit\w*/i, "disability"], [/\btherap(?:y|ist|ists)\b/i, "therapy"], [/\bcounsel\w*/i, "counseling"], [/\bmedications?\b/i, "medication"],
  [/\bresilien\w*/i, "Resiliency"], [/\bservice[\s-]*dogs?\b/i, "service dog"], [/\bcohorts?\b/i, "cohort"], [/\bintake\b/i, "intake"], [/\bprograms?\b/i, "program"], [/\bC-?BARQ\b/i, "C-BARQ"],
];
/**
 * The private words in a message, each once, as staff would know them. Read as the person will see it: a dash of any kind
 * (pasted from a document) counts as a hyphen, and marks that don't print (a soft hyphen inside a pasted word) are left out.
 */
export const privateWords = (text: string): string[] => {
  const seen = text.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[\u2010-\u2015\u2212]/g, "-");
  return PRIVATE.filter(([r]) => r.test(seen)).map(([, w]) => w);
};

/** One message from WCF, as the person reads it. Never who wrote it. */
export interface WcfMessage { on: string; text: string; seen: boolean }
/** GET /api/member/from-wcf. missing: how many older ones there are than the messages here, which are the newest only. */
export interface FromWcf { unread: number; missing: number; messages: WcfMessage[] }
