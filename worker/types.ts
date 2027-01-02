// Cloudflare bindings + shared types for the WCF web app Worker.

import type { Reminders } from "../src/lib/invites";

/** Cloudflare's rate limiting binding. */
export interface Counter {
  limit(o: { key: string; delta?: number }): Promise<{ success: boolean }>;
}

export interface Env {
  /** Counts that turn away a flood (flood.ts): one network, one network not signed in, everyone not signed in, one person. */
  NET_LIMIT?: Counter;
  DOOR_LIMIT?: Counter;
  DOOR_ALL_LIMIT?: Counter;
  PERSON_LIMIT?: Counter;
  /** D1: sign-in records, sessions, short-lived codes, storage counts and the audit log only (see migrations/). */
  DB: D1Database;
  /** Built SPA assets. */
  ASSETS: Fetcher;
  /** Salesforce login host: https://test.salesforce.com (sandbox) or https://login.salesforce.com. */
  SF_LOGIN_URL: string;
  /** Human label for the org the app is pointed at, shown in the header. */
  SF_ORG_LABEL: string;
  /** WCF's 15- or 18-char org id: staff from any other org are refused. Blank = SF_MEMBER_URL's address decides. With neither, nobody signs in. */
  SF_ORG_ID?: string;
  /** External Client App consumer key/secret. Secrets, never committed. */
  SF_CLIENT_ID: string;
  SF_CLIENT_SECRET: string;
  /** base64 32-byte AES-GCM key used to encrypt Salesforce tokens at rest. */
  TOKEN_ENC_KEY: string;
  /** "1" = serve built-in sample data (localhost only). */
  DEV_MOCK?: string;
  /** With DEV_MOCK: see the sample app as someone on this track ("resiliency", "k9" or "community"). */
  DEV_MOCK_TRACK?: string;
  /**
   * The website shop, through WCF's own add-on on the site (shop.ts), for Store orders and the Development page.
   * WC_URL is the site's address (a var); SHOP_ORDERS_KEY is the key WCF's admin makes there (a secret). Without both
   * the pages say "not connected".
   */
  WC_URL?: string;
  SHOP_ORDERS_KEY?: string;
  /** WCF's ShipStation API (V2) key, a secret, for shipping labels on Store orders (shipstation.ts). It can spend postage. Unset = labels are made in ShipStation. */
  SHIPSTATION_KEY?: string;
  /** The key to the website's other add-on: products, and the members' shop (shop-control.ts). A secret WCF's admin makes there. */
  SHOP_PRODUCTS_KEY?: string;
  /** "1" = the members' shop is in the app. It still stays closed until an administrator opens it on the website. */
  MEMBER_SHOP?: string;
  /**
   * WCF's own Intuit app (worker/quickbooks.ts). Secrets. The first pair is its production keys, for WCF's real books:
   * the Spending page reads them, and Stripe entries go there when BOOKS_WRITE is "real" (books-post.ts). The TEST pair is
   * the same app's development keys, for Intuit's practice company. Without a pair, its page says it isn't set up.
   */
  QBO_CLIENT_ID?: string;
  QBO_CLIENT_SECRET?: string;
  QBO_TEST_CLIENT_ID?: string;
  QBO_TEST_CLIENT_SECRET?: string;
  /**
   * Ads and website results (worker/marketing.ts). Each source says "not connected" until its own settings are here.
   * GOOGLE_REPORTS_KEY (secret) is a Google service account's key file, as JSON, for an account with view-only access.
   * META_ADS_TOKEN (secret) is a Meta system user's token with ads_read only. The rest are account numbers, digits only,
   * kept with the secrets in Cloudflare: the Analytics property, the paid and Ad Grant accounts, and the manager account if there is one.
   */
  GOOGLE_REPORTS_KEY?: string;
  GA_PROPERTY?: string;
  GOOGLE_ADS_ACCOUNT?: string;
  GOOGLE_GRANT_ACCOUNT?: string;
  GOOGLE_ADS_MANAGER?: string;
  META_ADS_TOKEN?: string;
  META_ADS_ACCOUNT?: string;
  /**
   * Social messages (worker/social-hook.ts). "1" = messages to WCF's Facebook Page and Instagram account come in at /hooks/meta. The
   * secrets are WCF's own Meta app's: its app secret, the words typed for Meta's check of the address, and a Page access token. The two
   * account numbers are kept with the secrets. META_HUMAN_AGENT "1" = Meta has allowed answers by a person for 7 days instead of 24 hours.
   */
  SOCIAL_INBOX?: string;
  META_HUMAN_AGENT?: string;
  META_APP_SECRET?: string;
  META_VERIFY_TOKEN?: string;
  META_PAGE_TOKEN?: string;
  META_PAGE_ID?: string;
  META_IG_ID?: string;

