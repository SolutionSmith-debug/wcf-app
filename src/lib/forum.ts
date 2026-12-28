// The member community: a place for people in a class, and for graduates, to post and reply (Seth, Dec 20 2026:
// "drop Mighty Networks; the community moves into the web app").
// Shared by the Worker (worker/forum.ts, worker/forum-staff.ts) and the pages, so both check the same limits and lists.
// No browser or Worker globals here.
//
// Called "forum" in code because "community" already names the graduates' events and "Give back" (src/lib/community.ts).
// Members read "Community"; staff read "Member community".

import type { BuiltWorkout } from "./member-workouts";

/**
 * A post has a subject and its words, and opens on a page of its own with the replies underneath; a reply can answer the post or any
 * reply under it (Seth, Dec 24 2026: "something a little bit more like Reddit"). Plain text only. No votes and no scores.
 */
export const POST_MAX = 2000;
export const REPLY_MAX = 1000;
/** A subject, one line. Posts from before there were subjects have none: subjectOf gives a list something to show. */
export const TITLE_MAX = 80;
/** The replies a member gets when they open a post, oldest first (WCF_Forum.THREAD_MAX). The page says how many more there are. */
export const THREAD_MAX = 500;
/** Threads shown at a time, newest activity first. */
export const PAGE = 20;
/** What a writer says is in their photo, for people who can't see it. */
export const ALT_MAX = 200;
/** A topic's or a group's name, and the line about it. Moderators write both. */
export const GROUP_NAME_MAX = 60;
export const ABOUT_MAX = 200;
/** The most topics, and the most groups, that can be open at once (WCF_Forum.GROUPS_MAX). */
export const GROUPS_MAX = 60;

/**
 * The spaces. "class" = the people in the member's own class (the same people My class lists); "graduates" = everyone
 * who has finished the course (the Graduates page's list); "group" = the graduates who joined that group. Nobody sees a
 * space whose list they aren't on. A topic is a label on a post in the graduates' space (Seth, Dec 23 2026: "with
 * different topics and groups"). Moderators add, rename and close both.
 *
 * "board" = posts without a name (Seth, Dec 24 2026: "an anonymous submission board where people can post anonymously.
 * The back office should still be able to see who posts"), for everyone in a class and every graduate, off until a super
 * admin switches it on. Nothing a member is sent there may help them work out who wrote something: no name, photo or
 * handle, the day and not the time, words only, and no difference when they block someone (WCF_Forum has the reasons).
 * The member terms and privacy notice say WCF staff can see who posted: no page may suggest they can't.
 *
 * "wcf" ("From WCF") and "standard" ("The standard": how a dog should do each thing) are written by WCF only, for everyone in a
 * class and everyone who has finished (Seth and A.J., Dec 24 2026). Nobody replies there: an answer would show people's names
 * to classes they aren't in. Each shows once WCF has posted in it.
 */
export const SPACE_KINDS = ["class", "graduates", "group", "board", "wcf", "standard"] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];
/** There is one of it, so it needs no Id: every space but a class and a group. */
export const isOnlyOne = (k: unknown): k is Exclude<SpaceKind, "class" | "group"> => isSpaceKind(k) && k !== "class" && k !== "group";
/** Only WCF writes there. */
export const isWcfOnly = (k: SpaceKind): k is "wcf" | "standard" => k === "wcf" || k === "standard";
/** What members and staff read for the spaces there is one of. The list of everyone who has finished is "Alumni" (A.J., Dec 24 2026); the code says graduates. */
export const SPACE_NAMES: Record<Exclude<SpaceKind, "class" | "group">, string> = { graduates: "Alumni", board: "No names", wcf: "From WCF", standard: "The standard" };
export const isSpaceKind = (x: unknown): x is SpaceKind => typeof x === "string" && (SPACE_KINDS as readonly string[]).includes(x);

/**
 * What a post from WCF can carry besides its words. A spotlight is a person or a dog for one month; a reward is something a person
 * earned and what WCF sent them. Staff decide both: nothing counts workouts or reads anyone's log. The limits are WCF_ForumFeatures'
 * too (a test compares them).
 */
