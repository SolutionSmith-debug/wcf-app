// Social messages (A.J.'s plan "Social Messaging and Salesforce Workflow", approved; Seth, Dec 30 2026: "Connect Meta straight to our
// app"). What people write to WCF's Facebook Page and Instagram account is saved in Salesforce, answered from an automatic menu, and
// read and answered by staff at /social. LinkedIn gives no way in, so those are added by hand. Shared by the Worker and the page.
// Lists in step with WCF_Social (Salesforce); a test compares them.

import type { TrackKey } from "./tracks";

export const SOCIAL_PLATFORMS = [
  { key: "facebook", label: "Facebook", where: "the Facebook Page" },
  { key: "instagram", label: "Instagram", where: "Instagram" },
  { key: "linkedin", label: "LinkedIn", where: "LinkedIn" },
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]["key"];
export const isSocialPlatform = (x: unknown): x is SocialPlatform => SOCIAL_PLATFORMS.some((p) => p.key === x);
export const platformLabel = (p: SocialPlatform): string => SOCIAL_PLATFORMS.find((x) => x.key === p)!.label;

/** What someone can ask about, and whose work it is. null = leadership, like a message nobody has sorted yet. */
export const SOCIAL_TOPICS = [
  { key: "resiliency", label: "Resiliency program", track: "resiliency" },
  { key: "dog", label: "Service dogs", track: "k9" },
  { key: "health", label: "Health and wellness", track: "resiliency" },
  { key: "donate", label: "Donations", track: null },
  { key: "partner", label: "Sponsors and partners", track: "community" },
  { key: "event", label: "Events", track: "community" },
  { key: "volunteer", label: "Volunteering", track: "community" },
  { key: "grants", label: "Grants", track: null },
  { key: "general", label: "Something else", track: null },
] as const satisfies readonly { key: string; label: string; track: TrackKey | null }[];
export type SocialTopic = (typeof SOCIAL_TOPICS)[number]["key"];
export const isSocialTopic = (x: unknown): x is SocialTopic => SOCIAL_TOPICS.some((t) => t.key === x);
export const topicLabel = (t: SocialTopic | null): string => SOCIAL_TOPICS.find((x) => x.key === t)?.label ?? "Not sorted yet";
const TRACK_WORDS: Record<TrackKey, string> = { resiliency: "Resiliency", facilitator: "class facilitators", k9: "Service dog", community: "Community relations" };
/** Who sees a topic, after "goes to". */
export const topicGoesTo = (t: SocialTopic): string => { const k = SOCIAL_TOPICS.find((x) => x.key === t)!.track; return k ? TRACK_WORDS[k] : "leadership"; };

/** How one ended. Nothing here is told to the person. */
export const SOCIAL_OUTCOMES = [
  { key: "answered", label: "Answered here" },
  { key: "form", label: "Sent them to a form" },
  { key: "passed", label: "Someone took it on outside this chat" },
  { key: "quiet", label: "They stopped answering" },
  { key: "spam", label: "Spam, or not for WCF" },
] as const;
export type SocialOutcome = (typeof SOCIAL_OUTCOMES)[number]["key"];
export const isSocialOutcome = (x: unknown): x is SocialOutcome => SOCIAL_OUTCOMES.some((o) => o.key === x);
export const outcomeLabel = (o: SocialOutcome | null): string => SOCIAL_OUTCOMES.find((x) => x.key === o)?.label ?? "Closed";

/** One chat's own page. */
export const socialHref = (id: string): string => `/social/${encodeURIComponent(id)}`;

export const SOCIAL_STEPS = ["menu", "giving", "helping", "offer", "contact", "confirm", "done", "person"] as const;
export type SocialStep = (typeof SOCIAL_STEPS)[number];
export const isSocialStep = (x: unknown): x is SocialStep => (SOCIAL_STEPS as readonly unknown[]).includes(x);

