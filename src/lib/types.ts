// Mirror of worker/types.ts data contract (kept separate: client and worker typecheck apart).
export type Track = "resiliency" | "k9" | "community";

export interface WorkItem {
  id: string; ref: string; reason: string; track: Track; status: string; priority: 1 | 2 | 3;
  personId: string | null; personName: string; openedOn: string | null; lastUpdateOn: string | null;
  lastUpdateBy: string | null; ageDays: number; overdue: boolean; nextAction: string;
  assignedToId: string | null; assignedToName: string | null; mine: boolean; followUpOn: string | null;
}
export interface Tile { key: string; label: string; count: number; hint: string; filter: string }
export interface HomeData { asOf: string; tiles: Tile[]; work: WorkItem[] }
export interface WorkData { asOf: string; items: WorkItem[] }
export interface TrackStep { label: string; done: boolean; date: string | null; note: string }
export interface PersonTrack { key: Track; label: string; current: string; steps: TrackStep[] }
export interface OutreachEntry {
  id: string; ref: string; reason: string; status: string; openedOn: string | null;
  lastUpdateOn: string | null; lastUpdateBy: string | null; log: string[]; open: boolean;
  assignedToId: string | null; assignedToName: string | null; followUpOn: string | null;
}
export interface StaffMember { id: string; name: string; me: boolean }
export interface PersonData {
  asOf: string;
  person: { id: string; name: string; email: string | null; phone: string | null; city: string | null; state: string | null };
  tracks: PersonTrack[];
  outreach: OutreachEntry[];
  salesforceUrl: string;
}
export interface SessionInfo {
  user: { name: string };
  org: string;
  sampleData: boolean;
  idleSeconds: number;
  expiresAt: number;
}
export type WorkFilter = "all" | "mine" | "unassigned" | "overdue" | "risk" | "interest" | "k9" | "community";
export const OUTREACH_STATUSES = ["Contacted", "Follow-up Complete", "Unable to Reach"] as const;

// ── Section pages (mirror of worker/types.ts) ──

/** A list block. available=false: this person's Salesforce access doesn't include it. */
export interface Block<T> {
  available: boolean;
  count: number;
  rows: T[];
}

export interface PersonRow {
  personId: string;
  name: string;
  status: string;
  date: string | null;     // YYYY-MM-DD
  days: number | null;     // days since that date
  possibleDuplicate?: boolean;
}

export interface IntakeData {
  asOf: string;
  recentDays: number;
  newInterest: Block<PersonRow>;
  invited: Block<PersonRow>;
  awaitingCohort: Block<PersonRow>;
  newIntake: Block<PersonRow>;
}

export interface SearchData {
  asOf: string;
  query: string;
  people: { id: string; name: string; email: string | null; place: string | null; status: string | null }[];
}

export interface RiskRow {
  outreachId: string; ref: string; personId: string | null; name: string; status: string;
  openedOn: string | null; owner: string | null;
}

export interface CheckinRow {
  personId: string; name: string; wave: string; status: string; due: string | null; overdue: boolean;
}

export interface Cohort {
  id: string; name: string; status: string; type: string | null;
  start: string | null; end: string | null; capacity: number | null; finished: boolean;
  enrolled: number; lapsed: number; closedRisk: number;
  people: { personId: string; name: string; status: string }[];
  checkins: CheckinRow[];
  risk: RiskRow[];
}

export interface ResiliencyData {
  asOf: string;
  available: boolean;
  rosters: boolean;
  checkins: boolean;
  riskAvailable: boolean;
  cohorts: Cohort[];
  riskNoCohort: RiskRow[];
}

export interface DogApp {
  id: string; ref: string; personId: string | null; name: string; stage: string;
  submittedOn: string | null; daysWaiting: number | null; feePaid: boolean; feeWaived: boolean;
  outreachStatus: string | null; owner: string | null;
}

export interface K9Data {
  asOf: string;
  available: boolean;
  outreachAvailable: boolean;
  total: number;
  stages: { stage: string; count: number; closed: boolean }[];
  open: DogApp[];
}

export interface AuditRow {
  at: string; actor: string | null; action: string; recordId: string | null; outcome: string; detail: string | null;
}

export interface SystemsData {
  asOf: string;
  admin: boolean;
  formErrors: Block<{ id: string; ref: string; receivedOn: string | null; form: string | null; responseId: string | null; error: string | null }>;
  failedJobs: Block<{ id: string; type: string; className: string | null; completedOn: string | null; error: string | null }> | null;
  scheduledJobs: Block<{ name: string; kind: "Apex" | "Flow"; state: string; next: string | null; previous: string | null }> | null;
  /** The app's own activity log (D1). Admins only. */
  appLog: AuditRow[] | null;
}