export const FEATURES = ["spotlight", "reward"] as const;
export type Feature = (typeof FEATURES)[number];
export const DOG_MAX = 60;
export const GIFT_MAX = 120;
export const isMonth = (x: unknown): x is string => typeof x === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(x);
/** The month it is now, Eastern: "2026-12". */
export const monthNow = (at = new Date()): string => at.toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);
/** "December 2026" from "2026-12". */
export const monthName = (ym: string): string => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/**
 * What goes with a post from WCF, as staff send it. about = a person's Salesforce Id: they are asked first, and the post shows
 * only once they say yes. alt = what the photo, or the video, shows.
 */
export interface WcfExtras { title: string | null; feature: Feature | null; month: string | null; about: string | null; dog: string | null; gift: string | null; alt: string | null }
/** Why what goes with a post can't be sent, or null when it can: the same rules as WCF_ForumFeatures.fill. file = it has a photo or a video. */
export function extrasProblem(kind: SpaceKind, x: WcfExtras, file: boolean): string | null {
  if (kind === "board" && (file || Object.entries(x).some(([k, v]) => k !== "title" && v !== null))) return "Posts here are words only.";
  if (x.feature && kind !== "wcf") return "A spotlight or a reward goes in From WCF.";
  if (!x.title) return "Give it a subject.";
  if ((x.feature === "spotlight") !== (x.month !== null) || (x.month !== null && !isMonth(x.month))) return "Choose the month.";
  if (x.feature === "spotlight" && !x.about && !x.dog) return "Choose the person, write the dog's name, or both.";
  if (x.feature === "reward" && !x.about) return "Choose who earned it.";
  if (x.feature === "reward" ? !x.gift : x.gift !== null) return "Say what WCF sent them.";
  if (!x.feature && (x.about || x.dog)) return "Choose a spotlight or a reward first.";
  if (file !== (x.alt !== null)) return file ? "Say what the photo or video shows." : "Choose the photo or video again.";
  return null;
}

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

/** One line of plain text: a photo's description, or a topic's or group's name and what it's about. */
export const cleanLine = (x: unknown, max: number): string | null => (typeof x === "string" ? cleanPostText(x.replace(/\s+/g, " "), max) : null);

// ── what a member sees ───────────────────────────────────────────────────────

/**
 * How a post stands for the member looking at it:
 *  shown    everyone in the space sees it
 *  waiting  their own, not yet showing to others (a moderator reads it first)
 *  hidden   their own, taken down by a moderator
 *  gone     no longer shown (taken back, taken down, or its writer has left): only ever one that still has something showing under it
 */
export type PostState = "shown" | "waiting" | "hidden" | "gone";

/**
 * One reply. ref is an opaque handle for this member only (never a Salesforce id). name is "Sam R." (first name and
 * last initial), or null for WCF's own posts and for a post that is gone. photo is a sealed ref to their profile photo.
 */
export interface ForumReply {
  ref: string;
  /** The reply it answers, by its ref in the same thread, or null when it answers the post itself. */
  to: string | null;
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
  /** Its writer, as a handle for "Message" and "Block". Null in a class space, and for WCF's posts and their own. */
  person: string | null;
  /** ISO time others could first see it, or null while it waits: what the "New" mark goes by (isFresh). Always null on the board. */
  shownOn: string | null;
  /** On the board: shown without its writer's name. at is then noon of the day it was posted, and fresh says whether it is new. */
  nameless?: boolean;
  fresh?: boolean;
}
/** What a post from WCF carries, as members see it. about = the person's first name and last initial, aboutPhoto = a ref to their photo; aboutMe = it is about the reader. */
export interface PostCard {
  feature: Feature | null; month: string | null; about: string | null; aboutPhoto: string | null; aboutMe: boolean; dog: string | null; gift: string | null;
  /** A handle for its video, or null. The post's photo is the picture shown before it plays. */
  video: string | null;
}
export interface ForumPost extends ForumReply {
  /** Its subject. Null on a post from before there were subjects, and on one that is gone. */
  title: string | null;
  /** The replies this member would see on opening it. Their words come only then (ForumThread). */
  count: number;
  /** When the newest reply from someone else was shown. Always null on the board, where newReply says whether it is new to them. */
  newest: string | null;
  newReply?: boolean;
  /** Only on a post from WCF that has something besides its subject and words. */
  card: PostCard | null;
  /** The topic it was posted under (the graduates' space only). */
  topic: string | null;
  /** A handle for its photo, or null; alt = what the writer says is in it. */
  picture: string | null;
  alt: string | null;
  /** A workout its writer built and put on it (member-workouts.ts). */
  workout: BuiltWorkout | null;
}

