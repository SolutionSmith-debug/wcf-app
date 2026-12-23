// The donor side: /api/member/impact and /api/member/sponsor, for anyone signed in to the member side.
//
// Seth, Dec 23 2026: donors see "where the funds go and how we use them" and can "sponsor specific dogs or events or
// things". Data from the Apex class WCF_MemberDonorPages, run by the member service user. Read only:
//   GET /impact               the figures WCF has published
//   GET /sponsor              what can be sponsored, and what this donor sponsored before
//   GET /sponsor/photo/:ref   one listing's photo, by the ref its list gave this donor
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
import { giveLink, list, money, shapeReport, shapeWords, unreadable } from "./donor-data";
import { sampleImpact, samplePhoto, sampleSponsor } from "./donor-pages-sample";
import { sfAnswer } from "./guard";
import { cleanJpeg } from "./jpeg";
import { noInput, requireMember, wait } from "./member";
import { MemberServiceOff, mustBeFor, serviceCall, serviceFetch } from "./member-data";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import { now } from "./session";
import type { Env, MemberVars } from "./types";
import type { MemberImpact, MemberSponsor, Sponsorship } from "../src/lib/donor-pages";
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
  return { ...w, ref: await listingRef(env, contactId, o.id), state, mine, give: state === "open" ? giveLink(env, w.kind, w.code) : null };
}
export async function shapeSponsor(env: Env, contactId: string, raw: Record<string, unknown>): Promise<MemberSponsor> {
  const all = await Promise.all(list(raw.listings, 200).map((o) => shapeSponsorship(env, contactId, o)));
  return { listings: all.filter((s) => s !== null) };
}

// ── Salesforce, or sample data on localhost ──────────────────────────────────

async function ask(env: Env, path: string, contactId: string): Promise<Record<string, unknown>> {
  const res = await serviceFetch(env, path, { base: DONOR_BASE, query: { contact: contactId } });
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `member donor ${res.status}`);
  return mustBeFor(await res.json(), contactId);
}

/** A listing's photo, only if Salesforce says it answered for this person, and only once it has been taken apart. */
async function askPhoto(env: Env, contactId: string, listing: string): Promise<Uint8Array | null> {
  const res = await serviceCall(env, `${DONOR_BASE}/photo`, { contact: contactId, listing }, undefined, FILE_TIMEOUT_MS);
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

const READ_LIMIT: Limit = { free: 600, capS: 600 };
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
    const bytes = mock(c) ? samplePhoto(id) : await askPhoto(c.env, m.contactId, id);
    if (!bytes) return c.json({ error: "not_found" }, 404);
    return new Response(bytes, { headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'inline; filename="photo.jpg"', "Content-Length": String(bytes.length) } });
  } catch (e) {
    return trouble(c, "sponsor_photo", e);
  }
});
