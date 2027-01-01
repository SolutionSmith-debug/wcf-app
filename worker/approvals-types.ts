// Staff approvals: the shapes the Worker sends the app. Mirror: src/lib/approvals-types.ts (client and worker typecheck apart).
//
// A request asks the person named (in the Decision Authority table WCF leadership sets in Salesforce), or any admin
// when that table says so, to approve one exact action before anyone takes it. An admin can approve their own, of any kind; nobody else can. Payments are not a request
// type: all payments are final and the app never releases or refunds one.

export const APPROVAL_TYPES = ["message", "claim", "k9cost", "export", "merge", "system"] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];

/** Expired: approved, but the action was not done by the date the approval lasts to. Worked out by Salesforce. */
export const APPROVAL_STATUSES = ["Waiting", "Approved", "Not approved", "Awaiting board", "Withdrawn", "Done", "Expired"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** Why nobody can finish a request yet. */
export const BLOCKED = ["type_not_open", "approver_not_named", "alternate_not_named", "no_other_admin", "second_not_named", "second_is_requester"] as const;
export type Blocked = (typeof BLOCKED)[number];

export const SECOND_REVIEW = ["Never", "Always", "If clinical data"] as const;

/** One row of the Decision Authority table, as everyone on staff sees it. */
export interface ApprovalRule {
  key: ApprovalType;
  label: string;
  /** False until leadership turns this kind of request on. */
  open: boolean;
  approver: string | null;
  /** Decides when the approver is the one asking. */
  alternate: string | null;
  /** Any admin may decide, so nobody has to be named (Seth, Dec 23 2026). An admin decides their own request of every kind (Dec 31 2026). */
  anyAdmin: boolean;
  secondReview: (typeof SECOND_REVIEW)[number] | null;
  secondApprover: string | null;
  /** Above this, staff cannot approve: it goes to the board. */
  maxAmount: number | null;
  /** How many days an approval lasts before the action must be done. */
  days: number | null;
  /** Recommended (leadership review, Dec 21 2026) until leadership ratifies it. */
  status: "Recommended" | "Ratified" | null;
  basis: string | null;
  requirements: string | null;
}

export interface ApprovalRequest {
  id: string;
  ref: string | null;
  type: ApprovalType;
  status: ApprovalStatus;
  title: string;
  reason: string | null;
  before: string | null;
  after: string | null;
  touches: number | null;
  audience: string | null;
  purpose: string | null;
  scope: string | null;
  delivery: string | null;
  clinical: boolean;
  evidence: string | null;
  recovery: string | null;
  amount: number | null;
  requestedBy: string | null;
  requestedOn: string | null;
  mine: boolean;
  approvals: { part: "approver" | "second"; by: string | null; on: string | null }[];
  needsSecond: boolean;
  decidedBy: string | null;
  decidedOn: string | null;
  /** Why it was refused or sent to the board (the approver's words). */
  note: string | null;
  expiresOn: string | null;
  doneOn: string | null;
  doneBy: string | null;
  doneEvidence: string | null;
  boardItemId: string | null;
  /** A record merge the app carries out itself (/merge/<id>), so it is never marked done by hand. */
  mergeId: string | null;
  blocked: Blocked | null;
  overLimit: boolean;
  /** The part this user can take in deciding it now. */
  part: "approver" | "second" | null;
  canDecide: boolean;
  /** Whether this user may send it to the board: whoever may give the approver's part. */
  canRefer: boolean;
  /** Whether their own yes is still needed. Someone who gave theirs, or whose part another admin gave, can only refuse or refer it. */
  needsYes: boolean;
  canWithdraw: boolean;
  canMarkDone: boolean;
}

export interface ApprovalQueue {
  asOf: string | null;
  rules: ApprovalRule[];
  /** What still waits, longest wait first, then the newest of the rest. */
  requests: ApprovalRequest[];
  /** How many more this person can see that didn't fit in the list. */
  missing: number;
}

/** What a request needs before it can be sent, by type (Salesforce checks the same). */
export const REQUIRED: Record<ApprovalType, (keyof ApprovalAsk)[]> = {
  message: ["after", "audience", "touches"],
  claim: ["after", "evidence", "audience"],
  k9cost: ["amount"],
  export: ["purpose", "scope", "audience", "delivery", "touches"],
  merge: ["before", "after", "evidence", "recovery", "touches"],
  system: ["before", "after", "recovery"],
};

export interface ApprovalAsk {
  type: ApprovalType;
  title: string;
  reason: string;
  before?: string | null;
  after?: string | null;
  touches?: number | null;
  audience?: string | null;
  purpose?: string | null;
  scope?: string | null;
  delivery?: string | null;
  clinical?: boolean;
  evidence?: string | null;
  recovery?: string | null;
  amount?: number | null;
}

/** Longest each text may be (the Salesforce field sizes). */
export const ASK_LIMITS = {
  title: 120, reason: 2000, before: 4000, after: 8000, audience: 255, purpose: 255, scope: 255, delivery: 255, evidence: 255, recovery: 255,
  note: 2000, doneEvidence: 255,
} as const;
