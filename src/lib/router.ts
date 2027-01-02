import { useEffect, useState } from "react";
import type { LegalDoc } from "../legal/content";
import type { MemberMenuLine } from "./member-menu";
import { REAL_WCF } from "./real-wcf";
import { PHONE_ICON, type Phone } from "./phone-icon";
import { isPeriod } from "./finance";
import type { SummaryDays, SummaryProgram } from "./types";
import { WINDOWS, type WindowKey } from "./path";
import { spanOf, type Span } from "./marketing";
import { AREAS, POINTS, type AreaKey, type PointKey } from "./progress";
import { isAreaId } from "./volunteer-areas";
import { OUTCOME_PERIODS, type GeoLevel, type GeoMonths, type GeoShow, type OutcomesPeriod } from "./development";
import { liftAddress, type LiftPlace } from "./lifting";
import { mineAddress, type MinePlace } from "./member-workouts";
import { SEND_PATH, WHO } from "./leaderboard";
import { FITNESS_TABS, type FitnessKind, type FitnessTab } from "./fitness";
import { CHECKIN_TABS, LESSON_KEY, checkinHref, type CheckinTab } from "./checkin";
import { EVENT_KEY } from "./member-events";
import { FEEDING_TABS, type FeedingTab } from "./feeding";
import { narrowedIn, type Narrowed } from "./participants";
import { TODO_TRACKS, type TodoTrack } from "./todo";
import type { RegKind } from "./registrations";
import { isDocTab, type DocTab } from "./documents";
import { chatView, type ChatView } from "./team-chat";
import { CALENDAR_TABS, isDayText, type CalendarTab, type CalendarView } from "./booking";

/** The member (participant) side has its own sign-in and shares no page with staff. */
export type EventView = "door" | "costs";
export type LargeView = "plan" | "checklist" | "summary" | "tables" | "costs";
/** A sealed handle for one community post (worker/forum-refs.ts): the Worker decides what it opens. */
const POST_REF = /^[\w-]{20,600}$/;
export const DOGS_TABS = ["list", "family", "heat", "labs", "feeding", "foods", "handbook", "food"] as const;
export type DogsTab = (typeof DOGS_TABS)[number];

export type MemberPage = "home" | "class" | "workbook" | "checkin" | "checks" | "graduates" | "help" | "book" | "feedback" | "community" | "messages" | "fromWcf" | "dog" | "dogHealth" | "dogFood" | "dogFeeding" | "labs" | "practice" | "fitness" | "leaderboard" | "training" | "oneOnOne" | "dogLessons" | "dogTag" | "board" | "account" | "certificate" | "photo" | "pass" | "events" | "volunteer" | "outreach" | "giving" | "impact" | "sponsor" | "shop" | "signin" | "reset" | "join" | "signup" | "hours" | "stopReminders" | "apply";

/**
 * Signed-in member pages, in menu order. programOnly pages are for people WCF has in a program (GET /api/member/me):
 * a volunteer or donor who isn't never sees them, and their first page is "Home" instead of "My steps".
 * handlerOnly pages show to dog handlers and to someone whose service dog application WCF approved (GET /api/member/handler); communityOnly pages show only where the member
 * community is switched on (the session's communityOpen), fitnessOnly the same for the Fitness page (fitnessOpen),
 * labsOnly for Blood work (labsOpen), shopOnly where the members' shop is (shopOpen), bookOnly for the class workbook (workbookOpen), and timesOnly for "Book a time" (bookingOpen).
 * applyOnly is for people in a program who don't have a dog from WCF yet, where the application is open. Which lines someone gets: offered (member-menu.ts).
 * outreachOnly pages show only to volunteers WCF named for outreach (outreach in GET /api/member/me), and boardOnly to WCF’s board members
 * (GET /api/member/board/me).
 */
export const MEMBER_MENU: (MemberMenuLine & { page: MemberPage })[] = [
  { page: "home", href: "/member", label: "My steps" },
  // WCF’s board members only (GET /api/member/board/me).
  { page: "board", href: "/member/board", label: "Board", boardOnly: true },
  { page: "class", href: "/member/class", label: "My class", programOnly: true },
  // What the class teaches and what they wrote, during the class and after it (Seth, Dec 29 2026).
  { page: "workbook", href: "/member/class/workbook", label: "Workbook", programOnly: true, bookOnly: true },
  { page: "checkin", href: "/member/checkin", label: "Check-in", programOnly: true },
  { page: "checks", href: "/member/checks", label: "Weekly checks", programOnly: true },
  { page: "graduates", href: "/member/alumni", label: "Alumni", programOnly: true },
  { page: "community", href: "/member/community", label: "Community", programOnly: true, communityOnly: true },
  { page: "fitness", href: "/member/fitness", label: "Fitness", fitnessOnly: true },
  // A tab of Fitness with a menu line of its own (Seth and A.J., Dec 24 2026: people couldn't find it). Its pages are Fitness pages.
  { page: "leaderboard", href: "/member/fitness/leaderboard", label: "Leaderboard", fitnessOnly: true },
  { page: "labs", href: "/member/blood-work", label: "Blood work", programOnly: true, labsOnly: true },
  // Everyone with an account (Seth, Dec 29 2026).
  { page: "feedback", href: "/member/feedback", label: "Feedback" },
  { page: "events", href: "/member/events", label: "Events" },
  { page: "volunteer", href: "/member/volunteer", label: "Volunteer" },
  { page: "outreach", href: "/member/outreach", label: "Outreach", outreachOnly: true },
  { page: "giving", href: "/member/giving", label: "My giving" },
  { page: "sponsor", href: "/member/sponsor", label: "Sponsor" },
  { page: "impact", href: "/member/impact", label: "Where the money goes" },
  { page: "shop", href: "/member/shop", label: "Shop", shopOnly: true },
  // Everyone with an account (Seth, Dec 31 2026).
  { page: "book", href: "/member/book", label: "Book a time", timesOnly: true },
  { page: "help", href: "/member/help", label: "Help near you" },
  // Everyone coming into the Resiliency Program has the dog pages' area, with only the application in it until WCF approves it (Seth, Dec 31 2026).
  { page: "apply", href: "/member/apply", label: "My application", programOnly: true, applyOnly: true },
  { page: "dog", href: "/member/dog", label: "My dog", programOnly: true, handlerOnly: true },
  { page: "practice", href: "/member/practice", label: "Training log", programOnly: true, handlerOnly: true },
  { page: "training", href: "/member/training", label: "Training lessons", programOnly: true, handlerOnly: true },
  { page: "account", href: "/member/account", label: "Account" },
];

