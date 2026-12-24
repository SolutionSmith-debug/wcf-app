// One-on-one training (Seth, Dec 24 2026): a dog handler asks for a Zoom session with a trainer about their dog, and reads the trainer's notes after it.
// Shared by the pages and the Worker (worker/training-sessions.ts, training-sessions-staff.ts), so both use the same rules. The same limits are in the
// Apex classes WCF_MemberTrainingSessions and WCF_AppTrainingSessions.

export const SESSION_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const DAY_NAME: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
export const SESSION_TIMES = ["Morning", "Afternoon", "Evening"] as const;
/** How long a session can be, in minutes. */
export const SESSION_LENGTHS = [15, 20, 30, 45, 60, 90] as const;
export const ASK_MAX = 1000;
export const TOPICS_MAX = 5;
export const TOPIC_LEN = 60;
export const ROUGH_MAX = 10_000;
export const PART_MAX = 2000;
const LINK_MAX = 255;

/** The parts of a trainer's notes the handler reads, in order. practiceNext is one thing a line. */
export interface SessionParts { workedOn: string | null; howItWent: string | null; practiceNext: string | null; watchFor: string | null }
export const PART_KEYS = ["workedOn", "howItWent", "practiceNext", "watchFor"] as const;
export type PartKey = (typeof PART_KEYS)[number];

export interface SessionWhen { startsAt: string; minutes: number }
/** Whether a session's planned time has passed. */
export const sessionOver = (s: { startsAt: string | null; minutes: number | null }, now = Date.now()): boolean =>
  s.startsAt !== null && Date.parse(s.startsAt) + (s.minutes ?? 60) * 60_000 < now;

// ── the handler's side ───────────────────────────────────────────────────────

/** "off": WCF called it off. One the handler took back themselves isn't listed. */
export type MemberSessionState = "asked" | "set" | "done" | "off";
export interface MemberTrainingSession {
  ref: string;
  dog: string;
  state: MemberSessionState;
  topics: string[];
  ask: string | null;
  days: string[];
  times: string[];
  /** They had a time and asked for another one. */
  newTime: boolean;
  askedOn: string | null;
  startsAt: string | null;
  minutes: number | null;
  joinUrl: string | null;
  notes: (SessionParts & { sharedOn: string; seen: boolean }) | null;
}
export interface MemberTrainingSessions {
  topics: string[];
  dogs: { ref: string; name: string; /** Nothing is open for this dog, so they can ask. */ canAsk: boolean }[];
  sessions: MemberTrainingSession[];
}
export interface SessionAsk { dog: string; topics: string[]; ask: string; days: string[]; times: string[] }

/** The days and times in words: "Mondays or Wednesdays, in the evening". "Any day" with nothing picked. */
export function suitsText(days: string[], times: string[]): string {
  const or = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`);
  const d = days.length === 0 || days.length === 7 ? "Any day" : or(days.map((x) => `${DAY_NAME[x] ?? x}s`));
  return times.length === 0 || times.length === 3 ? `${d}, any time` : `${d}, in the ${or(times.map((x) => x.toLowerCase()))}`;
}

/** The next session that is set, soonest first, until its time is over. */
export const nextSession = (list: MemberTrainingSession[], now = Date.now()): MemberTrainingSession | null =>
  list.filter((s) => s.state === "set" && !sessionOver(s, now)).sort((a, b) => a.startsAt!.localeCompare(b.startsAt!))[0] ?? null;
/** Notes they haven't opened, newest first. */
export const newNotes = (list: MemberTrainingSession[]): MemberTrainingSession[] => list.filter((s) => s.notes !== null && !s.notes.seen);

/** What to practice as a list: one thing a line, without the dashes or numbers people type in front. */
export const practiceItems = (text: string | null): string[] =>
  (text ?? "").split("\n").map((l) => l.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s+/, "").trim()).filter(Boolean);

// ── the trainers' side ───────────────────────────────────────────────────────

export type StaffSessionStatus = "Asked" | "Scheduled" | "Done" | "Cancelled";
export interface StaffSession {
  id: string;
  personId: string;
  person: string;
  dog: string | null;
  status: StaffSessionStatus;
  topics: string[];
  ask: string | null;
  days: string[];
  times: string[];
  newTime: boolean;
  askedOn: string | null;
  trainerId: string | null;
  trainer: string | null;
  startsAt: string | null;
  minutes: number | null;
  link: string | null;
  sharedOn: string | null;
  seenOn: string | null;
}
export interface StaffSessions { sessions: StaffSession[]; trainers: { id: string; name: string; me: boolean }[] }
export interface StaffSessionDetail extends StaffSession, SessionParts {
  rough: string | null;
  /** What this page last saw: sent back with a change, so nobody writes over someone else's. */
  rev: string;
  earlier: (SessionParts & { id: string; startsAt: string | null })[];
}
/** What became of the email that tells the handler. null = none was due. "none" = WCF may not write to them, or has no address. */
export type SessionTold = "sent" | "held" | "failed" | "none" | null;
export interface StaffSessionSaved { session: StaffSessionDetail; told: SessionTold }
export interface SessionPlan { rev: string; startsAt: string; minutes: number; trainer: string; link: string }
export interface SessionNotes extends SessionParts { rev: string; rough: string | null; share: boolean }

/** A link that joins a Zoom meeting: /j/, /w/ or a personal room. Never /s/ or one with a zak: those start the meeting as its host. */
export function zoomLink(x: unknown): string | null {
  const t = typeof x === "string" ? x.trim() : "";
  return t.length <= LINK_MAX && /^https:\/\/([a-z0-9-]+\.)*zoom\.us\/(j|w|my)\/[A-Za-z0-9._~/?&=%+-]+$/.test(t) && !/zak=/i.test(t) ? t : null;
}
/** The join link inside a pasted Zoom invitation, or null. */
export function linkInInvitation(text: string): string | null {
  for (const m of text.match(/https:\/\/[^\s<>"]+/g) ?? []) if (zoomLink(m)) return zoomLink(m);
  return null;
}