  // ── Member side. Without MEMBER_KEY the member routes answer "not set up yet". ──
  /** base64 32-byte key for the email, code and password hashes. Changing it ends every member account. */
  MEMBER_KEY?: string;
  /** The Salesforce user members' own data is read through (client credentials). */
  SF_MEMBER_URL?: string;
  SF_MEMBER_CLIENT_ID?: string;
  SF_MEMBER_CLIENT_SECRET?: string;
  /** The application fee. Secret, never committed. A live key is refused unless STRIPE_LIVE is "1". */
  STRIPE_KEY?: string;
  STRIPE_LIVE?: string;
  /** Stripe to QuickBooks (worker/books-post.ts): "practice", "real" for WCF's real books, or anything else for off. */
  BOOKS_WRITE?: string;
  /** A restricted Stripe key that can only read. Secret, never committed. An ordinary secret key is refused. */
  BOOKS_STRIPE_KEY?: string;
  /** QuickBooks' id for each account, as JSON: gift, puppy, dogFee, store, event, training, unsorted, fees, holding, bank. The practice company's. */
  BOOKS_ACCOUNTS?: string;
  /** The same for WCF's real books. Their start is in the code (REAL_FROM). */
  BOOKS_REAL_ACCOUNTS?: string;
  /** Practice only. Unix seconds: Stripe lines from this moment on. Just after a payout that left nothing behind. */
  BOOKS_FROM?: string;
  /** "1" = send the account email when a new interest form arrives. */
  INTEREST_INVITES?: string;
  /** "1" sends the daily reminder to people who were invited and have no account yet (invite-reminders.ts). A day ("2027-01-05") sends it from that day on. */
  INVITE_REMINDERS?: string;
  /** "1" = members can open the service dog application. Only once WCF_MemberApplication and its fields are in that org. */
  MEMBER_APPLY?: string;
  /**
   * "1" = the member community is in the app (worker/forum.ts). Only once WCF_Forum, WCF_MemberForum, WCF_AppForum and
   * their objects are in that org. It still stays closed to members until a WCF super admin opens it.
   */
  MEMBER_COMMUNITY?: string;
  /**
   * "1" = after "Log in with Salesforce" each person signs in with their own last name and PIN (worker/staff-profiles.ts). Needs MEMBER_KEY.
   */
  STAFF_PROFILES?: string;
  /** "1" = "Health studies" on the Community page: new studies from PubMed, by themselves (worker/health-studies.ts). */
  HEALTH_STUDIES?: string;
  /** The address PubMed can write to if the app asks too much of it. Its rules ask for one. Set by WCF, never in this repo. */
  PUBMED_CONTACT?: string;
  /** Secret, optional: WCF's free PubMed key. Without one PubMed counts requests by network address, which a Worker shares with others. */
  PUBMED_KEY?: string;
  /** "1" = members can book a call with WCF (worker/member-booking.ts). Only once WCF_Bookings, WCF_MemberBookings, WCF_AppBookings and their three objects are in that org. */
  MEMBER_BOOKING?: string;
  /** "1" = the emails about a booked time go out (worker/booking-mail.ts). They reach real people: only with Seth's yes. */
  BOOKING_MAIL?: string;
  /** "1" = the member's Fitness page is in the app (worker/fitness.ts). Only once WCF_MemberFitness, WCF_MemberWorkouts, WCF_AppFitness and their objects are in that org. */
  MEMBER_FITNESS?: string;
  /** "1" = members can keep their blood work in the app (worker/labs.ts). Only once WCF_Labs, WCF_MemberLabs, WCF_AppLabs and their two objects are in that org. */
  MEMBER_LABS?: string;
  /** "1" = dog handlers see the dog food guide with its barcode lookup (worker/dog-food.ts). Not in Production until a vet has read it. */
  DOG_FOOD?: string;
  /** "1" = dogs' emergency pages, opened by the code on a vest patch (worker/dog-tag.ts). Only once WCF_MemberDogTag and WCF_Dog_Emergency__c are in that org. */
  DOG_EMERGENCY?: string;
  /** "1" = members can write in the lessons (worker/workbook.ts). Only once WCF_Workbook, WCF_MemberWorkbook, WCF_AppWorkbook and their objects are in that org. */
  MEMBER_WORKBOOK?: string;
  /** "1" = board members whose seat the Secretary opened have their own pages, /member/board. Not before Seth says who gets one. */
  BOARD_ACCOUNTS?: string;
  /** "1" = the board may act without a meeting, by every voting director's signature. Counsel checks the bylaws first. */
  BOARD_WRITTEN_CONSENT?: string;
  /** "1" = the Zoom class can open inside the app (worker/class-call.ts). The dev site only until Seth says otherwise. Needs both keys below. */
  ZOOM_IN_APP?: string;
  /** The client id and secret of WCF's Zoom app that has the Meeting SDK switched on. Secrets, not vars. */
  ZOOM_SDK_KEY?: string;
  ZOOM_SDK_SECRET?: string;
  /** "1" = "Since you started" shows on the Check-in page (worker/postclass.ts). Only once a clinical reviewer has signed off on the comparison. */
  MEMBER_PROGRESS?: string;
  /** Where members email a workout they want added to Fitness: WCF Admin. Set in wrangler.local.jsonc, never committed. Unset = WCF's info address. */
  WORKOUT_MAIL?: string;
  /** The Contact Ids of the made-up members whose sign-ins are shared, commas between them, on a sandbox only (worker/shared-account.ts). A secret, not a var. */
  SHARED_MEMBER?: string;
  /**
   * "1" = anyone can create a volunteer or donor account at /signup with a code emailed to them (worker/signup.ts; Seth, Dec 23
   * 2026). Only once WCF_MemberSignup and WCF_MemberEvents are in that org. While real email is on, it also needs Turnstile.
   */
  SUPPORTER_SIGNUP?: string;
  /**
   * WCF's donation forms for sponsoring a dog, and for an event or item: the form's address ending in its hidden sponsor
   * field ("https://warriorschoice.tfaforms.net/f/donate?tfa_1="). Unset = donors see how to email WCF instead of a button.
   * Only once that form has the field and saves it to Salesforce (WCF_Donation__c.Sponsor_Code__c).
   */
  SPONSOR_FORM_DOG?: string;
  SPONSOR_FORM_OTHER?: string;
  /** "send" = real email to MAIL_ALLOW. "admin" = real email to STAFF_ALERT_TO and nobody else. Anything else keeps emails in the encrypted outbox. */
  MAIL_MODE?: string;
  /** Comma-separated addresses that may get real email. "*" = anyone (Production only). */
  MAIL_ALLOW?: string;
  MAIL_FROM?: string;
  /** Sending through Google as the info address (worker/google-mail.ts): the Google app's keys. Secrets, never committed. */
  GOOGLE_MAIL_CLIENT_ID?: string;
  GOOGLE_MAIL_CLIENT_SECRET?: string;
  /** The program addresses, as JSON: resiliency, k9, community, admin. A secret, never committed. One left out uses the info address. */
  MAIL_SENDERS?: string;
  /** The app's own address, for links in emails (never taken from the request). */
  APP_ORIGIN?: string;
  /** Cloudflare Email Service. Present only once the domain is set up for it. */
  EMAIL?: SendEmail;
  /** R2: dog handlers' training photos and videos (Seth, Dec 21 2026). Receipts and dog records go to Salesforce Files. */
  MEDIA?: R2Bucket;
  /** This copy's part of Cloudflare's free storage, in percent (worker/storage-budget.ts). */
  MEDIA_SHARE?: string;
  /** Where storage alerts go (WCF's admin mailbox). Set in wrangler.local.jsonc, never committed. */
  STAFF_ALERT_TO?: string;
  /** USPS developer app (free) for the binder address check. Secrets; without them the check says "not set up". */
  USPS_CLIENT_ID?: string;
  USPS_CLIENT_SECRET?: string;
  /**
   * "1" = board directors may use the board area with their own Salesforce sign-in (leadership review, Dec 21 2026: only once
   * board-only permissions and licenses are verified). Off by default: until then only the Secretary, Chair and staff
   * responder use it, and each director's own access must also pass the Secretary's check in Salesforce.
   */
  BOARD_DIRECTOR_SIGNIN?: string;
  /**
   * Google Chat incoming webhook addresses (secrets: each holds the space's token). URGENT = the small safety-only space
   * (lead, deputy, responders; Seth, Dec 21 2026) for high-risk, call-request and community notices. SYSTEMS = optional space for
   * the watchdog. Unset = no Chat notices of that kind (the watchdog still emails STAFF_ALERT_TO).
   */
  CHAT_URGENT_WEBHOOK?: string;
  CHAT_SYSTEMS_WEBHOOK?: string;
  /** "Help near you" (nearby.ts): WCF's free key for VA's facility directory, from developer.va.gov. A secret. */
  VA_API_KEY?: string;
  /** VA's facility directory. Empty = production; a sandbox key needs https://sandbox-api.va.gov/services/va_facilities/v1. */
  VA_FACILITIES_URL?: string;
  /**
   * Cloudflare Turnstile bot check on creating an account and choosing a new password (worker/turnstile.ts).
   * Off until both are set. The site key is public (every browser sees it); the secret is a Worker secret.
   */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /**
   * "1" = staff with the WCF App Agent permission set may connect their own AI agent to the dashboard (/mcp).
   * Anything else switches it off at once, connections already made included.
   */
  AGENTS?: string;

