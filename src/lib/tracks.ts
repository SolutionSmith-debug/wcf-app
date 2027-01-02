// Staff access by track (Seth, Dec 23 2026: "management for tracks" instead of named staff). Shared by the Worker and
// the pages. Salesforce decides what a track opens (the permission set groups, WCF_AppTracks and the restriction
// rules); everything here only lays out the app for someone on a track: their menu, their filters, their home page.
// Leadership holds no track and sees the whole app, as before.

export const TRACK_KEYS = ["resiliency", "facilitator", "k9", "community"] as const;
export type TrackKey = (typeof TRACK_KEYS)[number];
export const isTrackKey = (x: unknown): x is TrackKey => typeof x === "string" && (TRACK_KEYS as readonly string[]).includes(x);
export const TRACK_LABEL: Record<TrackKey, string> = { resiliency: "Resiliency", facilitator: "Class facilitator", k9: "Canine operations", community: "Community relations" };

/** Each track by its permission set group in Salesforce. */
export const TRACK_OF = { WCF_Resiliency_Track: "resiliency", WCF_Facilitator_Track: "facilitator", WCF_Canine_Track: "k9", WCF_Community_Track: "community" } as const satisfies Record<string, TrackKey>;

/** Custom permissions that open a page of their own. Keep in step with WCF_AppApi.MENU_ROLES. */
export const MENU_ROLES = [
  "WCF_Weekly_Checks", "WCF_Participant_Progress", "WCF_Store_Orders", "WCF_Shop_Manager", "WCF_Website_Events", "WCF_Community_Moderator", "WCF_Fitness_Viewer", "WCF_Lab_Viewer", "WCF_Donor_Pages", "WCF_Executive_Roadmap", "WCF_Development", "WCF_Spending_Admin",
  "WCF_Board_Secretary", "WCF_Board_Chair", "WCF_Board_Responder", "WCF_Super_Admin",
] as const;
export type MenuRole = (typeof MENU_ROLES)[number];

/** Where the signed-in person works. track null: leadership, or (unread) Salesforce didn't say. flags: sees flagged follow-ups. */
export interface MyTrack { track: TrackKey | null; roles: MenuRole[]; flags: boolean; unread?: true }
export const NO_TRACK: MyTrack = { track: null, roles: [], flags: false };

/** Whose work each follow-up is. Keep in step with WCF_AppTracks.REASONS. Flagged ones are no track's: see FLAG_REASONS in types.ts. */
export const REASON_TRACK: Record<string, TrackKey> = {
  "New Interest": "resiliency", "Call Request": "resiliency", "Service Dog Application": "k9",
  "Website Inquiry": "community", "Volunteer Application": "community", "Partnership Inquiry": "community",
};
/** May someone on this track (null: on none) be handed a follow-up with this reason? Salesforce refuses the rest. */
export const mayTake = (track: TrackKey | null, reason: string): boolean => !track || REASON_TRACK[reason] === track;

/** Someone who only runs classes (Seth and A.J., Dec 28 2026) does none of the work before one: no follow-ups, people, alerts or approvals. Team chat, their own hours and meetings on the Calendar page, and Feedback are for all staff. */
const FACILITATORS = ["home", "teamChat", "calendar", "time", "feedback"];
/** What every staff member has, whoever they are. */
export const forAll = (route: string): boolean => FACILITATORS.includes(route);
/** Pages everyone else has, and the ones each track adds. By route name; a page left out here is not offered, and doesn't open. */
const EVERYONE = ["home", "teamChat", "calendar", "social", "work", "alerts", "summary", "people", "time", "feedback", "approvals", "agents"];
const PAGES: Record<TrackKey, string[]> = {
  resiliency: ["resiliency", "dropoff", "weeklyChecks", "workbook", "documents"],
  facilitator: ["runClass", "workbook"],
  // A page both programs use is offered by its part (menu-parts.ts), such as dogDropoff.
  k9: ["k9", "dogDropoff", "dogs", "handlerUploads", "handlerPractice", "training", "trainingSessions", "trainingSession", "dogQuestions", "dogLessons", "dogDocuments"],
  community: ["largeEvents", "checkin", "eventSignups", "volunteers", "websiteEvents", "appEvents", "store", "sponsorShare", "marketing", "communityDocuments"],
};
/** Pages that come with a role held on top of the track. */
const BY_ROLE: Partial<Record<MenuRole, string[]>> = {
  WCF_Weekly_Checks: ["weeklyChecks"], WCF_Participant_Progress: ["progress"], WCF_Store_Orders: ["store"], WCF_Shop_Manager: ["store"], WCF_Website_Events: ["websiteEvents", "appEvents"], WCF_Community_Moderator: ["forum", "workbook", "dogQuestions"], WCF_Fitness_Viewer: ["fitness"], WCF_Lab_Viewer: ["labs"],
  WCF_Donor_Pages: ["donorPages", "sponsorShare"], WCF_Executive_Roadmap: ["roadmap"], WCF_Development: ["development", "geography", "finance", "sponsorShare"], WCF_Spending_Admin: ["finance"], WCF_Super_Admin: ["staffAccess", "donorPages", "marketing", "workbook", "dogQuestions", "registrations", "roadmap"],
  WCF_Board_Secretary: ["board"], WCF_Board_Chair: ["board"], WCF_Board_Responder: ["board"],
};

