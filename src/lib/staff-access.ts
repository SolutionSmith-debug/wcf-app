// Staff access: super admins give and take away the app's own roles for other staff (Seth, Dec 22 2026).
// Shared by the Worker (worker/staff-access.ts) and the page. Each role is one Salesforce permission set; the list, and
// every rule below, is enforced in Salesforce by the Apex class WCF_AppAccess. Here they only explain a choice first.

export const AREAS = {
  start: "Getting in",
  programs: "Programs and events",
  safety: "Safety and scores",
  admin: "Money, reports and approvals",
  board: "Board review",
  super: "Super admin",
} as const;
export type Area = keyof typeof AREAS;

interface RoleInfo {
  title: string;
  /** What it lets someone do, in one or two plain sentences. */
  what: string;
  area: Area;
  /** Opens something private or powerful: the page says so, asks who approved it, and WCF's admin mailbox is told. */
  sensitive?: true;
  /** One person at a time. */
  single?: true;
  /** Never held together with this one. */
  notWith?: string;
}

export const APP_ROLE = "WCF_App_User";
export const AGENT_ROLE = "WCF_App_Agent";
export const SUPER_ROLE = "WCF_Super_Admin";

/** By permission set name, in the order shown. Keep in step with WCF_AppAccess.ROLES. */
export const ROLES = {
  WCF_App_User: { title: "App sign-in", what: "Sign in to this app. Everyone who uses it needs this first.", area: "start" },
  WCF_Checkin_Staff: { title: "Check-ins", what: "Edit the wording members read in check-ins, and see check-ins that failed to save.", area: "programs" },
  WCF_Weekly_Checks_Staff: { title: "Weekly checks", what: "Edit and approve the questions after each Resiliency session, and see each participant's weekly check scores and answers. Course quizzes only, never assessment scores.", area: "programs", sensitive: true },
  WCF_Training_Staff: { title: "Handler training", what: "Mark handlers' written answers, open a module early, and keep the modules and questions up to date.", area: "programs" },
  WCF_Handler_Uploads: { title: "Handler uploads", what: "See what dog handlers send in (photos, videos, receipts, dog records) and mark it seen.", area: "programs" },
  WCF_Volunteer_Staff: { title: "Event check-in and volunteers", what: "Check volunteers in and out at events, see who signed up for what, record hours, find volunteers by skill, and read and write notes on how each person did.", area: "programs" },
  WCF_Website_Events: { title: "Website events", what: "Post, change and take down events on warriorschoice.org.", area: "programs" },
  WCF_Store_Orders: { title: "Store orders", what: "Follow website shop orders from paid to shipped and mark ornaments printed. Shows the name and city an order ships to.", area: "programs" },
  WCF_Participant_Progress: { title: "Participant progress", what: "See how check-in scores change on average, for everyone and by cohort. Never one person's scores, and nothing for fewer than 5 people.", area: "programs", sensitive: true },
  WCF_Community_Moderator: { title: "Community moderator", what: "Read members' community posts with their names, show or take down a post, and post as WCF. Members can only post while someone holds this. WCF decides who.", area: "programs", sensitive: true },
  WCF_Service_Dog_Health: { title: "Service dog health answers", what: "Read the health and disability answers and family contacts on service dog applications. For the service dog team only.", area: "programs", sensitive: true },
  WCF_Development: { title: "Development", what: "See gifts, donors, grants and the donor map, make giving histories, say which payments are gifts, and work through thank-yous.", area: "admin", sensitive: true },
  WCF_Donor_Pages: { title: "Donor pages", what: "Publish what donors read: where the money goes, and the dogs, events and items they can sponsor. Shows totals only, never who gave. Figures need a named approval.", area: "admin", sensitive: true },
  WCF_App_Agent: { title: "Connect an AI agent", what: "Connect their own AI agent to this app. It sees what they see, minus scores and safety follow-ups, and what it reads goes to that agent's company.", area: "admin", sensitive: true },
  WCF_Safety_Lead: { title: "Safety lead", what: "New high-risk follow-ups go to this person. Shows the flag only, never scores.", area: "safety", sensitive: true, single: true, notWith: "WCF_Safety_Deputy" },
  WCF_Safety_Deputy: { title: "Safety deputy", what: "Gets high-risk follow-ups when there is no lead, and any not contacted within 24 hours. Shows the flag only, never scores.", area: "safety", sensitive: true, single: true, notWith: "WCF_Safety_Lead" },
  WCF_Safety_Responder: { title: "Safety responder", what: "See and work high-risk follow-ups. Shows the flag only, never scores. Not for K9, marketing, finance or board accounts.", area: "safety", sensitive: true },
  WCF_Score_Viewer: { title: "Score viewer", what: "See assessment score totals, one person at a time. Every look is logged. WCF approved this for one person: anyone else needs a written need and their own approval.", area: "safety", sensitive: true },
  WCF_Spending_Admin: { title: "Spending", what: "See the money WCF received (totals only) and everyone's logged time, and see and set what each person's hour costs. That shows pay, so keep it to very few people.", area: "admin", sensitive: true },
  WCF_Alerts_Admin: { title: "Alerts and reports settings", what: "Choose which alerts staff get and who receives the report emails.", area: "admin", sensitive: true },
  WCF_Approvals_Admin: { title: "Approvals table", what: "Keep the table of who approves each kind of staff request. Set by WCF leadership.", area: "admin", sensitive: true },
  WCF_Board_Secretary: { title: "Board Secretary", what: "Keep the roster and register, issue and close board reviews, and record outcomes.", area: "board", sensitive: true, notWith: "WCF_Board_Chair" },
  WCF_Board_Chair: { title: "Board Chair", what: "Read every review, note and conflict disclosure, and sign off the release check.", area: "board", sensitive: true, notWith: "WCF_Board_Secretary" },
  WCF_Board_Responder: { title: "Board staff contact", what: "Answer directors' questions on the reviews shared with them.", area: "board", sensitive: true },
  WCF_Super_Admin: { title: "Super admin", what: "Use this page: give and take away these roles for other staff. It shows no scores, flags or pay costs by itself.", area: "super", sensitive: true },
} as const satisfies Record<string, RoleInfo>;
export type RoleName = keyof typeof ROLES;
export const ROLE_NAMES = Object.keys(ROLES) as RoleName[];
export const isRole = (x: unknown): x is RoleName => typeof x === "string" && Object.hasOwn(ROLES, x);
export const roleInfo = (r: RoleName): RoleInfo => ROLES[r];

