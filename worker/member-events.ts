// WCF events and volunteering, for everyone with an account: /api/member/me, /events and /volunteering.
//
// Seth, Dec 23 2026: volunteers and donors get accounts of their own, people in the Resiliency program can volunteer and
// give from theirs, and "this will allow us to promote different events on the app". Data from the Apex class
// WCF_MemberEvents, run by the member service user:
//   GET  /me            first name, and whether WCF has them in a program (the pages show program things only then)
//   GET  /events        upcoming events staff show in the app, and which they're signed up for
//   POST /events        {event: ref, going: true | false, agree?}: sign up, or cancel
//   GET  /volunteering  whether they've offered to volunteer, the skills they picked, and their own hours
//   POST /volunteering  {skills: [...], zip?, agree?}: offer to volunteer with these skills (the volunteer form's own list);
//                       a ZIP code is kept only when WCF has no address for them
//
// Offering, or signing up to help at a volunteer event, needs their agreement to WCF's volunteer policies and waiver, once
// for each version. agree is that version (VOLUNTEER_TERMS); the words saved on their record come from here, never from the
// browser. Without it Salesforce changes nothing and the answer is 409 agree_first.
//
// The member side's rules hold. Whose sign-up it is comes only from the session. An event is named by a sealed ref made
// for this member alone, never by a Salesforce id, and Salesforce checks again that it's one the app shows. Every answer
// must name the session's own Contact, and is re-shaped field by field here. Nothing about who else is going, or how many.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceFetch, todayEt } from "./member-data";
import { EVENTS_BASE, isSampleSupporter, memberMe } from "./member-me";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env, MemberVars } from "./types";
import { safeUrl } from "./website-events";
import {
  EVENT_BUTTONS, EVENT_DETAILS_MAX, EVENT_KINDS, SKILLS, VOLUNTEER_TERMS, type EventButton, type EventKind, type MemberEvent, type MemberEvents, type MemberVolunteering,
} from "../src/lib/member-events";

// ── refs to events ───────────────────────────────────────────────────────────

/** A Campaign Id. The sample data uses the same shape. */
const CAMPAIGN_ID = /^701[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/;
export const isCampaignId = (x: unknown): x is string => typeof x === "string" && CAMPAIGN_ID.test(x);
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
export const ymd = (x: unknown): string | null => (typeof x === "string" && YMD.test(x) ? x : null);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
export const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
/** One line of plain text: no control characters, spaces collapsed. */
export const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Plain text that keeps its line breaks (at most two in a row), nothing else that isn't printable. */
export function details(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const t = x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").replace(/[ \t]+/g, " ")
    .split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, EVENT_DETAILS_MAX);
  return t || null;
}
export const kindOf = (x: unknown): EventKind | null => EVENT_KINDS.find((k) => k === x) ?? null;
export const buttonOf = (x: unknown): EventButton | null => EVENT_BUTTONS.find((k) => k === x) ?? null;

