// The donor side: /api/member/impact and /api/member/sponsor, for anyone signed in to the member side.
//
// Seth, Dec 23 2026: donors see "where the funds go and how we use them" and can "sponsor specific dogs or events or
// things". Data from the Apex class WCF_MemberDonorPages, run by the member service user. Read only:
//   GET /impact               the figures WCF has published
//   GET /sponsor              what can be sponsored, and what this donor sponsored before
//   GET /sponsor/photo/:ref   one listing's photo, by the ref its list gave this donor
//   GET /sponsor/media/:ref/photo | video   a picture of what the gifts pay for, or a video (its still, and the video itself)
//
// The member side's rules hold. Whose gifts are added up comes only from the session. A listing is named by its public
// code and, for its photo, by a sealed ref made for this person alone, never by a Salesforce id. Every answer must name
// the session's own Contact and is re-shaped field by field (donor-data.ts). Nothing says who else gave, how many did,
// who a dog may go to, or why something can't be sponsored any more.
//
// Nothing is paid here: "Sponsor" opens WCF's own donation form with the listing's code filled in.

import { Hono } from "hono";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { CODE, day, giveLink, isVideoKey, isVideoType, list, money, shapeMedia, shapeReport, shapeWords, unreadable } from "./donor-data";
import { sampleImpact, sampleMediaPhoto, samplePhoto, sampleSponsor } from "./donor-pages-sample";
import { sfAnswer } from "./guard";
import { cleanJpeg } from "./jpeg";
import { serveStored } from "./media";
import { noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceCall, serviceFetch } from "./member-data";
import { NIGHT_S, slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import { takeOps } from "./storage-budget";
import type { Env, MemberVars } from "./types";
import { MEDIA_MAX, type MemberImpact, type MemberSponsor, type MonthlyGift, type Sponsorship } from "../src/lib/donor-pages";
import { PHOTO_MAX_BYTES } from "../src/lib/photo";

export const DONOR_BASE = "/services/apexrest/wcfmemberdonor/v1";
const FILE_TIMEOUT_MS = 30_000;

// ── refs to a listing's photo ────────────────────────────────────────────────

const RECORD_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const REF_S = 12 * 3600;
interface ListingRef { p: "sponsor"; c: string; i: string; x: number }

const listingRef = (env: Env, contactId: string, id: string): Promise<string> =>
  seal(env.TOKEN_ENC_KEY, JSON.stringify({ p: "sponsor", c: contactId, i: id, x: now() + REF_S } satisfies ListingRef));

/** The listing a ref points to, or null when it wasn't made for this person, or has run out. */
export async function openListingRef(env: Env, contactId: string, ref: unknown): Promise<string | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 400 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<ListingRef>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<ListingRef>;
  } catch {
    return null;
  }
  return r && r.p === "sponsor" && r.c === contactId && typeof r.x === "number" && r.x >= now() && typeof r.i === "string" && RECORD_ID.test(r.i) ? r.i : null;
}

/** k and t: a video's place in the app's storage and its type. Sealed, so the browser never learns either. */
interface MediaRef { p: "sponsor-media"; c: string; i: string; k?: string; t?: string; x: number }
export async function openMediaRef(env: Env, contactId: string, ref: unknown): Promise<MediaRef | null> {
  if (typeof ref !== "string" || ref.length < 20 || ref.length > 600 || !/^[A-Za-z0-9_-]+$/.test(ref)) return null;
  let r: Partial<MediaRef>;
  try {
    r = JSON.parse(await open(env.TOKEN_ENC_KEY, ref)) as Partial<MediaRef>;
  } catch {
    return null;
  }
  return r && r.p === "sponsor-media" && r.c === contactId && typeof r.x === "number" && r.x >= now() && typeof r.i === "string" && RECORD_ID.test(r.i) ? (r as MediaRef) : null;
}
async function shapeShown(env: Env, contactId: string, raw: unknown): Promise<Sponsorship["media"]> {
  const all = await Promise.all(list(raw, MEDIA_MAX.photos + MEDIA_MAX.videos).map(async (o) => {
    const w = shapeMedia(o), video = w?.kind === "video";
    if (!w || typeof o.id !== "string" || !RECORD_ID.test(o.id) || (video && !(isVideoKey(o.key) && isVideoType(o.type)))) return null;
    const r: MediaRef = { p: "sponsor-media", c: contactId, i: o.id, x: now() + REF_S, ...(video ? { k: o.key as string, t: o.type as string } : {}) };
    return { ...w, ref: await seal(env.TOKEN_ENC_KEY, JSON.stringify(r)) };
  }));
  return all.filter((m) => m !== null);
}

// ── shaping Salesforce's answers ─────────────────────────────────────────────

export function shapeImpact(raw: Record<string, unknown>): MemberImpact {
  return { reports: list(raw.reports, 20).map((r) => {
    const s = shapeReport(r);
    // A year of figures that can't be read is said out loud, not quietly left out.
    if (!s) throw unreadable("a report");
    return s;
  }) };
}