  // ── Website events (worker/wordpress.ts). Without all of these the Website events page says "not set up". ──
  /** The website, https://warriorschoice.org. */
  WP_SITE?: string;
  /** The WordPress user the app signs in as, and its application password. Secrets, set by WCF's admin. */
  WP_USER?: string;
  WP_APP_PASSWORD?: string;
  /** WordPress block ids of the upcoming, past and held-back event lists. Private test blocks until go-live. */
  WP_EVENTS_UPCOMING?: string;
  WP_EVENTS_PAST?: string;
  WP_EVENTS_HELD?: string;
  /** "1" lets the app change the website's published event lists. Only with Seth's go, at the app's go-live. */
  WP_EVENTS_LIVE?: string;
}

export { NOTICE_VERSION } from "../src/legal/version";
import type { DogStage, FollowUp, ResStage } from "../src/lib/journey";
import type { Trying } from "../src/lib/trying";
import type { ReferenceCounts } from "../src/lib/dog-review";

export interface MemberSession {
  idHash: string;
  memberId: string;
  /** The only Salesforce Contact this session can ever read. */
  contactId: string;
  createdAt: number;
  /** When its 30 quiet minutes last began, as the database has it: noted once a minute at most, so up to a minute before the call. */
  seenAt: number;
  /** The version of the notices this member last accepted. */
  noticeVersion: string;
  /** About how many requests this account has made today (member-store.ts countDay). */
  today: number;
  /** What that count is kept under: the account's scrambled email address, as the privacy notice says. */
  countKey: string;
}

