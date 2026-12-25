// Private messages between two classmates or two graduates: /api/member/messages/* (Seth, Dec 23 2026: "network with
// each other and communicate laterally"; opened to people still in a class on Dec 24). Data from the Apex class WCF_MemberMessages, run by the member service user:
//   GET  /          whether messages are on, their own choice, their conversations, who they can write to, who they blocked
//   POST /turn      {on: true, version} or {on: false}     version = the words they just read (MESSAGE_TERMS)
//   POST /open      {talk: ref}, {person: ref} or {more: ref}
//   POST /send      {talk: ref, text} or {person: ref, text}, and maybe workout: ref   one they built (workouts.ts)
//   POST /report    {message: ref, reason}
//   POST /remove    {message: ref}                         take back their own
//   POST /block     {person: ref, on}
//   GET  /contacts                                       class coaches and alumni who are open to contact, and the member's own choice
//   POST /listed    {on, help}                           be on that list, change what it says, or come off it
//
// OFF unless the community is (MEMBER_COMMUNITY) and a super admin has switched messages on. Salesforce decides who can
// write to whom: two people in one class, or two graduates, who both turned messages on, and neither blocked the other. Someone on
// the list of coaches and alumni who are open to contact (WCF_ForumContacts) can also hear from anyone in a class or finished.
//
// Nobody at WCF reads a message in the app unless one of the two reports one (worker/forum-staff.ts): that message and
// the few before it. So this file never logs or counts anything that would say who wrote to whom. The activity log gets
// "message", "report", "take back", "block", "unblock", "on" and "off" for the member who did it, and nothing else.
// Someone who is blocked is never told: every reason another person can't be written to reads the same here.
//
// The member side's rules hold: the Contact comes only from the session, a person, a conversation and a message are
// named by sealed refs made for this member alone, every answer must name the session's own Contact and is re-shaped
// field by field, and other people show by first name, last initial and photo. No AI agent tool reads or writes this.

import { Hono } from "hono";
import { useMock } from "./data";
import { beforeFrom, idIn, isId, openTalkMoreRef, refTo, talkMoreRef, type Before } from "./forum-refs";
import { sampleMessages, SampleStop } from "./forum-sample";
import { communityOpen } from "./forum-switch";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, memberName, mustBeFor, serviceFetch } from "./member-data";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import { isPhotoId, photoRef } from "./photo-data";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import { HELP, isHelp, type Help, type MemberContacts, type OpenPerson } from "../src/lib/contacts";
import { cleanPostText, isReportReason } from "../src/lib/forum";
import {
  MESSAGE_MAX, MESSAGE_PAGE, MESSAGE_TERMS, TALK_STATES,
  type MemberMessages, type MessageItem, type MessagePerson, type MessageSent, type MessageTalk, type MessageThread, type TalkState,
} from "../src/lib/messages";
import { readShared } from "../src/lib/member-workouts";

export const MESSAGES_BASE = "/services/apexrest/wcfmembermessages/v1";

// ── shaping Salesforce's answers ─────────────────────────────────────────────

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const iso = (x: unknown): string | null => (typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);

