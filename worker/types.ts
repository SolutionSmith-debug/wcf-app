// Cloudflare bindings + shared types for the WCF web app Worker.

export interface Env {
  /** D1: sessions, oauth_states, audit_log only (see migrations/0001_init.sql). */
  DB: D1Database;
  /** Built SPA assets. */
  ASSETS: Fetcher;
  /** Salesforce login host: https://test.salesforce.com (sandbox) or https://login.salesforce.com. */
  SF_LOGIN_URL: string;
  /** Human label for the org the app is pointed at, shown in the header. */
  SF_ORG_LABEL: string;
  /** Optional 15- or 18-char org id. When set, sign-ins from any other org are refused. */
  SF_ORG_ID?: string;
  /** External Client App consumer key/secret. Secrets, never committed. */
  SF_CLIENT_ID: string;
  SF_CLIENT_SECRET: string;
  /** base64 32-byte AES-GCM key used to encrypt Salesforce tokens at rest. */
  TOKEN_ENC_KEY: string;
  /** "1" = serve built-in sample data (localhost only). */
  DEV_MOCK?: string;
}

export interface StaffSession {
  idHash: string;
  sfUserId: string;
  sfOrgId: string;
  displayName: string;
  instanceUrl: string;
  accessToken: string;
  refreshToken: string | null;
  createdAt: number;
  lastSeenAt: number;
}

export interface Vars {
  session: StaffSession;
}

// ── Data contract shared with the SPA (and mirrored by the Apex class WCF_AppApi) ──

export type Track = "resiliency" | "k9" | "community";

export interface WorkItem {
  id: string;              // WCF_Outreach__c Id
  ref: string;             // OUT-00012
  reason: string;          // High-Risk Result | New Interest | Service Dog Application | Website Inquiry | ...
  track: Track;
  status: string;          // Pending Outreach | Contacted | Follow-up Complete | Unable to Reach
  priority: 1 | 2 | 3;     // 1 = most urgent
  personId: string | null; // Contact Id
  personName: string;
  openedOn: string | null; // ISO datetime
  lastUpdateOn: string | null;
  lastUpdateBy: string | null;
  ageDays: number;
  overdue: boolean;
  nextAction: string;
  assignedToId: string | null;   // User Id of the staff member who owns it
  assignedToName: string | null;
  mine: boolean;                 // assigned to the signed-in user
  followUpOn: string | null;     // YYYY-MM-DD; when set it replaces the age-based overdue rule
}

export interface Tile {
  key: string;
  label: string;
  count: number;
  hint: string;            // how the number is counted
  filter: string;          // My Work filter the tile opens
}

export interface HomeData {
  asOf: string;
  tiles: Tile[];
  work: WorkItem[];
}

export interface WorkData {
  asOf: string;
  items: WorkItem[];
}

export interface TrackStep {
  label: string;
  done: boolean;
  date: string | null;     // YYYY-MM-DD
  note: string;            // e.g. "Waived", "2 on file", cohort name
}

export interface PersonTrack {
  key: Track;
  label: string;           // "Resiliency Program", "Service Dog Program"
  current: string;         // plain-language current stage
  steps: TrackStep[];
}

export interface OutreachEntry {
  id: string;
  ref: string;
  reason: string;
  status: string;
  openedOn: string | null;
  lastUpdateOn: string | null;
  lastUpdateBy: string | null;
  log: string[];           // newest first
  open: boolean;
  assignedToId: string | null;
  assignedToName: string | null;
  followUpOn: string | null;
}

/** Someone work can be assigned to: an active user with the WCF App permission set. */
export interface StaffMember {
  id: string;
  name: string;
  me: boolean;
}

export interface StaffData {
  staff: StaffMember[];
}

export interface PersonData {
  asOf: string;
  person: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    city: string | null;
    state: string | null;
  };
  tracks: PersonTrack[];
  outreach: OutreachEntry[];
  salesforceUrl: string;
}

export const WORK_FILTERS = ["all", "mine", "unassigned", "overdue", "risk", "interest", "k9", "community"] as const;
export type WorkFilter = (typeof WORK_FILTERS)[number];

export const OUTREACH_STATUSES = ["Contacted", "Follow-up Complete", "Unable to Reach"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

// ── Section pages (mirrored by the Apex class WCF_AppViews) ──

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