/** The website's address in sample mode (website-events-mock.ts). */
export const SAMPLE_SITE = "https://sample.warriorschoice.example";
/** Where event pictures may come from: the website's own media library. null = no website set up, so no pictures. */
export const pictureSite = (env: Env, mock: boolean): string | null => (mock ? SAMPLE_SITE : (env.WP_SITE ?? "").trim().replace(/\/+$/, "") || null);
export function pictureUrl(site: string | null, x: unknown): string | null {
  const u = site && typeof x === "string" ? safeUrl(x) : null;
  return u && u.startsWith(`${site}/wp-content/uploads/`) && /\.(jpe?g|png|webp|gif)$/i.test(u) && !u.includes("..") && !/[?#]/.test(u) ? u : null;
}

type Shaped = Omit<MemberEvent, "ref"> & { id: string };
/** One event, field by field, with its Salesforce id kept only until it's swapped for a ref. */
function shapeEvent(raw: Record<string, unknown>, site: string | null): Shaped | null {
  const name = line(raw.name, 120), kind = kindOf(raw.kind);
  if (!isCampaignId(raw.id) || !name || !kind) return null;
  const url = typeof raw.link === "string" ? safeUrl(raw.link) : null;
  return {
    id: raw.id, kind, name, start: ymd(raw.start), end: ymd(raw.end), time: line(raw.time, 60) || null, place: line(raw.place, 120) || null, details: details(raw.details),
    link: url ? { url, button: buttonOf(raw.button) ?? "Learn more" } : null, image: pictureUrl(site, raw.image),
    featured: raw.featured === true, signUp: raw.signUp === true, going: raw.going === true,
  };
}

async function withRef(env: Env, contactId: string, e: Shaped): Promise<MemberEvent> {
  const { id, ...rest } = e;
  return { ref: await eventRef(env, contactId, id), ...rest };
}

/** They've agreed to the volunteer policies as they stand today, not to an older version. */
const agreedNow = (raw: Record<string, unknown>): boolean => raw.agreedVersion === VOLUNTEER_TERMS.version;
/** The browser says which version it showed; anything else (an old page left open) has to be shown again. */
const agreeOk = (x: unknown): boolean => x === undefined || x === VOLUNTEER_TERMS.version;
/** What Salesforce saves when they agree: the words beside the box, and where the policies were. */
const termsFor = (agree: boolean) =>
  ({ terms: VOLUNTEER_TERMS.version, ...(agree ? { wording: `${VOLUNTEER_TERMS.wording} (${VOLUNTEER_TERMS.url}, version ${VOLUNTEER_TERMS.version})` } : {}) });

const hoursOf = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.min(Math.round(x * 100) / 100, 100_000) : 0);
export function shapeVolunteering(raw: Record<string, unknown>): MemberVolunteering {
  const picked = Array.isArray(raw.skills) ? raw.skills : [];
  return {
    offered: raw.offered === true, skills: SKILLS.filter((s) => picked.includes(s)), hours: hoursOf(raw.hours), hoursThisYear: hoursOf(raw.hoursThisYear),
    past: list(raw.past).slice(0, 20).map((p) => ({ name: line(p.name, 120) || null, day: ymd(p.day), hours: hoursOf(p.hours) })).filter((p) => p.hours > 0),
    needZip: raw.needZip === true, agreedOn: agreedNow(raw) ? ymd(raw.agreedOn) : null,
  };
}