/** Pages for leadership alone. Every page in the menu is here or in one of the lists above: a test checks. */
const LEADERSHIP = ["systems"];
export const placed = (route: string): boolean =>
  [EVERYONE, LEADERSHIP, ...Object.values(PAGES), ...Object.values(BY_ROLE)].some((list) => list.includes(route));

/** Whether the menu offers a page. What a typed address opens is page-access.ts, which starts from this. */
export function offered(m: MyTrack, route: string): boolean {
  if (!m.track) return true;
  return (m.track === "facilitator" ? FACILITATORS : EVERYONE).includes(route) || PAGES[m.track].includes(route) || m.roles.some((r) => BY_ROLE[r]?.includes(route));
}

/** Who looks after outreach volunteers: super admins and community relations. With nothing known about someone it shows, as the menu does: Salesforce decides. */
/** Who may add a volunteer or donor: community relations and admins. Salesforce decides who is an admin; this leaves out the other tracks. */
export const addsPeople = (m: MyTrack): boolean => !m.track || m.track === "community";
export const namesOutreach = (m: MyTrack): boolean => m.track === "community" || m.roles.includes("WCF_Super_Admin") || (!m.track && m.roles.length === 0);

/** Which roles open each Finances tab. Keep in step with what Salesforce answers: it decides, this only leaves out a tab it would refuse. */
const FINANCE_ROLES = {
  received: ["WCF_Development", "WCF_Spending_Admin"], use: ["WCF_Super_Admin", "WCF_Donor_Pages"],
  spending: ["WCF_Spending_Admin"], cards: ["WCF_Spending_Admin"], invoices: ["WCF_Spending_Admin"], stripe: ["WCF_Spending_Admin"], time: ["WCF_Spending_Admin"],
} satisfies Record<string, MenuRole[]>;
export type FinanceView = keyof typeof FINANCE_ROLES;
/** Whether to show a Finances tab. With no role at all Salesforce may not have answered in time, so every tab shows, as the menu does. */
export const financeTab = (m: MyTrack, view: FinanceView): boolean =>
  m.roles.length === 0 || FINANCE_ROLES[view].some((r) => (m.roles as string[]).includes(r));

/** Whether any of Finances opens for someone. */
export const financeRole = (m: MyTrack): boolean => Object.values(FINANCE_ROLES).some((list) => list.some((r) => m.roles.includes(r)));

/** Whose news each "since you were last here" line is. Follow-ups are everyone's: Salesforce gives each track its own. */
const SINCE_TRACK: Record<string, TrackKey> = {
  interest: "resiliency", intake: "resiliency", checkins: "resiliency", certificates: "resiliency", binders: "resiliency", apps: "k9", stages: "k9",
};
export const sinceLine = (track: TrackKey | null, key: string): boolean => !track || key === "work" || key === "updated" || SINCE_TRACK[key] === track;

/** The program a track's Summaries page opens on, the only one it can read. */
export const TRACK_SUMMARY: Record<TrackKey, "resiliency" | "service-dog" | "community"> = { resiliency: "resiliency", facilitator: "resiliency", k9: "service-dog", community: "community" };

/** The follow-up filters worth offering. A track whose follow-ups are all of one kind needs no filter for that kind. */
export function workFilter(m: MyTrack, filter: string): boolean {
  if (!m.track || ["all", "mine", "unassigned", "overdue", "unreached"].includes(filter)) return true;
  return filter === "risk" ? m.flags : m.track === "resiliency" && (filter === "interest" || filter === "calls");
}
