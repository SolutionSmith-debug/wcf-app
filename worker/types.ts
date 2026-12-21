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
