// Board meetings: what comes back from Salesforce (WCF_BoardMeetings), field by field, for the staff pages (board-meetings.ts) and the board
// members' own (member-board.ts), and what a page may send. No Salesforce id reaches a board member's browser: conceal() turns every
// record into a sealed ref made for that member, and every seat into a short key good for that one answer.

import {
  ANSWERS, ATTENDANCE, HOWS, MAX, MEETING_KINDS, MEETING_STATUSES, MINUTES_STATUSES, MOTION_STATES, PART_KEY, PLANS, REPLIES, WAYS, isJoinLink,
  type AgendaPart, type BoardChat, type BoardHome, type BoardMine, type BoardPerson, type BoardTask, type BoardWho, type BoardYours, type ItemFull, type ItemHead, type MeetingFull, type MeetingHead, type MineKind, type Motion, type Seat,
} from "../src/lib/board-meetings";
import { open, sealSame } from "./crypto";
import { isSampleId, isSfId } from "./guard";
import { details, line, list, ymd } from "./member-events";
import { isPhotoId } from "./photo-data";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env } from "./types";

type Raw = Record<string, unknown>;
export const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
export const rid = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) ? x : null);
const say = (x: unknown, max: number): string | null => line(x, max) || null;
const n = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1e6 ? Math.floor(x) : 0);
const some = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1e6 ? Math.floor(x) : null);
const pick = <T extends string>(x: unknown, of: readonly T[]): T | null => of.find((v) => v === x) ?? null;
const ids = (x: unknown): string[] => (Array.isArray(x) ? x.slice(0, 200).flatMap((v) => rid(v) ?? []) : []);
export const webLink = (x: unknown): string | null => (typeof x === "string" && x.length <= MAX.link && /^https:\/\/[^\s"<>]+$/.test(x) ? x : null);
const missing = (what: string) => new SalesforceError("upstream", `no ${what} in the answer`);

// ── shaping what comes back ──────────────────────────────────────────────────

export const shapeWho = (x: unknown): BoardWho => {
  const o = obj(x);
  return { secretary: o.secretary === true, chair: o.chair === true, responder: o.responder === true, seatId: rid(o.seatId), votes: o.votes === true };
};
const shapeSeats = (x: unknown): Seat[] => list(x).slice(0, 200).flatMap((s): Seat[] => {
  const id = rid(s.id), name = line(s.name, 80);
  if (!id || !name) return [];
  return [{
    id, name, title: say(s.title, MAX.seatTitle), office: s.office === "None" ? null : say(s.office, 40), type: say(s.type, 40), voting: s.voting === true, active: s.active === true,
    ...("verified" in s ? { verified: s.verified === true, open: s.open === true, personId: rid(s.personId), person: say(s.person, 121) } : {}),
  }];
});
/** One person on the board. photo is Salesforce's own id here: the member's routes swap it for a ref, and staff never get one. */
function shapePerson(x: unknown): BoardPerson | null {
  const s = obj(x), id = rid(s.id), name = line(s.name, 80);
  return id && name ? {
    id, name, title: say(s.title, MAX.seatTitle), office: s.office === "None" ? null : say(s.office, 40), type: say(s.type, 40), voting: s.voting === true, termStart: ymd(s.termStart), termEnd: ymd(s.termEnd),
    bio: details(s.bio, MAX.bio) || null, photo: isPhotoId(s.photo) ? s.photo : null, mine: s.mine === true,
  } : null;
}
export function shapePeople(raw: unknown): BoardPerson[] {
  const o = obj(raw);
  if (!Array.isArray(o.people)) throw missing("board people");
  return list(o.people).slice(0, 200).flatMap((p) => shapePerson(p) ?? []);
}
export function shapeYours(raw: unknown): BoardYours {
  const o = obj(raw);
  if (!Array.isArray(o.votes) || !Array.isArray(o.meetings)) throw missing("board record");
  return {
    roles: shapeWho(o.roles),
    votes: list(o.votes).slice(0, 100).flatMap((v) => {
      const id = rid(v.id), way = pick(v.way, WAYS), state = pick(v.state, MOTION_STATES), vote = pick(v.vote, ANSWERS), wording = details(v.wording, MAX.wording);
      return id && way && state && vote && wording ? [{ id, way, wording, state, result: pick(v.result, ["Carried", "Not carried"] as const), vote, bySecretary: v.bySecretary === true, at: iso(v.at),
        meetingId: rid(v.meetingId), meeting: say(v.meeting, MAX.title), itemId: rid(v.itemId), item: say(v.item, MAX.topic) }] : [];
    }),
    meetings: list(o.meetings).slice(0, 100).flatMap((m) => { const id = rid(m.id); return id ? [{ id, title: line(m.title, MAX.title), startsAt: iso(m.startsAt), state: pick(m.state, ATTENDANCE), how: pick(m.how, HOWS) }] : []; }),
  };
}
export function shapeHead(x: unknown): MeetingHead | null {
  const o = obj(x), id = rid(o.id), kind = pick(o.kind, MEETING_KINDS), status = pick(o.status, MEETING_STATUSES);
  if (!id || !kind || !status) return null;
  return {
    id, ref: line(o.ref, 20), title: line(o.title, MAX.title), kind, status, startsAt: iso(o.startsAt), minutes: some(o.minutes), place: say(o.place, MAX.place), zoom: o.zoom === true,
    minutesStatus: pick(o.minutesStatus, MINUTES_STATUSES) ?? "Draft", minutesVersion: n(o.minutesVersion),
  };
}
const heads = (x: unknown): MeetingHead[] => list(x).slice(0, 100).flatMap((m) => shapeHead(m) ?? []);
export function shapeMotion(x: unknown): Motion | null {
  const o = obj(x), id = rid(o.id), way = pick(o.way, WAYS), state = pick(o.state, MOTION_STATES), wording = details(o.wording, MAX.wording);
  if (!id || !way || !state || !wording) return null;
  return {
    id, ref: line(o.ref, 20), way, meetingId: rid(o.meetingId), itemId: rid(o.itemId), itemRevision: some(o.itemRevision), minutesOfId: rid(o.minutesOfId), wording, movedById: rid(o.movedById), secondedById: rid(o.secondedById),
    state, setNeeded: some(o.setNeeded), neededWhy: say(o.neededWhy, MAX.why), dueOn: ymd(o.dueOn), openedAt: iso(o.openedAt), closedAt: iso(o.closedAt), inOffice: n(o.inOffice), present: n(o.present), needed: n(o.needed),
    for: n(o.for), against: n(o.against), abstained: n(o.abstained), recused: n(o.recused), result: pick(o.result, ["Carried", "Not carried"] as const), recordUrl: webLink(o.recordUrl), minutesStatus: pick(o.minutesStatus, MINUTES_STATUSES),
    votes: list(o.votes).slice(0, 100).flatMap((v) => {
      const seatId = rid(v.seatId), vote = pick(v.vote, ANSWERS);
      return seatId && vote ? [{ seatId, vote, bySecretary: v.bySecretary === true, at: iso(v.at), signature: say(v.signature, MAX.signature) }] : [];
    }),
    answered: ids(o.answered), mine: pick(o.mine, ANSWERS),
  };
}
const motions = (x: unknown): Motion[] => list(x).slice(0, 100).flatMap((m) => shapeMotion(m) ?? []);
const shapeTasks = (x: unknown): BoardTask[] => list(x).slice(0, 300).flatMap((t): BoardTask[] => {
  const id = rid(t.id), kind = pick(t.kind, ["Review", "Action"] as const);
  return id && kind ? [{
    id, ref: line(t.ref, 20), kind, itemId: rid(t.itemId), item: say(t.item, MAX.topic), meetingId: rid(t.meetingId), what: say(t.what, MAX.what), seatId: rid(t.seatId), person: say(t.person, MAX.name),
    dueOn: ymd(t.dueOn), doneOn: ymd(t.doneOn), answer: details(t.answer, MAX.says), mine: t.mine === true,
  }] : [];
});
export function shapeItemHead(x: unknown): ItemHead | null {
  const o = obj(x), id = rid(o.id), m = obj(o.motion), mid = rid(m.id), way = pick(m.way, WAYS), state = pick(m.state, MOTION_STATES);
  if (!id) return null;
  return {
    id, code: say(o.code, 20), topic: line(o.topic, MAX.topic), section: say(o.section, 40), lane: say(o.lane, 40), neededBy: ymd(o.neededBy), meetingId: rid(o.meetingId), cycleId: rid(o.cycleId), cycle: say(o.cycle, 80), cycleStatus: say(o.cycleStatus, 20),
    disposition: say(o.disposition, 60), decidedOn: ymd(o.decidedOn), recordUrl: webLink(o.recordUrl), asked: ids(o.asked), done: n(o.done),
    motion: mid && way && state ? { id: mid, way, state, result: pick(m.result, ["Carried", "Not carried"] as const), closedAt: iso(m.closedAt), meetingId: rid(m.meetingId), minutesStatus: pick(m.minutesStatus, MINUTES_STATUSES), recorded: m.recorded === true } : null,
    revision: n(o.revision), createdAt: iso(o.createdAt),
  };
}
const items = (x: unknown): ItemHead[] => list(x).slice(0, 200).flatMap((i) => shapeItemHead(i) ?? []);
const KINDS: readonly MineKind[] = ["now", "plan", "minutes", "sign", "review", "action", "write", "correct", "file", "record"];
export const shapeMine = (x: unknown): BoardMine[] => list(x).slice(0, 200).flatMap((m): BoardMine[] => {
  const kind = pick(m.kind, KINDS);
  return kind ? [{ kind, id: rid(m.id), title: line(m.title, MAX.topic), due: ymd(m.due) }] : [];
});

export function shapeHome(raw: unknown, on: { written: boolean; accounts: boolean }): BoardHome {
  const o = obj(raw), chat = obj(o.chat);
  if (!Array.isArray(o.meetings) || !Array.isArray(o.seats)) throw missing("board");
  return {
    roles: shapeWho(o.roles), seats: shapeSeats(o.seats), meetings: heads(o.meetings), written: motions(o.written), items: items(o.items), tasks: shapeTasks(o.tasks),
    replied: list(o.replied).slice(0, 500).flatMap((r) => { const meetingId = rid(r.meetingId); return meetingId ? [{ meetingId, version: n(r.version) }] : []; }),
    chat: o.chat ? { total: n(chat.total), news: n(chat.news), lastAt: iso(chat.lastAt) } : null, mine: shapeMine(o.mine), writtenOpen: on.written, accountsOpen: on.accounts, me: o.me ? shapePerson(o.me) : null,
  };
}
const shapePart = (p: Raw): AgendaPart | null => (typeof p.key === "string" && PART_KEY.test(p.key) && line(p.title, MAX.partTitle)
  ? { key: p.key, title: line(p.title, MAX.partTitle), minutes: some(p.minutes), who: say(p.who, MAX.partWho), about: details(p.about, MAX.partAbout), notes: details(p.notes, MAX.partNotes) } : null);
export function shapeMeeting(raw: unknown, id: string, callHere: boolean): MeetingFull {
  const o = obj(raw), head = shapeHead(o);
  if (!head || head.id.slice(0, 15) !== id.slice(0, 15) || !iso(o.seen)) throw missing("meeting");
  return {
    ...head, presidingId: rid(o.presidingId), recorder: say(o.recorder, MAX.name), zoomLink: isJoinLink(o.zoomLink) ? o.zoomLink : null, zoomPass: typeof o.zoomPass === "string" && /^[\x21-\x7e]{1,20}$/.test(o.zoomPass) ? o.zoomPass : null, zoomOld: o.zoomOld === true, zoomAsked: o.zoomAsked === true,
    noticeOn: ymd(o.noticeOn), noticeHow: say(o.noticeHow, MAX.noticeHow), noticeRecord: webLink(o.noticeRecord), inOffice: n(o.inOffice), quorumNeeded: n(o.quorumNeeded), quorumSet: o.quorumSet === true, quorumBasis: say(o.quorumBasis, MAX.basis),
    openedAt: iso(o.openedAt), adjournedAt: iso(o.adjournedAt), guests: say(o.guests, MAX.guests), agenda: list(o.agenda).slice(0, MAX.parts).flatMap((p) => shapePart(p) ?? []), nextAt: iso(o.nextAt),
    minutesBy: say(o.minutesBy, MAX.name), minutesSentOn: iso(o.minutesSentOn), minutesApprovedOn: ymd(o.minutesApprovedOn), minutesBasis: say(o.minutesBasis, MAX.basis), minutesRecord: webLink(o.minutesRecord), seen: iso(o.seen)!,
    attendance: list(o.attendance).slice(0, 200).flatMap((a) => { const seatId = rid(a.seatId); return seatId ? [{ seatId, plan: pick(a.plan, PLANS), hereAt: iso(a.hereAt), state: pick(a.state, ATTENDANCE), how: pick(a.how, HOWS) }] : []; }),
    motions: motions(o.motions),
    replies: list(o.replies).slice(0, 200).flatMap((r) => {
      const rowId = rid(r.id), seatId = rid(r.seatId), answer = pick(r.answer, REPLIES);
      return rowId && seatId && answer ? [{ id: rowId, seatId, version: n(r.version), answer, note: details(r.note, MAX.correction), settled: r.settled === true, at: iso(r.at) }] : [];
    }),
    tasks: shapeTasks(o.tasks), items: items(o.items), seats: shapeSeats(o.seats), roles: shapeWho(o.roles), callHere,
  };
}
export function shapeItem(raw: unknown, id: string): ItemFull {
  const o = obj(raw), head = shapeItemHead(o);
  if (!head || head.id.slice(0, 15) !== id.slice(0, 15)) throw missing("item");
  return {
    ...head, sponsor: say(o.sponsor, MAX.sponsor), requestedOutcome: details(o.requestedOutcome, MAX.outcome), recommendation: details(o.recommendation, MAX.long), alternatives: details(o.alternatives, MAX.long), impact: details(o.impact, MAX.long),
    evidenceUrl: webLink(o.evidenceUrl), wording: details(o.wording, MAX.wording), tasks: shapeTasks(o.tasks), motions: motions(o.motions), meetings: heads(o.meetings), seats: shapeSeats(o.seats), roles: shapeWho(o.roles),
  };
}
export function shapeChat(raw: unknown): BoardChat {
  const o = obj(raw);
  if (!Array.isArray(o.messages)) throw missing("messages");
  return {
    messages: list(o.messages).slice(-300).flatMap((m) => {
      const id = rid(m.id), at = iso(m.at), text = details(m.text, MAX.says);
      return id && at && text ? [{ id, text, seatId: rid(m.seatId), role: say(m.role, 20), itemId: rid(m.itemId), item: say(m.item, MAX.topic), meetingId: rid(m.meetingId), meeting: say(m.meeting, MAX.title), at, mine: m.mine === true }] : [];
    }),
    total: n(o.total), seats: shapeSeats(o.seats), roles: shapeWho(o.roles),
  };
}

// ── what a page may send ─────────────────────────────────────────────────────

/** Not a value: this box holds something that can't be taken. */
export const BAD = Symbol("bad");
type Check = (x: unknown) => unknown;
/** Words within their limit; null for none. Too long is refused, never cut. */
export const words = (max: number, long = false): Check => (x) => (x === null ? null : typeof x !== "string" || x.length > max ? BAD : (long ? details(x, max) : line(x, max)) || null);
export const theId: Check = (x) => rid(x) ?? BAD;
export const maybe = (f: Check): Check => (x) => (x === null ? null : f(x));
export const oneOf = (of: readonly string[]): Check => (x) => (typeof x === "string" && of.includes(x) ? x : BAD);
export const whole = (from: number, to: number): Check => (x) => (typeof x === "number" && Number.isInteger(x) && x >= from && x <= to ? x : BAD);
export const yes: Check = (x) => (typeof x === "boolean" ? x : BAD);
/** A real day, YYYY-MM-DD. */
export const dayOf: Check = (x) => (ymd(x) && x === new Date(`${x as string}T00:00:00Z`).toJSON()?.slice(0, 10) ? x : BAD);
/** A real moment this century, as the browser writes one. */
export const timeOf: Check = (x) => (iso(x) && (x as string).startsWith("20") && !Number.isNaN(Date.parse(x as string)) ? x : BAD);
export const linkOf: Check = (x) => webLink(x) ?? BAD;
export const several = (most: number): Check => (x) => (Array.isArray(x) && x.length > 0 && x.length <= most && x.every((v) => rid(v)) && new Set(x).size === x.length ? x : BAD);

/** The agenda as the page sent it: every part checked, nothing cut short, no key twice. */
export const agendaOf: Check = (x) => {
  if (!Array.isArray(x) || x.length > MAX.parts) return BAD;
  const out: AgendaPart[] = [];
  for (const raw of x) {
    const p = obj(raw), title = words(MAX.partTitle)(p.title), who = words(MAX.partWho)(p.who), about = words(MAX.partAbout, true)(p.about), notes = words(MAX.partNotes, true)(p.notes), minutes = maybe(whole(0, 240))(p.minutes);
    if (Object.keys(p).sort().join() !== "about,key,minutes,notes,title,who" || typeof p.key !== "string" || !PART_KEY.test(p.key) || out.some((o) => o.key === p.key)) return BAD;
    if (!title || [title, who, about, notes, minutes].includes(BAD)) return BAD;
    out.push({ key: p.key, title: title as string, minutes: minutes as number | null, who: who as string | null, about: about as string | null, notes: notes as string | null });
  }
  return JSON.stringify(out).length > MAX.agenda ? BAD : out;
};

/** The boxes a step takes. must: always there. Anything else in the request, or a box that doesn't fit, and nothing is sent on. */
export function clean(b: Raw | null, must: Record<string, Check>, may: Record<string, Check> = {}): Raw | null {
  if (!b || Object.keys(must).some((k) => !Object.hasOwn(b, k))) return null;
  const out: Raw = {};
  for (const [k, v] of Object.entries(b)) {
    const check = Object.hasOwn(must, k) ? must[k] : Object.hasOwn(may, k) ? may[k] : null, got = check ? check(v) : BAD;
    if (got === BAD) return null;
    out[k] = got;
  }
  return out;
}

// ── a board member's own view: no Salesforce id leaves ───────────────────────

/** A ref is good for one to two days, and stays the same from 4 or 5 AM Eastern to the next: whoever runs a meeting has boxes open on a page that keeps reading again. */
const REF_DAY = 86_400, REF_FROM = 9 * 3600;
const SEATS = new Set(["seatId", "presidingId", "movedById", "secondedById"]), SEAT_LISTS = new Set(["asked", "answered"]), RECORDS = new Set(["id", "meetingId", "itemId", "minutesOfId"]);
/** Left out altogether: these belong to staff pages. */
const DROPPED = new Set(["cycleId", "personId"]), SEAT_STAFF = new Set(["verified", "open", "personId", "person", "account"]);
const KEY = "board";

export const makeRef = (env: Env, contactId: string, id: string) =>
  sealSame(env.TOKEN_ENC_KEY, KEY, JSON.stringify({ p: KEY, c: contactId, i: id, x: (Math.floor((now() - REF_FROM) / REF_DAY) + 2) * REF_DAY + REF_FROM }));
/** The record behind a ref, or null when it isn't this member's, is too old or was never one. */
export async function readRef(env: Env, contactId: string, ref: unknown): Promise<string | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 600 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  try {
    const r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Raw;
    return r.p === KEY && r.c === contactId && typeof r.x === "number" && r.x >= now() ? rid(r.i) : null;
  } catch { return null; }
}
/** What a Chair's or a Secretary's own page sent, with every ref turned back into its record. null: one isn't theirs, is too old or was never one. */
const SENT = new Set([...SEATS, ...RECORDS, "ownerId"]);
export async function reveal(env: Env, contactId: string, b: Raw): Promise<Raw | null> {
  const out: Raw = {};
  for (const [k, v] of Object.entries(b)) {
    if (k === "seatIds" && Array.isArray(v)) {
      const all = await Promise.all(v.slice(0, 51).map((x) => readRef(env, contactId, x)));
      if (all.includes(null)) return null;
      out[k] = all;
    } else if (SENT.has(k) && v !== null) {
      const id = await readRef(env, contactId, v);
      if (!id) return null;
      out[k] = id;
    } else out[k] = v;
  }
  return out;
}
/**
 * One answer for one member: the same record is the same ref all through it, and a seat is "s1", "s2" and so on, good for nothing but that
 * answer. The Chair and the Secretary name seats in what they do (who is here, who moved it), so for them a seat is a ref too.
 */
export async function conceal<T>(env: Env, contactId: string, data: T): Promise<T> {
  const refs = new Map<string, Promise<string>>(), seats = new Map<string, string>(), who = obj(obj(data).roles), runs = who.secretary === true || who.chair === true;
  const seat = (id: string): string | Promise<string> => { if (runs) return ref(id); if (!seats.has(id)) seats.set(id, `s${seats.size + 1}`); return seats.get(id)!; };
  const ref = (id: string) => { if (!refs.has(id)) refs.set(id, makeRef(env, contactId, id)); return refs.get(id)!; };
  // The board's own list gives the seats their numbers, in the order it shows them.
  if (!runs) for (const s of list(obj(data).seats)) if (typeof s.id === "string") seat(s.id);
  const walk = async (x: unknown, inSeats: boolean): Promise<unknown> => {
    if (Array.isArray(x)) return Promise.all(x.map((v) => walk(v, inSeats)));
    if (!x || typeof x !== "object") return x;
    const out: Raw = {};
    for (const [k, v] of Object.entries(x)) {
      if (inSeats && SEAT_STAFF.has(k)) continue;
      if (DROPPED.has(k)) out[k] = null;
      else if (SEAT_LISTS.has(k) && Array.isArray(v)) out[k] = await Promise.all(v.map((s) => seat(String(s))));
      else if (typeof v === "string" && (SEATS.has(k) || (k === "id" && inSeats))) out[k] = await seat(v);
      else if (typeof v === "string" && RECORDS.has(k)) out[k] = await ref(v);
      else out[k] = await walk(v, k === "seats" || k === "people" || k === "me");
    }
    return out;
  };
  return (await walk(data, false)) as T;
}