export interface ForumSpace {
  /** An opaque handle for this member only. */
  ref: string;
  kind: SpaceKind;
  /** The class's or the group's name; null for the rest. */
  name: string | null;
  posts: ForumPost[];
  /** A handle for the next page of older threads, or null when there are none. */
  more: string | null;
}

/** POST /api/member/forum/thread: one post, opened. replies come oldest first; missing = how many more there are than these. */
export interface ForumThread { kind: SpaceKind; name: string | null; post: ForumPost; replies: ForumReply[]; missing: number }

export interface ForumTopic { ref: string; name: string; about: string | null }
/** A group graduates can join. members = how many are in it, never who. fresh = something new since they last looked (only in one they joined). */
export interface ForumGroup { ref: string; name: string; about: string | null; joined: boolean; members: number; fresh: boolean }

/**
 * GET /api/member/forum. open = WCF has opened the community; posting = new posts and replies are being taken; photos =
 * a post can carry one; messages = classmates, and graduates, can send each other private messages (src/lib/messages.ts). A member in no
 * class who hasn't finished has no spaces. topics and groups are for graduates. since = when this member last opened the
 * Community page, or null the first time. notices = whether they get the "something new" email, or null when WCF
 * doesn't send it. asks = posts from WCF about this member that wait for their yes: nobody else sees one before that.
 */
export interface MemberForum {
  open: boolean; posting: boolean; photos: boolean; messages: boolean; asks: ForumPost[];
  spaces: ForumSpace[]; topics: ForumTopic[]; groups: ForumGroup[]; since: string | null; notices: { on: boolean } | null;
  /** "Health studies" is on the page (src/lib/health-studies.ts). */
  studies: boolean;
}
/** Something someone else wrote that started showing after this member last looked. */
export const isFresh = (p: ForumReply, since: string | null): boolean => !p.mine && (p.fresh === true || (p.shownOn !== null && since !== null && p.shownOn > since));
/** The post is new to them, or a reply under it is. */
export const hasFresh = (p: ForumPost, since: string | null): boolean => isFresh(p, since) || p.newReply === true || (p.newest !== null && since !== null && p.newest > since);

/** What a list calls a post: its subject, or how its words begin when it has none. */
export function subjectOf(p: { title: string | null; text: string | null }): string {
  if (p.title) return p.title;
  const first = (p.text ?? "").split("\n")[0];
  return startOf(first, TITLE_MAX) || "A post that is no longer showing";
}
/** The start of some words, cut between two of them. */
export function startOf(text: string | null, max: number): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1), at = cut.lastIndexOf(" ");
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

/**
 * Replies in the order they were written, without the ones that are gone and have nothing showing under them. One that is gone and
 * does keeps its place, so an answer never seems to be to something else. An answer comes after what it answers, always.
 */
export function withoutGone<T>(replies: T[], id: (r: T) => string, to: (r: T) => string | null, gone: (r: T) => boolean): T[] {
  const needed = new Set<string>(), keep: T[] = [];
  for (const r of [...replies].reverse()) {
    if (gone(r) && !needed.has(id(r))) continue;
    keep.push(r);
    const up = to(r);
    if (up) needed.add(up);
  }
  return keep.reverse();
}
/** A reply with the answers to it. under = how many there are below it, at every level, that show. */
export interface Branch<T> { reply: T; answers: Branch<T>[]; under: number }
/** The replies as a tree. One whose place can't be found sits right under the post. */
export function branches<T>(replies: T[], id: (r: T) => string, to: (r: T) => string | null, gone: (r: T) => boolean = () => false): Branch<T>[] {
  const at = new Map<string, Branch<T>>(), tops: Branch<T>[] = [];
  for (const reply of replies) {
    const b: Branch<T> = { reply, answers: [], under: 0 }, up = to(reply);
    ((up && at.get(up)?.answers) || tops).push(b);
    at.set(id(reply), b);
  }
  for (const reply of [...replies].reverse()) {
    const b = at.get(id(reply))!;
    b.under = b.answers.reduce((n, a) => n + a.under + (gone(a.reply) ? 0 : 1), 0);
  }
  return tops;
}

