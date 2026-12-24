// Private messages between two people in one class, or two graduates (Seth, Dec 23 2026: "network with each other and
// communicate laterally"; Dec 24: classmates too), and with a class coach or graduate who said they are open to contact (contacts.ts).
// Shared by the Worker (worker/messages.ts) and the pages. The rules are in Salesforce (WCF_MemberMessages).
// No browser or Worker globals here.
//
// Nobody at WCF reads a message in the app unless one of the two people reports one. A moderator then sees that message
// and the few before it, and nothing else of the conversation. Members read that here, before they turn messages on,
// and again wherever they write one. How WCF handles a worrying message is still open with A.J.: nothing here may promise
// that anyone is watching, or when anyone will answer.

import type { BuiltWorkout } from "./member-workouts";

export const MESSAGE_MAX = 1000;
/** Messages shown at a time, the newest first to load. */
export const MESSAGE_PAGE = 50;
/** How many messages before a reported one a moderator sees. The same number is in WCF_AppForum.CONTEXT (a test compares them). */
export const REPORT_CONTEXT = 5;

/**
 * What a member reads before turning messages on. Change the words = change the version (the day, then .2, .3), and
 * everyone is asked again before they write another message. The version they agreed to is saved with the day.
 * Draft wording for WCF to approve.
 */
export const MESSAGE_TERMS = {
  version: "2026-12-24.2",
  points: [
    "Messages are between two people in the same class, or two alumni, and only once both have turned them on. Anyone in a class or finished can also write to a class coach or an alum who chose to be open to contact.",
    "The two of you are the only people who see a message in the app, unless one of you reports it. WCF staff can't open or search conversations here.",
    `If either of you reports a message, a WCF moderator sees that message and the ${REPORT_CONTEXT} before it, with both of your names. They never see the rest.`,
    "Messages are kept in WCF's records system, including any you take back. The few people who run that system for WCF could reach them there, for example if the law requires it.",
    "Nobody is watching for messages, so this isn't a way to get help. In an emergency, call 911. For the Veterans Crisis Line, call 988 and press 1, or text 838255.",
    "You can take back a message you sent, block someone, or turn messages off at any time. Someone you block isn't told.",
    "Keep private details out: phone numbers, addresses, and health or legal details, yours or anyone else's.",
  ],
} as const;

/** Someone this member can see here: first name, last initial and photo. ref is a handle for this member only. */
export interface MessagePerson { ref: string; name: string; photo: string | null }

/** One conversation in the list. person is who it is with; talk is its own handle. */
export interface MessageTalk {
  talk: string; person: MessagePerson;
  /** ISO time of the last message that still shows, and how it starts. Null text = it was taken back. */
  at: string | null; last: string | null;
  /** The member wrote that last one. */
  mine: boolean;
  unread: boolean;
}

/**
 * GET /api/member/messages. member = they are in a class or have finished the course (nobody else has messages); on = WCF has messages
 * switched on; takes = this member turned them on and has read the words as they are now; again = they had them on, and
 * the words have changed since. The lists are empty until takes is true, except blocked.
 */
export interface MemberMessages {
  member: boolean; on: boolean; takes: boolean; again: boolean;
  talks: MessageTalk[];
  /** Everyone they can write to, by first name. */
  people: MessagePerson[];
  blocked: MessagePerson[];
}

export interface MessageItem {
  ref: string; mine: boolean;
  /** Their own, taken down by WCF. They are told only that. */
  hidden: boolean;
  text: string; at: string;
  /** A workout its sender built and sent with it (member-workouts.ts). */
  workout: BuiltWorkout | null;
  /** This member has reported it. */
  reported: boolean;
}

/**
 * ok = they can write; wait = one message is already waiting for the other person's first answer; off = the other
 * person isn't taking messages. "off" reads the same whether they switched messages off or blocked this member.
 */
export const TALK_STATES = ["ok", "wait", "off"] as const;
export type TalkState = (typeof TALK_STATES)[number];

/** One conversation, oldest message first. talk is null until the first message. more = a handle for older ones. */
export interface MessageThread { person: MessagePerson; talk: string | null; state: TalkState; messages: MessageItem[]; more: string | null }

/** After sending. support = show the crisis lines to the writer (WCF's setting). It never says why. */
export interface MessageSent { talk: string; message: MessageItem; state: TalkState; support: boolean }