export const REASON_MIN = 10;
export const REASON_MAX = 500;

export interface HeldRole {
  name: RoleName;
  /** The Salesforce permission set group it comes through; null when it was given by itself and can be taken away here. */
  via: string | null;
}
export interface StaffPerson {
  userId: string;
  name: string;
  title: string | null;
  profile: string | null;
  active: boolean;
  lastLogin: string | null;
  /** Their Salesforce profile can change anything in Salesforce Setup, whatever roles they hold here. */
  sfAdmin: boolean;
  roles: HeldRole[];
}
export type ChangeStatus = "Started" | "Done" | "Refused" | "Failed";
export interface AccessChange {
  ref: string;
  on: string | null;
  by: string | null;
  person: string | null;
  role: RoleName | null;
  give: boolean;
  reason: string | null;
  status: ChangeStatus;
  result: string | null;
}
export interface StaffAccessData {
  asOf: string;
  /** The signed-in super admin: their own row can't be changed. */
  me: string;
  /** Roles that can't be given: not set up in this Salesforce org, or changed there to carry an admin power. */
  notReady: RoleName[];
  people: StaffPerson[];
  /** Newest first, at most 50. */
  changes: AccessChange[];
}
export interface ChangeAnswer {
  ok: true;
  /** Roles that went with app sign-in. */
  also: RoleName[];
  /** The page as it stands now, or null when Salesforce didn't send it again. */
  data: StaffAccessData | null;
}

/** Every rule Salesforce can stop a change with. */
export const REFUSALS = {
  own_access: "Nobody can change their own access. Ask another super admin.",
  bad_person: "That isn't a staff account, so it can't be changed here.",
  person_off: "This person's Salesforce user is switched off. Switch it on in Salesforce first.",
  role_missing: "This role isn't set up in Salesforce yet.",
  role_has_power: "Someone added a Salesforce admin power to this role, so it can't be given from here. Ask a Salesforce admin to take that power off it.",
  needs_app: "Give app sign-in first.",
  no_change: "That was already done. The page now shows how things stand.",
  via_group: "This role comes through a permission set group. Change it in Salesforce Setup.",
  one_person: "Only one person holds this role at a time. Take it away from them first.",
  role_conflict: "The same person can't hold both of these roles, because each one checks the other.",
  change_gone: "That took too long to save, so nothing was changed. Try again.",
  busy: "Another super admin is making a change right now. Try again in a moment.",
  sf_refused: "Salesforce refused this. Most often the person's Salesforce license doesn't allow the role. The reason is in the list of changes below.",
  bad_reason: `Say why in ${REASON_MIN} to ${REASON_MAX} characters.`,
} as const;
export type Refusal = keyof typeof REFUSALS;
export const isRefusal = (x: unknown): x is Refusal => typeof x === "string" && Object.hasOwn(REFUSALS, x);

export const holds = (p: StaffPerson, r: RoleName): boolean => p.roles.some((h) => h.name === r);
/** Switched-on staff who hold a role. */
export const holders = (d: StaffAccessData, r: RoleName): StaffPerson[] => d.people.filter((p) => p.active && holds(p, r));

/** Why a change can't be made, worked out before asking. The same rules, in the same order, as WCF_AppAccess.blocked. */
export function whyNot(d: StaffAccessData, p: StaffPerson, role: RoleName, give: boolean): Refusal | null {
  if (p.userId === d.me) return "own_access";
  const mine = p.roles.find((h) => h.name === role);
  if (!give) return !mine ? "no_change" : mine.via ? "via_group" : null;
  if (mine) return "no_change";
  if (!p.active) return "person_off";
  if (role !== APP_ROLE && !holds(p, APP_ROLE)) return "needs_app";
  if (d.notReady.includes(role)) return "role_missing";
  const info = roleInfo(role);
  if (info.notWith && isRole(info.notWith) && holds(p, info.notWith)) return "role_conflict";
  if (info.single && holders(d, role).length > 0) return "one_person";
  return null;
}

/** One line, control characters out, trimmed. Null when too short or too long. */
export function cleanReason(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const t = x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/ {2,}/g, " ").trim();
  return t.length >= REASON_MIN && t.length <= REASON_MAX ? t : null;
}
