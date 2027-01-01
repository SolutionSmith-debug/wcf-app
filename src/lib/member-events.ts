// WCF events and volunteering, for everyone with an account: volunteers, donors and program members.
// Shared by the Worker (worker/member-events.ts, worker/app-events.ts) and the pages, so all check the same lists.
// No browser or Worker globals here.

/**
 * The skills a person can offer: the volunteer form's (FormAssembly Form 7), in the groups staff sort volunteers by
 * (Seth, Dec 20 2026: "Separate volunteers by identified skills"). The values are exactly what Salesforce stores; the
 * same list is WCF_MemberEvents.OFFERED. label is how the page shows a value, where it differs.
 */
export const SKILL_GROUPS: { group: string; skills: { value: string; label?: string }[] }[] = [
  { group: "Dogs and peer support", skills: [
    { value: "K9 Training & Support", label: "Dog training and support" }, { value: "Mentoring and Peer Support" },
    { value: "Career Coaching" }, { value: "Group Facilitation", label: "Leading a group" },
  ] },
  { group: "Events", skills: [
    { value: "Event Planning" }, { value: "Event Support and Logistics", label: "Helping at events" },
    { value: "Driving and Transport", label: "Driving" }, { value: "Auctions and In-Kind Donations" },
  ] },
  { group: "Fundraising and partners", skills: [
    { value: "Donor Outreach and Stewardship", label: "Reaching out to donors" },
    { value: "Sponsorship and Corporate Outreach", label: "Sponsors and businesses" }, { value: "Grant Writing" },
  ] },
  { group: "Marketing and creative", skills: [
    { value: "Marketing" }, { value: "Social Media and Outreach", label: "Social media" }, { value: "Writing and Editing" },
    { value: "Graphic Design, Photo, and Video", label: "Design, photos and video" },
  ] },
  { group: "Tech and operations", skills: [
    { value: "Salesforce" }, { value: "MailChimp", label: "Mailchimp" }, { value: "Technology and Websites", label: "Websites" },
    { value: "Technology and Data", label: "Data" }, { value: "Operations and Systems" }, { value: "Admin and Data Entry" },
    { value: "Project Management" },
  ] },
  { group: "Professional services", skills: [
    { value: "Business Consulting" }, { value: "Strategy and Planning" }, { value: "Licensed Professional Services" },
  ] },
  { group: "Something else", skills: [{ value: "Other", label: "Something else (WCF will ask)" }] },
];

/** Every skill value, in the page's order. */
export const SKILLS: readonly string[] = SKILL_GROUPS.flatMap((g) => g.skills.map((s) => s.value));

/** How the page shows one skill value. */
export const skillLabel = (value: string): string => {
  for (const g of SKILL_GROUPS) for (const s of g.skills) if (s.value === value) return s.label ?? s.value;
  return value;
};

/**
 * What someone agrees to before they volunteer, once for each version, saved on their Salesforce record (Seth, Dec 23 2026:
 * "Yes, we should save it to their record"). The page has the three policies; wording is the line beside the box, word for
 * word, and is what gets saved. When WCF changes that page, change version to that day: everyone is asked again.
 */
export const VOLUNTEER_TERMS = {
  version: "2026-12-23",
  url: "https://warriorschoice.org/volunteer/",
  wording: "I have read and agree to Warriors Choice Foundation's volunteer policies: the Volunteer Dismissal Policy, the Confidentiality Policy, and the Release and Waiver of Liability.",
} as const;

/** What a member reads about an event. Plain text, kept short. */
export const EVENT_DETAILS_MAX = 1000;
/** The longest "good to know" note. */
export const EVENT_KNOW_MAX = 500;

