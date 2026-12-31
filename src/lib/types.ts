import type { Answers, FormDef } from "./form";
import type { ReferenceCounts } from "./dog-review";

// Mirror of worker/types.ts data contract (kept separate: client and worker typecheck apart).
import type { DogStage, FollowUp, ResStage } from "./journey";
import type { MyTrack, TrackKey } from "./tracks";
import type { Trying } from "./trying";
export type Track = "resiliency" | "k9" | "community";

export interface WorkItem {
  id: string; ref: string; reason: string; track: Track; status: string; priority: 1 | 2 | 3;
  personId: string | null; personName: string; openedOn: string | null; lastUpdateOn: string | null;
  lastUpdateBy: string | null; ageDays: number; overdue: boolean; nextAction: string;
  assignedToId: string | null; assignedToName: string | null; mine: boolean; followUpOn: string | null;
  /** How to reach them, when this staff member's Salesforce access includes it. */
  phone: string | null; email: string | null;
  /** Where they stand when staff couldn't reach them; null when they aren't in that group. */
  trying: Trying | null;
  /** The outreach volunteer who has this inquiry now, by name (volunteer-outreach.ts). */
  withVolunteer: string | null;
}
export interface Tile { key: string; label: string; count: number; hint: string; filter: string }
/** Safety roles (Salesforce decides): names of the lead and deputy; whether this user sees high-risk flags, and scores. */
export interface SafetyInfo { lead: string | null; deputy: string | null; flags: boolean; scores: boolean }
export interface HomeData { asOf: string; tiles: Tile[]; work: WorkItem[]; safety: SafetyInfo }
/** more: how many the list left out because it is so long (at least that many). The most urgent are always on it. */
export interface WorkData { asOf: string; items: WorkItem[]; more: number }
export interface TrackStep { label: string; done: boolean; date: string | null; note: string }
export interface PersonTrack { key: Track; label: string; current: string; steps: TrackStep[] }
export interface OutreachEntry {
  id: string; ref: string; reason: string; status: string; openedOn: string | null;
  lastUpdateOn: string | null; lastUpdateBy: string | null; log: string[]; open: boolean;
  assignedToId: string | null; assignedToName: string | null; followUpOn: string | null;
  trying: Trying | null; withVolunteer: string | null;
  /** What they wrote when they asked WCF to call them. */
  memberNote: string | null;
}
export interface StaffMember { id: string; name: string; me: boolean; responder: boolean; role: "lead" | "deputy" | null; track: TrackKey | null }
/** Follow-ups that say something about a person's scores: only staff with a safety role see or take them. */
export const FLAG_REASONS = new Set(["High-Risk Result", "Check-in Follow-up"]);
export interface PersonData {
  asOf: string;
  person: { id: string; name: string; email: string | null; phone: string | null; city: string | null; state: string | null; photo: boolean };
  tracks: PersonTrack[];
  outreach: OutreachEntry[];
  salesforceUrl: string;
  account?: AccountStatus;
  /** This user is the approved score viewer. */
  canViewScores: boolean;
}

