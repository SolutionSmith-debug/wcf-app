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
export const GROUP_LABEL: Record<ChatGroup, string> = { everyone: "All staff", ...TRACK_LABEL, leadership: "Leadership" };

export const CHAT_VIEWS = [
  { key: "all", label: "All messages" }, { key: "me", label: "For me to do" }, { key: "asked", label: "I asked" }, { key: "done", label: "Done" },
] as const;
/** board: everything written to everyone (Seth, Dec 28 2026: "a running message board that is all staff"). It has a page of its own. */
export type ChatView = (typeof CHAT_VIEWS)[number]["key"] | "board";
export const BOARD_HREF = "/team-chat/all-staff";
export const chatView = (x: unknown): ChatView => CHAT_VIEWS.find((v) => v.key === x)?.key ?? "all";
export const chatHref = (v: ChatView): string => (v === "all" ? "/team-chat" : v === "board" ? BOARD_HREF : `/team-chat?show=${v}`);

/** text: null once its writer took it back. */
export interface ChatWords { id: string; who: string; mine: boolean; text: string | null; at: string }
/** One time something was checked off (done) or opened again. */
export interface ChatStep { who: string; at: string; done: boolean }
/** Something to do: the message itself (the same id), or a line added under it. steps: oldest first. */
export interface ChatTask extends ChatWords { due: string | null; doneOn: string | null; doneBy: string | null; steps: ChatStep[] }
export interface ChatThread extends ChatWords {
  to: ChatTo;
  personId: string | null;
  person: string | null;
  removed: boolean;
  /** The message itself first, when it asks for something, then what was added. */
  tasks: ChatTask[];
  lastOn: string;
  /** Oldest first. answered: how many there are, when a very long talk came without its oldest ones. */
  answers: ChatWords[];
  answered: number;
}
/** The All staff board from outside. news: new to this person. who wrote last, and when; null while it is empty. */
export interface ChatBoard { total: number; news: number; who: string | null; mine: boolean; at: string | null }
export interface ChatPerson { id: string; name: string; track: TrackKey | null }
export interface ChatData {
  asOf: string;
  people: ChatPerson[];
  /** The signed-in person's own track. null: leadership. */
  track: TrackKey | null;
  threads: ChatThread[];
  /** On every view but "all": the things to do, in order. Each is in one of the threads. */
  tasks: string[];
  /** How many there are in this view (messages, or things to do), and how many things wait on this person. */
  total: number;
  waiting: number;
  /** Everything new to this person, the board included. */
  news: number;
  board: ChatBoard;
}
/** What became of the email about a new ask. null: none was due. */
export type ChatTold = "sent" | "held" | "failed" | null;
export interface ChatSaved { thread: ChatThread; told: ChatTold }
export interface NewTask { text: string; due: string | null }
export interface NewMessage { to: ChatTo; person: string | null; text: string; todo: boolean; due: string | null }

/** Who a message is to, for the person reading it. */
export function toWords(t: Pick<ChatThread, "to" | "person" | "mine">): string {
  if (t.to === "person") return t.mine ? t.person ?? "someone who left" : "you";
  return t.to === "everyone" ? "all staff" : GROUP_LABEL[t.to];
}
/** Who will see what is about to be sent. track: the writer's own. */
export function seenBy(to: ChatTo, person: string | null, track: TrackKey | null): string {
  if (to === "person") return `Only you and ${person ?? "that person"} see this here.`;
  if (to === "everyone") return "All WCF staff with the app see this.";
  if (to === "leadership") return track ? "Leadership sees this." : "Only leadership sees this.";
  return `Everyone on ${GROUP_LABEL[to]} sees this, and so does leadership.`;
}
/** Something open whose day has passed. today: YYYY-MM-DD. */
export const chatLate = (t: Pick<ChatTask, "due" | "doneOn">, today: string): boolean => !t.doneOn && t.due !== null && t.due < today;

/** Who a line added to this talk would wait on. Between two people, the one who didn't add it. */
export function waitsOn(t: Pick<ChatThread, "to" | "person" | "mine" | "who">): string {
  if (t.to === "person") return t.mine ? t.person ?? "someone who left" : t.who;
  return GROUP_LABEL[t.to];
}

export interface ChatEvent { key: string; at: string; who: string; did: "added" | "done" | "opened"; task: ChatTask }
/** Everything that happened to a talk's things to do, oldest first. One checked off before steps were kept still shows who did it. */
export function chatHistory(tasks: ChatTask[]): ChatEvent[] {
  return tasks.flatMap((task): ChatEvent[] => {
    const steps = task.doneOn && !task.steps.some((s) => s.done) ? [...task.steps, { who: task.doneBy ?? "Someone", at: task.doneOn, done: true }] : task.steps;
    return [{ key: `${task.id}+`, at: task.at, who: task.who, did: "added", task }, ...steps.map((s, i): ChatEvent => ({ key: `${task.id}${i}`, at: s.at, who: s.who, did: s.done ? "done" : "opened", task }))];
  }).sort((a, b) => a.at.localeCompare(b.at));
}

export interface BoardEvent { key: string; w: ChatWords; to: ChatWords | null }
/** Everything written on the board, newest first. to: the message a reply is under. */
export const boardActivity = (threads: ChatThread[]): BoardEvent[] =>
  threads.flatMap((t): BoardEvent[] => [...(t.removed ? [] : [{ key: t.id, w: t, to: null }]), ...t.answers.map((a) => ({ key: a.id, w: a, to: t }))]).sort((a, b) => b.w.at.localeCompare(a.w.at));

/** The newest thing on the page, so what came in while it was being read still counts as new. */
export const newestAt = (threads: ChatThread[]): string | null =>
  threads.flatMap((t) => [t.at, ...t.answers.map((a) => a.at), ...t.tasks.map((a) => a.at)]).reduce<string | null>((a, b) => (a === null || b > a ? b : a), null);
