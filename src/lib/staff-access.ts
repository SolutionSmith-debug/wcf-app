// Staff access: super admins give and take away the app's own roles for other staff (Seth, Dec 22 2026).
// Shared by the Worker (worker/staff-access.ts) and the page. Each role is one Salesforce permission set; the list, and
// every rule below, is enforced in Salesforce by the Apex class WCF_AppAccess. Here they only explain a choice first.

/** Where a role is offered on the page (Seth, Dec 23 2026): the everyday ones stay in view, every other kind is folded. */
export const AREAS = {
  everyday: "Everyday roles",
  private: "Private program roles",
  safety: "Safety and scores",
  admin: "Money, reports and approvals",
  board: "Board review",
  super: "Super admin",
} as const;
export type Area = keyof typeof AREAS;

interface RoleInfo {
  title: string;
  /** What it lets someone do, in one or two plain sentences. Listed once on the page, never beside each tick box (Seth, Dec 23 2026). */
  what: string;
  area: Area;
  /** Opens something private or powerful: the page says so, asks who approved it, and WCF's admin mailbox is told. */
  sensitive?: true;
  /** One person at a time. */
  single?: true;
  /** Never held together with this one. */
  notWith?: string;
  /** Given in a save of its own, with its own reason (A9 of the Dec 23 2026 review: follow-ups on safety, and scores). */
  alone?: true;
  /** For people on no track: a track brings its own program's pages, and this would open what it keeps closed. */
  noTrack?: true;
}

export const APP_ROLE = "WCF_App_User";
export const AGENT_ROLE = "WCF_App_Agent";
export const SUPER_ROLE = "WCF_Super_Admin";