/** Assessment scores, for the approved score viewer only: totals and Salesforce's category. Never answers. */
export const SCORE_MEASURES = [
  ["pcl5", "PTSD symptoms", "PCL-5"],
  ["who5", "Well-being", "WHO-5 (0 to 100)"],
  ["cdrisc", "Resilience", "CD-RISC-10"],
  ["ders", "Emotional regulation", "DERS"],
  ["cope", "Coping balance", "Brief COPE"],
  ["mspss", "Recognized support", "MSPSS (average)"],
  ["gad2", "Socialization apprehension", "GAD-2"],
  ["gad7", "Social regulation", "GAD-7"],
] as const;
export type ScoreKey = (typeof SCORE_MEASURES)[number][0];
export interface ScoreValue { value: number | null; category: string | null }
export interface ScoreRow { ref: string; wave: string; on: string | null; measures: Partial<Record<ScoreKey, ScoreValue>> }
export interface ScoresData { asOf: string; person: { id: string; name: string }; rows: ScoreRow[] }
/** A person's app account, as staff see it. */
export interface AccountStatus {
  state: "none" | "invited" | "review" | "active";
  since: string | null; lastSignIn: string | null; codeExpires: string | null; reason: string | null;
  /** Waiting for approval: an interest form, or their own sign-up with the name they typed. */
  from: "form" | "signup" | null; typedName: string | null;
}
/** from: an interest form, or someone signing up by themselves (then typedName is the name they gave). */
export interface ReviewRow { id: string; personId: string; name: string | null; reason: string; at: string; from: "form" | "signup"; typedName: string | null }
/** An account email held back while real sending is off. */
export interface OutboxMail { id: number; at: string; to: string; subject: string; text: string }
export interface SessionInfo {
  /** The person using it, or the login's name when profiles are off. */
  user: { name: string };
  /** Signed in with Salesforce, but nobody has given their name and PIN yet: nothing else opens (src/lib/staff-profiles.ts). */
  needsProfile: boolean;
  /** People sign in by name under this login. */
  profiles: boolean;
  /** Whose page this is, so only they come back to it after a quiet sign-out. */
  page: string;
  /** The track they are on, for their menu and filters. */
  mine: MyTrack;
  org: string;
  sampleData: boolean;
  idleSeconds: number;
  expiresAt: number;
}
export type WorkFilter = "all" | "mine" | "unassigned" | "overdue" | "risk" | "interest" | "calls" | "k9" | "community" | "unreached";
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
  /** Interest form in, not invited yet. Missing (like assessed) while Salesforce doesn't send it. */
  interested?: Block<PersonRow>;
  invited: Block<PersonRow>;
  /** Intake done, not on the class list yet. */
  assessed?: Block<PersonRow>;
  awaitingCohort: Block<PersonRow>;
  newIntake: Block<PersonRow>;
}

/** by: what matched, a name, the email or a phone number. phone: the number that matched, only when one did. */
export interface SearchRow {
  id: string; name: string; email: string | null; place: string | null; status: string | null;
  by: "name" | "email" | "phone"; phone: string | null;
}
export interface SearchData {
  asOf: string;
  query: string;
  people: SearchRow[];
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
  /** zoomTestedOn: the day they said Zoom's test meeting worked (the member's "Test your Zoom" step). */
  people: { personId: string; name: string; status: string; zoomTestedOn: string | null }[];
  checkins: CheckinRow[];
  risk: RiskRow[];
  ratings: { week: number; average: number; count: number }[];
}

export interface ResiliencyData {
  asOf: string;
  available: boolean;
  rosters: boolean;
  /** Whether "Zoom tested" could be read (a field of its own: false leaves the roster without it). */
  zoomTests: boolean;
  checkins: boolean;
  riskAvailable: boolean;
  ratingsAvailable: boolean;
  cohorts: Cohort[];
  riskNoCohort: RiskRow[];
}

export interface DogApp {
  id: string; ref: string; personId: string | null; name: string; stage: string;
  submittedOn: string | null; daysWaiting: number | null; feePaid: boolean; feeWaived: boolean;
  outreachStatus: string | null; owner: string | null;
  /** How far contacting their references has got; null when this person can't see it. */
  references: ReferenceCounts | null;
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
  /** Account emails held while real sending is off. Admins only; null when emails are really sent. */
  outbox?: OutboxMail[] | null;
  /** The hourly watchdog's last look, and whether Google Chat notices are set up. Admins only. */
  watch?: WatchData | null;
}

/** ok; quiet = something expected didn't come; problem = failed, stuck or late; idle = nothing expected; unknown = couldn't tell. */
export type FeedState = "ok" | "quiet" | "problem" | "idle" | "unknown";
export interface WatchFeed { key: string; label: string; state: FeedState; last: string | null; detail: string }
export interface WatchData {
  checkedAt: string | null;
  feeds: WatchFeed[];
  chat: { urgent: boolean; systems: boolean; lastSent: string | null; failingSince: string | null };
}

// ── Summaries: the daily and weekly staff report emails as pages (mirror of worker/types.ts) ──

export type SummaryProgram = "resiliency" | "service-dog" | "community";
/** 1 = since yesterday, 7 = the last 7 days. */
export type SummaryDays = 1 | 7;

/** Last recorded outreach: status, who and date. Never the note. */
export interface LastOutreach { outreachStatus: string | null; outreachBy: string | null; outreachOn: string | null }