export interface MemberVars {
  member: MemberSession;
}

/**
 * The member's own home page: plain steps only. Never notes, flags, scores or staff names.
 * stage is where the journey bar puts them (src/lib/journey.ts); followUps are the 30-day and 60-day check-ins (Resiliency only).
 */
export interface MemberHome {
  firstName: string | null;
  tracks: {
    key: "resiliency" | "k9"; label: string; steps: { label: string; done: boolean; date: string | null }[];
    stage: ResStage | DogStage | null; followUps: FollowUp[];
    /** WCF invited them to the intake check-in and it isn't handed in yet. */
    intakeOpen: boolean;
  }[];
}

/** Where a session sits against today (Eastern time, WCF's working day). */
export type SessionWhen = "past" | "today" | "next" | "later";
export type CheckinState = "done" | "open" | "later" | "closed";

/**
 * The member's own class. Never the facilitator (a staff name) or anyone else's link. Classmates come separately
 * (MemberClassmates), by name only; their own attendance comes separately too (MemberAttendance, attendance-types.ts).
 * cohort is null when they aren't in a class yet (or were withdrawn: that reads like a decline, so it isn't shown).
 */
export interface MemberClass {
  /** Tonight's class can be opened inside the app here (ZOOM_IN_APP). */
  callOpen?: boolean;
  cohort: null | {
    name: string;
    state: "planned" | "active" | "finished";
    startDate: string | null;
    endDate: string | null;
    /** "7:00 to 8:30 PM ET" */
    time: string | null;
    /**
     * rating: their own one-tap rating of that session (1 Poor to 5 Excellent), or null.
     * canRate: the session has ended and it is no more than RATE_DAYS days ago.
     */
    sessions: { week: number; title: string | null; date: string; when: SessionWhen; rating: Rating | null; canRate: boolean }[];
    /** Their own Zoom registration link, only ever on zoom.us. */
    joinUrl: string | null;
    team: "Alpha" | "Bravo" | "Charlie" | null;
    /** Their own team's Google Chat space, only ever on Google Chat. */
    teamChatUrl: string | null;
    /** The day they said Zoom's test meeting worked for them ("Test your Zoom"), or null. */
    zoomTestedOn: string | null;
  };
  checkins: { label: string; due: string | null; state: CheckinState }[];
  workbookUrl: string | null;
}

