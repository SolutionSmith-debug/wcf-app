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

export const EVENT_KINDS = ["volunteer", "event", "fundraiser"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
/** The words an event's button can have. The same list is Campaign.App_Button__c in Salesforce. */
export const EVENT_BUTTONS = ["Get tickets", "Register", "Donate", "Learn more"] as const;
export type EventButton = (typeof EVENT_BUTTONS)[number];

/**
 * One upcoming WCF event. ref is an opaque handle for this member only (never a Salesforce id). signUp = they can sign up
 * here (an event with a ticket page of its own can't); going = they are. Never who else is going, or how many.
 */
export interface MemberEvent {
  ref: string; kind: EventKind; name: string; start: string | null; end: string | null; time: string | null; place: string | null; details: string | null;
  link: { url: string; button: EventButton } | null; image: string | null; featured: boolean; signUp: boolean; going: boolean;
}

/** GET /api/member/events. agreed = they've agreed to the volunteer policies in force, so signing up to help is one tap. */
export interface MemberEvents { events: MemberEvent[]; agreed: boolean }

/** GET /api/member/me. program = WCF has them in a program, now or before: only then do the program pages show. */
export interface MemberMe { firstName: string | null; program: boolean }

/**
 * GET /api/member/volunteering. offered = they've said they'd like to volunteer; skills = the ones they picked; then their own
 * hours. needZip = WCF has no address for them at all, so the form asks for a ZIP code (never required). agreedOn = the day
 * they agreed to the volunteer policies in force (VOLUNTEER_TERMS), or null when they haven't.
 */
export interface MemberVolunteering {
  offered: boolean; skills: string[]; hours: number; hoursThisYear: number; past: { name: string | null; day: string | null; hours: number }[]; needZip: boolean; agreedOn: string | null;
}

// ── staff: the App events page ───────────────────────────────────────────────

/** Whether an event is in the app. Featured = first, with its picture. */
export const LISTINGS = ["Featured", "Show", "Hidden"] as const;
export type Listing = (typeof LISTINGS)[number];

export const APP_EVENT_LIMITS = { title: 80, time: 60, place: 120, details: EVENT_DETAILS_MAX, url: 255 } as const;

/** One upcoming event as staff see it. name = its campaign in Salesforce; signUps = null when Salesforce wouldn't say. */
export interface AppEvent {
  id: string; kind: EventKind; name: string; title: string; date: string; endDate: string | null; time: string; place: string; details: string;
  link: string; button: EventButton | null; image: string; listing: Listing; signUps: number | null;
}
export interface AppEventsData { canManage: boolean; events: AppEvent[]; today: string; pictures: boolean }
/** What the form sends. kind is used for a new event only. */
export type AppEventInput = Omit<AppEvent, "id" | "name" | "signUps">;