/** A person on a summary list. label = stage, interest status or cohort, depending on the list. */
export interface SumPerson extends LastOutreach {
  personId: string | null; name: string; phone: string | null; email: string | null; label: string | null;
  on: string | null; days: number | null; possibleDuplicate: boolean; remindersDone: boolean;
}
/** One outreach record. open = follow-up can still be recorded. */
export interface SumOutreach extends SumPerson {
  outreachId: string; ref: string; reason: string; owner: string | null; overdue: boolean; open: boolean;
  details: string | null;
  /** Website and partner inquiries are Leads: no person page, so link to the Salesforce record. */
  leadUrl: string | null;
  trying: Trying | null;
}
export interface SumCohort {
  id: string; name: string; status: string; type: string | null; start: string | null; end: string | null;
  capacity: number | null; finished: boolean; enrolled: number; lapsed: number; closedRisk: number; openRisk: number; checkins: number;
}
export interface SumCheckin { personId: string | null; name: string; cohort: string; wave: string; status: string; due: string | null; overdue: boolean }
export interface SumChange { id: string; personId: string | null; name: string; change: string; on: string | null; by: string | null }
export interface SumDogApp extends LastOutreach {
  id: string; ref: string; personId: string | null; name: string; stage: string; submittedOn: string | null; days: number | null;
  fee: string; flags: number | null; resiliency: string | null; resiliencyDone: boolean | null; cohort: string | null;
}
export interface SumDogCheckin {
  id: string; dog: string; personId: string | null; name: string; phone: string | null; email: string | null;
  checkIn: string; on: string | null; reminders: number; flagged: boolean;
}
export interface SumSignup { id: string; event: string; personId: string | null; name: string; phone: string | null; email: string | null; status: string; on: string | null }
export interface SumEvent { id: string; name: string; start: string | null; end: string | null; past: boolean; confirmed: number; total: number }
export interface SumSkills { available: boolean; total: number; groups: { name: string; people: number; skills: { skill: string; count: number }[] }[] }

interface SummaryBase {
  asOf: string; days: SummaryDays; since: string | null;
  updated: Block<SumOutreach>; earlier: Block<SumOutreach>;
  /** Everyone staff couldn't reach, whenever that was: high-risk first (responders only). */
  unreached: Block<SumOutreach>;
  formErrors: Block<{ id: string; ref: string; receivedOn: string | null; form: string | null; status: string | null }>;
  /** Files saved to Salesforce without a person, or null when not known. */
  orphanFiles: number | null;
}
export interface ResiliencySummary extends SummaryBase {
  program: "resiliency";
  risk: Block<SumOutreach>; notContacted: Block<SumOutreach>;
  newInterest: Block<SumPerson>; newIntake: Block<SumPerson>; invited: Block<SumPerson>; awaiting: Block<SumPerson>;
  current: Block<SumCohort>; past: Block<SumCohort>; checkins: Block<SumCheckin>; changes: Block<SumChange>;
  newlyLapsed: number | null;
}
export interface ServiceDogSummary extends SummaryBase {
  program: "service-dog";
  newApps: Block<SumDogApp>; waiting: Block<SumOutreach>; open: Block<SumDogApp>;
  stages: { stage: string; count: number; closed: boolean }[];
  dogDone: Block<SumDogCheckin>; dogWaiting: Block<SumDogCheckin>; dogOverdue: Block<SumDogCheckin>;
  dogNotSent: Block<SumDogCheckin>; dogUpcoming: Block<SumDogCheckin>; dogReminderMax: number;
}
export interface CommunitySummary extends SummaryBase {
  program: "community";
  received: Block<SumOutreach>; waiting: Block<SumOutreach>; signups: Block<SumSignup>; events: Block<SumEvent>;
  /** Weekly only. */
  skills: SumSkills | null;
}
export type SummaryData = ResiliencySummary | ServiceDogSummary | CommunitySummary;

// ── Member side ──

/** A member's own service dog application, as the Worker sends it. */
export interface ApplicationView {
  status: "none" | "draft" | "paying" | "submitted";
  answers: Answers;
  files: { slot: string; size: number; type: string }[];
  savedOn: string | null;
  /** Marks the newest saved copy (AppWindow). */
  rev: string | null;
  sentOn: string | null;
  /** WCF has an application from them on an old form, with answers missing, and needs a new one. */
  again: boolean;
}
/** One open window of the application: a random name of its own, and the newest copy it knows. An older one saves nothing. */
export interface AppWindow { tab: string; seen: string | null }
export interface ApplicationData extends ApplicationView {
  form: FormDef;
  me: { firstName: string; lastName: string; email: string; phone: string };
  canPay: boolean;
}
/** After the card page: sent, still open to pay, closed without paying, or paid and not saved yet (listed = WCF staff have it on their list). cents = what the open card page asks. */
export interface ApplicationPay extends ApplicationView { pay: "sent" | "open" | "closed" | "stuck"; url: string | null; listed?: boolean; cents?: number }