/** Same scale and words as the Session Feedback form (Form 18): 1 Poor, 2 Fair, 3 Good, 4 Very good, 5 Excellent. */
export type Rating = 1 | 2 | 3 | 4 | 5;

/** "Ask WCF to call me": whether a request is still waiting, and the last four digits of the number on their record. */
export interface MemberCall {
  waiting: boolean;
  askedOn: string | null;
  phoneEnding: string | null;
}
export const CALL_ABOUT = ["class", "checkin", "dog", "other"] as const;
export const CALL_WHEN = ["morning", "afternoon", "evening", "any"] as const;

/** The course itself: the same for every member. */
export interface MemberCourse {
  weeks: { week: number; title: string }[];
  workbookUrl: string | null;
}

/** Another member, as other members see them: first name and last initial ("Sam R."), nothing else that identifies. */
export type MemberName = string;

/**
 * A listed person's profile photo: a sealed ref the member's browser asks /api/member/photo/of/<ref> with, made for
 * that member alone. null = no photo. (Inside the Worker, before the list is sent, it is the photo's File Id.)
 */
export type PhotoRef = string | null;

/** The rest of the member's current class. Empty when they aren't in one. */
export interface MemberClassmates {
  classmates: { name: MemberName; team: "Alpha" | "Bravo" | "Charlie" | null; photo: PhotoRef }[];
}

/** Everyone else who has finished the course, shown only once this member has (graduate: true). */
export interface MemberGraduates {
  graduate: boolean;
  /** classOf = the month their class began, "2026-03". */
  graduates: { name: MemberName; classOf: string | null; photo: PhotoRef }[];
}

/** A mailing address for the printed binder, as the member types it. region = two-letter state or territory. */
export interface BinderAddress { street: string; street2: string; city: string; region: string; postal: string }

/**
 * The member's own Certificate of Recognition once WCF has issued it, and where their printed binder stands.
 * Their own address shows only while it can still change (not once the binder is mailed).
 */
export interface MemberCertificate {
  certificate: null | { name: string; cohort: string; completedOn: string | null; issuedOn: string | null };
  binder: null | { status: "needed" | "ready" | "mailed"; mailedOn: string | null; address: BinderAddress | null };
}

/**
 * Each later check-in against the one they gave when they started (WCF_BaselineComparison): the areas that improved,
 * or "steady" / "support" for the supportive wording. Never a score, never an area that moved the wrong way.
 */
export interface MemberProgress {
  items: { label: string; on: string | null; result: "improved" | "steady" | "support"; improved: string[]; othersSteady: boolean }[];
}

/** Staff: printed binders waiting for an address, ready to mail (with the address), or mailed lately. */
export interface BinderRow {
  enrollmentId: string; personId: string; name: string; cohort: string | null; certificateOn: string | null;
  /** Needed: days since the certificate went out. */
  days: number | null;
  /** Ready: the envelope lines and when the person confirmed them. */
  address: string[]; confirmedOn: string | null;
  /** Mailed: the day it went out. */
  mailedOn: string | null;
}
export interface BindersData { asOf: string; available: boolean; mailedDays: number; needed: BinderRow[]; ready: BinderRow[]; mailed: BinderRow[] }
export type BinderStaffStatus = "Address Needed" | "Ready to Mail" | "Mailed" | "Not Needed";
export type ComparisonResult = "Improved" | "Holding steady" | "Reach out";
/** Staff: one person's certificate and binder, and each check-in's comparison with their start (the category only). */
export interface AfterCourseData {
  asOf: string;
  certificate: { available: boolean; value: null | { enrollmentId: string; cohort: string | null; certificateOn: string | null; binder: BinderStaffStatus | null; mailedOn: string | null } };
  comparisons: { available: boolean; rows: { label: string; on: string | null; result: ComparisonResult; emailedOn: string | null }[] };
}

