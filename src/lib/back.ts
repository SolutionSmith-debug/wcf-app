import { CHECKIN_TABS, checkinHref } from "./checkin";
import type { LiftPlace } from "./lifting";
import { MINE_HREF, builtHref, type MinePlace } from "./member-workouts";
import { routeAt, type CameFrom, type Route } from "./router";
import type { TrackKey } from "./tracks";
import { BOOK_HREF } from "./workbook";

/** The page a page belongs to, one level up: where its Back button goes. Null = a first page, with no Back button. */
export type Parent = { href: string; label: string };

/** The step that led here, when it was from the parent itself (the same class or record, whatever else was picked on it). Null = open the parent afresh. */
export function asLeft(parent: Parent, came: CameFrom | null): CameFrom | null {
  if (!came) return null;
  const up = new URL(parent.href, "https://app.invalid"), from = new URL(came.from, "https://app.invalid");
  const same = up.pathname === from.pathname && routeAt(parent.href).name === routeAt(came.from).name && [...up.searchParams].every(([k, v]) => from.searchParams.get(k) === v);
  return same ? came : null;
}

/** What a staff page is called in plain words: its menu name, or what kind of record it is. */
const RECORD: Partial<Record<Route["name"], string>> = {
  person: "person", classPerson: "person", classRecord: "class record", eventSignupsEvent: "event", eventPlan: "event", checkinEvent: "event", eventSignupsPerson: "sign-ups for one person", outreachVolunteer: "outreach volunteer", largeEvent: "large event",
  mergePair: "the two records", merge: "record merge", dogReview: "application", trainingSession: "session", dog: "dog", dogFeeding: "feeding tracker", personLabs: "blood work", boardCycle: "review", boardMeeting: "board meeting", boardItem: "review item", registration: "state registration", roadmapItem: "line of the roadmap", socialChat: "social message", givingDonor: "giving history",
};
export const staffPageLabel = (r: Route, titles: Partial<Record<Route["name"], string>>): string =>
  r.name === "work" && r.filter ? "follow-ups" : RECORD[r.name] ?? titles[r.name] ?? "Home";

/** track: a class facilitator has no Resiliency page, and the class dashboard is their Home. */
export function staffParent(r: Route, track: TrackKey | null = null): Parent | null {
  if (track === "facilitator") {
    if (r.name === "classPeople") return null;
    if (r.name === "classNotes") return { href: `/resiliency/people?cohort=${encodeURIComponent(r.cohort)}`, label: "the class" };
    if (r.name === "runClass") return HOME;
  }
  switch (r.name) {
    case "home": case "menu": case "login": case "legal": case "realWcf": case "phoneIcon": case "member": case "tag": return null;
    case "work": return r.filter ? { href: "/work", label: "Everything waiting" } : HOME;
    case "person": case "mergePair": case "merge": return { href: "/people", label: "Participants" };
    case "teams": case "classNotes": return { href: `/resiliency?cohort=${encodeURIComponent(r.cohort)}`, label: "the class" };
    case "runClass": return { href: `/resiliency${r.cohort ? `?cohort=${encodeURIComponent(r.cohort)}` : ""}`, label: "Resiliency" };
    case "classRecords": return { href: `/resiliency/run${r.cohort ? `?cohort=${encodeURIComponent(r.cohort)}` : ""}`, label: "Run a class" };
    case "classRecord": return { href: `/resiliency/records?cohort=${encodeURIComponent(r.cohort)}`, label: "Class records" };
    case "missionBrief": return { href: `/resiliency/run?cohort=${encodeURIComponent(r.cohort)}`, label: "Run a class" };
    case "classPeople": return { href: `/resiliency/run${r.cohort ? `?cohort=${encodeURIComponent(r.cohort)}` : ""}`, label: "Run a class" };
    case "classPerson": return { href: "/resiliency/people", label: "Class dashboard" };
    case "classSlides": return { href: "/resiliency/run", label: "Run a class" };
    case "present": case "slideshow": return null;
    case "nextClass": return { href: `/resiliency${r.cohort ? `?cohort=${encodeURIComponent(r.cohort)}` : ""}`, label: "Resiliency" };
    case "classSetup": return r.fresh || r.cohort ? { href: "/resiliency/setup", label: "Set up a class" } : { href: "/resiliency", label: "Resiliency" };
    case "formTime": return { href: "/resiliency", label: "Resiliency" };
    case "dogReview": return { href: "/service-dog", label: "Service Dog" };
    case "trainingSessions": return { href: "/training", label: "Handler training" };
    case "trainingSession": return { href: "/training/one-on-one", label: "all sessions" };
    case "dog": return { href: "/service-dog/dogs", label: "Dogs" };
    case "dogFeeding": return { href: `/service-dog/dogs/${r.id}`, label: "the dog" };
    case "personLabs": return { href: "/blood-work", label: "Blood work" };
    case "checkinEvent": return { href: "/check-in", label: "all events" };
    case "checkinScan": return { href: `/check-in/${r.id}`, label: "the list" };
    case "eventSignupsEvent": case "eventPlan": return { href: "/event-signups", label: "all events" };
    case "eventSignupsPerson": return { href: "/volunteers", label: "Volunteers" };
    case "outreachVolunteer": return { href: "/volunteers?tab=outreach", label: "Outreach volunteers" };
    case "largeEvent": return r.view === "summary" ? { href: `/large-events/${r.id}/checklist`, label: "the checklist" } : { href: "/large-events", label: "Large events" };
    case "boardMeeting": case "boardReviews": return { href: "/board", label: "Board" };
    case "boardItem": return { href: "/board?tab=items", label: "Review items" };
    case "boardCycle": case "boardRoster": case "boardRegister": return { href: "/board/reviews", label: "Board reviews" };
    case "roadmapItem": case "roadmapWorkbook": return { href: "/roadmap", label: "Executive roadmap" };
    case "registration": return { href: "/state-registrations", label: "State registrations" };
    case "socialChat": return { href: "/social", label: "Social messages" };
    case "alertSettings": return { href: "/alerts", label: "Alerts" };
    case "givingDonor": return { href: "/development/giving", label: "giving histories" };
    case "geography": return r.state ? { href: "/donor-geography", label: "the whole map" } : HOME;
    case "connectAgent": return { href: "/agents", label: "AI agents" };
    default: return HOME;
  }
}
const HOME: Parent = { href: "/", label: "Home" };