/** The member's own form fields: a list of skills from the volunteer form's list, at least one, each once, a ZIP code if they gave one, and the version of the policies they agreed to. Anything else is refused. */
export function cleanOffer(b: Record<string, unknown> | null): { skills: string[]; zip: string | null; agree: boolean } | null {
  if (!b || Object.keys(b).some((k) => k !== "skills" && k !== "zip" && k !== "agree") || !Array.isArray(b.skills) || !agreeOk(b.agree)) return null;
  const zip = b.zip === undefined || b.zip === null ? null : b.zip;
  if (zip !== null && (typeof zip !== "string" || !/^\d{5}$/.test(zip))) return null;
  const s = b.skills as unknown[];
  if (s.length < 1 || s.length > SKILLS.length || new Set(s).size !== s.length || !s.every((x) => typeof x === "string" && SKILLS.includes(x))) return null;
  return { skills: SKILLS.filter((x) => s.includes(x)), zip, agree: b.agree !== undefined };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

/** Salesforce said no for a reason the member can act on: the event is over, full or no longer in the app. */
export class EventClosed extends Error {}
/** They haven't agreed to the volunteer policies in force. Nothing was changed. */
export class AgreeFirst extends Error {}

async function answer(res: Response, contactId: string): Promise<Record<string, unknown>> {
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 409) {
    const why = obj(await res.json().catch(() => null)).error;
    if (why === "closed") throw new EventClosed();
    if (why === "agree_first") throw new AgreeFirst();
    throw new SalesforceError("upstream", "member events 409");
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member events ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}
const ask = async (env: Env, path: string, contactId: string, body?: Record<string, unknown>) =>
  answer(await serviceFetch(env, path, body ? { base: EVENTS_BASE, body: { contact: contactId, ...body } } : { base: EVENTS_BASE, query: { contact: contactId } }), contactId);

// Sample events and offers for the sample people, kept until the dev server restarts. All made up.
const sampleGoing = new Map<string, Set<string>>();
const sampleOffers = new Map<string, string[]>();
const sampleZips = new Set<string>();
const sampleAgreed = new Map<string, string>();
function sampleAgree(contactId: string, agree: boolean): void {
  if (agree && !sampleAgreed.has(contactId)) sampleAgreed.set(contactId, sampleDay(0));
  if (!sampleAgreed.has(contactId)) throw new AgreeFirst();
}
const sampleTerms = (contactId: string) => (sampleAgreed.has(contactId) ? { agreedVersion: VOLUNTEER_TERMS.version, agreedOn: sampleAgreed.get(contactId) } : { agreedVersion: null, agreedOn: null });
export const sampleDay = (n: number) => {
  const d = new Date(`${todayEt()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function sampleEvents(contactId: string): Record<string, unknown> {
  const going = sampleGoing.get(contactId) ?? new Set<string>();
  const e = (id: string, kind: EventKind, name: string, n: number, time: string, place: string | null, text: string, more: Record<string, unknown> = {}) =>
    ({ id, kind, name, start: sampleDay(n), end: sampleDay(n), time, place, details: text, featured: false, signUp: true, going: going.has(id), ...more });
  return {
    contactId, ...sampleTerms(contactId), events: [
      e("701SAMPLE000001AAA", "volunteer", "Sample Food Pantry", 18, "1 to 4 PM", "Sample Community Hall, Jupiter", "Packing and handing out groceries. Wear closed shoes.\nNo experience needed."),
      e("701SAMPLE000003AAA", "event", "Sample Family Cookout", 32, "11 AM to 2 PM", "Sample Park, Jupiter", "Bring the kids and a chair. Food and drinks are on us."),
      e("701SAMPLE000002AAA", "volunteer", "Sample Holiday Meals", 46, "Noon to 4 PM", "Sample Park, Jupiter", "Serving a holiday meal."),
      e("701SAMPLE000004AAA", "fundraiser", "Sample Benefit Dinner", 60, "6 to 9 PM", "Sample Ballroom, West Palm Beach", "Dinner and an auction. Every ticket helps train a service dog.",
        { featured: true, signUp: false, link: "https://tickets.example.org/sample-dinner", button: "Get tickets", image: `${SAMPLE_SITE}/wp-content/uploads/2026/01/sample-dinner.jpg` }),
    ],
  };
}
function sampleSignUp(contactId: string, id: string, going: boolean, agree: boolean): Record<string, unknown> {
  const e = list(sampleEvents(contactId).events).find((x) => x.id === id && x.signUp === true);
  if (!e) throw new EventClosed();
  if (going && e.kind === "volunteer") sampleAgree(contactId, agree);
  const mine = sampleGoing.get(contactId) ?? new Set<string>();
  if (going) mine.add(id); else mine.delete(id);
  sampleGoing.set(contactId, mine);
  return { contactId, event: { ...e, going } };
}
function sampleVolunteering(contactId: string, skills?: string[], zip?: string | null, agree = false): Record<string, unknown> {
  if (skills) sampleAgree(contactId, agree);
  if (skills) sampleOffers.set(contactId, skills);
  if (zip) sampleZips.add(contactId);
  const had = sampleOffers.get(contactId);
  const past = isSampleSupporter(contactId) ? [] : [
    { name: "Sample Food Pantry", day: sampleDay(-40), hours: 3 }, { name: "Sample Beach Clean-Up", day: sampleDay(-96), hours: 2.5 },
  ];
  return { contactId, ...sampleTerms(contactId), offered: Boolean(had), skills: had ?? [], hours: past.length ? 5.5 : 0, hoursThisYear: past.length ? 5.5 : 0, past, needZip: isSampleSupporter(contactId) && !sampleZips.has(contactId) };
}

/** Upcoming events in the app. */
export async function memberEventList(env: Env, contactId: string, mock: boolean): Promise<MemberEvents> {
  const raw = mock ? sampleEvents(contactId) : await ask(env, "/events", contactId), site = pictureSite(env, mock);
  const events = list(raw.events).map((e) => shapeEvent(e, site)).filter((e) => e !== null).slice(0, 20);
  return { events: await Promise.all(events.map((e) => withRef(env, contactId, e))), agreed: agreedNow(raw) };
}

/** Signs up for one event, or cancels. The answer is that one event as it now stands. */
export async function signUp(env: Env, contactId: string, campaignId: string, going: boolean, agree: boolean, mock: boolean): Promise<{ event: MemberEvent }> {
  const raw = mock ? sampleSignUp(contactId, campaignId, going, agree) : await ask(env, "/events", contactId, { event: campaignId, going, ...termsFor(agree) });
  const e = shapeEvent(obj(raw.event), pictureSite(env, mock));
  if (!e || e.id !== campaignId || e.going !== going) throw new SalesforceError("upstream", "sign-up answer did not match");
  return { event: await withRef(env, contactId, e) };
}

export async function memberVolunteering(env: Env, contactId: string, mock: boolean): Promise<MemberVolunteering> {
  return shapeVolunteering(mock ? sampleVolunteering(contactId) : await ask(env, "/volunteering", contactId));
}

export async function offerToVolunteer(env: Env, contactId: string, { skills, zip, agree }: { skills: string[]; zip: string | null; agree: boolean }, mock: boolean): Promise<MemberVolunteering> {
  const r = shapeVolunteering(mock ? sampleVolunteering(contactId, skills, zip, agree)
    : await ask(env, "/skills", contactId, { skills, ...(zip ? { zip } : {}), ...termsFor(agree) }));
  if (!r.offered || r.skills.length !== skills.length || r.skills.some((s, i) => s !== skills[i])) throw new SalesforceError("upstream", "skills answer did not match");
  return r;
}

// ── routes ───────────────────────────────────────────────────────────────────

export const memberEvents = new Hono<{ Bindings: Env; Variables: MemberVars }>();

/** A few taps a day is plenty; a stuck button can't flood the event list or staff. */
const WRITE_LIMIT: Limit = { free: 20, capS: 3600 };
const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof EventClosed) return c.json({ error: "closed" }, 409);
  if (e instanceof AgreeFirst) return c.json({ error: "agree_first" }, 409);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

/** Their first name, and whether WCF has them in a program. */
memberEvents.get("/me", requireMember, noInput, async (c) => {
  try {
    return c.json(await memberMe(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "me", e);
  }
});

/** Upcoming WCF events. */
memberEvents.get("/events", requireMember, noInput, async (c) => {
  try {
    return c.json(await memberEventList(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "events", e);
  }
});

/** One tap: {event: ref from their own list, going: true | false}, and agree (the policies' version) the first time they help. Nothing else is taken. */
memberEvents.post("/events", requireMember, requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c);
  const m = c.get("member");
  if (!b || !("event" in b) || Object.keys(b).some((k) => k !== "event" && k !== "going" && k !== "agree") || typeof b.going !== "boolean" || !agreeOk(b.agree)) return c.json({ error: "bad_request" }, 400);
  const id = await openEventRef(c.env, m.contactId, b.event);
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await signUp(c.env, m.contactId, id, b.going, b.agree !== undefined, mock(c));
    await log(c, "member.event", m.contactId, "ok", !b.going ? "cancelled" : b.agree === undefined ? "signed up" : "signed up, agreed to the volunteer policies");
    return c.json(r);
  } catch (e) {
    return trouble(c, "event", e);
  }
});

/** Whether they've offered to volunteer, with which skills, and their own hours. */
memberEvents.get("/volunteering", requireMember, noInput, async (c) => {
  try {
    return c.json(await memberVolunteering(c.env, c.get("member").contactId, mock(c)));
  } catch (e) {
    return trouble(c, "volunteering", e);
  }
});

/** {skills: [...], zip?} with skills from the volunteer form's list. Saved as their volunteer skills; staff follow up as for the website form. */
memberEvents.post("/volunteering", requireMember, requireAppWrite, noInput, async (c) => {
  const offer = cleanOffer(await jsonObject(c));
  if (!offer) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-write", m.memberId, WRITE_LIMIT);
  if (w) return wait(c, w);
  try {
    const r = await offerToVolunteer(c.env, m.contactId, offer, mock(c));
    await log(c, "member.volunteer", m.contactId, "ok", `${offer.skills.length} skills${offer.agree ? ", agreed to the volunteer policies" : ""}`); // never which skills
    return c.json(r);
  } catch (e) {
    return trouble(c, "volunteer", e);
  }
});
