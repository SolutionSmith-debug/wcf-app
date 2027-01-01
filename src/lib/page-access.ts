// Who a Team Room page opens for when its address is typed or opened from a link (Seth, Jan 1 2027: people without access to a page
// "cannot access them from direct URL"). Salesforce still decides what anyone reads: this keeps the page itself from opening, so nothing on it
// is even asked for.
// The menu goes by the same sections, so what a track is offered always opens.
// Leadership's menu lists every page, also one that needs a role they don't hold, which then says so.

import { menuLine } from "./menu-parts";
import type { Route } from "./router";
import { financeRole, forAll, namesOutreach, offered, type MenuRole, type MyTrack, type TrackKey } from "./tracks";

/** A page inside the Team Room. The sign-in page, the notices, members' pages and a dog's patch have rules of their own. */
export type StaffRoute = Exclude<Route, { name: "member" | "legal" | "login" | "tag" | "realWcf" | "phoneIcon" }>;
type Name = StaffRoute["name"];

/** The page in the menu each page belongs to. A new page doesn't compile until it has its line here. "all": for everyone signed in. */
const SECTION: Record<Name, string> = {
  home: "home", menu: "all", notfound: "all", teamChat: "teamChat", calendar: "calendar", time: "time", feedback: "feedback", work: "work",
  social: "social", socialChat: "social", alerts: "alerts", alertSettings: "alerts", summary: "summary", approvals: "approvals", agents: "agents", connectAgent: "agents",
  people: "people", person: "people", mergePair: "people", merge: "people", fitness: "fitness", labs: "labs", personLabs: "labs",
  resiliency: "resiliency", teams: "resiliency", nextClass: "resiliency", classSetup: "resiliency", classNotes: "resiliency", classPeople: "resiliency", classPerson: "resiliency", formTime: "resiliency",
  runClass: "resiliency", classSlides: "resiliency", missionBrief: "resiliency", classRecords: "resiliency", classRecord: "resiliency", present: "resiliency", slideshow: "resiliency",
  dropoff: "dropoff", progress: "progress", weeklyChecks: "weeklyChecks", workbook: "workbook", documents: "documents",
  k9: "k9", dogReview: "k9", dogs: "dogs", dog: "dogs", dogFeeding: "dogs", handlerUploads: "handlerUploads", handlerPractice: "handlerPractice",
  training: "training", trainingSessions: "training", trainingSession: "training", dogLessons: "dogLessons",
  forum: "forum", volunteers: "volunteers", outreachVolunteer: "volunteers", largeEvents: "largeEvents", largeEvent: "largeEvents", eventSignups: "eventSignups", eventSignupsEvent: "eventSignups", eventSignupsPerson: "eventSignups",
  eventPlan: "eventSignups", checkin: "checkin", checkinEvent: "checkin", checkinScan: "checkin", appEvents: "appEvents", websiteEvents: "websiteEvents", marketing: "marketing",
  development: "development", giving: "development", givingDonor: "development", thankYous: "development", geography: "development", donorPages: "donorPages", sponsorShare: "sponsorShare", store: "store", finance: "finance",
  roadmap: "roadmap", roadmapItem: "roadmap", roadmapWorkbook: "roadmap", board: "board", boardMeeting: "board", boardItem: "board", boardReviews: "board", boardCycle: "board", boardRoster: "board", boardRegister: "board",
  registrations: "registrations", registration: "registrations", systems: "systems", staffAccess: "staffAccess",
};
/** Someone who only runs classes has the class dashboard as Home and Run a class in the menu itself. */
const RUNNING: Partial<Record<Name, string>> = {
  classPeople: "home", classPerson: "home", classNotes: "home",
  runClass: "runClass", classSlides: "runClass", missionBrief: "runClass", classRecords: "runClass", classRecord: "runClass", present: "runClass", slideshow: "runClass",
};

/** The page in the menu a page belongs to, for this person. */
export const pageOf = (r: StaffRoute, track: TrackKey | null): string => (track === "facilitator" && RUNNING[r.name]) || SECTION[r.name];
/** The menu's own line for it: that page, or the program's part of it that is open. */
export function sectionOf(r: StaffRoute, track: TrackKey | null): string {
  const s = pageOf(r, track);
  return s === r.name ? menuLine(r, track) : s;
}

/**
 * Pages that open for a role alone, whoever holds it, as Salesforce answers them. The roles are in /me (WCF_AppApi.MENU_ROLES). A page left out
 * here is leadership's to open and says for itself what they can't do on it: some of it goes by roles the app isn't told of.
 */
const ROLES: Partial<Record<Name, MenuRole[]>> = {
  store: ["WCF_Store_Orders", "WCF_Shop_Manager"], forum: ["WCF_Community_Moderator", "WCF_Super_Admin"], labs: ["WCF_Lab_Viewer"], personLabs: ["WCF_Lab_Viewer"], donorPages: ["WCF_Donor_Pages", "WCF_Super_Admin"],
  roadmap: ["WCF_Executive_Roadmap", "WCF_Super_Admin"], roadmapItem: ["WCF_Executive_Roadmap", "WCF_Super_Admin"], roadmapWorkbook: ["WCF_Executive_Roadmap", "WCF_Super_Admin"],
  development: ["WCF_Development"], giving: ["WCF_Development"], givingDonor: ["WCF_Development"], thankYous: ["WCF_Development"], geography: ["WCF_Development"],
  registrations: ["WCF_Super_Admin"], registration: ["WCF_Super_Admin"],
  // The 7-day reviews are left out: a director who signs in reads those too.
  board: ["WCF_Board_Secretary", "WCF_Board_Chair", "WCF_Board_Responder"], boardMeeting: ["WCF_Board_Secretary", "WCF_Board_Chair", "WCF_Board_Responder"], boardItem: ["WCF_Board_Secretary", "WCF_Board_Chair", "WCF_Board_Responder"],
};

/** no: not for this person. unread: Salesforce hasn't said who they are, so a page that isn't everyone's waits. */
export type Opens = "yes" | "no" | "unread";

export function opens(m: MyTrack, r: StaffRoute): Opens {
  const section = sectionOf(r, m.track);
  if (section === "all") return "yes";
  if (m.unread) return forAll(section) ? "yes" : "unread";
  if (r.name === "finance") return financeRole(m) ? "yes" : "no";
  if (r.name === "outreachVolunteer") return namesOutreach(m) ? "yes" : "no";
  if (m.track) return offered(m, section) ? "yes" : "no";
  if (r.name === "marketing") return m.roles.includes("WCF_Super_Admin") ? "yes" : "no";
  const roles = ROLES[r.name];
  return !roles || roles.some((x) => m.roles.includes(x)) ? "yes" : "no";
}