/** By permission set name, in the order shown. Keep in step with WCF_AppAccess.ROLES. */
export const ROLES = {
  WCF_App_User: { title: "App sign-in", what: "Sign in to this app. Everyone who uses it needs this first.", area: "everyday" },
  WCF_Checkin_Staff: { title: "Check-ins", what: "Edit the wording members read in check-ins, and see check-ins that failed to save.", area: "everyday" },
  WCF_Weekly_Checks_Staff: { title: "Weekly checks", what: "Edit the questions after each Resiliency session, and see each participant's weekly check scores and answers. Course quizzes only, never assessment scores. Any admin can approve a week without this.", area: "private", sensitive: true },
  WCF_Class_Staff: { title: "Class planning", what: "See who is expected in the next Resiliency class and move people up or out, move someone who missed sessions, write notes on how each person did, and see how long people take on forms.", area: "private", sensitive: true },
  WCF_Resiliency_Zoom: { title: "Class teams", what: "Put people in teams for a Resiliency class, and see where each one stands in the team's Google Chat.", area: "private", noTrack: true },
  WCF_Training_Staff: { title: "Handler training", what: "Mark handlers' written answers, open a module early, and keep the modules and questions up to date.", area: "everyday" },
  WCF_Handler_Uploads: { title: "Handler uploads", what: "See what dog handlers send in (photos, videos, receipts, dog records) and mark it seen.", area: "everyday" },
  WCF_Volunteer_Staff: { title: "Event check-in and volunteers", what: "Check volunteers in and out at events, see who signed up for what, record hours, find volunteers by skill, and read and write notes on how each person did.", area: "everyday" },
  WCF_Website_Events: { title: "Website events", what: "Post, change and take down events on warriorschoice.org.", area: "everyday" },
  WCF_Store_Orders: { title: "Store orders", what: "Follow website shop orders from paid to shipped and mark ornaments printed. Shows the name and city an order ships to.", area: "everyday" },
  WCF_Shop_Manager: { title: "Shop products", what: "Add products and change prices, stock and pictures on the live website and in the members' shop, and pick which products show where. Shows no orders or customers.", area: "private", sensitive: true },
  WCF_Participant_Progress: { title: "Participant progress", what: "See how check-in scores change on average, for everyone and by cohort. Never one person's scores, and nothing for fewer than 5 people.", area: "private", sensitive: true },
  WCF_Community_Moderator: { title: "Community moderator", what: "Read members' community posts with their names, show or take down a post, and post as WCF. Members can only post while someone holds this. WCF decides who.", area: "private", sensitive: true },
  WCF_Fitness_Viewer: { title: "Shared workout logs", what: "See how many days and minutes a week a member works out, only for members who turned sharing on in the app. Never their notes or what they did. WCF decides who.", area: "private", sensitive: true },
  WCF_Lab_Viewer: { title: "Blood work", what: "Read every blood test members save in the app: each result and its range. View only, never their own, and each look is logged. WCF decides who.", area: "private", sensitive: true },
  WCF_Service_Dog_Reviewer: { title: "Service dog applications", what: "Open the Service Dog page: every application with its files, references and health answers. Record each contact with a reference.", area: "private", sensitive: true, noTrack: true },
  WCF_Service_Dog_Health: { title: "Service dog health answers", what: "Read the health and disability answers and family contacts on service dog applications. For the service dog team only.", area: "private", sensitive: true },
  WCF_Development: { title: "Development", what: "See gifts, donors, grants and the donor map, make giving histories, say which payments are gifts, and work through thank-yous.", area: "admin", sensitive: true },
  WCF_Donor_Pages: { title: "Donor pages", what: "Publish what donors read: where the money goes, and the dogs, programs, events and items they can sponsor, with photos and videos. Also opens Use of funds in Finances. Shows totals only, never who gave. Figures need a named approval.", area: "admin", sensitive: true },
  WCF_Executive_Roadmap: { title: "Executive roadmap", what: "Read and update WCF's roadmap: milestones, decisions, the scorecard, projects, reviews and the marketing calendar. Relationships, signals and private leads stay with super admins.", area: "admin", sensitive: true },
  WCF_App_Agent: { title: "Connect an AI agent", what: "Connect their own AI agent to this app. It sees what they see, minus scores and safety follow-ups, and what it reads goes to that agent's company.", area: "admin", sensitive: true },
  WCF_Safety_Lead: { title: "Safety lead", what: "New high-risk follow-ups go to this person. Shows the flag only, never scores.", area: "safety", sensitive: true, single: true, notWith: "WCF_Safety_Deputy" },
  WCF_Safety_Deputy: { title: "Safety deputy", what: "Gets high-risk follow-ups when there is no lead, and any not contacted within 24 hours. Shows the flag only, never scores.", area: "safety", sensitive: true, single: true, notWith: "WCF_Safety_Lead" },
  WCF_Safety_Responder: { title: "Safety responder", what: "See and work high-risk follow-ups. Shows the flag only, never scores. Not for K9, marketing, finance or board accounts.", area: "safety", sensitive: true, alone: true },
  WCF_Score_Viewer: { title: "Score viewer", what: "See assessment score totals, one person at a time. Every look is logged. WCF approved this for one person: anyone else needs a written need and their own approval.", area: "safety", sensitive: true, alone: true },
  WCF_Spending_Admin: { title: "Spending", what: "See the money WCF received (totals only) and everyone's logged time, and see and set what each person's hour costs. That shows pay, so keep it to very few people.", area: "admin", sensitive: true },
  WCF_Alerts_Admin: { title: "Alerts and reports settings", what: "Choose which alerts staff get and who receives the report emails.", area: "admin", sensitive: true },
  WCF_Form_Errors: { title: "Form problems", what: "See website form answers that didn't reach Salesforce, in Everything waiting, Alerts and Systems & Governance.", area: "admin", sensitive: true, noTrack: true },
  WCF_Approvals_Admin: { title: "Approvals table", what: "Keep the table of who approves each kind of staff request. Set by WCF leadership.", area: "admin", sensitive: true },
  WCF_Board_Secretary: { title: "Board Secretary", what: "Keep the roster and register, issue and close board reviews, and record outcomes.", area: "board", sensitive: true, notWith: "WCF_Board_Chair" },
  WCF_Board_Chair: { title: "Board Chair", what: "Read every review, note and conflict disclosure, and sign off the release check.", area: "board", sensitive: true, notWith: "WCF_Board_Secretary" },
  WCF_Board_Responder: { title: "Board staff contact", what: "Answer directors' questions on the reviews shared with them.", area: "board", sensitive: true },
  WCF_Super_Admin: { title: "Super admin", what: "Use this page: give and take away these roles for other staff. Also keep the Donor pages, and see Use of funds in Finances. It shows no scores, flags or pay costs by itself.", area: "super", sensitive: true },
} as const satisfies Record<string, RoleInfo>;
export type RoleName = keyof typeof ROLES;
export const ROLE_NAMES = Object.keys(ROLES) as RoleName[];
export const isRole = (x: unknown): x is RoleName => typeof x === "string" && Object.hasOwn(ROLES, x);
export const inArea = (a: Area): RoleName[] => ROLE_NAMES.filter((r) => roleInfo(r).area === a);
export const roleInfo = (r: RoleName): RoleInfo => ROLES[r];