/** Systems & Governance, one block to a tab (Seth, Dec 28 2026): the first six are System, the last two Governance. */
export const SYSTEMS_TABS = ["forms", "limits", "feeds", "failed", "jobs", "email", "activity", "held"] as const;
/** Staff access: roles, the people under each login, and the quarterly access review. */
export const ACCESS_TABS = ["roles", "profiles", "review"] as const;
export type AccessTab = (typeof ACCESS_TABS)[number];
export type SystemsTab = (typeof SYSTEMS_TABS)[number];

/** Executive roadmap (Seth, Dec 30 2026): it opens on the timeline, then a tab for each sheet of the workbook, in its order. The last three are for leadership alone. */
export const ROAD_TABS = ["timeline", "dashboard", "milestones", "completed", "decisions", "scorecard", "reviews", "projects", "posts", "relationships", "signals", "leads"] as const;
export type RoadTab = (typeof ROAD_TABS)[number];

/** The board's pages for staff: meetings, what the board reviews, its chat, and who sits on it. The 7-day reviews are a page of their own beside them. */
export const BOARD_TABS = ["meetings", "items", "chat", "members"] as const;
export type BoardTab = (typeof BOARD_TABS)[number];
/** One board meeting, in the order it is worked through. */
export const MEETING_TABS = ["agenda", "roll", "votes", "actions", "minutes", "chat", "details"] as const;
export type MeetingTab = (typeof MEETING_TABS)[number];

/** A board member's own pages: the board's tabs, one meeting and its tabs, or one review item. Records are sealed refs. */
export const MY_BOARD_TABS = ["meetings", "items", "written", "chat", "yours", "people"] as const;
/** The roll call and the details are for whoever runs the meeting. */
export const MY_MEETING_TABS = ["agenda", "roll", "votes", "actions", "minutes", "chat", "details"] as const;
export type BoardPlace = { at: "board"; tab: (typeof MY_BOARD_TABS)[number] } | { at: "meeting"; ref: string; tab: (typeof MY_MEETING_TABS)[number] } | { at: "item"; ref: string };

/** Member community for staff, one block to a tab (Seth, Dec 28 2026): the first three are Posts, the rest Setup. */
export const FORUM_TABS = ["read", "messages", "spaces", "now", "coaches", "topics", "settings"] as const;
export type ForumTab = (typeof FORUM_TABS)[number];

/** A training module's tabs. Without one in the address the page picks: Sign when that is all that's left, else Lesson. */
export const MODULE_VIEWS = ["lesson", "quiz", "sign"] as const;
export type ModuleView = (typeof MODULE_VIEWS)[number];

/** Weeks a trainer can look back on the practice page. */
export const PRACTICE_SPANS = [4, 8, 13] as const;
export type PracticeSpan = (typeof PRACTICE_SPANS)[number];

/** state: on the county map, the state whose counties are open, or "all" for the whole country. Null leaves it to the page. */
export interface VolunteersView { tab: "people" | "hours" | "approve" | "map" | "outreach" | "add"; where: "fl" | "us" | "county"; state: string | null; group: string | null; skill: string | null; area: string | null }

/** The address of a Volunteers tab with these picked. */
export function volunteersHref(v: Partial<VolunteersView>): string {
  const q = new URLSearchParams();
  if (v.tab && v.tab !== "people") q.set("tab", v.tab);
  if (v.where && v.where !== "fl") q.set("where", v.where);
  for (const k of ["state", "group", "skill", "area"] as const) if (v[k]) q.set(k, v[k]);
  return `/volunteers${q.size ? `?${q}` : ""}`;
}

