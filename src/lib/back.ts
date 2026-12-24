import type { Route } from "./router";

/** The page a page belongs to, for someone who opened it straight from a link or a bookmark. Null = a first page, with no Back button. */
export type Parent = { href: string; label: string };

/** What the Back button calls a staff page: its menu name, or plain words for one record. */
const RECORD: Partial<Record<Route["name"], string>> = {
  person: "person", eventSignupsEvent: "event", eventPlan: "event", checkinEvent: "event", eventSignupsPerson: "sign-ups for one person", largeEvent: "large event",
  mergePair: "the two records", merge: "record merge", dogReview: "application", boardCycle: "review", givingDonor: "giving history",
};
export const staffBackLabel = (r: Route, titles: Partial<Record<Route["name"], string>>): string =>
  r.name === "work" && r.filter ? "follow-ups" : RECORD[r.name] ?? titles[r.name] ?? "Home";

export function staffParent(r: Route): Parent | null {
  switch (r.name) {
    case "home": case "menu": case "login": case "legal": case "member": return null;
    case "work": return r.filter ? { href: "/work", label: "My work" } : HOME;
    case "person": case "mergePair": case "merge": return { href: "/people", label: "People" };
    case "teams": case "classNotes": return { href: `/resiliency?cohort=${encodeURIComponent(r.cohort)}`, label: "the class" };
    case "nextClass": case "formTime": return { href: "/resiliency", label: "Resiliency" };
    case "dogReview": return { href: "/service-dog", label: "Service Dog" };
    case "checkinEvent": return { href: "/check-in", label: "all events" };
    case "checkinScan": return { href: `/check-in/${r.id}`, label: "the list" };
    case "eventSignupsEvent": case "eventPlan": return { href: "/event-signups", label: "all events" };
    case "eventSignupsPerson": return { href: "/event-signups?tab=people", label: "everyone" };
    case "largeEvent": return { href: "/large-events", label: "Large events" };
    case "boardCycle": case "boardRoster": case "boardRegister": return { href: "/board", label: "Board review" };
    case "alertSettings": return { href: "/alerts", label: "Alerts" };
    case "givingDonor": return { href: "/development/giving", label: "giving histories" };
    case "connectAgent": return { href: "/agents", label: "AI agents" };
    default: return HOME;
  }
}
const HOME: Parent = { href: "/", label: "Home" };

/** home: what this person's first page is called ("My steps", or "Home" for a volunteer or donor). */
export function memberParent(r: Route, home: string): Parent | null {
  if (r.name !== "member") return null;
  switch (r.page) {
    case "home": case "signin": case "hours": return null;
    case "reset": case "signup": case "join": return { href: "/member/signin", label: "sign-in" };
    case "training": return r.n === undefined ? { href: "/member", label: home } : { href: "/member/training", label: "all modules" };
    case "checks": return r.n === undefined ? { href: "/member", label: home } : { href: "/member/checks", label: "all weeks" };
    case "events": return r.event === undefined ? { href: "/member", label: home } : { href: "/member/events", label: "all events" };
    case "certificate": return { href: "/member/class", label: "My class" };
    case "photo": return { href: "/member/account", label: "Account" };
    case "messages": return { href: "/member/community", label: "Community" };
    case "pass": return { href: "/member/volunteer", label: "Volunteer" };
    default: return { href: "/member", label: home };
  }
}