async function person(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MessagePerson | null> {
  const name = memberName(raw);
  if (!name || !isId(raw.person) || raw.person === contactId) return null;
  return { ref: await refTo(env, contactId, "fperson", raw.person), name, photo: isPhotoId(raw.photo) ? await photoRef(env, contactId, raw.photo) : null };
}
const people = async (env: Env, contactId: string, raw: unknown, max: number): Promise<MessagePerson[]> =>
  (await Promise.all(list(raw).slice(0, max).map((p) => person(env, contactId, p)))).filter((p): p is MessagePerson => p !== null);

async function talkRow(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MessageTalk | null> {
  const who = await person(env, contactId, raw);
  if (!who || !isId(raw.talk)) return null;
  const last = cleanPostText(raw.last, MESSAGE_MAX);
  return { talk: await refTo(env, contactId, "mtalk", raw.talk), person: who, at: iso(raw.at), last: last && last.replace(/\s+/g, " ").slice(0, 90), mine: raw.mine === true, unread: raw.unread === true };
}

export async function shapeMessages(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberMessages> {
  const member = raw.member === true, on = member && raw.on === true;
  // Someone who agreed to older words reads the new ones before they see or write anything more.
  const current = raw.version === MESSAGE_TERMS.version;
  const takes = on && raw.takes === true && current;
  return {
    member, on, takes, again: on && raw.takes === true && !current,
    talks: takes ? (await Promise.all(list(raw.talks).slice(0, 200).map((t) => talkRow(env, contactId, t)))).filter((t): t is MessageTalk => t !== null) : [],
    people: takes ? await people(env, contactId, raw.people, 2000) : [],
    blocked: member ? await people(env, contactId, raw.blocked, 1000) : [],
  };
}

const helpIn = (x: unknown): Help[] => HELP.map((h) => h.value).filter((h) => Array.isArray(x) && x.includes(h));
export async function shapeContacts(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberContacts> {
  const member = raw.member === true, on = member && raw.on === true, me = obj(raw.me);
  const rows = await Promise.all((on ? list(raw.people).slice(0, 1000) : []).map(async (p): Promise<OpenPerson | null> => {
    const who = await person(env, contactId, p);
    return who && { ...who, coach: p.coach === true, help: helpIn(p.help) };
  }));
  return {
    member, on, people: rows.filter((p): p is OpenPerson => p !== null),
    me: { may: member && me.may === true, open: me.open === true, coach: me.coach === true, help: helpIn(me.help), takes: me.takes === true && me.version === MESSAGE_TERMS.version },
  };
}

async function item(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MessageItem | null> {
  const text = cleanPostText(raw.text, MESSAGE_MAX), at = iso(raw.at), mine = raw.mine === true, hidden = raw.hidden === true;
  // A message WCF took down shows only to the person who wrote it.
  if (!isId(raw.id) || !text || !at || (hidden && !mine)) return null;
  return { ref: await refTo(env, contactId, "mmsg", raw.id), mine, hidden, text, workout: readShared(raw.workout), at, reported: !mine && raw.reported === true };
}
const stateIn = (x: unknown): TalkState => TALK_STATES.find((s) => s === x) ?? "off";

async function shapeThread(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MessageThread> {
  const who = await person(env, contactId, obj(raw.with));
  if (!who) throw new SalesforceError("upstream", "conversation answer did not match");
  const talk = isId(raw.talk) ? raw.talk : null, next = talk ? beforeFrom(raw.more) : null;
  return {
    person: who, talk: talk && (await refTo(env, contactId, "mtalk", talk)), state: stateIn(raw.state),
    messages: (await Promise.all(list(raw.messages).slice(0, MESSAGE_PAGE).map((m) => item(env, contactId, m)))).filter((m): m is MessageItem => m !== null),
    more: talk && next && (await talkMoreRef(env, contactId, talk, next)),
  };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

const REFUSALS = ["closed", "off", "not_taking", "wait_reply", "slow_down", "own_post"] as const;
/** Salesforce said no for a reason the member can be told. */
class MessageRefused extends Error {
  constructor(readonly code: (typeof REFUSALS)[number] | "bad_text") {
    super(code);
  }
}
function refuse(status: number, code: unknown): never {
  const no = REFUSALS.find((r) => r === code);
  if (status === 409 && no) throw new MessageRefused(no);
  if (status === 400 && code === "bad_text") throw new MessageRefused("bad_text");
  throw new SalesforceError(status === 404 ? "not_found" : status === 403 ? "forbidden" : status === 400 ? "bad_request" : "upstream", `member messages ${status}`);
}

async function ask(env: Env, mock: boolean, path: string, contactId: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (mock) {
    try {
      return sampleMessages(path, contactId, body ?? {});
    } catch (e) {
      if (e instanceof SampleStop) refuse(e.status, e.code);
      throw e;
    }
  }
  const res = await serviceFetch(env, path, body ? { base: MESSAGES_BASE, body: { contact: contactId, ...body } } : { base: MESSAGES_BASE, query: { contact: contactId } });
  if (!res.ok) refuse(res.status, obj(await res.json().catch(() => null)).error);
  return mustBeFor(await res.json(), contactId);
}

// ── routes ───────────────────────────────────────────────────────────────────

export const messages = new Hono<{ Bindings: Env; Variables: MemberVars }>();
messages.use("*", requireMember, noInput, async (c, next) => {
  if (!communityOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

/** Plenty for a conversation, not for a script. Salesforce keeps its own daily caps (100 messages, 15 new people). */
const SEND_LIMIT: Limit = { free: 80, capS: 3600, quietS: NIGHT_S };
const OPEN_LIMIT: Limit = { free: 400, capS: 600, quietS: NIGHT_S };
const OTHER_LIMIT: Limit = { free: 40, capS: 3600, quietS: NIGHT_S };
const mock = (c: MC) => useMock(c.env, c.req.url);
/** Exactly these keys, and maybe these others, nothing else: anything naming a record is refused. */
const only = (b: Record<string, unknown> | null, keys: string[], maybe: string[] = []): b is Record<string, unknown> =>
  b !== null && keys.every((k) => Object.hasOwn(b, k)) && Object.keys(b).every((k) => keys.includes(k) || maybe.includes(k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof MessageRefused) return e.code === "slow_down" ? wait(c, 3600) : c.json({ error: e.code }, e.code === "bad_text" ? 400 : 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_messages_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}
const mustBeOk = (r: Record<string, unknown>): void => {
  if (r.ok !== true) throw new SalesforceError("upstream", "not saved");
};

/** Who a request is about: the conversation or the person its ref names, as Salesforce wants it. */
async function whoIn(c: MC, b: Record<string, unknown>): Promise<{ talk: string } | { person: string } | null> {
  const me = c.get("member").contactId;
  const talk = b.talk === undefined ? null : await idIn(c.env, me, "mtalk", b.talk), other = b.person === undefined ? null : await idIn(c.env, me, "fperson", b.person);
  return talk ? { talk } : other ? { person: other } : null;
}

messages.get("/", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shapeMessages(c.env, id, await ask(c.env, mock(c), "/list", id)));
  } catch (e) {
    return trouble(c, "list", e);
  }
});

/** {on: true, version: the words on their screen} or {on: false}. Old words on the screen are refused, so nobody agrees to something they didn't see. */
messages.post("/turn", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!(only(b, ["on", "version"]) && b.on === true) && !(only(b, ["on"]) && b.on === false)) return c.json({ error: "bad_request" }, 400);
  if (b!.on === true && b!.version !== MESSAGE_TERMS.version) return c.json({ error: "changed" }, 409);
  const w = await slowDown(c.env, "member-messages-other", m.memberId, OTHER_LIMIT);
  if (w) return wait(c, w);
  try {
    const on = b!.on === true;
    const r = await ask(c.env, mock(c), "/turn", m.contactId, on ? { on, version: MESSAGE_TERMS.version } : { on });
    if (r.takes !== on) throw new SalesforceError("upstream", "messages choice did not match");
    await log(c, "member.messages", m.contactId, "ok", on ? `on (${MESSAGE_TERMS.version})` : "off");
    return c.json({ takes: on });
  } catch (e) {
    return trouble(c, "turn", e);
  }
});

messages.post("/open", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  const more = only(b, ["more"]);
  if (!b || (!more && !only(b, ["talk"]) && !only(b, ["person"]))) return c.json({ error: "bad_request" }, 400);
  let what: { talk: string; before: Before } | { talk: string } | { person: string } | null;
  if (more) what = await openTalkMoreRef(c.env, m.contactId, b.more);
  else what = await whoIn(c, b);
  if (!what) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-messages-open", m.memberId, OPEN_LIMIT);
  if (w) return wait(c, w);
  try {
    return c.json(await shapeThread(c.env, m.contactId, await ask(c.env, mock(c), "/open", m.contactId, { ...what, version: MESSAGE_TERMS.version })));
  } catch (e) {
    return trouble(c, "open", e);
  }
});

messages.post("/send", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!b || (!only(b, ["talk", "text"], ["workout"]) && !only(b, ["person", "text"], ["workout"]))) return c.json({ error: "bad_request" }, 400);
  const text = cleanPostText(b.text, MESSAGE_MAX);
  if (!text) return c.json({ error: "bad_text" }, 400);
  const to = await whoIn(c, b), workout = b.workout === undefined ? null : await idIn(c.env, m.contactId, "fitmine", b.workout);
  if (!to || (b.workout !== undefined && !workout)) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-messages-send", m.memberId, SEND_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await ask(c.env, mock(c), "/send", m.contactId, { ...to, text, ...(workout ? { workout } : {}), version: MESSAGE_TERMS.version });
    const message = await item(c.env, m.contactId, obj(r.message));
    if (!message || !message.mine || message.hidden || !isId(r.talk) || ("talk" in to && r.talk !== to.talk)) throw new SalesforceError("upstream", "message answer did not match");
    await log(c, "member.messages", m.contactId, "ok", "message"); // never to whom, or that a workout went with it
    return c.json({ talk: await refTo(c.env, m.contactId, "mtalk", r.talk), message, state: stateIn(r.state), support: r.support === true } satisfies MessageSent);
  } catch (e) {
    return trouble(c, "send", e);
  }
});

messages.post("/report", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["message", "reason"]) || !isReportReason(b.reason)) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "mmsg", b.message);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-messages-other", m.memberId, OTHER_LIMIT);
  if (w) return wait(c, w);
  try {
    mustBeOk(await ask(c.env, mock(c), "/report", m.contactId, { message: id, reason: b.reason }));
    await log(c, "member.messages", m.contactId, "ok", "report"); // never the reason or whose message
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "report", e);
  }
});