export type Route =
  | { name: "home" }
  /** filter: the follow-ups alone (Home's tiles). Without one, everything waiting on this person, or one track of it. */
  | { name: "work"; filter: string | null; track: TodoTrack | null }
  /** Staff writing to each other. show: the messages to everyone, to one person or to a group, or the asks that are theirs to do, theirs to wait for, or done. */
  | { name: "teamChat"; show: ChatView }
  /** What is coming up: calls, classes, events, meetings and WCF's Google calendar. bookings: what members asked for. meetings: staff with each other. hours: one's own week. team: everyone's. setup: what members can ask for. google: its connection (admins). */
  | { name: "calendar"; tab: CalendarTab; view: CalendarView; /** The day shown, YYYY-MM-DD; null = today. */ day: string | null }
  /** Sending feedback, or what everyone sent (admins). */
  | { name: "feedback"; tab: "send" | "all" }
  /** What people write to WCF on Facebook, Instagram and LinkedIn, or how many each week (leadership); and one person's messages. */
  | { name: "social"; tab: "list" | "numbers" }
  | { name: "socialChat"; id: string }
  | { name: "person"; id: string }
  /** Two records of one person side by side (keep stays), and one merge from the request to undoing it. */
  | { name: "mergePair"; keep: string; gone: string }
  | { name: "merge"; id: string }
  /** The participants, narrowed to one step, to where their app account stands, or to the people in one class. */
  | ({ name: "people" } & Narrowed)
  | { name: "resiliency"; cohort: string | null }
  | { name: "teams"; cohort: string }
  | { name: "nextClass"; cohort: string | null }
  /** Setting up a class: the list, a new one (fresh), or one class. */
  | { name: "classSetup"; cohort: string | null; fresh: boolean }
  | { name: "classNotes"; cohort: string }
  /** The people in a class, for whoever runs it; and one of them, by their place in the class. */
  | { name: "classPeople"; cohort: string | null }
  | { name: "classPerson"; id: string }
  | { name: "formTime" }
  /** Running a class: Zoom and the seven weeks; one week's slides; and the two windows of a slide show. */
  | { name: "runClass"; cohort: string | null }
  | { name: "classSlides"; week: number }
  /** What happened at each class of a cohort, or all of it as one summary; and the record of one night. again: held in place of a missed one. */
  | { name: "classRecords"; cohort: string | null; view: "list" | "summary" }
  | { name: "classRecord"; cohort: string; week: number; again: number }
  | { name: "missionBrief"; cohort: string; week: number }
  | { name: "present" | "slideshow"; week: number }
  /** How many people get from each step to the next, and how long it takes. */
  | { name: "dropoff"; since: WindowKey; /** null: the program of whoever opens it (menu-parts.ts). */ program: "class" | "dogs" | null }
  /** Group averages of the check-in scores. group: null = everyone, or a cohort. */
  | { name: "progress"; group: string | null; area: AreaKey | null; point: PointKey }
  | { name: "k9"; stage: string | null }
  /** Every dog, the heat calendar, everyone's lab papers, the nutrition handbook, or the food guide; and one dog with its family. */
  | { name: "dogs"; tab: DogsTab }
  | { name: "documents"; /** null: the first tab this person has. */ tab: DocTab | null }
  | { name: "dog"; id: string }
  | { name: "dogFeeding"; id: string; tab: FeedingTab }
  | { name: "handlerUploads"; show: "new" | "all" | "media" }
  | { name: "handlerPractice"; weeks: PracticeSpan }
  | { name: "summary"; program: SummaryProgram; days: SummaryDays }
  | { name: "systems"; tab: SystemsTab }
  /** Super admins: who holds which of the app's roles. */
  | { name: "staffAccess"; tab: AccessTab }
  /** Super admins: where WCF is registered to ask for gifts or files a corporate report, and one place. */
  | { name: "registrations"; kind: RegKind }
  | { name: "registration"; id: string }
  /** The executive roadmap, one line of it, and bringing in a newer workbook. */
  | { name: "roadmap"; tab: RoadTab }
  | { name: "roadmapItem"; id: string }
  | { name: "roadmapWorkbook" }
  | { name: "training" }
  /** One-on-one training: every session, and one of them. */
  | { name: "trainingSessions" }
  | { name: "trainingSession"; id: string }
  /** The 3D dog's lessons, for trainers. Each opens the 3D app, a page of its own at /dog3d/. */
  | { name: "dogLessons" }
  /** The Resiliency weekly checks: the questions of one week, or one class's scores. */
  /** What members ask and say in their lessons. side: the class or the dog training alone. */
  | { name: "workbook"; tab: "questions" | "said" | "notes" | "faq" | "prompts" | "cues" | "reading"; side: "class" | "dogs" | null; /** One week (with side=class) or module (with side=dogs) only. */ n: number | null }
  | { name: "weeklyChecks"; tab: "questions" | "scores"; week: number | null; cohort: string | null }
  | { name: "approvals"; show: "mine" | "all" | "waiting" }
  | { name: "board"; tab: BoardTab }
  | { name: "boardMeeting"; id: string; tab: MeetingTab }
  | { name: "boardItem"; id: string }
  /** The 7-day reviews: all of them, one, the roster and the governance register. */
  | { name: "boardReviews" }
  | { name: "boardCycle"; id: string }
  | { name: "boardRoster" }
  | { name: "boardRegister" }
  /** week: the Monday shown, YYYY-MM-DD; null = this week. */
  | { name: "time"; week: string | null }
  /** Finances: money received (a period, and the source picked in the chart), or spending (how many months back). */
  | { name: "finance"; view: "received" | "use" | "spending" | "cards" | "invoices" | "stripe" | "time"; period: string; source: string | null; months: 6 | 12 | 18 }
  | { name: "store"; tab: "orders" | "products" }
  | { name: "dogReview"; id: string }
  /** The member community for staff: moderators' waiting list and spaces, super admins' settings. */
  | { name: "forum"; tab: ForumTab }
  | { name: "alerts"; area: string | null }
  | { name: "alertSettings" }
  | { name: "development"; view: "overview" | "grants" | "results" | "asks" | "report"; period: OutcomesPeriod }
  /** Giving histories of a year, one donor, and the thank-you list. */
  | { name: "giving"; year: number | null }
  | { name: "givingDonor"; id: string }
  | { name: "thankYous" }
  | { name: "geography"; show: GeoShow; level: GeoLevel; months: GeoMonths; state: string | null; county: string | null }
  /** Event check-in on a staff phone: the events, one event's list, and the pass scanner (its own page load, for the camera). */
  | { name: "checkin" }
  | { name: "checkinEvent"; id: string }
  | { name: "checkinScan"; id: string }
  /** map: volunteers and their skills by area; the skill and area picked there carry over to the People list. */
  | ({ name: "volunteers" } & VolunteersView)
  /** One outreach volunteer: their tasks and what they recorded. id: their Contact. */
  | { name: "outreachVolunteer"; id: string }
  | { name: "websiteEvents" }
  /** What WCF's ads cost and brought in, and visits to the website. */
  | { name: "marketing"; period: Span }
  /** Which events the member app shows, and what it says about them. */
  | { name: "appEvents" }
  /** What donors read: where the money goes, and what they can sponsor. */
  | { name: "donorPages"; tab: "money" | "sponsor" }
  /** Photos and a caption for a sponsor to post. */
  | { name: "sponsorShare" }
  /** What WCF shows on the member's Fitness page, and the logs members share. */
  /** Members' blood work, for the role; id: one person's. */
  | { name: "labs" }
  | { name: "personLabs"; id: string }
  | { name: "fitness"; tab: FitnessKind | "shared" | "leaderboard" | "first"; event: string | null; list: string | null }
  /** Who signed up for which events, one event's list, and one person's events and staff notes. */
  | { name: "eventSignups" }
  | { name: "eventSignupsEvent"; id: string }
  | { name: "eventSignupsPerson"; id: string }
  /** Large events such as the gala: the list, then one with its plan, its tables (event: whose) and its costs. */
  | { name: "largeEvents" }
  | { name: "largeEvent"; id: string; view: LargeView; event: string | null }
  /** One event's door list, and its costs with how it went. */
  | { name: "eventPlan"; id: string; view: EventView }
  | { name: "menu" }
  /** A staff member's own AI agents; connect: the outcome of a connection that was stopped. */
  | { name: "agents"; connect: string | null }
  /** The allow page an agent sends the staff member to (worker/agent-oauth.ts). */
  | { name: "connectAgent"; request: string }
  /** What someone sees after scanning the code on a dog's vest patch. No sign-in. The code comes after the #. */
  | { name: "tag" }
  | { name: "login"; error: string | null }
  | { name: "legal"; doc: LegalDoc }
  | { name: "realWcf" }
  /** How to put the icon on a phone. phone: the one picked; null = whichever they are holding. */
  | { name: "phoneIcon"; member: boolean; phone: Phone | null }
  /** n: a training module on /member/training/<n>, or a week on /member/checks/<n> or /member/class/workbook/<n>. event: one event on /member/events/<its day>, or what a leaderboard result is sent for on /member/fitness/leaderboard/send/<event>. tab: one page of Fitness. lift: a program, a day, or an exercise under it. mine: one of their own workouts. checkin: a tab of the Check-in page. lesson: one short course lesson on /member/checkin/lessons/<name>. look: the food guide beside the handbook on Dog food. */
  | { name: "member"; page: MemberPage; n?: number; /** The whole class workbook on one page. */ all?: boolean; event?: string; tab?: FitnessTab; lift?: LiftPlace; mine?: MinePlace; view?: ModuleView; command?: string; athlete?: string; post?: string; checkin?: CheckinTab; lesson?: string; look?: boolean; feed?: FeedingTab; board?: BoardPlace }
  | { name: "notfound" };

