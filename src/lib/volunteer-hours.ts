// Volunteer hours for work outside an event, waiting for WCF's approval, and the service-hours certificate made from
// approved hours. Shared by the Worker (worker/hours.ts, hours-staff.ts, hours-link.ts) and the pages, so all check the
// same things. No browser or Worker globals here.

/** What kind of work it was. The same list is Work_Kind__c on Volunteer Hours in Salesforce. */
export const WORK_KINDS = [
  "Marketing and social media", "Photos, video and design", "Office and admin work", "Technology and websites", "Fundraising and outreach",
  "Dog training and care", "Driving and deliveries", "Mentoring and peer support", "Professional services", "Something else",
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/** Where it was done. The same list is Work_Place__c on Volunteer Hours in Salesforce. */
export const WORK_PLACES = ["Home or online", "WCF office or training site", "In the community", "My workplace"] as const;
export type WorkPlace = (typeof WORK_PLACES)[number];

/** Salesforce's own text field holds this many characters. */
export const WORK_DETAILS_MAX = 255;
/** Entries one person can have waiting at once. */
export const WAITING_MAX = 20;
/** How far back a day can be, as for hours staff add. */
export const HOURS_BACK_DAYS = 365;
/** Longer for staff: they may get to an entry weeks after it was sent. */
export const STAFF_BACK_DAYS = 455;
/** How long a volunteer's own link works. */
export const LINK_DAYS = 90;
/**
 * The token in a link's address, after the #. An email program can leave a stray % in it, which a browser can't read as an
 * address at all: that is a link that doesn't work, so the answer is no token, never a page that won't open.
 */
export function linkToken(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
}

export interface WorkEntry { day: string; hours: number; kind: WorkKind; place: WorkPlace; details: string }

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const etToday = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const realDay = (d: unknown): d is string => {
  if (typeof d !== "string" || !YMD.test(d)) return false;
  const t = Date.parse(`${d}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
};
export const firstDay = (at = Date.now(), back = HOURS_BACK_DAYS): string => new Date(Date.parse(`${etToday(at)}T12:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);

export type EntryProblem = "bad_day" | "bad_hours" | "bad_kind" | "bad_place" | "bad_details";

/** One entry as typed: every part is needed. A day in the last 12 months (Eastern), and 0.25 to 24 hours in quarter hours. */
export function checkEntry(b: Record<string, unknown>, back = HOURS_BACK_DAYS, at = Date.now()): WorkEntry | EntryProblem {
  if (!realDay(b.day) || b.day > etToday(at) || b.day < firstDay(at, back)) return "bad_day";
  const h = b.hours;
  if (typeof h !== "number" || !(h >= 0.25 && h <= 24) || !Number.isInteger(h * 4)) return "bad_hours";
  const kind = WORK_KINDS.find((k) => k === b.kind), place = WORK_PLACES.find((k) => k === b.place);
  if (!kind) return "bad_kind";
  if (!place) return "bad_place";
  const details = typeof b.details === "string" ? b.details.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim() : "";
  if (details.length < 3 || details.length > WORK_DETAILS_MAX) return "bad_details";
  return { day: b.day, hours: h, kind, place, details };
}

export const ENTRY_TEXT: Record<EntryProblem, string> = {
  bad_day: "Pick a day in the last 12 months, not in the future.",
  bad_hours: "Hours must be in quarter hours, from 0.25 to 24. Two and a half hours is 2.5.",
  bad_kind: "Pick the kind of work.",
  bad_place: "Pick where the work was done.",
  bad_details: `Say in a few words what was done, up to ${WORK_DETAILS_MAX} characters.`,
};

/** Hours WCF has approved: an event's (name), or work outside one (kind, place, details). */
export interface ApprovedHours { day: string | null; hours: number; event: string | null; kind: WorkKind | null; place: WorkPlace | null; details: string | null }

/** The same with who signed for them, for the certificate itself. The pages never get the name. */
export interface SignedHours extends ApprovedHours { signedBy: string | null; signedOn: string | null }

export const SIGNATURE_MAX = 80;
/** The name typed to sign for hours, tidied, or null when it isn't a name. WCF_VolunteerHours.signature checks the same. */
export function cleanSignature(x: unknown): string | null {
  const s = typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim() : "";
  return s.length <= SIGNATURE_MAX && /\p{L}.*\p{L}/u.test(s) ? s : null;
}

/** ref: an opaque handle for this person only, to take the entry back. */
export interface WaitingHours extends WorkEntry { ref: string }

/**
 * A person's own hours. agreed = they've agreed to the volunteer policies in force. declined: entries WCF couldn't count
 * in the last 60 days, and never why. more = there are older approved hours than this holds.
 */
export interface MyHours {
  firstName: string | null; today: string; agreed: boolean; waiting: WaitingHours[]; approved: ApprovedHours[]; declined: WorkEntry[]; more: boolean;
}

/**
 * Whether hours a volunteer just sent are waiting now, when they weren't before the press. The answer to a save can be lost
 * after Salesforce kept the hours: the page then said they couldn't be saved, and a second try said "You already sent these
 * same hours". So the page reads the hours again before it says that. The same work is what Salesforce calls the same
 * (WCF_VolunteerHours.isDuplicate): the day, the hours, the kind and the words.
 */
export function hoursWereSent(before: MyHours, after: MyHours, sent: WorkEntry): boolean {
  const same = (w: WorkEntry) => w.day === sent.day && w.hours === sent.hours && w.kind === sent.kind && w.details === sent.details;
  return after.waiting.some(same) && !before.waiting.some(same);
}

// ── staff ────────────────────────────────────────────────────────────────────

/** An entry waiting for a super admin or community relations. own = it's the signed-in person's, so someone else decides. */
export interface EntryToApprove extends WorkEntry { id: string; personId: string; name: string; sentOn: string | null; own: boolean }
/** signer: the name to fill in the signature with. null on the shared community relations sign-in, where the person using it types theirs. */
export interface HoursToApprove { today: string; signer: string | null; waiting: EntryToApprove[]; more: boolean }
/** One volunteer, for their link and certificate. Whether there is an email address, never the address. unsigned: approved hours nobody has signed for. */
/** Why WCF doesn't email someone who may well have an address: they asked (opted out, or do not contact), or their record says so. */
export const NO_MAIL_TEXT = { asked: "They asked not to be emailed.", record: "Their record says not to email them." } as const;
export type NoMail = keyof typeof NO_MAIL_TEXT;

/** hasEmail: WCF may email them. noMail: why not, when it isn't a missing address. */
export interface VolunteerHoursPerson { personId: string; name: string; hasEmail: boolean; noMail: NoMail | null; approved: ApprovedHours[]; unsigned: { entries: number; hours: number }; more: boolean }

// ── the certificate ──────────────────────────────────────────────────────────

/** A certificate covers every approved hour ("all"), a calendar year ("2026"), or two days and all between ("2026-01-01_2026-03-31"). */
export function periodDays(period: unknown): { from: string | null; to: string | null } | null {
  if (period === "all") return { from: null, to: null };
  if (typeof period !== "string") return null;
  if (/^20\d{2}$/.test(period)) return { from: `${period}-01-01`, to: `${period}-12-31` };
  const [from, to, ...rest] = period.split("_");
  return rest.length === 0 && realDay(from) && realDay(to) && from <= to ? { from, to } : null;
}

/** The approved hours in a period, oldest first. Hours without a day count only towards "all". */
export function hoursIn<T extends ApprovedHours>(approved: readonly T[], period: string): T[] {
  const p = periodDays(period);
  if (!p) return [];
  return approved.filter((h) => (p.from === null || (h.day !== null && h.day >= p.from)) && (p.to === null || (h.day !== null && h.day <= p.to)))
    .sort((a, b) => (a.day ?? "").localeCompare(b.day ?? ""));
}
export const totalHours = (rows: readonly { hours: number }[]): number => Math.round(rows.reduce((n, r) => n + r.hours, 0) * 100) / 100;

/** "3 hours", "1 hour", "2.5 hours". */
export const sayHours = (n: number): string => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${n === 1 ? "hour" : "hours"}`;

/** The calendar years with approved hours, newest first. */
export const yearsOf = (approved: readonly ApprovedHours[]): string[] =>
  [...new Set(approved.flatMap((h) => (h.day ? [h.day.slice(0, 4)] : [])))].sort().reverse();
