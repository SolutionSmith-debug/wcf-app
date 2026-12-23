// "Help near you": /api/member/nearby. Vet Centers and VA health care near a ZIP code a member types, from VA's
// public facility directory (the VA Facilities API, https://developer.va.gov). Research doc item 4, Seth Dec 21 2026.
//
// The ZIP is used for this one answer and kept nowhere: not in D1, not in the activity log, not in a URL (it comes in
// a POST body), and not sent to VA. The Worker turns it into the point in the middle of the ZIP code (zip.ts) and asks
// VA for places near that point, so VA sees a map point from WCF's server, never who asked. Nothing here reads or
// names a Salesforce record, so there is no Contact to mix up; the route still needs a member sign-in, so the VA key
// can't be spent by anyone on the internet.

import { Hono } from "hono";
import { useMock } from "./data";
import { jsonObject, requireAppWrite } from "./guard";
import { noInput, requireMember, wait } from "./member";
import { slowDown, type Limit, type MC } from "./member-store";
import { cleanZip, zipPoint, type Point } from "./zip";
import type { Env, MemberVars } from "./types";
import type { MemberNearby, NearbyPlace } from "../src/lib/types";

export const nearby = new Hono<{ Bindings: Env; Variables: MemberVars }>();
nearby.use("*", requireMember);

/** VA's production address. A sandbox key only works with https://sandbox-api.va.gov/services/va_facilities/v1. */
export const VA_FACILITIES_URL = "https://api.va.gov/services/va_facilities/v1";
/** How far to look. Vet Centers are few in rural areas, so this is wide. */
export const RADIUS_MILES = 100;
/** Places shown in each list. */
export const PER_LIST = 3;
/** A search is two VA calls. Enough to try a few ZIP codes; not enough to use up WCF's key. */
const SEARCH_LIMIT: Limit = { free: 20, capS: 600 };