export function parse(loc: Location): Route {
  const p = loc.pathname.replace(/\/+$/, "") || "/";
  const q = new URLSearchParams(loc.search);
  if (p === "/") return { name: "home" };
  if (p === "/work") return { name: "work", filter: q.get("filter"), track: TODO_TRACKS.find((t) => t.key === q.get("track"))?.key ?? null };
  // The All staff board had this address before it was the first tab (Dec 31 2026).
  if (p === "/team-chat/all-staff") return { name: "teamChat", show: "board" };
  if (p === "/team-chat") return { name: "teamChat", show: chatView(q.get("show")) };
  if (p === "/calendar") {
    const d = q.get("day");
    return { name: "calendar", tab: CALENDAR_TABS.find((t) => t === q.get("tab")) ?? "calendar", view: q.get("view") === "month" ? "month" : "week", day: isDayText(d) ? d : null };
  }
  if (p === "/feedback") return { name: "feedback", tab: q.get("tab") === "all" ? "all" : "send" };
  if (p === "/social") return { name: "social", tab: q.get("tab") === "numbers" ? "numbers" : "list" };
  const sm = /^\/social\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (sm) return { name: "socialChat", id: sm[1] };
  if (p === "/people") return { name: "people", ...narrowedIn(q) };
  const mg = /^\/merge\/([A-Za-z0-9]{15,18})(?:\/([A-Za-z0-9]{15,18}))?$/.exec(p);
  if (mg) return mg[2] ? { name: "mergePair", keep: mg[1], gone: mg[2] } : { name: "merge", id: mg[1] };
  if (p === "/resiliency") return { name: "resiliency", cohort: q.get("cohort") };
  const tc = q.get("cohort");
  if (p === "/resiliency/teams" && tc && /^[A-Za-z0-9]{15,18}$/.test(tc)) return { name: "teams", cohort: tc };
  if (p === "/resiliency/setup" || p === "/resiliency/setup/new") return { name: "classSetup", cohort: null, fresh: p.endsWith("/new") };
  const su = p.match(/^\/resiliency\/setup\/([A-Za-z0-9]{15,18})$/);
  if (su) return { name: "classSetup", cohort: su[1], fresh: false };
  if (p === "/resiliency/next") return { name: "nextClass", cohort: tc && /^[A-Za-z0-9]{15,18}$/.test(tc) ? tc : null };
  if (p === "/resiliency/notes" && tc && /^[A-Za-z0-9]{15,18}$/.test(tc)) return { name: "classNotes", cohort: tc };
  if (p === "/resiliency/people") return { name: "classPeople", cohort: tc && /^[A-Za-z0-9]{15,18}$/.test(tc) ? tc : null };
  const cp = /^\/resiliency\/people\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (cp) return { name: "classPerson", id: cp[1] };
  if (p === "/resiliency/time") return { name: "formTime" };
  if (p === "/resiliency/run") return { name: "runClass", cohort: tc && /^[A-Za-z0-9]{15,18}$/.test(tc) ? tc : null };
  const sw = /^[1-7]$/.test(q.get("week") ?? "") ? Number(q.get("week")) : 1;
  if (p === "/resiliency/brief" && tc && /^[A-Za-z0-9]{15,18}$/.test(tc)) return { name: "missionBrief", cohort: tc, week: sw };
  if (p === "/resiliency/records") return { name: "classRecords", cohort: tc && /^[A-Za-z0-9]{15,18}$/.test(tc) ? tc : null, view: q.get("view") === "summary" ? "summary" : "list" };
  if (p === "/resiliency/record" && tc && /^[A-Za-z0-9]{15,18}$/.test(tc)) return { name: "classRecord", cohort: tc, week: sw, again: /^[1-3]$/.test(q.get("again") ?? "") ? Number(q.get("again")) : 0 };
  if (p === "/resiliency/slides") return { name: "classSlides", week: sw };
  if (p === "/resiliency/present" || p === "/resiliency/slideshow") return { name: p === "/resiliency/present" ? "present" : "slideshow", week: sw };
  if (p === "/drop-off") { const g = q.get("program"); return { name: "dropoff", since: WINDOWS.find((w) => w.key === q.get("since"))?.key ?? "all", program: g === "class" || g === "dogs" ? g : null }; }
  if (p === "/progress") {
    const g = q.get("cohort");
    return {
      name: "progress", group: g && /^[A-Za-z0-9]{15,18}$/.test(g) ? g : null,
      area: AREAS.find((a) => a.key === q.get("area"))?.key ?? null, point: POINTS.find((x) => x.key === q.get("point"))?.key ?? "latest",
    };
  }
  if (p === "/service-dog") return { name: "k9", stage: q.get("stage") };
  const da = /^\/service-dog\/application\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (da) return { name: "dogReview", id: da[1] };
  if (p === "/service-dog/dogs") return { name: "dogs", tab: DOGS_TABS.find((t) => t === q.get("tab")) ?? "list" };
  const fd = /^\/service-dog\/dogs\/([A-Za-z0-9]{15,18})\/feeding$/.exec(p);
  if (fd) return { name: "dogFeeding", id: fd[1], tab: FEEDING_TABS.find((t) => t === q.get("tab")) ?? "log" };
  const od = /^\/service-dog\/dogs\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (od) return { name: "dog", id: od[1] };
  if (p === "/documents") { const t = q.get("tab"); return { name: "documents", tab: isDocTab(t) ? t : null }; }
  if (p === "/service-dog/uploads") return { name: "handlerUploads", show: q.get("show") === "all" ? "all" : q.get("show") === "media" ? "media" : "new" };
  if (p === "/service-dog/practice") return { name: "handlerPractice", weeks: PRACTICE_SPANS.find((w) => String(w) === q.get("weeks")) ?? 8 };
  const sum = /^\/summary(?:\/(resiliency|service-dog|community))?$/.exec(p);
  if (sum) return { name: "summary", program: (sum[1] ?? "resiliency") as SummaryProgram, days: q.get("days") === "7" ? 7 : 1 };
  if (p === "/systems") return { name: "systems", tab: SYSTEMS_TABS.find((t) => t === q.get("tab")) ?? "forms" };
  if (p === "/staff-access") return { name: "staffAccess", tab: ACCESS_TABS.find((t) => t === q.get("tab")) ?? "roles" };
  if (p === "/state-registrations") return { name: "registrations", kind: q.get("tab") === "corporate" ? "corporate" : "charity" };
  const reg = /^\/state-registrations\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (reg) return { name: "registration", id: reg[1] };
  if (p === "/roadmap") return { name: "roadmap", tab: ROAD_TABS.find((t) => t === q.get("tab")) ?? "timeline" };
  if (p === "/roadmap/workbook") return { name: "roadmapWorkbook" };
  const rd = /^\/roadmap\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (rd) return { name: "roadmapItem", id: rd[1] };
  if (p === "/training") return { name: "training" };
  if (p === "/training/one-on-one") return { name: "trainingSessions" };
  const ts = /^\/training\/one-on-one\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (ts) return { name: "trainingSession", id: ts[1] };
  if (p === "/dog-lessons") return { name: "dogLessons" };
  if (p === "/workbook") {
    const t = q.get("tab"), s = q.get("side"), side = s === "class" || s === "dogs" ? s : null, n = q.get("n") ?? "";
    return {
      name: "workbook", tab: t === "said" || t === "notes" || t === "faq" || t === "prompts" || t === "cues" || t === "reading" ? t : "questions", side,
      n: (side === "class" ? /^[1-7]$/ : side === "dogs" ? /^1?\d$/ : /^$/).test(n) && n ? Number(n) : null,
    };
  }
  if (p === "/weekly-checks") {
    const w = q.get("week"), k = q.get("cohort");
    return {
      name: "weeklyChecks", tab: q.get("tab") === "scores" ? "scores" : "questions", week: w && /^[1-7]$/.test(w) ? Number(w) : null,
      cohort: k && /^[A-Za-z0-9]{15,18}$/.test(k) ? k : null,
    };
  }
  if (p === "/approvals") {
    const show = q.get("show");
    return { name: "approvals", show: show === "mine" || show === "all" ? show : "waiting" };
  }
  if (p === "/board") return { name: "board", tab: BOARD_TABS.find((t) => t === q.get("tab")) ?? "meetings" };
  if (p === "/board/reviews") return { name: "boardReviews" };
  const bm = /^\/board\/(meeting|item)\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (bm) return bm[1] === "item" ? { name: "boardItem", id: bm[2] } : { name: "boardMeeting", id: bm[2], tab: MEETING_TABS.find((t) => t === q.get("tab")) ?? "agenda" };
  if (p === "/board/roster") return { name: "boardRoster" };
  if (p === "/board/register") return { name: "boardRegister" };
  const bc = /^\/board\/cycle\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (bc) return { name: "boardCycle", id: bc[1] };
  if (p === "/time") {
    // A real day only. One that doesn't exist (2026-13-45) broke the page, so it shows this week instead.
    const w = q.get("week"), t = w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? Date.parse(`${w}T12:00:00Z`) : NaN;
    return { name: "time", week: w && !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === w ? w : null };
  }
  if (p === "/finance" || p === "/finance/use" || p === "/finance/spending" || p === "/finance/cards" || p === "/finance/invoices" || p === "/finance/stripe" || p === "/finance/staff-time") {
    const m = q.get("months"), period = q.get("period");
    return {
      name: "finance", view: p === "/finance" ? "received" : p === "/finance/use" ? "use" : p === "/finance/spending" ? "spending" : p === "/finance/cards" ? "cards" : p === "/finance/invoices" ? "invoices" : p === "/finance/stripe" ? "stripe" : "time", months: m === "6" ? 6 : m === "18" ? 18 : 12,
      // What is picked in the chart: where money came from, or an account in the books. The page checks it against its own list.
      period: isPeriod(period) ? period : "12m", source: (q.get("source") ?? q.get("account"))?.slice(0, 100) || null,
    };
  }
  if (p === "/store") return { name: "store", tab: "orders" };
  if (p === "/store/products") return { name: "store", tab: "products" };
  if (p === "/member-community") return { name: "forum", tab: FORUM_TABS.find((t) => t === q.get("tab")) ?? "read" };
  if (p === "/alerts") return { name: "alerts", area: q.get("area") };
  if (p === "/alerts/settings") return { name: "alertSettings" };
  if (p === "/development" || p === "/development/grants" || p === "/development/grants/results" || p === "/development/grants/asks" || p === "/development/report") {
    const period = OUTCOME_PERIODS.find((x) => x.key === q.get("period"))?.key ?? "ytd";
    return { name: "development", view: p === "/development" ? "overview" : p === "/development/grants" ? "grants" : p === "/development/grants/results" ? "results" : p === "/development/grants/asks" ? "asks" : "report", period };
  }
  if (p === "/development/giving") return { name: "giving", year: /^20\d{2}$/.test(q.get("year") ?? "") ? Number(q.get("year")) : null };
  const gd = /^\/development\/giving\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (gd) return { name: "givingDonor", id: gd[1] };
  if (p === "/development/thank-yous") return { name: "thankYous" };
  if (p === "/donor-geography") {
    const state = /^[A-Z]{2}$/.exec(q.get("state") ?? "")?.[0] ?? null, county = /^\d{5}$/.exec(q.get("county") ?? "")?.[0] ?? null;
    return {
      name: "geography", show: q.get("show") === "shop" ? "shop" : "donors", level: q.get("level") === "county" ? "county" : "state",
      months: q.get("months") === "24" ? 24 : 12, state, county: state && county,
    };
  }
  if (p === "/check-in") return { name: "checkin" };
  const ci = /^\/check-in\/([A-Za-z0-9]{15,18})(\/scan)?$/.exec(p);
  if (ci) return ci[2] ? { name: "checkinScan", id: ci[1] } : { name: "checkinEvent", id: ci[1] };
  if (p === "/volunteers") {
    const tab = q.get("tab"), area = q.get("area"), where = q.get("where");
    return {
      name: "volunteers", tab: tab === "hours" || tab === "map" || tab === "approve" || tab === "outreach" || tab === "add" ? tab : "people", where: where === "us" || where === "county" ? where : "fl",
      state: (where === "county" && /^([A-Z]{2}|all)$/.exec(q.get("state") ?? "")?.[0]) || null,
      group: q.get("group")?.slice(0, 80) || null, skill: q.get("skill")?.slice(0, 80) || null, area: area && isAreaId(area) ? area : null,
    };
  }
  const ov = /^\/volunteers\/outreach\/(003[A-Za-z0-9]{12,15})$/.exec(p);
  if (ov) return { name: "outreachVolunteer", id: ov[1] };
  if (p === "/website-events") return { name: "websiteEvents" };
  if (p === "/ads") return { name: "marketing", period: spanOf(q.get("period")) };
  if (p === "/app-events") return { name: "appEvents" };
  if (p === "/sponsor-share") return { name: "sponsorShare" };
  if (p === "/donor-pages") return { name: "donorPages", tab: q.get("tab") === "sponsor" ? "sponsor" : "money" };
  if (p === "/blood-work") return { name: "labs" };
  const bw = /^\/blood-work\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (bw) return { name: "personLabs", id: bw[1] };
  if (p === "/fitness") {
    const t = q.get("tab");
    return { name: "fitness", tab: t === "challenges" ? "Challenge" : t === "recipes" ? "Recipe" : t === "programs" ? "Program" : t === "exercises" ? "Exercise" : t === "shared" || t === "leaderboard" ? t : t === "workouts" ? "Workout" : "first", event: q.get("event"), list: q.get("list") };
  }
  // "By person" is the People list on Volunteers now; links to it still work.
  if (p === "/event-signups") return q.get("tab") === "people" ? { name: "volunteers", tab: "people", where: "fl", state: null, group: null, skill: null, area: null } : { name: "eventSignups" };
  const es = /^\/event-signups\/(person\/)?([A-Za-z0-9]{15,18})$/.exec(p);
  if (es) return es[1] ? { name: "eventSignupsPerson", id: es[2] } : { name: "eventSignupsEvent", id: es[2] };
  if (p === "/large-events") return { name: "largeEvents" };
  const le = /^\/large-events\/([A-Za-z0-9]{15,18})(?:\/(checklist|summary|tables|costs))?$/.exec(p), of = q.get("event");
  if (le) return { name: "largeEvent", id: le[1], view: (le[2] as LargeView | undefined) ?? "plan", event: of && /^[A-Za-z0-9]{15,18}$/.test(of) ? of : null };
  const ep = /^\/events\/([A-Za-z0-9]{15,18})\/(door|costs)$/.exec(p);
  if (ep) return { name: "eventPlan", id: ep[1], view: ep[2] as EventView };
  if (p === "/menu") return { name: "menu" };
  if (p === "/agents") return { name: "agents", connect: q.get("connect") };
  if (p === "/connect-agent") return { name: "connectAgent", request: q.get("request") ?? "" };
  if (p === "/login") return { name: "login", error: q.get("error") };
  if (p === "/privacy" || p === "/terms" || p === "/cookies" || p === "/accessibility") return { name: "legal", doc: p.slice(1) as LegalDoc };
  if (p === REAL_WCF.href) return { name: "realWcf" };
  if (p === PHONE_ICON.member || p === PHONE_ICON.staff) {
    const f = q.get("phone");
    return { name: "phoneIcon", member: p === PHONE_ICON.member, phone: f === "iphone" || f === "android" ? f : null };
  }
  if (p === "/member/privacy" || p === "/member/terms") return { name: "legal", doc: p === "/member/privacy" ? "member-privacy" : "member-terms" };
  if (p === "/join") return { name: "member", page: "join" };
  if (p === "/tag") return { name: "tag" };
  // A volunteer or donor creating an account without an invitation.
  if (p === "/signup") return { name: "member", page: "signup" };
  // A volunteer's own link for logging hours. Who it is for comes after the #, so it never reaches a server log.
  if (p === "/hours") return { name: "member", page: "hours" };
  // The link in the daily reminder to create an account. Whose it is comes after the #.
  if (p === "/stop-reminders") return { name: "member", page: "stopReminders" };
  if (p === "/member") return { name: "member", page: "home" };
  if (p === "/member/signin" || p === "/member/reset") return { name: "member", page: p === "/member/signin" ? "signin" : "reset" };
  const tm = /^\/member\/training\/(\d{1,2})$/.exec(p);
  if (tm && Number(tm[1]) <= 19) {
    const view = MODULE_VIEWS.find((v) => v === q.get("tab")) ?? (q.has("part") ? "lesson" : undefined);
    return { name: "member", page: "training", n: Number(tm[1]), view };
  }
  // Not in the menu: a tab of Training.
  if (p === "/member/one-on-one") return { name: "member", page: "oneOnOne" };
  // Not in the menu: reached from My dog.
  if (p === "/member/dog-health") return { name: "member", page: "dogHealth" };
  // Not in the menu: reached from My dog.
  if (p === "/member/dog-food") return { name: "member", page: "dogFood", look: q.get("tab") === "look" };
  // Not in the menu: reached from My dog and Dog food.
  if (p === "/member/dog-feeding") return { name: "member", page: "dogFeeding", feed: FEEDING_TABS.find((t) => t === q.get("tab")) ?? "log" };
  // Not in the menu: a tab of Training. The 3D dog's own page links back to this address.
  if (p === "/member/dog-lessons") return { name: "member", page: "dogLessons" };
  // Not in the menu: reached from My dog.
  if (p === "/member/dog-emergency") return { name: "member", page: "dogTag" };
  const wk = /^\/member\/checks\/([1-7])$/.exec(p);
  if (wk) return { name: "member", page: "checks", n: Number(wk[1]) };
  // One week of the class workbook, or all of it on one page. Its front page is in the menu.
  const wb = /^\/member\/class\/workbook\/([1-7])$/.exec(p);
  if (wb) return { name: "member", page: "workbook", n: Number(wb[1]) };
  if (p === "/member/class/workbook/all") return { name: "member", page: "workbook", all: true };
  // The Check-in page's tabs, and one lesson.
  const ls = /^\/member\/checkin\/lessons\/([^/]+)$/.exec(p);
  if (ls && LESSON_KEY.test(ls[1])) return { name: "member", page: "checkin", checkin: "lessons", lesson: ls[1] };
  const kt = CHECKIN_TABS.find((t) => t.key && p === checkinHref(t.key));
  if (kt) return { name: "member", page: "checkin", checkin: kt.key };
  const we = /^\/member\/events\/([a-z0-9-]{1,20})$/.exec(p);
  if (we && EVENT_KEY.test(we[1])) return { name: "member", page: "events", event: we[1] };
  const mine = mineAddress(p);
  if (mine) return { name: "member", page: "fitness", tab: "mine", mine };
  // One command on the Practice log: how the dog does with it, and its lesson.
  const cm = /^\/member\/practice\/([a-z0-9-]{1,60})$/.exec(p);
  if (cm) return { name: "member", page: "practice", command: cm[1] };
  if (p === "/member/board") return { name: "member", page: "board", board: { at: "board", tab: MY_BOARD_TABS.find((t) => t === q.get("tab")) ?? "meetings" } };
  const mb = /^\/member\/board\/(meeting|item)\/([^/]+)$/.exec(p);
  if (mb && POST_REF.test(mb[2])) return { name: "member", page: "board", board: mb[1] === "item" ? { at: "item", ref: mb[2] } : { at: "meeting", ref: mb[2], tab: MY_MEETING_TABS.find((t) => t === q.get("tab")) ?? "agenda" } };
  // One person's results on the leaderboard.
  const fp = /^\/member\/community\/post\/([^/]+)$/.exec(p);
  if (fp && POST_REF.test(fp[1])) return { name: "member", page: "community", post: fp[1] };
  const lw = /^\/member\/fitness\/leaderboard\/([^/]+)$/.exec(p);
  if (lw && WHO.test(lw[1])) return { name: "member", page: "fitness", tab: "leaderboard", athlete: lw[1] };
  const sr = SEND_PATH.exec(p);
  if (sr) return { name: "member", page: "fitness", tab: "leaderboard", event: sr[1] };
  const ft = p.startsWith("/member/fitness/") ? FITNESS_TABS.find((t) => t.key !== "" && p === `/member/fitness/${t.key}`) : undefined;
  if (ft) return { name: "member", page: "fitness", tab: ft.key };
  const lift = liftAddress(p);
  if (lift) return { name: "member", page: "fitness", tab: "programs", lift };
  // The course has no page of its own since Dec 23 2026: My class holds it. Old links and bookmarks still work.
  // What the Alumni page was called until Dec 24 2026.
  if (p === "/member/graduates") return { name: "member", page: "graduates" };
  if (p === "/member/course") return { name: "member", page: "class" };
  // Not in the menu: reached from My class and My steps once there is a certificate.
  if (p === "/member/certificate") return { name: "member", page: "certificate" };
  // Not in the menu: reached straight after creating an account, and from My steps and Account.
  if (p === "/member/photo") return { name: "member", page: "photo" };
  // Not in the menu: reached from Community, Alumni and My steps.
  if (p === "/member/messages") return { name: "member", page: "messages" };
  // Not in the menu: reached from Volunteer, and from Home before an event.
  if (p === "/member/from-wcf") return { name: "member", page: "fromWcf" };
  if (p === "/member/pass") return { name: "member", page: "pass" };
  const mp = MEMBER_MENU.find((x) => x.href === p);
  if (mp) return { name: "member", page: mp.page };
  // A member link that is old or mistyped opens their first page, never the staff sign-in.
  if (p.startsWith("/member/")) return { name: "member", page: "home" };
  const m = /^\/person\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (m) return { name: "person", id: m[1] };
  return { name: "notfound" };
}

