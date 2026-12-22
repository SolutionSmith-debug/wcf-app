// Board review, committee review, the roster and the governance register: the shapes the Worker sends the app.
// Mirror: src/lib/board-types.ts (client and worker typecheck apart).
//
// From WCF's Asynchronous Board Review template and WCF leadership's Dec 21 2026 review: review is not authorization. Nothing
// here approves, votes or signs. Notes and read receipts are never votes; no response is never consent; only the
// Secretary records a disposition, after the cycle closes, with a verified meeting or written action behind it.

export const CYCLE_KINDS = ["Board", "Committee"] as const;
export const CYCLE_STATUSES = ["Draft", "Issued", "Closed"] as const;
export const SECTIONS = ["Reports", "Proposed consent", "Old business", "New business"] as const;
export const LANES = ["Information", "Discussion", "Proposed consent", "Decision"] as const;
export const AUTHORITIES = ["Board", "Committee", "Delegated staff", "Verify"] as const;
export const ACTION_PATHS = ["Not requested", "Formal meeting", "Verified written action", "Deferred"] as const;
export const BOARD_DISPOSITIONS = ["Pending formal action", "Information only", "Approved", "Not approved", "Deferred", "Withdrawn"] as const;
export const COMMITTEE_DISPOSITIONS = ["Pending formal action", "Information only", "Recommended to the board", "Not recommended",
  "Approved within committee authority", "Deferred", "Withdrawn"] as const;
export const DISPOSITIONS = [...new Set([...BOARD_DISPOSITIONS, ...COMMITTEE_DISPOSITIONS])] as const;
/** Dispositions that record a formal action: they need the verified path and are final once saved. */
export const FORMAL = ["Approved", "Not approved", "Recommended to the board", "Not recommended", "Approved within committee authority"] as const;
export const NOTE_TYPES = ["Question", "Clarification", "Proposed amendment", "Pull from consent"] as const;
export const NOTE_STATUSES = ["Open", "Answered", "Unresolved", "Escalated"] as const;
export const DISCLOSURE_DISPOSITIONS = ["Pending", "Recusal recorded", "No conflict found", "Managed under the conflict policy"] as const;
export const SEAT_TYPES = ["Director", "Non-voting trustee", "Strategic advisor"] as const;
export const OFFICES = ["None", "Chair", "Vice Chair", "President", "Secretary", "Treasurer"] as const;
export const DOC_KINDS = ["Director form", "Supplementary form", "Policy"] as const;
export const DOC_STATUSES = ["Existing", "Verify", "Draft", "Counsel", "Approved", "Retired"] as const;
export const APPLIES_TO = ["Voting directors", "All seats", "Officers", "Trustees and advisors", "Event fundraising", "Each formal action", "Separation",
  "Not signed by seats"] as const;
export const SIGNATURES = ["Not signed", "Signed", "Declined"] as const;
export const CHECKS = ["version", "title", "permissions", "links", "legible"] as const;

type Of<T extends readonly string[]> = T[number];

export interface BoardRoles {
  secretary: boolean;
  chair: boolean;
  /** The staff contact who answers directors' questions. */
  responder: boolean;
  /** A director whose board-only access the Secretary has verified, and director sign-in is open. */
  director: boolean;
  seatId: string | null;
  seatName: string | null;
  /** False until WCF opens the board area to directors' own sign-ins. */
  directorsOpen: boolean;
}

export interface CycleHead {
  id: string;
  packetId: string;
  kind: Of<typeof CYCLE_KINDS>;
  committee: string | null;
  authorityBasis: string | null;
  status: Of<typeof CYCLE_STATUSES>;
  version: number;
  opensAt: string | null;
  questionsDue: string | null;
  answersDue: string | null;
  closesAt: string | null;
  issuedAt: string | null;
  closedAt: string | null;
}

export interface WaitingItem {
  id: string;
  topic: string;
  lane: Of<typeof LANES> | null;
  authority: Of<typeof AUTHORITIES> | null;
  fromRequest: boolean;
  fromCommittee: boolean;
  createdAt: string | null;
  revision: number;
}

export interface DecisionRow {
  id: string;
  cycleId: string | null;
  packetId: string | null;
  kind: Of<typeof CYCLE_KINDS> | null;
  code: string | null;
  topic: string;
  disposition: Of<typeof DISPOSITIONS>;
  actionPath: Of<typeof ACTION_PATHS> | null;
  verifiedOn: string | null;
  effectiveAt: string | null;
  recordUrl: string | null;
  revision: number | null;
  owner: string | null;
  ownerIsMe: boolean;
  dueOn: string | null;
  completedOn: string | null;
  completionEvidence: string | null;
}

export interface BoardOverview {
  asOf: string | null;
  roles: BoardRoles;
  cycles: CycleHead[];
  waiting: WaitingItem[];
  decisions: DecisionRow[];
}

export interface Recipient {
  id: string;
  seatId: string;
  name: string;
  office: Of<typeof OFFICES> | null;
  seatType: Of<typeof SEAT_TYPES> | null;
  voting: boolean;
  noticeSentAt: string | null;
  openedAt: string | null;
  accessIssue: string | null;
  mine: boolean;
}