/** What staff see about a person's app account. */
export interface AccountStatus {
  state: "none" | "invited" | "review" | "active";
  since: string | null;
  lastSignIn: string | null;
  codeExpires: string | null;
  reason: string | null;
  /** Waiting for approval: an interest form, or their own sign-up with the name they typed. */
  from: "form" | "signup" | null;
  typedName: string | null;
  /** Invited, and no account yet: the daily reminders (invite-reminders.ts). */
  reminders: Reminders | null;
}
/** An email held in the outbox while real sending is off. Admins only. */
export interface OutboxMail { id: number; at: string; to: string; subject: string; text: string }
/** from: an interest form, or someone signing up by themselves (then typedName is the name they gave). */
export interface ReviewRow { id: string; personId: string; name: string | null; reason: string; at: string; from: "form" | "signup"; typedName: string | null }

export interface StaffSession {
  /** The browser session's id hash, or a connected agent's id (agentGrant). */
  idHash: string;
  /** True when this is a staff member's connected AI agent (agent-store.ts), not their browser. */
  agentGrant?: boolean;
  sfUserId: string;
  sfOrgId: string;
  /** The person using it: their profile's name, or the login's when nobody has given a PIN (or profiles are off). */
  displayName: string;
  /** The person using a shared login (staff_profiles). Salesforce never gets it. */
  profileId?: string | null;
  /** Their own participant record, when a super admin linked it: closed to them (own-record.ts). */
  ownContact?: string | null;
  /** The Salesforce login's own name. */
  loginName?: string;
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
  phone: string | null;          // how to reach them, when this staff member's Salesforce access includes it
  email: string | null;
  /** Where they stand when staff couldn't reach them; null when they aren't in that group. */
  trying: Trying | null;
  /** The outreach volunteer who has this inquiry now, by name (src/lib/volunteer-outreach.ts). */
  withVolunteer: string | null;
}

export interface Tile {
  key: string;
  label: string;
  count: number;
  hint: string;            // how the number is counted
  filter: string;          // My Work filter the tile opens
}

/**
 * Safety roles (WCF_AppSafety). Names only. `flags`: this user has a response duty and sees high-risk follow-ups;
 * `scores`: this user is the approved score viewer.
 */
export interface SafetyInfo {
  lead: string | null;
  deputy: string | null;
  flags: boolean;
  scores: boolean;
}

export interface HomeData {
  asOf: string;
  tiles: Tile[];
  work: WorkItem[];
  safety: SafetyInfo;
}

export interface WorkData {
  asOf: string;
  items: WorkItem[];
  /** How many the list left out because it is so long (at least that many). */
  more: number;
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
  trying: Trying | null;
  withVolunteer: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  followUpOn: string | null;
  /** What they wrote when they asked WCF to call them ("Ask WCF to call me"). Never in a list, an email or an agent's answer. */
  memberNote: string | null;
}

/** Someone work can be assigned to: an active user with the WCF App permission set. */
export interface StaffMember {
  id: string;
  name: string;
  me: boolean;
  /** May take a high-risk or check-in follow-up (holds a safety role). */
  responder: boolean;
  role: "lead" | "deputy" | null;
  /** The track they are on: they can only take that track's follow-ups (a class facilitator takes none). */
  track: Track | "facilitator" | null;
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
    /** Whether they have a profile photo (GET /api/person/:id/photo). */
    photo: boolean;
  };
  tracks: PersonTrack[];
  outreach: OutreachEntry[];
  salesforceUrl: string;
  /** The signed-in user is the approved score viewer: the page offers "Show scores" (each view is logged). */
  canViewScores: boolean;
  /** The person's member account in this app (added by the Worker, not Salesforce). */
  account?: AccountStatus;
}

export const WORK_FILTERS = ["all", "mine", "unassigned", "overdue", "risk", "interest", "calls", "k9", "community", "unreached"] as const;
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

