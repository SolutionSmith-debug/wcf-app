// "Messages from WCF" (Seth, Dec 23 2026): what staff wrote to this person in the app. Routes are in member.ts.
//
//   GET  /api/member/from-wcf         their own messages, newest first, how many they haven't opened, and how many older ones aren't in the list
//   POST /api/member/from-wcf/read    { to }: the time of the newest one they were shown. One that came since stays new
//
// Like every member read: the Contact comes from the session, and Salesforce's answer (WCF_MemberFromWcf) is refused unless
// it names that same Contact. Only the day, the words and whether it was opened come through: never who wrote it, what
// follow-up it was about, or an Id. One way: they answer by email or by asking for a call.

import type { FromWcf } from "../src/lib/reach";
import { REACH_MAX } from "../src/lib/reach";
import { mustBeFor, ownRecord, servicePost } from "./member-data";
import type { Env } from "./types";

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
export const isMessageTime = (x: unknown): x is string => typeof x === "string" && TIME.test(x) && !Number.isNaN(Date.parse(x));

export function shapeFromWcf(raw: Record<string, unknown>): FromWcf {
  const rows = Array.isArray(raw.messages) ? raw.messages.filter((m): m is Record<string, unknown> => m !== null && typeof m === "object") : [];
  const count = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : 0);
  return {
    unread: count(raw.unread), missing: count(raw.missing),
    messages: rows.slice(0, 50).flatMap((m) => (isMessageTime(m.on) && typeof m.text === "string" && m.text
      ? [{ on: m.on, text: m.text.slice(0, REACH_MAX), seen: m.seen === true }] : [])),
  };
}

export async function fromWcf(env: Env, contactId: string, mock: boolean): Promise<FromWcf> {
  return shapeFromWcf(mock ? sample(contactId) : await ownRecord(env, "/from-wcf", contactId));
}

export async function readFromWcf(env: Env, contactId: string, to: string, mock: boolean): Promise<FromWcf> {
  if (mock) {
    for (const m of box(contactId)) if (m.on <= to) m.seen = true;
    return shapeFromWcf(sample(contactId));
  }
  return shapeFromWcf(mustBeFor(await servicePost(env, "/from-wcf/read", { contact: contactId, to }), contactId));
}

// ── sample data (localhost only) ─────────────────────────────────────────────

const boxes = new Map<string, { on: string; text: string; seen: boolean }[]>();
const second = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
function box(contactId: string) {
  let b = boxes.get(contactId);
  if (!b) {
    b = contactId === "003SAMPLE0000001" ? [{ on: second(Date.now() - 9 * 86_400_000), text: "Thank you for sending your address. Nothing more is needed from you right now.", seen: true }] : [];
    boxes.set(contactId, b);
  }
  return b;
}
const sample = (contactId: string): Record<string, unknown> => {
  const messages = [...box(contactId)].reverse();
  return { contactId, unread: messages.filter((m) => !m.seen).length, messages };
};
/** A sample message staff wrote shows up on the member's side. */
export function sampleArrives(contactId: string, text: string): void { box(contactId).push({ on: second(Date.now()), text, seen: false }); }
/** Test hook. */
export function resetSampleMessages(): void { boxes.clear(); }