/** The page this one was opened from, and how many steps back in the browser it is. Back opens the parent as it was left when they are the same page (asLeft in back.ts). */
export type CameFrom = { from: string; steps: number };

const at = (path: string): Route => {
  const u = new URL(path, "https://app.invalid");
  return parse({ pathname: u.pathname, search: u.search } as Location);
};
/** The next day or the next exercise is one more look at the same page, so it still counts as opened from the program or the day. */
const liftKey = (l: LiftPlace): string => (l.at ? `${l.at.program}/${l.at.slot ? "exercise" : l.at.day ? "day" : ""}` : l.exercise ? "how-to" : "exercises");
const mineKey = (m: MinePlace): string => (m.build ? `build/${m.workout ?? ""}` : m.workout ? `mine/${m.workout}/${m.slot ? "exercise" : ""}` : "");
/** Tabs and filters of one page share a key: moving between them isn't opening another page. */
function pageKey(r: Route): string {
  switch (r.name) {
    case "member": return `member/${r.page}/${r.n ?? (r.all ? "all" : "")}/${r.event ?? ""}/${r.command ?? ""}/${r.athlete ?? ""}/${r.post ?? ""}/${r.lift ? liftKey(r.lift) : r.mine ? mineKey(r.mine) : r.board && r.board.at !== "board" ? r.board.ref : ""}`;
    case "work": return r.filter ? "work/follow-ups" : "work";
    case "development": case "giving": case "thankYous": return "development";
    case "eventSignupsEvent": case "eventPlan": case "checkinEvent": return `event/${r.id}`;
    case "geography": return r.state ? "geography/state" : "development";
    default: return "id" in r ? `${r.name}/${r.id}` : "cohort" in r && r.name === "classNotes" ? `${r.name}/${r.cohort}` : r.name;
  }
}
/** Read by both sides, signed in or not. */
const isPublic = (r: Route) => r.name === "legal" || r.name === "realWcf" || r.name === "phoneIcon";
/** Pages that never count as the one a page was opened from: signing in, joining, a notice, and the page that allows an AI agent. */
const noReturn = (r: Route) => r.name === "tag" || r.name === "login" || isPublic(r) || r.name === "connectAgent" || r.name === "notfound"
  || (r.name === "member" && (r.page === "signin" || r.page === "reset" || r.page === "join" || r.page === "signup" || r.page === "hours" || r.page === "stopReminders"));