/** For staff members' agents only (agent-tools.ts). The Participants page has its own list (participants.ts). */
export interface IntakeData {
  asOf: string;
  recentDays: number;
  newInterest: Block<PersonRow>;
  invited: Block<PersonRow>;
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
  /** One-tap session ratings from the app: average per week (1 to 5) and how many. Anonymous. */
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
  /** Why it was closed in the app, when it was. Never the note. */
  why: "resolved" | "unreached" | "deleted" | null;
}

export interface K9Data {
  asOf: string;
  available: boolean;
  outreachAvailable: boolean;
  total: number;
  stages: { stage: string; count: number; closed: boolean }[];
  open: DogApp[];
  /** Decided or closed ones, so a closed one can be found and put back. */
  closed: DogApp[];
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
  /** Emails held because real sending is off. Admins only; null when the app sends real email. */
  outbox?: OutboxMail[] | null;
  /** The hourly watchdog's last look, and whether Google Chat notices are set up. Admins only. */
  watch?: WatchData | null;
}

/** ok; quiet = something expected didn't come; problem = failed, stuck or late; idle = nothing expected; unknown = couldn't tell. */
export const FEED_STATES = ["ok", "quiet", "problem", "idle", "unknown"] as const;
export type FeedState = (typeof FEED_STATES)[number];
export interface WatchFeed { key: string; label: string; state: FeedState; last: string | null; detail: string }
export interface WatchData {
  /** When the watchdog last looked (null = not yet). */
  checkedAt: string | null;
  feeds: WatchFeed[];
  chat: { urgent: boolean; systems: boolean; lastSent: string | null; failingSince: string | null };
}

// ── Summaries: the daily and weekly staff report emails as pages (Apex class WCF_AppReports) ──

export const SUMMARY_PROGRAMS = ["resiliency", "service-dog", "community"] as const;
export type SummaryProgram = (typeof SUMMARY_PROGRAMS)[number];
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

// ── Assessment scores: the approved score viewer only (A.J.'s review, Dec 21 2026) ──
// Totals and Salesforce's own category, one person at a time. Never the answers, never notes, no export.

/** Key, plain name (the results letters' names) and instrument, in the order shown. */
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

export interface ScoreValue {
  value: number | null;
  category: string | null;
}

export interface ScoreRow {
  ref: string;
  wave: string;
  on: string | null;                                  // YYYY-MM-DD
  measures: Partial<Record<ScoreKey, ScoreValue>>;
}

export interface ScoresData {
  asOf: string;
  person: { id: string; name: string };
  rows: ScoreRow[];
}

// ── Resiliency team builder (/api/teams, teams.ts) ───────────────────────────
export const TEAM_NAMES = ["Alpha", "Bravo", "Charlie"] as const;
export type TeamName = (typeof TEAM_NAMES)[number];
/**
 * Where someone stands in their team's Google Chat space (Salesforce's WCF_TeamChat): in it, invited (must accept),
 * waiting for them to make a Google account, could not be added, being added at the next run, or being taken out.
 */
export const CHAT_STATES = ["in", "invited", "waiting", "failed", "pending", "removing"] as const;
export type ChatState = (typeof CHAT_STATES)[number];
export interface TeamPerson {
  /** The Program Enrollment. */
  id: string;
  personId: string;
  name: string;
  status: string;
  team: TeamName | null;
  /** Enrolled or Active. Someone who has left but is still on a team can only be taken off it. */
  inClass: boolean;
  /** The signed-in staff member's own enrollment: shown, never moved by them. */
  own: boolean;
  movable: boolean;
  /** null when Salesforce's Google Chat step is off, or this person isn't on a team. */
  chat: ChatState | null;
}
export interface TeamsData {
  asOf: string;
  available: boolean;
  cohort: {
    id: string; name: string; status: string; finished: boolean;
    /** The Week 1 date: halfway through it Salesforce places everyone who has joined the Zoom on the smallest team. */
    week1: string | null;
    /** When that Week 1 placement ran. */
    placedAt: string | null;
    /** Automation Enabled on the cohort: the hourly run looks after its Google Chat spaces. */
    automation: boolean;
  };
  canEdit: boolean;
  chat: { available: boolean; on: boolean };
  teams: { name: TeamName; space: boolean; url: string | null }[];
  people: TeamPerson[];
  /** After a save: how many enrollments changed. */
  saved?: number;
}
export interface TeamMove { id: string; from: TeamName | null; to: TeamName | null }