interface TrackInfo {
  title: string;
  /** The roles that come with it. Keep in step with the permission set groups in salesforce/permissionsetgroups. */
  roles: readonly RoleName[];
  opens: string;
  closed: string;
}
/**
 * The tracks (Seth, Dec 23 2026: "management for tracks" instead of named staff), by permission set group name. One
 * is given or taken away in one step and brings app sign-in and its roles with it. Leadership holds none.
 * Keep in step with WCF_AppAccess.TRACKS.
 */
export const TRACKS = {
  WCF_Resiliency_Track: {
    title: "Resiliency", roles: ["WCF_App_User", "WCF_Checkin_Staff", "WCF_Weekly_Checks_Staff", "WCF_Class_Staff"],
    opens: "Resiliency classes, teams, attendance, make-up recordings (approving them too), binders, check-ins, weekly checks, planning the next class, class notes and time spent on check-ins. For each person in a class that is planned or running: their phone and email, check-in scores, intake answers and where any high-risk follow-up stands (each look logged). Follow-ups from the interest form and members who asked for a call.",
    closed: "Scores of anyone who isn't in a class that is planned or running, working high-risk follow-ups and their notices, service dog applications, gifts and spending.",
  },
  WCF_Facilitator_Track: {
    title: "Class facilitator", roles: ["WCF_App_User"],
    opens: "Running a Resiliency class: Zoom, slides, battle buddies, the Mission Brief, workbook questions and class notes. A page on each person in a class that is planned or running, with their class nights, what they asked and wrote, their phone and email, their check-in scores, their intake answers and where any high-risk follow-up stands (each look logged).",
    closed: "Anyone who isn't in a class that is planned or running, onboarding, working follow-ups, high-risk notices, answers to later check-ins, service dog applications, gifts and spending.",
  },
  WCF_Canine_Track: {
    title: "Canine operations", roles: ["WCF_App_User", "WCF_Training_Staff", "WCF_Handler_Uploads", "WCF_Service_Dog_Health"],
    opens: "Service dog applications and stages, the health answers on them, handler training, uploads and training logs. Follow-ups from service dog applications.",
    closed: "Assessment scores, high-risk flags, Resiliency classes, gifts and spending.",
  },
  WCF_Community_Track: {
    title: "Community relations", roles: ["WCF_App_User", "WCF_Volunteer_Staff", "WCF_Website_Events", "WCF_Store_Orders"],
    opens: "Website and partner inquiries, volunteers, event check-in, event sign-ups and notes, events in the app and on the website, and store orders. Sign-ups that need matching to a person.",
    closed: "Resiliency classes, service dog applications, assessment scores, high-risk flags, donors and gifts.",
  },
} as const satisfies Record<string, TrackInfo>;
export type TrackName = keyof typeof TRACKS;
export const TRACK_NAMES = Object.keys(TRACKS) as TrackName[];
export const isTrack = (x: unknown): x is TrackName => typeof x === "string" && Object.hasOwn(TRACKS, x);
export const trackInfo = (t: TrackName): TrackInfo => TRACKS[t];