export const EVENT_KINDS = ["volunteer", "event", "fundraiser"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
/** The words an event's button can have. The same list is Campaign.App_Button__c in Salesforce. */
export const EVENT_BUTTONS = ["Get tickets", "Register", "Donate", "Learn more"] as const;
export type EventButton = (typeof EVENT_BUTTONS)[number];

/**
 * One upcoming WCF event. ref is an opaque handle for this member only (never a Salesforce id). signUp = they can sign up
 * here (an event with a ticket page of its own can't); going = they are. Never who else is going, or how many.
 * place = the name and town; address = the street address, for directions. cost, who (who it's for), bring (what to bring
 * or wear) and know (parking, children, anything else) are what staff wrote, or null: the page never fills one in.
 */
export interface MemberEvent {
  ref: string; kind: EventKind; name: string; start: string | null; end: string | null; time: string | null; place: string | null; address: string | null;
  cost: string | null; who: string | null; bring: string | null; know: string | null; details: string | null;
  link: { url: string; button: EventButton } | null; image: string | null; featured: boolean; signUp: boolean; going: boolean;
}

/** GET /api/member/events. agreed = they've agreed to the volunteer policies in force, so signing up to help is one tap. */
export interface MemberEvents extends StillToAsk { events: MemberEvent[]; agreed: boolean }
/** What WCF doesn't know yet, asked once after a sign-up and never required: how they heard about WCF, and their state. */
export interface StillToAsk { askHeard: boolean; askState: boolean }
/** How someone heard about WCF (A.J. and Seth, Dec 23 2026). The same list is CampaignMember.Heard_About_WCF__c. */
export const HEARD_ABOUT = ["Friend or family", "Someone in a WCF program", "Social media", "Radio", "TV", "Podcast or news", "Search or website", "Another organization", "A WCF event", "Other"] as const;

/** GET /api/member/me. program = WCF has them in a program, now or before: only then do the program pages show. outreach = staff named them an outreach volunteer, so they have the Outreach page.
 * application = their service dog application: "started" is one saved here and not sent, "asked" someone in no program yet whom WCF asked to apply (a follow-up about it, or a fee code made out to them). */
export interface MemberMe { firstName: string | null; program: boolean; outreach: boolean; application: "started" | "asked" | null }
/**
 * GET /api/member/place, for their menu. resiliency = WCF has them in the Resiliency Program, from the interest form on;
 * finished = they finished the course; checks = weekly checks are part of a class that is running, or one is still open to them.
 */
export interface MemberPlace { resiliency: boolean; finished: boolean; checks: boolean }

/**
 * GET /api/member/volunteering. offered = they've said they'd like to volunteer; skills = the ones they picked; then their own
 * hours. needZip = WCF has no address for them at all, so the form asks for a ZIP code (never required). agreedOn = the day
 * they agreed to the volunteer policies in force (VOLUNTEER_TERMS), or null when they haven't.
 */
export interface MemberVolunteering {
  offered: boolean; skills: string[]; hours: number; hoursThisYear: number; past: { name: string | null; day: string | null; hours: number }[]; needZip: boolean; agreedOn: string | null;
}

// ── staff: the App events page ───────────────────────────────────────────────

/** Whether an event is in the app. Featured = first, and larger. */
export const LISTINGS = ["Featured", "Show", "Hidden"] as const;
export type Listing = (typeof LISTINGS)[number];

export const APP_EVENT_LIMITS = { title: 80, time: 60, place: 120, address: 160, cost: 60, who: 120, bring: 255, know: EVENT_KNOW_MAX, details: EVENT_DETAILS_MAX, url: 255 } as const;

/** One upcoming event as staff see it. name = its campaign in Salesforce; signUps = null when Salesforce wouldn't say. */
export interface AppEvent {
  id: string; kind: EventKind; name: string; title: string; date: string; endDate: string | null; time: string; place: string; address: string;
  cost: string; who: string; bring: string; know: string; details: string; link: string; button: EventButton | null; image: string; listing: Listing; signUps: number | null;
}
export interface AppEventsData { canManage: boolean; events: AppEvent[]; today: string; pictures: boolean }
/** What the form sends. kind is used for a new event only. */
export type AppEventInput = Omit<AppEvent, "id" | "name" | "signUps">;

/** Whether what staff typed for the cost asks people for money: "$75 a seat" does; "Free", "No charge", "$0" and "Donations welcome" don't. */
export function costsMoney(cost: string | null): boolean {
  const t = (cost ?? "").trim().toLowerCase();
  if (/\$\s*[\d,.]*[1-9]/.test(t)) return true;
  return t !== "" && !/\b(?:free|no (?:cost|charge|fee)|donations?|none|nothing)\b|^\$?\s*0(?:\.0+)?$/.test(t);
}

// ── an event's day and time ──────────────────────────────────────────────────

const at = (h: string, m: string | undefined, half: string): number => ((Number(h) % 12) + (half === "p" ? 12 : 0)) * 60 + Number(m ?? 0);
/**
 * The hours in what staff typed for the time, in minutes after midnight: "1 to 4 PM", "9:30 AM - 1 PM", "Noon to 4 PM",
 * "6 PM". end = null when they gave only a start. null for anything else ("Doors open at dusk"): never a guess.
 */
export function eventHours(time: string | null): { start: number; end: number | null } | null {
  const t = (time ?? "").toLowerCase().replace(/(\d|\s)([ap])\.?\s?m\b\.?/g, "$1$2").replace(/\bnoon\b/g, "12p").replace(/\bmidnight\b/g, "12a").replace(/\s+/g, " ").trim();
  const m = /^(1[0-2]|[1-9])(?::([0-5]\d))? ?([ap])?(?: ?(?:to|until|-|\u2013|\u2014) ?(1[0-2]|[1-9])(?::([0-5]\d))? ?([ap]))?$/.exec(t);
  if (!m || !(m[3] || m[6])) return null;
  if (!m[4]) return { start: at(m[1], m[2], m[3]), end: null };
  let end = at(m[4], m[5], m[6]);
  if (end === 0) end = 24 * 60; // until midnight
  // "1 to 4 PM" starts in the afternoon too; "11 to 1 PM" starts in the morning.
  let start = at(m[1], m[2], m[3] ?? m[6]);
  if (!m[3] && start >= end) start -= 12 * 60;
  return start >= 0 && start < end ? { start, end } : null;
}

const DAY = 86_400_000;
const noon = (ymd: string) => Date.parse(`${ymd}T12:00:00Z`);
/** How soon an event is, from today's date (Eastern): "Today", "Tomorrow", "In 5 days", "In 3 weeks", "In 2 months". */
export function howSoon(start: string | null, end: string | null, today: string): string | null {
  if (!start) return null;
  const n = Math.round((noon(start) - noon(today)) / DAY);
  if (Number.isNaN(n)) return null;
  if (n < 0) return end && end >= today ? "On now" : null;
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n < 14) return `In ${n} days`;
  if (n < 60) return `In ${Math.floor(n / 7)} weeks`;
  return `In ${Math.round(n / 30.4)} months`;
}