/** GET /api/member/forum/new: replies in threads they are part of, conversations with something unread, and posts about them that wait for their yes. */
export interface ForumNew { replies: number; messages: number; asks: number }

/** After a post or reply. support = show the support note (a setting WCF controls; never says why). */
export interface ForumPosted { post: ForumPost | ForumReply; support: boolean }

// ── what a moderator sees (staff) ────────────────────────────────────────────

export const STAFF_STATUSES = ["waiting", "shown", "hidden", "removed"] as const;
/** waiting = a moderator hasn't decided; removed = its writer took it back. */
export type StaffPostStatus = (typeof STAFF_STATUSES)[number];
export const isStaffStatus = (x: unknown): x is StaffPostStatus => typeof x === "string" && (STAFF_STATUSES as readonly string[]).includes(x);
/** Why a post is waiting: every post is read first, it matched a watch phrase, members reported it, it has a photo, or WCF's post is about someone who hasn't said yes. */
export const HELD_FOR = ["review", "watch", "reported", "photo", "yes"] as const;
export type HeldFor = (typeof HELD_FOR)[number];

/** What a post from WCF carries, as staff see it. answer = what the person it is about said, or null when it isn't about a person. */
export interface StaffCard {
  feature: Feature | null; month: string | null; about: { personId: string; name: string } | null; answer: "asked" | "yes" | "no" | null;
  dog: string | null; gift: string | null; video: boolean;
}
/** A class coach a moderator named. listed = they switched on "open to contact" themself, so members see them. */
export interface Coach { personId: string; name: string; listed: boolean }

export interface StaffPost {
  id: string;
  /** POST-000123 */
  ref: string;
  kind: SpaceKind;
  /** The class or the group it was posted in; both null for the rest. */
  cohortId: string | null;
  groupId: string | null;
  /** That class's or group's name. */
  space: string | null;
  /** The topic it was posted under (the graduates' space only). */
  topic: string | null;
  /** It has a photo; alt = what its writer says is in it. */
  picture: boolean;
  alt: string | null;
  /** The workout on it. */
  workout: BuiltWorkout | null;
  /** Its subject. Null on a reply, and on a post from before there were subjects. */
  title: string | null;
  /** Only on a post from WCF that has something besides its subject and words. */
  card: StaffCard | null;
  /** What it answers, a reply or the post itself, with the start of its words, or null for a post that starts a thread. */
  replyTo: { id: string; text: string | null } | null;
  /** The member who wrote it, or null for a post made as WCF and for one on the board (nameless). */
  author: { personId: string; name: string } | null;
  /** A member's post on the board: the name comes only when a moderator asks for it, and that is logged. */
  nameless: boolean;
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

/** Who a post is from when there is no member to name: WCF's own, or a member's whose record was deleted since (it no longer shows to members). */
export const byNobody = (p: Pick<StaffPost, "postedBy">): string => (p.postedBy ? "Warriors Choice Foundation" : "A member whose record was deleted");

/** One line of a private conversation, as a moderator sees it. */
export interface StaffMessageLine { from: { personId: string; name: string } | null; text: string; workout: BuiltWorkout | null; at: string; status: StaffPostStatus }
/**
 * A private message one of the two people reported, with the few before it. A moderator never sees the rest of the
 * conversation, and there is no way to look one up (src/lib/messages.ts says this to members before they write).
 */
export interface StaffMessage extends StaffMessageLine { id: string; ref: string; reports: { reason: ReportReason; at: string | null }[]; before: StaffMessageLine[] }

/** A topic or a group as a moderator manages it. members is 0 for a topic. */
export interface StaffGroup { id: string; kind: "topic" | "group"; name: string; about: string | null; active: boolean; posts: number; members: number }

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
  /** Classmates, and graduates, can send each other private messages. */
  messages: boolean;
  /** A post can carry a photo. */
  photos: boolean;
  /** A post with a photo waits until a moderator has seen it, even when others show right away. */
  reviewPhotos: boolean;
  /** Members who want it get an email that something new is in their account. It never says what. */
  emailNotices: boolean;
  /** People in a class and graduates have a space where a post shows without its writer's name. */
  board: boolean;
  /** A post reported by this many different members waits until a moderator has read it. 0 = reports never hide a post. */
  reportsToHide: number;
  /** Matching ignores capitals and punctuation, and only whole words count. */
  watchPhrases: string[];
}
export const REPORTS_TO_HIDE_MAX = 5;
export const PHRASES_MAX = 200;
export const PHRASE_MAX = 80;
export const SETTING_FLAGS = ["open", "posting", "reviewFirst", "holdWatched", "supportNote", "messages", "photos", "reviewPhotos", "emailNotices", "board"] as const;
export const SETTING_KEYS = [...SETTING_FLAGS, "reportsToHide", "watchPhrases"] as const;