/** What one change can be about: a role, or a whole track. */
export type AccessItem = RoleName | TrackName;
export const isItem = (x: unknown): x is AccessItem => isRole(x) || isTrack(x);
export const itemTitle = (x: AccessItem): string => (isTrack(x) ? `the ${TRACKS[x].title} track` : ROLES[x].title);
/** WCF's admin mailbox hears about these. A track always counts: it opens people's records. */
export const isSensitive = (x: AccessItem): boolean => isTrack(x) || roleInfo(x).sensitive === true;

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
  /** The track they are on. The app gives one at a time; more than one can only come from Salesforce Setup. */
  tracks: TrackName[];
  /** False when the track was put on in Salesforce Setup without its follow-up filter: they see no follow-ups. */
  trackSettled: boolean;
  /** Their Salesforce profile is the narrow one a track is made for. On a wider one a track would limit nothing. */
  trackFits: boolean;
}
export type ChangeStatus = "Started" | "Done" | "Refused" | "Failed";
export interface AccessChange {
  ref: string;
  on: string | null;
  by: string | null;
  person: string | null;
  role: AccessItem | null;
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
  /** The same for tracks. */
  tracksNotReady: TrackName[];
  people: StaffPerson[];
  /** Newest first, at most 50. */
  changes: AccessChange[];
}
export interface ChangeAnswer {
  ok: true;
  /** What went with app sign-in, or with the track. */
  also: AccessItem[];
  /** The page as it stands now, or null when Salesforce didn't send it again. */
  data: StaffAccessData | null;
}

/** One role in a batch. Never app sign-in going away, and never a track: each of those is a step of its own. */
export interface RoleChange { role: RoleName; give: boolean }
/** Roles in one request: each is two saves in Salesforce, so a longer list goes in parts and the page can say how far it is. */
export const BATCH_MAX = 8;
export interface RoleResult extends RoleChange {
  /** Why it wasn't made: a rule's code, or what went wrong. Null when it is done. */
  error: string | null;
}
export interface BatchAnswer {
  ok: true;
  /** One line per role asked for, in the same order. */
  results: RoleResult[];
  /** True when something stopped the rest (Salesforce didn't answer, or the sign-in ended): don't send the next part. */
  stopped: boolean;
  data: StaffAccessData | null;
}