/**
 * Where each event's own page is: /member/events/<key>. The key is its day, then a number for a second one that day. It
 * goes in the browser's history, so it is the same tomorrow (a ref isn't) and says nothing about the event.
 */
export function eventKeys(events: readonly { ref: string; start: string | null }[]): Map<string, string> {
  const seen = new Map<string, number>(), out = new Map<string, string>();
  for (const e of events) {
    const day = e.start ?? "undated", n = (seen.get(day) ?? 0) + 1;
    seen.set(day, n);
    out.set(e.ref, n === 1 ? day : `${day}-${n}`);
  }
  return out;
}
/**
 * "Your next events" on the Volunteer page: the volunteer events they're signed up for, and the ones they were signed up
 * for earlier on this visit (seen), so one they cancel there stays in view and can be put back. seen holds each event's
 * key, which stays the same from one answer to the next. Its ref doesn't: every answer seals a new one.
 */
export function nextEvents<E extends { ref: string; start: string | null; kind: string; going: boolean }>(events: readonly E[], seen: ReadonlySet<string>): { mine: E[]; seen: Set<string> } {
  const keys = eventKeys(events), all = new Set(seen);
  for (const e of events) if (e.going && e.kind === "volunteer") all.add(keys.get(e.ref)!);
  return { mine: events.filter((e) => all.has(keys.get(e.ref)!)), seen: all };
}
/** What an event's key looks like, for the address bar. */
export const EVENT_KEY = /^(?:\d{4}-\d{2}-\d{2}|undated)(?:-\d{1,2})?$/;

/** Google Maps' directions to a street address. Opens only when someone presses it. */
export const directionsUrl = (address: string): string => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