nearby.post("/", requireAppWrite, noInput, async (c) => {
  const b = await jsonObject(c);
  // Only the ZIP: anything else (a record, a contact, an address) is refused.
  if (!b || Object.keys(b).length !== 1 || !("zip" in b)) return c.json({ error: "bad_request" }, 400);
  const zip = cleanZip(b.zip);
  if (!zip) return c.json({ error: "bad_zip" }, 400);
  const point = zipPoint(zip);
  if (!point) return c.json({ error: "unknown_zip" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(sampleNearby());
  if (!c.env.VA_API_KEY) return c.json({ error: "va_off" }, 503);
  const w = await slowDown(c.env, "member-nearby", c.get("member").memberId, SEARCH_LIMIT);
  if (w) return wait(c, w);
  try {
    const [vetCenters, health] = await Promise.all([vaPlaces(c, "vet_center", point), vaPlaces(c, "health", point)]);
    return c.json({ radiusMiles: RADIUS_MILES, vetCenters, health } satisfies MemberNearby);
  } catch (e) {
    // Never the ZIP or the point.
    console.error("member_nearby_failed", e instanceof VaError ? e.message : e instanceof Error ? e.name : "error");
    return c.json({ error: "va_unavailable" }, 502);
  }
});

class VaError extends Error {}

async function vaPlaces(c: MC, type: "vet_center" | "health", p: Point): Promise<NearbyPlace[]> {
  const base = (c.env.VA_FACILITIES_URL || VA_FACILITIES_URL).replace(/\/+$/, "");
  const q = new URLSearchParams({ type, lat: p.lat.toFixed(2), long: p.lng.toFixed(2), radius: String(RADIUS_MILES), per_page: "10" });
  const res = await fetch(`${base}/facilities?${q}`, {
    headers: { apikey: c.env.VA_API_KEY!, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new VaError(`http_${res.status}`);
  return shapePlaces(await res.json().catch(() => null));
}

// ── VA's answer, re-shaped field by field ─────────────────────────────────────

const str = (x: unknown, max: number): string => {
  if (typeof x !== "string") return "";
  // eslint-disable-next-line no-control-regex
  const s = x.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const obj = (x: unknown): Record<string, unknown> => (isObj(x) ? x : {});

/** A US phone number as VA writes it ("561-422-8262", "561-422-8262 x1234"). Anything else is left out. */
export function cleanPhone(x: unknown): string | null {
  const s = str(x, 40);
  const m = /^\(?(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})(?:\s*(?:x|ext\.?)\s*(\d{1,6}))?$/i.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}${m[4] ? ` x${m[4]}` : ""}` : null;
}

/** Only a page on va.gov, over https. */
export function cleanVaPage(x: unknown): string | null {
  const s = str(x, 500);
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    if (u.hostname !== "va.gov" && !u.hostname.endsWith(".va.gov")) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** VA's operating status codes (VA Facilities API v1). Places that can't be visited are left out; the rest say what VA says. */
const SHUT = new Set(["CLOSED", "TEMPORARY_CLOSURE", "COMING_SOON"]);
const STATUS: Record<string, NearbyPlace["status"]> = { LIMITED: "limited", NOTICE: "notice", TEMPORARY_LOCATION: "moved", VIRTUAL_CARE: "virtual" };

export function shapePlaces(raw: unknown): NearbyPlace[] {
  const r = obj(raw);
  // With nothing in range, VA leaves "data" out altogether (its schema promises only "links" and "meta").
  if (r.data === undefined && isObj(r.links) && isObj(r.meta)) return [];
  if (!Array.isArray(r.data)) throw new VaError("bad_answer");
  const miles = new Map<string, number>();
  for (const d of Array.isArray(obj(r.meta).distances) ? (obj(r.meta).distances as unknown[]) : []) {
    const x = obj(d);
    if (typeof x.id === "string" && typeof x.distance === "number" && Number.isFinite(x.distance) && x.distance >= 0) miles.set(x.id, x.distance);
  }
  const out: { place: NearbyPlace; miles: number }[] = [];
  for (const item of r.data as unknown[]) {
    const f = obj(item), a = obj(f.attributes);
    const name = str(a.name, 120);
    if (!name || a.mobile === true) continue; // a mobile unit has no fixed place to go to
    const code = str(obj(a.operatingStatus).code, 30).toUpperCase();
    if (SHUT.has(code)) continue;
    const phys = obj(obj(a.address).physical);
    const street = [str(phys.address1, 120), str(phys.address2, 120), str(phys.address3, 120)].filter(Boolean).join(", ");
    const city = str(phys.city, 60), state = /^[A-Z]{2}$/.test(str(phys.state, 2).toUpperCase()) ? str(phys.state, 2).toUpperCase() : "";
    const zip = /^\d{5}(-\d{4})?$/.test(str(phys.zip, 10)) ? str(phys.zip, 10) : "";
    const d = typeof f.id === "string" ? miles.get(f.id) : undefined;
    out.push({
      miles: d ?? Number.POSITIVE_INFINITY,
      place: {
        name,
        label: str(a.classification, 80) || null,
        miles: d === undefined ? null : Math.max(1, Math.round(d)),
        address: street && city && state ? { street, city, state, zip } : null,
        phone: cleanPhone(obj(a.phone).main),
        website: cleanVaPage(a.website),
        status: STATUS[code] ?? "normal",
        statusNote: STATUS[code] ? str(obj(a.operatingStatus).additionalInfo, 300) || null : null,
      },
    });
  }
  // Nearest first (VA already sends them that way; this keeps it so whatever the order).
  return out.sort((x, y) => x.miles - y.miles).slice(0, PER_LIST).map((x) => x.place);
}

// ── sample data (DEV_MOCK=1 on localhost only): made-up places, never VA's ──

export function sampleNearby(): MemberNearby {
  const place = (name: string, label: string, miles: number, street: string, phone: string, extra: Partial<NearbyPlace> = {}): NearbyPlace => ({
    name, label, miles, address: { street, city: "Sampletown", state: "FL", zip: "33458" }, phone, website: null, status: "normal", statusNote: null, ...extra,
  });
  return {
    radiusMiles: RADIUS_MILES,
    vetCenters: [
      place("Sample Vet Center", "Vet Center", 6, "100 Example Street, Suite 2", "555-010-0101"),
      place("Sample Lakes Vet Center", "Vet Center - Outstation", 31, "200 Sample Road", "555-010-0102", { status: "limited", statusNote: "Sample note: closed on Fridays this month." }),
    ],
    health: [
      place("Sample VA Clinic", "Primary Care CBOC", 4, "300 Example Avenue", "555-010-0103"),
      place("Sample VA Medical Center", "VA Medical Center (VAMC)", 22, "400 Sample Boulevard", "555-010-0104"),
      place("Sample Coast VA Clinic", "Multi-Specialty CBOC", 47, "500 Example Way", "555-010-0105"),
    ],
  };
}