export interface MemberSessionInfo {
  /** Whose page this is: sent back with every call (page-mark.ts). */
  page: string;
  idleSeconds: number; expiresAt: number; sampleData: boolean; noticesChanged: boolean;
  /** The version of the notices in force when the app last answered. */
  notices: string;
  /** The service dog application can be opened here. */
  applyOpen: boolean;
  /** The member community is in the app here (it may still be closed by WCF: the page says so). */
  communityOpen: boolean;
  /** The Fitness page is in the app here. */
  fitnessOpen: boolean;
  /** Blood work is in the app here (MEMBER_LABS). */
  labsOpen: boolean;
  /** The dog food guide is in the app here (DOG_FOOD). */
  foodOpen: boolean;
  /** Dogs' emergency pages are switched on (DOG_EMERGENCY). */
  tagOpen: boolean;
  /** "Book a time" is in the app here (MEMBER_BOOKING). */
  bookingOpen: boolean;
  /** Notes, questions and thoughts in the lessons are in the app here. */
  workbookOpen: boolean;
  /** The draft 3D dog lessons can be seen by handlers here: never where members are real (worker/dog-lessons.ts). */
  dogLessonsOpen: boolean;
  /** The members' shop is in the app here (it may still be closed by WCF: the page says so). */
  shopOpen: boolean;
  /** The made-up account several people use to look around (worker/shared-account.ts). */
  sharedAccount: boolean;
}
/** A device on the member's Account page: a rough name only ("Safari on iPhone"). ref works only for this member. */
export interface MemberDevice { ref: string; label: string; here: boolean; signedIn: boolean; remembered: boolean; since: string; lastActive: string }
export interface MemberPasskey { ref: string; label: string; addedOn: string; lastUsedOn: string | null }
export interface MemberPasskeys { passkeys: MemberPasskey[]; max: number }
export interface MemberHome {
  firstName: string | null;
  tracks: {
    key: "resiliency" | "k9"; label: string; steps: { label: string; done: boolean; date: string | null }[];
    stage: ResStage | DogStage | null; followUps: FollowUp[];
    /** WCF invited them to the intake check-in and it isn't handed in yet. */
    intakeOpen: boolean;
  }[];
}
export type SessionWhen = "past" | "today" | "next" | "later";
export type CheckinState = "done" | "open" | "later" | "closed";
export interface MemberClass {
  /** Tonight's class can be opened inside the app here (ZOOM_IN_APP). */
  callOpen?: boolean;
  cohort: null | {
    name: string;
    state: "planned" | "active" | "finished";
    startDate: string | null;
    endDate: string | null;
    time: string | null;
    sessions: { week: number; title: string | null; date: string; when: SessionWhen; rating: Rating | null; canRate: boolean }[];
    joinUrl: string | null;
    team: "Alpha" | "Bravo" | "Charlie" | null;
    teamChatUrl: string | null;
    zoomTestedOn: string | null;
  };
  checkins: { label: string; due: string | null; state: CheckinState }[];
  workbookUrl: string | null;
}
export interface MemberCourse { weeks: { week: number; title: string }[]; workbookUrl: string | null }
export type Rating = 1 | 2 | 3 | 4 | 5;
export interface MemberCall { waiting: boolean; askedOn: string | null; phoneEnding: string | null }
/** The last four digits of the number WCF has for them, or null. Never the whole number. */
export interface MemberPhone { phoneEnding: string | null }
export type CallAbout = "class" | "checkin" | "dog" | "other";
/** "Help near you": one VA place from VA's public facility directory. Nothing in it is about the member. */
export interface NearbyPlace {
  name: string;
  /** VA's own label, such as "VA Medical Center (VAMC)" or "Vet Center - Outstation". */
  label: string | null;
  /** Whole miles in a straight line from the middle of the ZIP code. */
  miles: number | null;
  address: { street: string; city: string; state: string; zip: string } | null;
  phone: string | null;
  /** The place's page on va.gov. */
  website: string | null;
  /** What VA says about it right now: limited hours, a notice, a temporary location, or virtual care only. Closed places are left out. */
  status: "normal" | "limited" | "notice" | "moved" | "virtual";
  statusNote: string | null;
}
export interface MemberNearby { radiusMiles: number; vetCenters: NearbyPlace[]; health: NearbyPlace[] }
export type CallWhen = "morning" | "afternoon" | "evening" | "any";
/** Other members appear as first name and last initial only ("Sam R."), with their photo if they added one. photo = a ref for /api/member/photo/of/<ref>. */
export interface MemberClassmates { classmates: { name: string; team: "Alpha" | "Bravo" | "Charlie" | null; photo: string | null }[] }
/** graduate = this member has finished; only then is the list filled. classOf = month their class began, "2026-03". */
export interface MemberGraduates { graduate: boolean; graduates: { name: string; classOf: string | null; photo: string | null }[] }