messages.post("/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["message"])) return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "mmsg", b.message);
  if (!id) return c.json({ error: "not_found" }, 404);
  try {
    mustBeOk(await ask(c.env, mock(c), "/remove", m.contactId, { message: id }));
    await log(c, "member.messages", m.contactId, "ok", "take back");
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "remove", e);
  }
});

/** Coaches and alumni who said others may write to them. */
messages.get("/contacts", async (c) => {
  const id = c.get("member").contactId;
  try {
    return c.json(await shapeContacts(c.env, id, await ask(c.env, mock(c), "/contacts", id)));
  } catch (e) {
    return trouble(c, "contacts", e);
  }
});

/** {on, help: what they can help with, from the list}. Coming off always works, even while messages are switched off. */
messages.post("/listed", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["on", "help"]) || typeof b.on !== "boolean" || !Array.isArray(b.help) || b.help.length > HELP.length || !b.help.every(isHelp)) return c.json({ error: "bad_request" }, 400);
  const w = await slowDown(c.env, "member-messages-other", m.memberId, OTHER_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await ask(c.env, mock(c), "/listed", m.contactId, { on: b.on, help: b.on ? helpIn(b.help) : [], version: MESSAGE_TERMS.version });
    if (r.open !== b.on) throw new SalesforceError("upstream", "choice did not match");
    await log(c, "member.messages", m.contactId, "ok", b.on ? "open to contact" : "not open to contact");
    return c.json({ open: b.on, help: helpIn(r.help) });
  } catch (e) {
    return trouble(c, "listed", e);
  }
});

/** Block someone, or take the block off. Works while messages are switched off too: a block also hides that person's posts. */
messages.post("/block", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!only(b, ["person", "on"]) || typeof b.on !== "boolean") return c.json({ error: "bad_request" }, 400);
  const id = await idIn(c.env, m.contactId, "fperson", b.person);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-messages-other", m.memberId, OTHER_LIMIT);
  if (w) return wait(c, w);
  try {
    mustBeOk(await ask(c.env, mock(c), "/block", m.contactId, { person: id, on: b.on }));
    await log(c, "member.messages", m.contactId, "ok", b.on ? "block" : "unblock"); // never whom
    return c.json({ ok: true });
  } catch (e) {
    return trouble(c, "block", e);
  }
});
