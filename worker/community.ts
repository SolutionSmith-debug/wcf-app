// Graduates staying connected: /api/member/community/*.
//
// Seth, Dec 21 2026 ("All free items we should add", research doc rows "Upcoming WCF events with one-tap sign-up" and
// "Give back"). Data from the Apex class WCF_MemberCommunity, run by the member service user:
//   GET  /events     upcoming WCF volunteer events (the website's Form 32 events) and which they're signed up for
//   POST /events     {event: ref, going: true | false}: sign up, or cancel
//   GET  /giveback   whether they've offered to volunteer, and the skills they picked
//   POST /giveback   {skills: [...]}: offer to volunteer with these skills (the volunteer form's own list)
// Only for graduates: Salesforce decides who has finished, and answers graduate:false (and nothing more) for anyone else.
//
// The member side's rules hold. Whose sign-up it is comes only from the session. An event is named by a sealed ref made
// for this member alone, never by a Salesforce id, and Salesforce checks again that it's an upcoming event. Every answer
// must name the session's own Contact, and is re-shaped field by field here. Nothing about who else is going.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env, MemberVars } from "./types";
import { EVENT_DETAILS_MAX, SKILLS, type MemberEvent, type MemberEvents, type MemberGiveBack } from "../src/lib/community";

export const COMMUNITY_BASE = "/services/apexrest/wcfmembercommunity/v1";

// ── refs to events ───────────────────────────────────────────────────────────

/** A Campaign Id. The sample data uses the same shape. */
const CAMPAIGN_ID = /^701[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/;
const isCampaignId = (x: unknown): x is string => typeof x === "string" && CAMPAIGN_ID.test(x);
/** Long enough to read the page and tap; a stale page just reloads its list. */
const REF_S = 12 * 3600;
interface EventRef { p: "event"; c: string; i: string; x: number }

const eventRef = (env: Env, contactId: string, campaignId: string): Promise<string> =>
  seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: "event", c: contactId, i: campaignId, x: now() + REF_S } satisfies EventRef));

/** The event a ref points to, or null when it wasn't made for this member, or has run out. */
export async function openEventRef(env: Env, contactId: string, ref: unknown): Promise<string | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 400 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<EventRef>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<EventRef>;
  } catch {
    return null;
  }
  return r && r.p === "event" && r.c === contactId && typeof r.x === "number" && r.x >= now() && isCampaignId(r.i) ? r.i : null;
}

// ── shaping Salesforce's answers ─────────────────────────────────────────────

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
/** One line of plain text: no control characters, spaces collapsed. */
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Plain text that keeps its line breaks (at most two in a row), nothing else that isn't printable. */
function details(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const t = x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").replace(/[ \t]+/g, " ")
    .split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, EVENT_DETAILS_MAX);
  return t || null;
}

/** One event, field by field, with its Salesforce id kept only until it's swapped for a ref. */
function shapeEvent(raw: Record<string, unknown>): (Omit<MemberEvent, "ref"> & { id: string }) | null {
  const name = line(raw.name, 120);
  if (!isCampaignId(raw.id) || !name) return null;
  return { id: raw.id, name, start: ymd(raw.start), end: ymd(raw.end), details: details(raw.details), going: raw.going === true };
}

async function withRef(env: Env, contactId: string, e: Omit<MemberEvent, "ref"> & { id: string }): Promise<MemberEvent> {
  const { id, ...rest } = e;
  return { ref: await eventRef(env, contactId, id), ...rest };
}