/** What the browser remembers with this page, if it was opened from another page of the app. */
export function readCameFrom(state: unknown = history.state): CameFrom | null {
  const s = state as Partial<CameFrom> | null;
  return s && typeof s.from === "string" && /^\/(?!\/)/.test(s.from) && Number.isInteger(s.steps) && s.steps! > 0 ? { from: s.from, steps: s.steps! } : null;
}
export function nextCameFrom(here: string, to: string, now: CameFrom | null): CameFrom | null {
  const a = at(here), b = at(to);
  if (pageKey(a) === pageKey(b)) return now && { from: now.from, steps: now.steps + 1 };
  if (noReturn(a) || (!isPublic(b) && (a.name === "member") !== (b.name === "member"))) return null;
  return { from: here, steps: 1 };
}
const cameFrom = (to: string) => nextCameFrom(location.pathname + location.search, to, readCameFrom());
export const routeAt = at;

/** up: a step up to the page this one belongs to. That page then doesn't count as opened from the one below it. */
export function navigate(to: string, up = false): void {
  if (to === location.pathname + location.search) return;
  history.pushState(up ? null : cameFrom(to), "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

/** The same page showing something else (a filter): the address follows, without a new step for the Back button or a jump to the top. */
export function restate(to: string): void {
  if (to === location.pathname + location.search) return;
  history.replaceState(history.state, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(() => parse(location));
  useEffect(() => {
    const on = () => setR(parse(location));
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return r;
}

/** Same-origin link that navigates without a reload. Modifier-clicks open normally. */
export const onLink = (e: React.MouseEvent<HTMLAnchorElement>): void => follow(e, false);
/** The same for a link up to the page this one belongs to (see navigate). */
export const onLinkUp = (e: React.MouseEvent<HTMLAnchorElement>): void => follow(e, true);
/** The same for tabs partway down a page: the address follows, and the page stays where it is (see restate). */
export const onLinkHere = (e: React.MouseEvent<HTMLAnchorElement>): void => follow(e, false, true);
function follow(e: React.MouseEvent<HTMLAnchorElement>, up: boolean, here = false): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = e.currentTarget.getAttribute("href");
  if (!href || !href.startsWith("/")) return;
  e.preventDefault();
  if (here) restate(href);
  else navigate(href, up);
}