/** An exercise in a day belongs to the day, the day to its program, and a program or the exercise list to all programs. */
function liftParent(l: LiftPlace | undefined): Parent | null {
  if (!l) return null;
  if (l.exercise) return { href: "/member/fitness/exercises", label: "all exercises" };
  const program = `/member/fitness/programs/${l.at?.program}`;
  if (l.at?.slot) return { href: `${program}/${l.at.week}/${l.at.day}`, label: "the whole day" };
  return l.at?.day ? { href: program, label: "the program" } : { href: "/member/fitness/programs", label: "all programs" };
}

/** A member's own workouts: an exercise belongs to its workout, changing one to that workout, and a workout to the list. The list is a tab of Fitness. */
function mineParent(m: MinePlace | undefined): Parent | null {
  if (!m || (!m.workout && !m.build)) return null;
  return m.workout && (m.slot || m.build) ? { href: builtHref(m.workout), label: "the workout" } : { href: MINE_HREF, label: "My workouts" };
}

/** What one module, week, command or program on the member side is called. Null = the page's own menu name says it. */
export function memberRecord(r: Route): string | null {
  if (r.name !== "member") return null;
  if (r.page === "training" && r.n !== undefined) return `Module ${r.n}`;
  if (r.page === "checks" && r.n !== undefined) return `Week ${r.n}`;
  if (r.page === "workbook") return r.n !== undefined ? `the Week ${r.n} workbook` : r.all ? "the whole workbook" : null;
  if (r.lesson !== undefined) return "the lesson";
  if (r.board && r.board.at !== "board") return r.board.at === "item" ? "the review item" : "the board meeting";
  if (r.checkin) return CHECKIN_TABS.find((t) => t.key === r.checkin)?.label ?? null;
  if (r.command !== undefined) return "the command";
  if (r.tab === "leaderboard") return r.event !== undefined ? "sending a result" : r.athlete === undefined ? "Leaderboard" : "their results";
  if (r.event !== undefined) return "the event";
  if (r.post !== undefined) return "the post";
  if (r.mine) return r.mine.build ? "the workout builder" : r.mine.slot ? "the exercise" : r.mine.workout ? "the workout" : "My workouts";
  if (r.lift?.at) return r.lift.at.slot ? "the exercise" : r.lift.at.day ? "the whole day" : "the program";
  return r.lift ? (r.lift.exercise ? "the exercise" : "all exercises") : null;
}

/** home: what this person's first page is called ("My steps", or "Home" for a volunteer or donor). */
export function memberParent(r: Route, home: string): Parent | null {
  if (r.name !== "member") return null;
  switch (r.page) {
    case "home": case "signin": case "hours": case "stopReminders": return null;
    case "reset": case "signup": case "join": return { href: "/member/signin", label: "sign-in" };
    case "training": return r.n === undefined ? { href: "/member", label: home } : { href: "/member/training", label: "all modules" };
    case "checks": return r.n === undefined ? { href: "/member", label: home } : { href: "/member/checks", label: "all weeks" };
    case "workbook": return r.n === undefined && !r.all ? { href: "/member", label: home } : { href: BOOK_HREF, label: "Workbook" };
    case "checkin": return r.lesson === undefined ? { href: "/member", label: home } : { href: checkinHref("lessons"), label: "all lessons" };
    case "events": return r.event === undefined ? { href: "/member", label: home } : { href: "/member/events", label: "all events" };
    case "practice": return r.command === undefined ? { href: "/member", label: home } : { href: "/member/practice", label: "Training log" };
    case "dogHealth": case "dogFood": case "dogFeeding": return { href: "/member/dog", label: "My dog" };
    case "dogLessons": case "oneOnOne": return { href: "/member/training", label: "Training lessons" };
    case "dogTag": return { href: "/member/dog", label: "My dog" };
    case "fitness": return r.athlete !== undefined || r.event !== undefined ? { href: "/member/fitness/leaderboard", label: "Leaderboard" } : liftParent(r.lift) ?? mineParent(r.mine) ?? { href: "/member", label: home };
    case "certificate": return { href: "/member/class", label: "My class" };
    case "photo": return { href: "/member/account", label: "Account" };
    case "community": return r.post === undefined ? { href: "/member", label: home } : { href: "/member/community", label: "Community" };
    case "messages": return { href: "/member/community", label: "Community" };
    case "board": return !r.board || r.board.at === "board" ? { href: "/member", label: home } : r.board.at === "item" ? { href: "/member/board?tab=items", label: "Review items" } : { href: "/member/board", label: "Board" };
    case "pass": return { href: "/member/volunteer", label: "Volunteer" };
    default: return { href: "/member", label: home };
  }
}