export async function shapeEvents(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberEvents> {
  const graduate = raw.graduate === true;
  const events = graduate ? list(raw.events).map(shapeEvent).filter((e) => e !== null).slice(0, 20) : [];
  return { graduate, events: await Promise.all(events.map((e) => withRef(env, contactId, e))) };
}

export function shapeGiveBack(raw: Record<string, unknown>): MemberGiveBack {
  const graduate = raw.graduate === true;
  const picked = Array.isArray(raw.skills) ? raw.skills : [];
  return { graduate, offered: graduate && raw.offered === true, skills: graduate ? SKILLS.filter((s) => picked.includes(s)) : [] };
}

/** The member's own form fields: a list of skills from the volunteer form's list, at least one, each once. Anything else is refused. */
export function cleanSkills(b: Record<string, unknown> | null): string[] | null {
  if (!b || Object.keys(b).length !== 1 || !Array.isArray(b.skills)) return null;
  const s = b.skills as unknown[];
  if (s.length < 1 || s.length > SKILLS.length || new Set(s).size !== s.length || !s.every((x) => typeof x === "string" && SKILLS.includes(x))) return null;
  return SKILLS.filter((x) => s.includes(x));
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

/** Salesforce said no for a reason the member can act on. */
export class CommunityRefused extends Error {
  constructor(readonly code: "not_graduate" | "closed") {
    super(code);
  }
}

async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 409) {
    const code = obj(await res.json().catch(() => null)).error;
    if (code === "not_graduate" || code === "closed") throw new CommunityRefused(code);
    throw new SalesforceError("upstream", "community 409");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member community ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}
const ask = async (env: Env, path: string, contactId: string, body?: Record<string, unknown>) =>
  answer(await serviceFetch(env, path, body ? { base: COMMUNITY_BASE, body: { contact: contactId, ...body } } : { base: COMMUNITY_BASE, query: { contact: contactId } }), contactId);

// Sample events and offers for the sample members, kept until the dev server restarts.
const sampleGoing = new Map<string, Set<string>>();
const sampleOffers = new Map<string, string[]>();
function sampleEvents(contactId: string): Record<string, unknown> {
  if (contactId.endsWith("2")) return { contactId, graduate: false, events: [] };
  const day = (n: number) => {
    const d = new Date(`${todayEt()}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const going = sampleGoing.get(contactId) ?? new Set<string>();
  const events: [string, string, number, string][] = [
    ["701SAMPLE000001AAA", "Operation Resilient Pantry", 18, "1 to 4 PM.\nPlace to be confirmed. Packing and handing out groceries."],
    ["701SAMPLE000002AAA", "Meals That Matter", 46, "Noon to 4 PM.\nSample Park, Jupiter. Serving a holiday meal."],
  ];
  return { contactId, graduate: true, events: events.map(([id, name, n, text]) => ({ id, name, start: day(n), end: day(n), details: text, going: going.has(id) })) };
}
function sampleSignUp(contactId: string, id: string, going: boolean): Record<string, unknown> {
  const raw = sampleEvents(contactId);
  const e = list(raw.events).find((x) => x.id === id);
  if (!raw.graduate) throw new CommunityRefused("not_graduate");
  if (!e) throw new CommunityRefused("closed");
  const mine = sampleGoing.get(contactId) ?? new Set<string>();
  if (going) mine.add(id); else mine.delete(id);
  sampleGoing.set(contactId, mine);
  return { contactId, event: { ...e, going } };
}
function sampleGiveBack(contactId: string, skills?: string[]): Record<string, unknown> {
  if (contactId.endsWith("2")) {
    if (skills) throw new CommunityRefused("not_graduate");
    return { contactId, graduate: false, offered: false, skills: [] };
  }
  if (skills) sampleOffers.set(contactId, skills);
  const had = sampleOffers.get(contactId);
  return { contactId, graduate: true, offered: Boolean(had), skills: had ?? [] };
}

/** Upcoming events, for a graduate. */
export async function memberEvents(env: Env, contactId: string, mock: boolean): Promise<MemberEvents> {
  return shapeEvents(env, contactId, mock ? sampleEvents(contactId) : await ask(env, "/events", contactId));
}

/** Signs up for one event, or cancels. The answer is that one event as it now stands. */
export async function signUp(env: Env, contactId: string, campaignId: string, going: boolean, mock: boolean): Promise<{ event: MemberEvent }> {
  const raw = mock ? sampleSignUp(contactId, campaignId, going) : await ask(env, "/events", contactId, { event: campaignId, going });
  const e = shapeEvent(obj(raw.event));
  if (!e || e.id !== campaignId || e.going !== going) throw new SalesforceError("upstream", "sign-up answer did not match");
  return { event: await withRef(env, contactId, e) };
}

export async function memberGiveBack(env: Env, contactId: string, mock: boolean): Promise<MemberGiveBack> {
  return shapeGiveBack(mock ? sampleGiveBack(contactId) : await ask(env, "/giveback", contactId));
}

export async function offerToVolunteer(env: Env, contactId: string, skills: string[], mock: boolean): Promise<MemberGiveBack> {
  const r = shapeGiveBack(mock ? sampleGiveBack(contactId, skills) : await ask(env, "/giveback", contactId, { skills }));
  if (!r.offered || r.skills.length !== skills.length || r.skills.some((s, i) => s !== skills[i])) throw new SalesforceError("upstream", "give back answer did not match");
  return r;
}

// ── routes ───────────────────────────────────────────────────────────────────

export const community = new Hono<{ Bindings: Env; Variables: MemberVars }>();
community.use("*", requireMember);

/** A few taps a day is plenty; a stuck button can't flood the event list or staff. */
const WRITE_LIMIT: Limit = { free: 20, capS: 3600 };
const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof CommunityRefused) return c.json({ error: e.code }, 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** Upcoming WCF volunteer events, for graduates. */
community.get("/events", noInput, async (c) => {
  try {
    return c.json(await memberEvents(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "events", e);
  }
});

/** One tap: {event: ref from their own list, going: true | false}. Nothing else is taken. */
community.post("/events", requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!b || Object.keys(b).length !== 2 || typeof b.going !== "boolean") return c.json({ error: "bad_request" }, 400);
  const id = await openEventRef(c.env, m.contactId, b.event);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await signUp(c.env, m.contactId, id, b.going, mock(c));
    await log(c, "member.event", m.contactId, "ok", b.going ? "signed up" : "cancelled");
    return c.json(r);
  } catch (e) {
    return trouble(c, "event", e);
  }
});

/** Whether they've offered to volunteer, and with which skills. */
community.get("/giveback", noInput, async (c) => {
  try {
    return c.json(await memberGiveBack(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "giveback", e);
  }
});

/** {skills: [...]} from the volunteer form's list. Saved as their volunteer skills; staff follow up as for the website form. */
community.post("/giveback", requireAppWrite, noInput, async (c) => {
  const skills = cleanSkills(await jsonObject(c));
  if (!skills) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await offerToVolunteer(c.env, m.contactId, skills, mock(c));
    await log(c, "member.giveback", m.contactId, "ok", `${skills.length} skills`); // never which
    return c.json(r);
  } catch (e) {
    return trouble(c, "giveback", e);
  }
});