/** After the course (worker/postclass.ts). */
export interface BinderAddress { street: string; street2: string; city: string; region: string; postal: string }
export interface MemberCertificate {
  certificate: null | { name: string; cohort: string; completedOn: string | null; issuedOn: string | null };
  binder: null | { status: "needed" | "ready" | "mailed"; mailedOn: string | null; address: BinderAddress | null };
}
export interface MemberProgress {
  items: { label: string; on: string | null; result: "improved" | "steady" | "support"; improved: string[]; othersSteady: boolean }[];
}
export interface BinderRow {
  enrollmentId: string; personId: string; name: string; cohort: string | null; certificateOn: string | null;
  days: number | null; address: string[]; confirmedOn: string | null; mailedOn: string | null;
}
export interface BindersData { asOf: string; available: boolean; mailedDays: number; needed: BinderRow[]; ready: BinderRow[]; mailed: BinderRow[] }
export type BinderStaffStatus = "Address Needed" | "Ready to Mail" | "Mailed" | "Not Needed";
export type ComparisonResult = "Improved" | "Holding steady" | "Reach out";
export interface AfterCourseData {
  asOf: string;
  certificate: { available: boolean; value: null | { enrollmentId: string; cohort: string | null; certificateOn: string | null; binder: BinderStaffStatus | null; mailedOn: string | null } };
  comparisons: { available: boolean; rows: { label: string; on: string | null; result: ComparisonResult; emailedOn: string | null }[] };
}

// ── Resiliency team builder (/api/teams). Same shape as worker/types.ts. ─────
export const TEAM_NAMES = ["Alpha", "Bravo", "Charlie"] as const;
export type TeamName = (typeof TEAM_NAMES)[number];
/** Where someone stands in their team's Google Chat space (Salesforce's WCF_TeamChat). */
export type ChatState = "in" | "invited" | "waiting" | "failed" | "pending" | "removing";
export interface TeamPerson {
  /** The Program Enrollment. */
  id: string;
  personId: string;
  name: string;
  status: string;
  team: TeamName | null;
  inClass: boolean;
  own: boolean;
  movable: boolean;
  chat: ChatState | null;
}
export interface TeamsData {
  asOf: string;
  available: boolean;
  cohort: { id: string; name: string; status: string; finished: boolean; week1: string | null; placedAt: string | null; automation: boolean };
  canEdit: boolean;
  chat: { available: boolean; on: boolean };
  teams: { name: TeamName; space: boolean; url: string | null }[];
  people: TeamPerson[];
  saved?: number;
}
export interface TeamMove { id: string; from: TeamName | null; to: TeamName | null }

/** GET /api/agents: the staff member's own connected AI agents (worker/agent-oauth.ts). */
export interface AgentsData {
  mcpUrl: string;
  /** Salesforce lets this staff member connect an agent (WCF App Agent permission set). */
  allowed: boolean;
  agents: { id: string; name: string; host: string; canWrite: boolean; connectedAt: string; endsAt: string; lastUsedAt: string }[];
}

/** GET /api/agents/requests/:id: what a waiting agent asks for, shown on the allow page. */
export interface AgentRequestView {
  /** name: what the agent calls itself. verifiedHost: where its details were read from (null = name not checked). */
  agent: { name: string; verifiedHost: string | null; returnsTo: string; onThisComputer: boolean };
  asksToWrite: boolean;
  allowed: boolean;
  user: string;
  expiresIn: number;
}