/** Longest texts. An answer is Instagram's limit, the shorter of the two. Keep in step with WCF_Social and WCF_AppSocial. */
export const SOCIAL_MAX = { answer: 1000, body: 4000, name: 120, reach: 120, source: 120 } as const;
/** Meta lets WCF answer this long after the person's last message, and a person at WCF for longer once Meta has allowed that. */
const ANSWER_H = 24, PERSON_DAYS = 7;
export type AnswerBy = "open" | "person" | "over" | "hand";
/** hand: LinkedIn. open: anything may be sent. person: only a staff member's own answer. over: Meta takes nothing until they write again. */
export function answerBy(platform: SocialPlatform, lastIn: string | null, now: number, humanAgent: boolean): AnswerBy {
  if (platform === "linkedin") return "hand";
  const ago = lastIn === null ? Infinity : now - Date.parse(lastIn);
  return ago < ANSWER_H * 3_600_000 ? "open" : humanAgent && ago < PERSON_DAYS * 86_400_000 ? "person" : "over";
}

export type SocialShow = "waiting" | "open" | "closed";
export const SOCIAL_SHOWS = [{ key: "waiting", label: "Waiting for an answer" }, { key: "open", label: "All open" }, { key: "closed", label: "Closed" }] as const satisfies readonly { key: SocialShow; label: string }[];
export const isSocialShow = (x: unknown): x is SocialShow => SOCIAL_SHOWS.some((s) => s.key === x);

/** One chat in a list. Never what was written. */
export interface SocialRow {
  id: string; platform: SocialPlatform;
  /** As it reads on the platform. Never proof of who it is. */
  name: string | null;
  topic: SocialTopic | null;
  /** Something they wrote matched the watch list, and no safety responder has looked after it yet. */
  urgent: boolean;
  /** Waiting for a person since, and the day an answer is due. Null when nobody has to answer. */
  since: string | null; due: string | null; late: boolean;
  lastIn: string | null; closedOn: string | null; outcome: SocialOutcome | null;
  /** The record staff said this is. */
  person: string | null; personId: string | null;
}
export interface SocialList {
  show: SocialShow; items: SocialRow[]; more: boolean; leads: boolean;
  /** Told to leadership without the safety role: how many are with the safety responders. */
  held: number;
  /** Meta won't let the app answer (its key ended, or a permission was taken away), since then. */
  refusedSince: string | null;
  /** Messages from Facebook and Instagram come in here. */
  on: boolean;
}
export type SocialWay = "in" | "auto" | "staff" | "meta";
export interface SocialMessage {
  id: string; way: SocialWay; text: string | null; files: number; at: string;
  /** sending: the app never heard what became of it. gone: taken back, or older than a year. */
  state: "sent" | "sending" | "failed" | "gone";
  by: string | null;
}
export interface SocialChat extends SocialRow {
  messages: SocialMessage[]; older: boolean; step: SocialStep | null;
  /** They asked for no automatic messages. */
  stopped: boolean;
  /** The ad or link they came from, when Meta says. */
  source: string | null;
  /** An email address or phone number they gave for this question, and when they said yes to being contacted. */
  reachBy: string | null; reachOkOn: string | null;
  closedBy: string | null; clearedOn: string | null; clearedBy: string | null;
  /** This person is a safety responder. */
  safety: boolean;
  /** Records with the email address they gave: a hint, never a match. */
  same: { id: string; name: string }[];
  answer: AnswerBy;
}
export interface SocialSaved { chat: SocialChat | null }

export interface SocialWeek {
  /** The Monday. */
  week: string;
  facebook: number; instagram: number; linkedin: number;
  /** Answered by the menu, and within 10 seconds. */
  auto: number; fast: number;
  /** Needed a person: answered by the next weekday, later than that, still waiting, and waiting past it. */
  needed: number; onTime: number; late: number; waiting: number; overdue: number;
  failed: number;
}
export interface SocialNumbers { weeks: SocialWeek[]; topics: Partial<Record<SocialTopic | "none", number>>; today: string }
export const messagesIn = (w: SocialWeek): number => w.facebook + w.instagram + w.linkedin;

/** An email address or a US phone number in what someone typed, or null. A date or a year is neither. */
export function reachIn(text: string): string | null {
  const email = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}/.exec(text)?.[0];
  if (email && email.length <= SOCIAL_MAX.reach) return email;
  for (const [found] of text.matchAll(/\+?\d[\d\s().-]{8,18}\d/g)) {
    const d = found.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  }
  return null;
}

/** Whether an answer is longer than the platform takes. Instagram counts bytes, so an emoji or a curly quote is more than one. */
export const answerTooLong = (p: SocialPlatform, text: string): boolean => (p === "instagram" ? new TextEncoder().encode(text).length : text.length) > SOCIAL_MAX.answer;
