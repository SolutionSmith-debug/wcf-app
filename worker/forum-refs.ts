// Handles for the community, private messages and the Fitness page (worker/forum.ts, messages.ts, fitness.ts, workouts.ts), the workbook (workbook.ts)
// and volunteer outreach (member-outreach.ts).
//
// The browser never gets a Salesforce id. It gets a sealed ref: what it names, the member it was made for and when it
// runs out, encrypted by the Worker. A ref opens only for that member and only as the kind it was made as, so one
// copied from someone else, or a post's ref sent where a person's belongs, reads as "not found".

import { open, seal } from "./crypto";
import { now } from "./session";
import type { Env } from "./types";
import { isOnlyOne, type SpaceKind } from "../src/lib/forum";

/** A Salesforce record Id, or a sample person's. Never sent to the browser. */
const RECORD_ID = /^(?:[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?|003SAMPLE[0-9]{7})$/;
export const isId = (x: unknown): x is string => typeof x === "string" && RECORD_ID.test(x);
/** Long enough to read, write and send; a stale page just reloads. */
const REF_S = 12 * 3600;

/** What a ref can name by one Id: a post, the photo or the video on a post, a group, a topic, a person, a conversation, a message, something on the Fitness page (fitness.ts), a leaderboard result or the video of one (leaderboard.ts), a workout they built (workouts.ts), something they wrote in a lesson's workbook or a prompt in it (workbook.ts), a blood test (labs.ts), an outreach volunteer's task or a record of theirs (member-outreach.ts). */
export type OneKind = "fpost" | "fpic" | "fvid" | "fgroup" | "ftopic" | "fperson" | "mtalk" | "mmsg" | "fititem" | "fitlog" | "leader" | "lvideo" | "fitmine" | "wbentry" | "wbprompt" | "lab" | "votask" | "vorec";
/** Place in a list: older than this moment, and this Id. */
export interface Before { at: number; id: string }
interface OneRef { p: OneKind; c: string; i: string; x: number }
interface SpaceRef { p: "fspace"; c: string; k: SpaceKind; i: string | null; x: number }
interface MoreRef { p: "fmore"; c: string; k: SpaceKind; i: string | null; t: string | null; a: number; b: string; x: number }
interface TalkMoreRef { p: "mmore"; c: string; i: string; a: number; b: string; x: number }
type AnyRef = OneRef | SpaceRef | MoreRef | TalkMoreRef;

async function openAny<T extends AnyRef>(env: Env, contactId: string, ref: unknown, kind: T["p"]): Promise<T | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 600 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<AnyRef>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<AnyRef>;
  } catch {
    return null;
  }
  return r && r.p === kind && r.c === contactId && typeof r.x === "number" && r.x >= now() ? (r as T) : null;
}
const sealed = (env: Env, r: AnyRef): Promise<string> => seal(env.TOKEN_ENC_KEY, JSON.stringify(r));

export const refTo = (env: Env, contactId: string, kind: OneKind, id: string): Promise<string> => sealed(env, { p: kind, c: contactId, i: id, x: now() + REF_S });
export async function idIn(env: Env, contactId: string, kind: OneKind, ref: unknown): Promise<string | null> {
  const r = await openAny<OneRef>(env, contactId, ref, kind);
  return r && isId(r.i) ? r.i : null;
}

/** A space: a class or a group by its Id, or one of the rest (no Id). */
export interface SpaceAt { kind: SpaceKind; id: string | null }
/** What Salesforce calls it. */
export const spaceBody = (s: SpaceAt) => ({ kind: s.kind, ...(s.kind === "class" ? { cohort: s.id } : s.kind === "group" ? { group: s.id } : {}) });
const spaceOk = (r: { k?: unknown; i?: unknown }): boolean => (isOnlyOne(r.k) ? r.i === null : (r.k === "class" || r.k === "group") && isId(r.i));

export const spaceRef = (env: Env, contactId: string, s: SpaceAt): Promise<string> => sealed(env, { p: "fspace", c: contactId, k: s.kind, i: s.id, x: now() + REF_S });
export async function openSpaceRef(env: Env, contactId: string, ref: unknown): Promise<SpaceAt | null> {
  const r = await openAny<SpaceRef>(env, contactId, ref, "fspace");
  return r && spaceOk(r) ? { kind: r.k, id: r.i } : null;
}

const cursorOk = (r: { a?: unknown; b?: unknown }): boolean => isId(r.b) && Number.isSafeInteger(r.a) && (r.a as number) >= 0;
/** Where the next page starts, from Salesforce's {at, id}, or null when there is none. */
export function beforeFrom(x: unknown): Before | null {
  const m = x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
  return cursorOk({ a: m.at, b: m.id }) ? { at: m.at as number, id: m.id as string } : null;
}

/** The next page of a space, or of one topic in the graduates' space. */
export const moreRef = (env: Env, contactId: string, s: SpaceAt, topic: string | null, b: Before): Promise<string> =>
  sealed(env, { p: "fmore", c: contactId, k: s.kind, i: s.id, t: topic, a: b.at, b: b.id, x: now() + REF_S });
export async function openMoreRef(env: Env, contactId: string, ref: unknown): Promise<{ space: SpaceAt; topic: string | null; before: Before } | null> {
  const r = await openAny<MoreRef>(env, contactId, ref, "fmore");
  return r && spaceOk(r) && cursorOk(r) && (r.t === null || (isId(r.t) && r.k === "graduates")) ? { space: { kind: r.k, id: r.i }, topic: r.t, before: { at: r.a, id: r.b } } : null;
}

/** The older messages of one conversation. */
export const talkMoreRef = (env: Env, contactId: string, talk: string, b: Before): Promise<string> =>
  sealed(env, { p: "mmore", c: contactId, i: talk, a: b.at, b: b.id, x: now() + REF_S });
export async function openTalkMoreRef(env: Env, contactId: string, ref: unknown): Promise<{ talk: string; before: Before } | null> {
  const r = await openAny<TalkMoreRef>(env, contactId, ref, "mmore");
  return r && isId(r.i) && cursorOk(r) ? { talk: r.i, before: { at: r.a, id: r.b } } : null;
}
