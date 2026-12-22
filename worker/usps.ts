// USPS address check for binders that are ready to mail (USPS Addresses API v3, free with a USPS developer account).
// Only the street, unit, city, state and ZIP go to USPS: never a name or a Salesforce Id. Nothing USPS says is saved;
// staff correct the Contact in Salesforce if they agree with it.
//
// The key: USPS_CLIENT_ID and USPS_CLIENT_SECRET (Workers Secrets, set by WCF with `wrangler secret put`). Without them
// the check answers "not_set_up".

import type { AddressCheck, AddressVerdict } from "./tools-types";
import type { Env } from "./types";

export const USPS_BASE = "https://apis.usps.com";
const TIMEOUT_MS = 8_000;

export class UspsError extends Error {
  constructor(public code: "not_set_up" | "busy" | "unavailable") {
    super(code);
  }
}

export interface PlainAddress { street: string; street2: string; city: string; state: string; postal: string }

// One token per key, reused until a minute before it runs out (USPS tokens last hours; the quota counts calls).
const tokens = new Map<string, { token: string; until: number }>();
/** Tests only: forget cached tokens. */
export function forgetUspsTokens(): void {
  tokens.clear();
}

async function token(env: Env): Promise<string> {
  const id = env.USPS_CLIENT_ID, secret = env.USPS_CLIENT_SECRET;
  if (!id || !secret) throw new UspsError("not_set_up");
  const cached = tokens.get(id);
  if (cached && cached.until > Date.now()) return cached.token;
  const res = await fetch(`${USPS_BASE}/oauth2/v3/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429) throw new UspsError("busy");
  // A wrong or withdrawn key reads like a missing one: WCF has to set it again.
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new UspsError("not_set_up");
  if (!res.ok) throw new UspsError("unavailable");
  const body = await res.json().catch(() => null) as { access_token?: unknown; expires_in?: unknown } | null;
  if (!body || typeof body.access_token !== "string" || body.access_token.length > 8192) throw new UspsError("unavailable");
  const life = typeof body.expires_in === "number" && body.expires_in > 120 ? Math.min(body.expires_in, 8 * 3600) : 600;
  tokens.set(id, { token: body.access_token, until: Date.now() + (life - 60) * 1000 });
  return body.access_token;
}

const clip = (x: unknown, max: number): string =>
  typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const norm = (s: string): string => s.toUpperCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ").trim();

/** The address as staff see it on the record: street, unit, "City, ST 12345". */
export function addressLines(a: PlainAddress): string[] {
  return [a.street, a.street2, [a.city, [a.state, a.postal].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean);
}

/** USPS's answer, field by field. Exported for tests. */
export function verdictFrom(a: PlainAddress, raw: unknown): AddressCheck {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const ad = o.address && typeof o.address === "object" ? (o.address as Record<string, unknown>) : {};
  const info = o.additionalInfo && typeof o.additionalInfo === "object" ? (o.additionalInfo as Record<string, unknown>) : {};
  const street = clip(ad.streetAddress, 120), unit = clip(ad.secondaryAddress, 60), city = clip(ad.city, 60);
  const state = /^[A-Z]{2}$/.test(clip(ad.state, 2)) ? clip(ad.state, 2) : "";
  const zip = /^\d{5}$/.test(clip(ad.ZIPCode, 5)) ? clip(ad.ZIPCode, 5) : "";
  const plus4 = /^\d{4}$/.test(clip(ad.ZIPPlus4, 4)) ? clip(ad.ZIPPlus4, 4) : "";
  const onFile = addressLines(a);
  if (!street || !city || !state || !zip) return { verdict: "not_found", onFile, usps: null, notes: [] };
  const usps = [street + (unit ? " " + unit : ""), `${city}, ${state} ${zip}${plus4 ? "-" + plus4 : ""}`];
  const dpv = clip(info.DPVConfirmation, 1);
  let verdict: AddressVerdict;
  if (dpv === "D") verdict = "missing_unit";
  else if (dpv === "S") verdict = "bad_unit";
  else if (dpv !== "Y") verdict = "not_found";
  else {
    // The same once spelled the USPS way? (Case, punctuation and the ZIP+4 don't count.)
    const mine = norm([a.street, a.street2].filter(Boolean).join(" ")) + "|" + norm(a.city) + "|" + norm(a.state) + "|" + a.postal.slice(0, 5);
    const theirs = norm(street + (unit ? " " + unit : "")) + "|" + norm(city) + "|" + state + "|" + zip;
    verdict = mine === theirs ? "match" : "corrected";
  }
  const notes: string[] = [];
  if (clip(info.vacant, 1) === "Y") notes.push("USPS lists this address as vacant.");
  if (clip(info.business, 1) === "Y") notes.push("USPS lists this as a business address.");
  if (clip(info.DPVCMRA, 1) === "Y") notes.push("This is a private mailbox service address.");
  return { verdict, onFile, usps: verdict === "not_found" ? null : usps, notes };
}

/** Ask USPS about one address. Throws UspsError when USPS can't answer now. */
export async function checkAddress(env: Env, a: PlainAddress): Promise<AddressCheck> {
  const t = await token(env);
  const u = new URL(`${USPS_BASE}/addresses/v3/address`);
  u.searchParams.set("streetAddress", a.street);
  if (a.street2) u.searchParams.set("secondaryAddress", a.street2);
  u.searchParams.set("city", a.city);
  u.searchParams.set("state", a.state);
  u.searchParams.set("ZIPCode", a.postal.slice(0, 5));
  if (/^\d{5}-\d{4}$/.test(a.postal)) u.searchParams.set("ZIPPlus4", a.postal.slice(6));
  const res = await fetch(u.toString(), {
    headers: { Authorization: `Bearer ${t}`, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401) {
    // The token ran out early: forget it so the next check signs in again.
    tokens.delete(env.USPS_CLIENT_ID ?? "");
    throw new UspsError("unavailable");
  }
  if (res.status === 429) throw new UspsError("busy");
  // USPS answers 400 or 404 when it can't match the address at all.
  if (res.status === 400 || res.status === 404) return { verdict: "not_found", onFile: addressLines(a), usps: null, notes: [] };
  if (!res.ok) throw new UspsError("unavailable");
  return verdictFrom(a, await res.json().catch(() => null));
}
