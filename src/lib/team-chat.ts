// Team chat: staff writing to each other in the Team Room (Seth and A.J., Dec 28 2026). Shared by the page and the Worker
// (worker/team-chat.ts). Salesforce (WCF_AppTeamChat) decides who sees which message.

import { TRACK_KEYS, TRACK_LABEL, type TrackKey } from "./tracks";

/** Longest message or reply. Keep in step with WCF_AppTeamChat.TEXT_MAX. */
export const CHAT_MAX = 2000;
/** How many messages the page asks for at first, how many more each time, and the most Salesforce gives. */
export const CHAT_STEP = 50, CHAT_MOST = 300;

/** Who a message can go to besides one person: everyone, a responsibility, or leadership (staff on no track). */
export const GROUPS = ["everyone", ...TRACK_KEYS, "leadership"] as const;
export type ChatGroup = (typeof GROUPS)[number];
export type ChatTo = ChatGroup | "person";
export const isTo = (x: unknown): x is ChatTo => x === "person" || (GROUPS as readonly unknown[]).includes(x);
export const GROUP_LABEL: Record<ChatGroup, string> = { everyone: "Everyone", ...TRACK_LABEL, leadership: "Leadership" };

export const CHAT_VIEWS = [
  { key: "all", label: "All messages" }, { key: "me", label: "For me to do" }, { key: "asked", label: "I asked" }, { key: "done", label: "Done" },
] as const;
export type ChatView = (typeof CHAT_VIEWS)[number]["key"];
export const chatView = (x: unknown): ChatView => CHAT_VIEWS.find((v) => v.key === x)?.key ?? "all";
export const chatHref = (v: ChatView): string => (v === "all" ? "/team-chat" : `/team-chat?show=${v}`);

/** text: null once its writer took it back. */
export interface ChatWords { id: string; who: string; mine: boolean; text: string | null; at: string }
export interface ChatThread extends ChatWords {
  to: ChatTo;
  personId: string | null;
  person: string | null;
  /** Something to do, by when, and who said it is done. */
  todo: boolean;
  due: string | null;
  doneOn: string | null;
  doneBy: string | null;
  removed: boolean;
  lastOn: string;
  /** Oldest first. answered: how many there are, when a very long talk came without its oldest ones. */
  answers: ChatWords[];
  answered: number;
}
export interface ChatPerson { id: string; name: string; track: TrackKey | null }
export interface ChatData {
  asOf: string;
  people: ChatPerson[];
  /** The signed-in person's own track. null: leadership. */
  track: TrackKey | null;
  threads: ChatThread[];
  /** How many there are in this view, and how many asks wait on this person. */
  total: number;
  waiting: number;
}
/** What became of the email about a new ask. null: none was due. */
export type ChatTold = "sent" | "held" | "failed" | null;
export interface ChatSaved { thread: ChatThread; told: ChatTold }
export interface NewMessage { to: ChatTo; person: string | null; text: string; todo: boolean; due: string | null }

/** Who a message is to, for the person reading it. */
export function toWords(t: Pick<ChatThread, "to" | "person" | "mine">): string {
  if (t.to === "person") return t.mine ? t.person ?? "someone who left" : "you";
  return t.to === "everyone" ? "everyone" : GROUP_LABEL[t.to];
}
/** Who will see what is about to be sent. track: the writer's own. */
export function seenBy(to: ChatTo, person: string | null, track: TrackKey | null): string {
  if (to === "person") return `Only you and ${person ?? "that person"} see this here.`;
  if (to === "everyone") return "All WCF staff with the app see this.";
  if (to === "leadership") return track ? "Leadership sees this." : "Only leadership sees this.";
  return `Everyone on ${GROUP_LABEL[to]} sees this, and so does leadership.`;
}
/** An open ask whose day has passed. today: YYYY-MM-DD. */
export const chatLate = (t: Pick<ChatThread, "todo" | "due" | "doneOn">, today: string): boolean => t.todo && !t.doneOn && t.due !== null && t.due < today;

/** The newest thing on the page, so what came in while it was being read still counts as new. */
export const newestAt = (threads: ChatThread[]): string | null =>
  threads.flatMap((t) => [t.at, ...t.answers.map((a) => a.at)]).reduce<string | null>((a, b) => (a === null || b > a ? b : a), null);