async function shapeSponsorship(env: Env, contactId: string, o: Record<string, unknown>): Promise<Sponsorship | null> {
  const w = shapeWords(o);
  const state = o.state === "open" || o.state === "funded" || o.state === "closed" ? o.state : null;
  if (!w || !state || typeof o.id !== "string" || !RECORD_ID.test(o.id)) return null;
  const mine = money(o.mine) ?? 0;
  if (state === "closed" && mine === 0) return null;   // only someone who gave sees a closed one
  if (state !== "open" && w.dog) w.dog.stage = state === "closed" ? null : w.dog.stage;
  return { ...w, ref: await listingRef(env, contactId, o.id), media: await shapeShown(env, contactId, o.media), state, mine, give: state === "open" ? giveLink(env, w.kind, w.code) : null };
}
/** A monthly gift that can't be read is left out: My giving still lists every payment. */
function shapeMonthly(o: Record<string, unknown>): MonthlyGift | null {
  const amount = money(o.amount), given = money(o.given), since = day(o.since), last = day(o.last);
  return amount && given !== null && since && last ? { amount, given, since, last, code: typeof o.code === "string" && CODE.test(o.code) ? o.code : null } : null;
}
export async function shapeSponsor(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberSponsor> {
  const all = await Promise.all(list(raw.listings, 200).map((o) => shapeSponsorship(env, contactId, o)));
  return { listings: all.filter((s) => s !== null), monthly: list(raw.monthly, 20).map(shapeMonthly).filter((m) => m !== null) };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

async function ask(env: Env, path: string, contactId: string): Promise<Record<string, unknown>> {
  const res = await serviceFetch(env, path, { base: DONOR_BASE, query: { contact: contactId } });
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member donor ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}

/** A picture, only if Salesforce says it answered for this person, and only once it has been taken apart. */
async function askPhoto(env: Env, contactId: string, path: "/photo" | "/media", which: Record<string, string>): Promise<Uint8Array | null> {
  const res = await serviceCall(env, DONOR_BASE + path, { contact: contactId, ...which }, undefined, FILE_TIMEOUT_MS);
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member donor photo ${res.status}`);
  if (res.headers.get("X-WCF-Contact") !== contactId) {
    await res.body?.cancel();
    console.error("member_record_mismatch");
    throw new SalesforceError("upstream", "photo was for a different record");
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.length > PHOTO_MAX_BYTES ? null : cleanJpeg(bytes)?.bytes ?? null;
}

// ── routes ───────────────────────────────────────────────────────────────────

const READ_LIMIT: Limit = { free: 600, capS: 600, quietS: NIGHT_S };
/** A player asks for a video in pieces, so one viewing is many of these. */
const VIDEO_LIMIT: Limit = { free: 400, capS: 900, quietS: NIGHT_S };
const jpegAnswer = (bytes: Uint8Array) =>
  new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="photo.jpg"', "Content-Length": String(bytes.length) } });
const mock = (c: MC) => useMock(c.env, c.req.url);

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  const a = sfAnswer(e);
  if (a.status === 404) return c.json({ error: "not_found" }, 404);
  console.error(`member_${what}_failed`, a.error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}

export const impact = new Hono<{ Bindings: Env; Variables: MemberVars }>();
impact.use("*", requireMember, noInput);
impact.get("/", async (c) => {
  const { contactId } = c.get("member");
  try {
    return c.json(shapeImpact(mock(c) ? sampleImpact(contactId) : await ask(c.env, "/funds", contactId)));
  } catch (e) {
    return trouble(c, "impact", e);
  }
});

export const sponsor = new Hono<{ Bindings: Env; Variables: MemberVars }>();
sponsor.use("*", requireMember, noInput);
sponsor.get("/", async (c) => {
  const { contactId } = c.get("member");
  try {
    return c.json(await shapeSponsor(c.env, contactId, mock(c) ? sampleSponsor(contactId) : await ask(c.env, "/sponsors", contactId)));
  } catch (e) {
    return trouble(c, "sponsor", e);
  }
});

sponsor.get("/photo/:ref", async (c) => {
  const m = c.get("member");
  const id = await openListingRef(c.env, m.contactId, c.req.param("ref"));
  if (!id) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "sponsor-photo-read", m.memberId, READ_LIMIT);
  if (w) return wait(c, w);
  try {
    const bytes = mock(c) ? samplePhoto(id) : await askPhoto(c.env, m.contactId, "/photo", { listing: id });
    if (!bytes) return c.json({ error: "not_found" }, 404);
    return jpegAnswer(bytes);
  } catch (e) {
    return trouble(c, "sponsor_photo", e);
  }
});

sponsor.get("/media/:ref/photo", async (c) => {
  const m = c.get("member"), r = await openMediaRef(c.env, m.contactId, c.req.param("ref"));
  if (!r) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "sponsor-photo-read", m.memberId, READ_LIMIT);
  if (w) return wait(c, w);
  try {
    const bytes = mock(c) ? sampleMediaPhoto(r.i) : await askPhoto(c.env, m.contactId, "/media", { media: r.i });
    return bytes ? jpegAnswer(bytes) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, "sponsor_media", e);
  }
});

/** The video itself, from the app's storage. The list this ref came with is what said this donor may see it. */
sponsor.get("/media/:ref/video", async (c) => {
  const m = c.get("member"), r = await openMediaRef(c.env, m.contactId, c.req.param("ref"));
  if (!r || !isVideoKey(r.k) || !isVideoType(r.t)) return c.json({ error: "not_found" }, 404);
  const w = await slowDown(c.env, "sponsor-video-read", m.memberId, VIDEO_LIMIT);
  if (w) return wait(c, w);
  if (!c.env.MEDIA) return c.json({ error: "not_connected" }, 503);
  if (!(await takeOps(c.env, 0, 2))) return c.json({ error: "storage_full" }, 507);
  return serveStored(c.env.MEDIA, r.k, r.t, "sponsorship-video", c.req.header("Range"));
});
