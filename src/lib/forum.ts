// The member community: a place for people in a class, and for graduates, to post and reply (Seth, Dec 20 2026:
// "drop Mighty Networks; the community moves into the web app").
// Shared by the Worker (worker/forum.ts, worker/forum-staff.ts) and the pages, so both check the same limits and lists.
// No browser or Worker globals here.
//
// Called "forum" in code because "community" already names the graduates' events and "Give back" (src/lib/community.ts).
// Members read "Community"; staff read "Member community".

/** A post starts a thread; a reply sits under one. Plain text only. */
export const POST_MAX = 2000;
export const REPLY_MAX = 1000;
/** Threads shown at a time, newest activity first. */
export const PAGE = 20;

/**
 * The spaces. "class" = the people in the member's own class (the same people My class lists); "graduates" = everyone
 * who has finished the course (the Graduates page's list). Nobody sees a space whose list they aren't on.
 */
export const SPACE_KINDS = ["class", "graduates"] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];
export const isSpaceKind = (x: unknown): x is SpaceKind => typeof x === "string" && (SPACE_KINDS as readonly string[]).includes(x);

/**
 * What a member can say about someone else's post. The value is what Salesforce stores; the label is what the member
 * reads. "safety" goes to the top of the moderators' list.
 */
export const REPORT_REASONS = [
  { value: "safety", label: "I'm worried about this person's safety" },
  { value: "unkind", label: "It's unkind or disrespectful" },
  { value: "private", label: "It shares someone's private details" },
  { value: "other", label: "Something else" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
export const isReportReason = (x: unknown): x is ReportReason => REPORT_REASONS.some((r) => r.value === x);
export const reportLabel = (r: ReportReason): string => REPORT_REASONS.find((x) => x.value === r)!.label;

/** Why a moderator took a post down. Staff only: a member is never told which. */
export const HIDE_REASONS = [
  { value: "unkind", label: "Unkind or disrespectful" },
  { value: "private", label: "Private details" },
  { value: "safety", label: "Safety concern" },
  { value: "off_topic", label: "Doesn't belong in this space" },
  { value: "other", label: "Something else" },
] as const;
export type HideReason = (typeof HIDE_REASONS)[number]["value"];
export const isHideReason = (x: unknown): x is HideReason => HIDE_REASONS.some((r) => r.value === x);

/**
 * A post or reply as its writer typed it: plain text, line breaks kept (two in a row at most), nothing unprintable.
 * Null when empty or longer than max. Used on the way in and again on what Salesforce sends back.
 */
export function cleanPostText(x: unknown, max: number): string | null {
  if (typeof x !== "string" || x.length > max * 4) return null;
  const t = x.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/g, " ")
    .replace(/[ \t]+/g, " ").split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length >= 1 && t.length <= max ? t : null;
}

// ── what a member sees ───────────────────────────────────────────────────────

/**
 * How a post stands for the member looking at it:
 *  shown    everyone in the space sees it
 *  waiting  their own, not yet showing to others (a moderator reads it first)
 *  hidden   their own, taken down by a moderator
 *  gone     no longer shown (taken back, taken down, or its writer has left): only ever a thread that still has replies
 */
export type PostState = "shown" | "waiting" | "hidden" | "gone";

/**
 * One reply. ref is an opaque handle for this member only (never a Salesforce id). name is "Sam R." (first name and
 * last initial), or null for WCF's own posts and for a post that is gone. photo is a sealed ref to their profile photo.
 */
export interface ForumReply {
  ref: string;
  name: string | null;
  photo: string | null;
  /** Posted by WCF staff. Shown as "Warriors Choice Foundation": never a staff name. */
  wcf: boolean;
  mine: boolean;
  state: PostState;
  /** Null when the post is gone. */
  text: string | null;
  /** ISO time it was posted. */
  at: string;
}
export interface ForumPost extends ForumReply { replies: ForumReply[] }

export interface ForumSpace {
  /** An opaque handle for this member only. */
  ref: string;
  kind: SpaceKind;
  /** The class's name; null for the graduates' space. */
  name: string | null;
  posts: ForumPost[];
  /** A handle for the next page of older threads, or null when there are none. */
  more: string | null;
}

/**
 * GET /api/member/forum. open = WCF has opened the community; posting = new posts and replies are being taken.
 * A member in no class who hasn't finished has no spaces.
 */
export interface MemberForum { open: boolean; posting: boolean; spaces: ForumSpace[] }

/** After a post or reply. support = show the support note (a setting WCF controls; never says why). */
export interface ForumPosted { post: ForumPost | ForumReply; support: boolean }

// ── what a moderator sees (staff) ────────────────────────────────────────────

export const STAFF_STATUSES = ["waiting", "shown", "hidden", "removed"] as const;
/** waiting = a moderator hasn't decided; removed = its writer took it back. */
export type StaffPostStatus = (typeof STAFF_STATUSES)[number];
export const isStaffStatus = (x: unknown): x is StaffPostStatus => typeof x === "string" && (STAFF_STATUSES as readonly string[]).includes(x);
/** Why a post is waiting: every post is read first, it matched a watch phrase, or members reported it. */
export const HELD_FOR = ["review", "watch", "reported"] as const;
export type HeldFor = (typeof HELD_FOR)[number];

export interface StaffPost {
  id: string;
  /** POST-000123 */
  ref: string;
  kind: SpaceKind;
  /** The class it was posted in; null for the graduates' space. */
  cohortId: string | null;
  /** That class's name. */
  space: string | null;
  /** The thread it replies to, with the start of its words, or null for a post that starts a thread. */
  replyTo: { id: string; text: string | null } | null;
  /** The member who wrote it, or null for a post made as WCF. */
  author: { personId: string; name: string } | null;
  /** The staff member who posted it as WCF, or null. */
  postedBy: string | null;
  text: string;
  at: string;
  status: StaffPostStatus;
  heldFor: HeldFor | null;
  /** It matched a watch phrase. A prompt to read it closely: never a finding about the person. */
  watch: boolean;
  /** Open reports from members: the reason and when. Never who. */
  reports: { reason: ReportReason; at: string | null }[];
  /** The last decision on it. */
  decided: { action: "show" | "hide"; by: string | null; on: string | null; reason: HideReason | null } | null;
  /** The signed-in moderator wrote it as a participant: they can read it, and another moderator decides. */
  own: boolean;
}

export interface ForumSettings {
  /** Members can open the community. */
  open: boolean;
  /** New posts and replies are being taken. Off = members can read only. */
  posting: boolean;
  /** Every post waits until a moderator has read it. Off = posts show right away. */
  reviewFirst: boolean;
  /** A post that matches a watch phrase waits until a moderator has read it, even when others show right away. */
  holdWatched: boolean;
  /** After a post that matches a watch phrase, its writer sees the support note with the crisis lines. */
  supportNote: boolean;
  /** A post reported by this many different members waits until a moderator has read it. 0 = reports never hide a post. */
  reportsToHide: number;
  /** Matching ignores capitals and punctuation, and only whole words count. */
  watchPhrases: string[];
}
export const REPORTS_TO_HIDE_MAX = 5;
export const PHRASES_MAX = 200;
export const PHRASE_MAX = 80;
export const SETTING_KEYS = ["open", "posting", "reviewFirst", "holdWatched", "supportNote", "reportsToHide", "watchPhrases"] as const;

/** A watch phrase as stored: lower case, letters, numbers, apostrophes and single spaces. Null when nothing is left. */
export function cleanPhrase(x: unknown): string | null {
  if (typeof x !== "string" || x.length > PHRASE_MAX * 2) return null;
  const t = x.normalize("NFC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  return t.length >= 2 && t.length <= PHRASE_MAX ? t : null;
}

/** Settings from a form or from Salesforce, field by field. Null when anything is missing, extra or out of range. */
export function cleanSettings(b: Record<string, unknown> | null): ForumSettings | null {
  if (!b || Object.keys(b).length !== SETTING_KEYS.length || !SETTING_KEYS.every((k) => Object.hasOwn(b, k))) return null;
  const flags = [b.open, b.posting, b.reviewFirst, b.holdWatched, b.supportNote];
  if (!flags.every((f) => typeof f === "boolean")) return null;
  const n = b.reportsToHide;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > REPORTS_TO_HIDE_MAX) return null;
  if (!Array.isArray(b.watchPhrases) || b.watchPhrases.length > PHRASES_MAX) return null;
  const phrases: string[] = [];
  for (const p of b.watchPhrases) {
    const c = cleanPhrase(p);
    if (!c) return null;
    if (!phrases.includes(c)) phrases.push(c);
  }
  return {
    open: b.open as boolean, posting: b.posting as boolean, reviewFirst: b.reviewFirst as boolean, holdWatched: b.holdWatched as boolean,
    supportNote: b.supportNote as boolean, reportsToHide: n, watchPhrases: phrases,
  };
}

/** A class or the graduates' space, for a moderator to open. */
export interface StaffSpace { kind: SpaceKind; cohortId: string | null; name: string | null; posts: number; lastPostOn: string | null }

/** GET /api/forum. */
export interface ForumOverview {
  asOf: string;
  /** The signed-in person may change the settings (a super admin). */
  canSet: boolean;
  /** The signed-in person moderates: they get the waiting list and the spaces. */
  moderator: boolean;
  settings: ForumSettings;
  /** Nobody has saved the settings yet: these are the built-in ones. */
  builtIn: boolean;
  changedBy: string | null;
  changedOn: string | null;
  /** Staff who moderate the community (hold the Community moderator role). Empty = members can't post. */
  moderators: string[];
  /** Waiting posts, then shown posts members have reported: safety reports and watch phrases first, then oldest first. */
  queue: StaffPost[];
  /** Posts left out of the list because the signed-in person wrote them as a participant: another moderator reads those. */
  own: number;
  spaces: StaffSpace[];
}

/** Where the next page of a space starts. */
export interface StaffCursor { at: number; id: string }
/** One space as a moderator reads it: every thread and reply, whatever its status. */
export interface StaffThread extends StaffPost { replies: StaffPost[] }
export interface StaffSpaceData { asOf: string; space: { kind: SpaceKind; cohortId: string | null; name: string | null }; threads: StaffThread[]; more: StaffCursor | null }

/** The waiting list's order: a safety report or a watch phrase first, then the oldest. */
export function queueOrder(a: StaffPost, b: StaffPost): number {
  const urgent = (p: StaffPost) => (p.watch || p.reports.some((r) => r.reason === "safety") ? 0 : 1);
  return urgent(a) - urgent(b) || a.at.localeCompare(b.at);
}