/** A watch phrase as stored: lower case, letters, numbers, apostrophes and single spaces. Null when nothing is left. */
export function cleanPhrase(x: unknown): string | null {
  if (typeof x !== "string" || x.length > PHRASE_MAX * 2) return null;
  const t = x.normalize("NFC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  return t.length >= 2 && t.length <= PHRASE_MAX ? t : null;
}

/** Settings from a form or from Salesforce, field by field. Null when anything is missing, extra or out of range. */
export function cleanSettings(b: Record<string, unknown> | null): ForumSettings | null {
  if (!b || Object.keys(b).length !== SETTING_KEYS.length || !SETTING_KEYS.every((k) => Object.hasOwn(b, k))) return null;
  if (!SETTING_FLAGS.every((k) => typeof b[k] === "boolean")) return null;
  const n = b.reportsToHide;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > REPORTS_TO_HIDE_MAX) return null;
  if (!Array.isArray(b.watchPhrases) || b.watchPhrases.length > PHRASES_MAX) return null;
  const phrases: string[] = [];
  for (const p of b.watchPhrases) {
    const c = cleanPhrase(p);
    if (!c) return null;
    if (!phrases.includes(c)) phrases.push(c);
  }
  return { ...(Object.fromEntries(SETTING_FLAGS.map((k) => [k, b[k]])) as Pick<ForumSettings, (typeof SETTING_FLAGS)[number]>), reportsToHide: n, watchPhrases: phrases };
}

/** Which space: a class by its Id, a group by its Id, or one of the rest by its kind alone. */
export interface SpaceKey { kind: SpaceKind; cohortId: string | null; groupId: string | null }
/** A space for a moderator to open. */
export interface StaffSpace extends SpaceKey { name: string | null; posts: number; lastPostOn: string | null }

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
  /** Private messages with an open report: safety reports first, then the oldest. */
  messages: StaffMessage[];
  /** Every topic and group, open ones first. */
  groups: StaffGroup[];
  coaches: Coach[];
}

/** Where the next page of a space starts. */
export interface StaffCursor { at: number; id: string }
/** One space as a moderator reads it: every thread and reply, whatever its status. */
export interface StaffThread extends StaffPost { replies: StaffPost[] }
export interface StaffSpaceData { asOf: string; space: SpaceKey & { name: string | null }; threads: StaffThread[]; more: StaffCursor | null }

/** The waiting list's order: a safety report or a watch phrase first, then the oldest. */
export function queueOrder(a: StaffPost, b: StaffPost): number {
  const urgent = (p: StaffPost) => (p.watch || p.reports.some((r) => r.reason === "safety") ? 0 : 1);
  return urgent(a) - urgent(b) || a.at.localeCompare(b.at);
}

/** Reported private messages, the same way: a safety report first, then the oldest. */
export function messageOrder(a: StaffMessage, b: StaffMessage): number {
  const urgent = (m: StaffMessage) => (m.reports.some((r) => r.reason === "safety") ? 0 : 1);
  return urgent(a) - urgent(b) || a.at.localeCompare(b.at);
}

const nothing = { state: "gone" as const, text: null, name: null, photo: null, person: null, mine: false, wcf: false, shownOn: null, fresh: false };
/** The member's list once they take a post back: one with replies keeps its place, with nothing in it. */
export function takenBack(posts: ForumPost[], ref: string): ForumPost[] {
  return posts.flatMap((p) => (p.ref !== ref ? [p] : p.count > 0 ? [{ ...p, ...nothing, title: null, topic: null, picture: null, alt: null, workout: null, card: null }] : []));
}
/** The open post once they take back one of its replies. An answered one keeps its place, with nothing in it. */
export const replyTakenBack = (replies: ForumReply[], ref: string): ForumReply[] =>
  withoutGone(replies.map((r) => (r.ref === ref ? { ...r, ...nothing } : r)), (r) => r.ref, (r) => r.to, (r) => r.state === "gone");