export interface Revision {
  version: number;
  text: string;
  whatChanged: string | null;
  material: boolean;
  notified: string | null;
  by: string | null;
  at: string | null;
}

export interface BoardNote {
  id: string;
  from: string | null;
  type: Of<typeof NOTE_TYPES>;
  body: string;
  revision: number | null;
  enteredBySecretary: boolean;
  status: Of<typeof NOTE_STATUSES>;
  at: string | null;
}

/** That a conflict was disclosed, and its disposition. Never the details. Secretary and Chair only. */
export interface Disclosure {
  id: string;
  from: string | null;
  on: string | null;
  disposition: Of<typeof DISCLOSURE_DISPOSITIONS>;
  enteredBySecretary: boolean;
}

export interface BoardItem {
  id: string;
  code: string | null;
  order: number | null;
  section: Of<typeof SECTIONS> | null;
  lane: Of<typeof LANES>;
  topic: string;
  sponsor: string | null;
  neededBy: string | null;
  requestedOutcome: string | null;
  authority: Of<typeof AUTHORITIES> | null;
  committeeName: string | null;
  recommendation: string | null;
  alternatives: string | null;
  impact: string | null;
  evidenceUrl: string | null;
  revision: number;
  reopenedUntil: string | null;
  /** When notes stop for this item: the cycle's close, or later if a material change reopened it. */
  closesAt: string | null;
  pulled: boolean;
  answer: string | null;
  answeredOn: string | null;
  continuesId: string | null;
  continues: string | null;
  fromRequest: boolean;
  fromCommittee: boolean;
  actionPath: Of<typeof ACTION_PATHS> | null;
  verifiedBy: string | null;
  verifiedOn: string | null;
  basis: string | null;
  recordUrl: string | null;
  meetingSummary: string | null;
  effectiveAt: string | null;
  disposition: Of<typeof DISPOSITIONS> | null;
  dispositionRevision: number | null;
  dispositionBy: string | null;
  dispositionOn: string | null;
  recusals: string | null;
  owner: string | null;
  ownerId: string | null;
  dueOn: string | null;
  completionEvidence: string | null;
  completedOn: string | null;
  carryForwardOn: string | null;
  revisions: Revision[];
  notes: BoardNote[];
  disclosures: Disclosure[] | null;
}

export interface BoardCycle extends CycleHead {
  chairSummary: string | null;
  responder: string | null;
  responderId: string | null;
  datesConfirmedBy: string | null;
  datesConfirmedOn: string | null;
  checks: Record<Of<typeof CHECKS>, boolean>;
  chairOk: boolean;
  noticeChannel: string | null;
  fingerprint: string | null;
  hasPacket: boolean;
  issuedBy: string | null;
  roles: BoardRoles;
  recipients: Recipient[];
  items: BoardItem[];
}

export interface Seat {
  id: string;
  name: string;
  seatType: Of<typeof SEAT_TYPES>;
  voting: boolean;
  office: Of<typeof OFFICES>;
  committees: string | null;
  termStart: string | null;
  termEnd: string | null;
  active: boolean;
  verifiedBy: string | null;
  verifiedOn: string | null;
  verifiedBasis: string | null;
  email: string | null;
  userId: string | null;
  userName: string | null;
  accessVerifiedOn: string | null;
}

export interface Roster {
  asOf: string | null;
  seats: Seat[];
}

export interface AccessCheck {
  ok: boolean;
  problems: string[];
  user: string | null;
  license: string | null;
  profile: string | null;
}

export interface GovDoc {
  id: string;
  code: string;
  title: string;
  kind: Of<typeof DOC_KINDS> | null;
  area: string | null;
  frequency: string | null;
  appliesTo: Of<typeof APPLIES_TO> | null;
  revision: string | null;
  status: Of<typeof DOC_STATUSES>;
  approvingAuthority: string | null;
  adoptedByItemId: string | null;
  adoptedBy: string | null;
  adoptedOn: string | null;
  effectiveOn: string | null;
  nextReviewOn: string | null;
  ownerRole: string | null;
  evidenceUrl: string | null;
}

export interface Execution {
  id: string;
  docId: string;
  seatId: string;
  revision: string | null;
  /** Signed or issued for an earlier revision of the document. */
  stale: boolean;
  issuedOn: string | null;
  receivedOn: string | null;
  reviewed: boolean;
  acknowledgedOn: string | null;
  signature: Of<typeof SIGNATURES>;
  signedOn: string | null;
  exception: string | null;
  /** S01 only: the event fundraising pledge. Funds received are tracked elsewhere. */
  pledge: number | null;
  followUpOn: string | null;
  evidenceLocation: string | null;
  verifiedBy: string | null;
  verifiedOn: string | null;
}

export interface Register {
  asOf: string | null;
  docs: GovDoc[];
  executions: Execution[];
  seats: { id: string; name: string; seatType: Of<typeof SEAT_TYPES> | null; office: Of<typeof OFFICES> | null; voting: boolean }[];
}
