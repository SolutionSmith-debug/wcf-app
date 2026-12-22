// Graduates staying connected: WCF volunteer events and offering to volunteer by skill.
// Shared by the Worker (worker/community.ts) and the pages, so both check the same lists.
// No browser or Worker globals here.

/**
 * The skills a graduate can offer: the volunteer form's (FormAssembly Form 7), in the groups staff sort volunteers by
 * (Seth, Dec 20 2026: "Separate volunteers by identified skills"). The values are exactly what Salesforce stores; the
 * same list is WCF_MemberCommunity.OFFERED. label is how the page shows a value, where it differs.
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

/** Event details are what the website card shows: the day, hours and place. Plain text, kept short. */
export const EVENT_DETAILS_MAX = 600;

/**
 * One upcoming WCF volunteer event. ref is an opaque handle for this member only (never a Salesforce id); going = they
 * are signed up. Never who else is going.
 */
export interface MemberEvent { ref: string; name: string; start: string | null; end: string | null; details: string | null; going: boolean }

/** GET /api/member/community/events. graduate = finished the course; only then are events listed. */
export interface MemberEvents { graduate: boolean; events: MemberEvent[] }

/** GET /api/member/community/giveback. offered = they've said they'd like to volunteer; skills = the ones they picked. */
export interface MemberGiveBack { graduate: boolean; offered: boolean; skills: string[] }