/** Every rule Salesforce can stop a change with. */
export const REFUSALS = {
  own_access: "Nobody can change their own access. Ask another super admin.",
  bad_person: "That isn't a staff account, so it can't be changed here.",
  person_off: "This person's Salesforce user is switched off. Switch it on in Salesforce first.",
  role_missing: "This isn't set up in Salesforce yet.",
  role_has_power: "Someone added a Salesforce admin power to this role, so it can't be given from here. Ask a Salesforce admin to take that power off it.",
  needs_app: "Give app sign-in first.",
  no_change: "That was already done. The page now shows how things stand.",
  via_group: "This role comes through a permission set group. Change it in Salesforce Setup.",
  via_track: "This role comes with the person's track. Take the track away, or put them on another one.",
  one_track: "A person is on one track at a time. Take their current track away first.",
  track_profile: "A track is only for someone on the Minimum Access profile in Salesforce. Their profile opens more than a track would, so it would limit nothing.",
  track_changed: "Someone changed this track in Salesforce Setup, so it can't be given from here. Ask a Salesforce admin to put it back.",
  on_track: "This is for staff on no track. Their track already opens its own program's pages, and this would open what it keeps closed.",
  opens_more: "They hold a role that is only for staff on no track (Class teams, Service dog applications or Form problems). Take that away first.",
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

/** Roles that come with the track they are on, so they go with it and not one by one. */
export const withTrack = (p: StaffPerson, r: RoleName): boolean => p.tracks.some((t) => trackInfo(t).roles.includes(r)) && p.roles.some((h) => h.name === r && h.via !== null);

/** Roles they hold that a track would leave wide open, so those go before a track is given. */
export const offTrack = (p: StaffPerson): RoleName[] => p.roles.map((h) => h.name).filter((r) => roleInfo(r).noTrack);

/** Why a change can't be made, worked out before asking. The same rules, in the same order, as WCF_AppAccess.blocked. */
export function whyNot(d: StaffAccessData, p: StaffPerson, role: AccessItem, give: boolean): Refusal | null {
  if (p.userId === d.me) return "own_access";
  if (isTrack(role)) {
    const on = p.tracks.includes(role);
    if (!give) return on ? null : "no_change";
    if (on && p.trackSettled) return "no_change";
    if (!p.active) return "person_off";
    if (d.tracksNotReady.includes(role)) return "role_missing";
    if (!p.trackFits) return "track_profile";
    if (p.tracks.some((t) => t !== role)) return "one_track";
    return !on && offTrack(p).length > 0 ? "opens_more" : null;
  }
  const mine = p.roles.find((h) => h.name === role);
  if (!give) return !mine ? "no_change" : !mine.via ? null : withTrack(p, role) ? "via_track" : "via_group";
  if (mine) return "no_change";
  if (!p.active) return "person_off";
  if (role !== APP_ROLE && !holds(p, APP_ROLE)) return "needs_app";
  if (d.notReady.includes(role)) return "role_missing";
  const info = roleInfo(role);
  if (info.noTrack && p.tracks.length > 0) return "on_track";
  if (info.notWith && isRole(info.notWith) && holds(p, info.notWith)) return "role_conflict";
  if (info.single && holders(d, role).length > 0) return "one_person";
  return null;
}

// ── ticking several roles at once ────────────────────────────────────────────

/** What a super admin has ticked (true: give) or unticked (false: take away) and not saved yet. */
export type Picks = Partial<Record<RoleName, boolean>>;

/** The changes those ticks come to: roles going away first, then app sign-in, then the rest. Ticks that already hold are left out. */
export function changesOf(p: StaffPerson, picks: Picks): RoleChange[] {
  // What comes through a track or another group doesn't go one by one.
  const take = ROLE_NAMES.filter((r) => r !== APP_ROLE && picks[r] === false && p.roles.some((h) => h.name === r && h.via === null));
  const give = ROLE_NAMES.filter((r) => r !== APP_ROLE && picks[r] === true && !holds(p, r));
  if (!holds(p, APP_ROLE) && (give.length || picks[APP_ROLE])) give.unshift(APP_ROLE);
  return [...take.map((role) => ({ role, give: false })), ...give.map((role) => ({ role, give: true }))];
}

/** The person as they would stand once those changes are saved, with app sign-in, which comes along with any role. */
function afterwards(p: StaffPerson, picks: Picks): StaffPerson {
  const cs = changesOf(p, picks);
  const roles = p.roles.filter((h) => !cs.some((c) => c.role === h.name));
  for (const c of cs) if (c.give) roles.push({ name: c.role, via: null });
  if (!roles.some((h) => h.name === APP_ROLE)) roles.push({ name: APP_ROLE, via: null });
  return { ...p, roles };
}

/** Why this role's box can't be changed right now, given what else is ticked. Null when it can. */
export function boxBlocked(d: StaffAccessData, p: StaffPerson, picks: Picks, r: RoleName): Refusal | null {
  if (holds(p, r)) return whyNot(d, p, r, false);
  if (r === APP_ROLE) return whyNot(d, p, r, true);
  const then = afterwards(p, picks);
  return whyNot(d, { ...then, roles: then.roles.filter((h) => h.name !== r) }, r, true);
}

/**
 * Roles a tick-all may tick. Left for a person to tick one by one: super admin, the roles one person can't hold together
 * (safety lead or deputy, Board Secretary or Chair), and the ones saved alone. Choosing one of those is a decision.
 */
const inTickAll = (a: Area): RoleName[] => inArea(a).filter((r) => r !== SUPER_ROLE && !roleInfo(r).notWith && !roleInfo(r).alone);
/** Groups with a tick-all: those where it would tick more than one role. */
export const hasTickAll = (a: Area): boolean => inTickAll(a).length > 1;

/** Tick all, one group at a time (Seth, Dec 23 2026): every role in it that can be given, on top of what is ticked. */
export function tickAll(d: StaffAccessData, p: StaffPerson, picks: Picks, area: Area): Picks {
  const out: Picks = { ...picks }, mine = inTickAll(area);
  // Unticked to make room for a track: ticking it again would stop the track.
  for (const r of mine) if (out[r] === false && !(roleInfo(r).noTrack && p.tracks.length > 0)) delete out[r];
  for (const r of mine) if (!holds(p, r) && !boxBlocked(d, p, out, r)) out[r] = true;
  return out;
}

// ── a track and single roles, saved together ─────────────────────────────────

/** Everything chosen for one person and not saved yet. track: undefined as it stands, null for no track. */
export interface Draft { track?: TrackName | null; picks: Picks }
/** One change of a save. Each is checked, made and written down on its own. */
export interface AccessStep { role: AccessItem; give: boolean }

/** The track change a draft comes to. Someone on a track leaves it first: a move is two saves, because leaving signs them out. */
export function trackStep(p: StaffPerson, { track }: Draft): { role: TrackName; give: boolean } | null {
  const on = p.tracks[0];
  if (track === undefined || (track === null) === !on) return null;
  return track === null ? { role: on, give: false } : { role: track, give: true };
}

/** The person as the role boxes should show them: on the track that is picked, with what it brings. */
export function drafted(p: StaffPerson, draft: Draft): StaffPerson {
  const t = trackStep(p, draft);
  if (!t?.give) return p;
  const { roles: brings, title } = trackInfo(t.role);
  return {
    ...p, tracks: [t.role], trackSettled: true,
    roles: [...brings.map((name) => ({ name, via: `WCF ${title} track` })), ...p.roles.filter((h) => !brings.includes(h.name))],
  };
}

/** What a save makes, in the order Salesforce allows it: roles going away, then the track, then roles given on top. */
export function stepsOf(p: StaffPerson, draft: Draft): AccessStep[] {
  const t = trackStep(p, draft);
  if (t && !t.give) return [t];   // everything goes with it
  const cs = changesOf(drafted(p, draft), draft.picks);
  return [...cs.filter((c) => !c.give), ...(t ? [t] : []), ...cs.filter((c) => c.give)];
}

export interface StepResult extends AccessStep {
  /** A rule's code, or what went wrong. Null when it is done. */
  error: string | null;
}
interface Senders {
  track: (s: AccessStep) => Promise<{ also: AccessItem[]; data: StaffAccessData | null }>;
  roles: (part: RoleChange[], progress: (done: number) => void) => Promise<{ results: StepResult[]; data: StaffAccessData | null; stopped: boolean }>;
}
/**
 * Sends one save in parts: roles going away, a track, roles given on top (stepsOf puts them in that order). Never throws
 * once something was answered for. If the track isn't given, the roles meant to go on top of it aren't tried.
 */
export async function runSteps(steps: AccessStep[], send: Senders, progress: (done: number) => void): Promise<{ results: StepResult[]; also: AccessItem[]; data: StaffAccessData | null }> {
  const at = steps.findIndex((s) => isTrack(s.role));
  const parts = at < 0 ? [steps] : [steps.slice(0, at), [steps[at]], steps.slice(at + 1)];
  const results: StepResult[] = [];
  let also: AccessItem[] = [], data: StaffAccessData | null = null, stopped = false;
  for (const part of parts.filter((x) => x.length > 0)) {
    if (stopped) {
      results.push(...part.map((s) => ({ ...s, error: "not_tried" })));
      continue;
    }
    const before = results.length;
    try {
      if (isTrack(part[0].role)) {
        const a = await send.track(part[0]);
        results.push({ ...part[0], error: null });
        also = a.also;
        data = a.data;
      } else {
        const a = await send.roles(part as RoleChange[], (n) => progress(before + n));
        results.push(...a.results);
        data = a.data;
        stopped = a.stopped;
      }
    } catch (e) {
      if (!results.length) throw e;
      const code = (e as { code?: unknown }).code;
      results.push(...part.map((s) => ({ ...s, error: typeof code === "string" ? code : "error" })));
      data = null;
      stopped = true;
    }
    progress(results.length);
  }
  return { results, also, data };
}

/** Why this track can't be picked right now, given what is ticked. */
export const trackBlocked = (d: StaffAccessData, p: StaffPerson, picks: Picks, t: TrackName): Refusal | null => whyNot(d, afterwards(p, picks), t, true);

/** Why this role's box can't be changed right now, given the track that is picked and what else is ticked. */
export function draftBlocked(d: StaffAccessData, p: StaffPerson, draft: Draft, r: RoleName): Refusal | null {
  if (roleInfo(r).noTrack && trackStep(p, draft)?.give) return "on_track";
  return boxBlocked(d, drafted(p, draft), draft.picks, r);
}

/** The role being given that has to be saved alone, if there is one. App sign-in may come with it, because it needs it. */
export const aloneIn = (steps: readonly AccessStep[]): RoleName | null => steps.flatMap((s) => (s.give && !isTrack(s.role) && roleInfo(s.role).alone ? [s.role] : []))[0] ?? null;
/** Whether these changes may go in one save. */
export const oneSave = (steps: readonly AccessStep[]): boolean => aloneIn(steps) === null || steps.filter((s) => s.role !== APP_ROLE).length === 1;
/** Whether changing this role's box now would put a role that is saved alone in one save with something else. */
export function notAlone(p: StaffPerson, draft: Draft, r: RoleName): boolean {
  const steps = stepsOf(p, draft);
  return r !== APP_ROLE && !steps.some((s) => s.role === r) && !oneSave([...steps, { role: r, give: !holds(drafted(p, draft), r) }]);
}

/** The list of changes with a batch as one line: same person, same reason, one after the other within a few minutes. */
export function groupChanges(rows: AccessChange[]): AccessChange[][] {
  const out: AccessChange[][] = [];
  const at = (c: AccessChange) => (c.on ? Date.parse(c.on) : NaN);
  for (const c of rows) {
    const g = out.at(-1), last = g?.at(-1);
    const same = last && last.person === c.person && last.by === c.by && last.reason === c.reason && last.give === c.give
      && last.status === c.status && last.result === c.result && Math.abs(at(last) - at(c)) <= 5 * 60_000;
    if (g && same) g.push(c); else out.push([c]);
  }
  return out;
}

/**
 * Whether the form for a change is still on the page once the person stands as `now`. Someone else may have changed
 * them first; the form can then be gone, and what went wrong has to be said somewhere else.
 */
export function formStays(was: StaffPerson, now: StaffPerson | undefined, item: AccessItem, give: boolean): boolean {
  if (!now || (was.roles.length > 0) !== (now.roles.length > 0)) return false;   // moved to the other list
  const finishing = give && isTrack(item) && was.tracks.includes(item);
  if (!give || finishing) return isTrack(item) ? now.tracks.includes(item) : holds(now, item) && !withTrack(now, item);
  if (!now.active) return false;
  return isTrack(item) ? now.trackFits && now.tracks.length === 0 : holds(now, APP_ROLE) === (item !== APP_ROLE);
}

/** One line, control characters out, trimmed. Null when too short or too long. */
export function cleanReason(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const t = x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/ {2,}/g, " ").trim();
  return t.length >= REASON_MIN && t.length <= REASON_MAX ? t : null;
}
