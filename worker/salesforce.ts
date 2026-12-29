// Salesforce OAuth 2.0 web-server flow (with PKCE) + calls to the WCF_AppApi Apex REST
// endpoint AS THE SIGNED-IN USER. Because every call carries the person's own token,
// Salesforce applies their own profile, permission sets and sharing: the app never sees
// more than that person could see in Salesforce itself.

import { namesOwn, withoutOwn } from "./own-record";
import { REFRESH_LEASE, currentAccessToken, now, updateTokens } from "./session";
import type { Env, StaffSession } from "./types";

export const API_VERSION = "v62.0";
export const APEX_BASE = "/services/apexrest/wcfapp/v1";
const TIMEOUT_MS = 15_000;
const FILE_TIMEOUT_MS = 30_000;

export class SalesforceError extends Error {
  constructor(
    public readonly code: "auth" | "forbidden" | "not_found" | "bad_request" | "upstream",
    message: string,
    /** The Apex class's own error code (its {"error": "..."} answer), when it gave one: a short word, never shown as is. */
    public readonly apexCode: string | null = null,
    /** What Salesforce answered with a 409 (a step that no longer fits), for the route to read field by field. */
    public readonly body: unknown = null,
  ) {
    super(message);
  }
}

/** An Apex class's JSON answer, or null. */
async function bodyOf(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

/** The {"error": "word"} an Apex class answered with, if it is a short plain word. */
function apexCodeIn(b: unknown): string | null {
  const e = b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>).error : null;
  return typeof e === "string" && /^[a-z_]{1,40}$/.test(e) ? e : null;
}

/** Salesforce's own refusal once an org has used up its API calls for the day, or has too many running at once. */
const overLimit = (b: unknown): boolean => Array.isArray(b) && b.some((x) => (x as { errorCode?: unknown } | null)?.errorCode === "REQUEST_LIMIT_EXCEEDED");

/** Only real Salesforce hosts may receive a token (guards a forged instance_url). */
export function isSalesforceHost(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      (u.hostname.endsWith(".salesforce.com") || u.hostname.endsWith(".force.com")) &&
      u.port === "" &&
      u.username === "" &&
      u.password === ""
    );
  } catch {
    return false;
  }
}

export function authorizeUrl(env: Env, redirectUri: string, state: string, challenge: string): string {
  const u = new URL("/services/oauth2/authorize", env.SF_LOGIN_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", env.SF_CLIENT_ID);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("scope", "api refresh_token id");
  return u.toString();
}

async function post(url: string, form: Record<string, string>): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
  instanceUrl: string;
  idUrl: string;
}

export async function exchangeCode(env: Env, code: string, redirectUri: string, verifier: string): Promise<TokenSet> {
  const res = await post(new URL("/services/oauth2/token", env.SF_LOGIN_URL).toString(), {
    grant_type: "authorization_code",
    code,
    client_id: env.SF_CLIENT_ID,
    client_secret: env.SF_CLIENT_SECRET,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  if (!res.ok) throw new SalesforceError("auth", `token exchange ${res.status}`);
  const j = (await res.json()) as Record<string, unknown>;
  const accessToken = typeof j.access_token === "string" ? j.access_token : "";
  const instanceUrl = typeof j.instance_url === "string" ? j.instance_url : "";
  const idUrl = typeof j.id === "string" ? j.id : "";
  if (!accessToken || !isSalesforceHost(instanceUrl) || !isSalesforceHost(idUrl)) {
    throw new SalesforceError("auth", "token response missing fields or bad host");
  }
  return {
    accessToken,
    refreshToken: typeof j.refresh_token === "string" ? j.refresh_token : null,
    instanceUrl: instanceUrl.replace(/\/+$/, ""),
    idUrl,
  };
}

export interface Identity {
  userId: string;
  orgId: string;
  displayName: string;
  active: boolean;
}

export async function fetchIdentity(t: TokenSet): Promise<Identity> {
  const res = await fetch(t.idUrl, {
    headers: { Authorization: `Bearer ${t.accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new SalesforceError("auth", `identity ${res.status}`);
  const j = (await res.json()) as Record<string, unknown>;
  const userId = typeof j.user_id === "string" ? j.user_id : "";
  const orgId = typeof j.organization_id === "string" ? j.organization_id : "";
  if (!/^005[A-Za-z0-9]{12,15}$/.test(userId) || !/^00D[A-Za-z0-9]{12,15}$/.test(orgId)) {
    throw new SalesforceError("auth", "identity ids malformed");
  }
  const name = typeof j.display_name === "string" && j.display_name ? j.display_name : "WCF staff";
  return {
    userId,
    orgId,
    displayName: name.slice(0, 120),
    active: j.active !== false,
  };
}

/** Compare org ids on their first 15 characters (15- vs 18-char forms). */
export function sameOrg(a: string, b: string): boolean {
  return a.slice(0, 15) === b.slice(0, 15);
}

const hostOf = (url: string | undefined): string | null => (url && isSalesforceHost(url) ? new URL(url).hostname : null);

/** The app has been told which Salesforce org is WCF's. Without that nobody can sign in. */
export const orgKnown = (env: Env): boolean => Boolean(env.SF_ORG_ID) || hostOf(env.SF_MEMBER_URL) !== null;

/** Only WCF's own org may sign staff in: by its id when SF_ORG_ID is set, else by the address the member side uses. */
export function ourOrg(env: Env, orgId: string, instanceUrl: string): boolean {
  if (env.SF_ORG_ID) return sameOrg(orgId, env.SF_ORG_ID);
  const ours = hostOf(env.SF_MEMBER_URL);
  return ours !== null && hostOf(instanceUrl) === ours;
}

/** How long one renewal may take before another request may start its own, and how long the others wait for it. */
const LEASE_S = 20;
const WAIT_MS = 16_000;
const LOOK_EVERY_MS = 200;
const leaseKey = (s: StaffSession) => `${REFRESH_LEASE}${s.idHash}`;

/** The stored access token, when another request has replaced the one this request started with. */
async function renewed(env: Env, s: StaffSession): Promise<string | null> {
  const stored = await currentAccessToken(env, s);
  return stored && stored !== s.accessToken ? stored : null;
}

/**
 * A new access token, or null when Salesforce no longer accepts this sign-in.
 *
 * A page makes several calls at once, and they all find out together that the token ended. Each refresh token works once, so only
 * one request may use it: the others wait for what it saves. Trouble that passes (Salesforce slow or busy) is "upstream", never
 * null, because null signs the person out.
 */
async function refresh(env: Env, s: StaffSession): Promise<string | null> {
  if (!s.refreshToken) return null;
  const t = now();
  const mine = await env.DB.prepare(
    "INSERT INTO app_state (key, value, updated_at) VALUES (?1, '', ?2) ON CONFLICT (key) DO UPDATE SET updated_at = ?2 WHERE updated_at < ?3 RETURNING key",
  ).bind(leaseKey(s), t, t - LEASE_S).first();
  if (!mine) return waitForRenewal(env, s);
  try {
    // Someone may have finished just before this request took its turn.
    return (await renewed(env, s)) ?? (await renew(env, s, s.refreshToken));
  } finally {
    await env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(leaseKey(s)).run().catch(() => undefined);   // else it ends by itself
  }
}

async function waitForRenewal(env: Env, s: StaffSession): Promise<string> {
  for (const until = Date.now() + WAIT_MS; Date.now() < until;) {
    const going = await env.DB.prepare("SELECT key FROM app_state WHERE key = ?").bind(leaseKey(s)).first();
    // Looked at after the turn, because the new token is saved before the turn is given up.
    const fresh = await renewed(env, s);
    if (fresh) return fresh;
    if (!going) break;
    await new Promise((r) => setTimeout(r, LOOK_EVERY_MS));
  }
  // The request that had the turn answers for the sign-in. This one only says to try again.
  throw new SalesforceError("upstream", "token renewal did not finish");
}

async function renew(env: Env, s: StaffSession, refreshToken: string): Promise<string | null> {
  const res = await post(new URL("/services/oauth2/token", env.SF_LOGIN_URL).toString(), {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: env.SF_CLIENT_ID,
    client_secret: env.SF_CLIENT_SECRET,
  });
  if (!res.ok) {
    const why = apexCodeIn(await bodyOf(res)) ?? "";
    if (res.status >= 500 || res.status === 429 || /unavailable|server_error|limit|rate_/.test(why)) throw new SalesforceError("upstream", `token renewal ${res.status}`);
    return renewed(env, s);
  }
  const j = (await res.json()) as Record<string, unknown>;
  const tok = typeof j.access_token === "string" ? j.access_token : null;
  const rotated = typeof j.refresh_token === "string" && j.refresh_token ? j.refresh_token : null;
  if (tok) await updateTokens(env, s, tok, rotated);
  return tok;
}

export async function revoke(env: Env, token: string): Promise<void> {
  try {
    await post(new URL("/services/oauth2/revoke", env.SF_LOGIN_URL).toString(), { token });
  } catch {
    // best effort: the D1 session is deleted regardless
  }
}

/** Salesforce refused because the record is the signed-in staff member's own (no self-access, A.J. Dec 21 2026). */
export const OWN_RECORD = "own_record";

/**
 * Call the WCF_AppApi Apex REST endpoint (or another of the app's staff classes, by `base`) as the
 * signed-in user. One silent refresh on 401. `path` is a fixed route chosen by the Worker, never user input.
 */
export async function apex<T>(
  env: Env,
  s: StaffSession,
  method: "GET" | "POST",
  path: string,
  query?: Record<string, string>,
  body?: unknown,
  base: string = APEX_BASE,
  /** Longer only for a step that is known to take Salesforce a while (a merge). */
  timeoutMs: number = TIMEOUT_MS,
): Promise<T> {
  const res = await staffCall(env, s, method, base + path, query, body === undefined ? undefined : { type: "application/json", data: JSON.stringify(body) }, timeoutMs);
  const answer: unknown = await res.json();
  if (!s.ownContact) return answer as T;
  const rest = withoutOwn(answer, s.ownContact);
  if (rest === null && answer !== null) throw new SalesforceError("forbidden", OWN_RECORD, OWN_RECORD);
  return rest as T;
}

/** The same call where the body or the answer is a file. The caller checks the bytes. */
export function apexFile(env: Env, s: StaffSession, method: "GET" | "POST", path: string, query: Record<string, string>, base: string, file?: Uint8Array): Promise<Response> {
  return staffCall(env, s, method, base + path, query, file && { type: "application/octet-stream", data: file }, FILE_TIMEOUT_MS);
}

async function staffCall(
  env: Env, s: StaffSession, method: "GET" | "POST", path: string, query: Record<string, string> | undefined, body: { type: string; data: string | Uint8Array } | undefined, timeoutMs: number,
): Promise<Response> {
  if (!isSalesforceHost(s.instanceUrl)) throw new SalesforceError("auth", "bad instance url");
  if (s.ownContact && namesOwn(s.ownContact, path, ...Object.values(query ?? {}), typeof body?.data === "string" ? body.data : undefined)) throw new SalesforceError("forbidden", OWN_RECORD, OWN_RECORD);
  const u = new URL(path, s.instanceUrl);
  for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
  const go = (token: string) =>
    fetch(u.toString(), {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": body.type } : {}),
      },
      body: body?.data,
      signal: AbortSignal.timeout(timeoutMs),
    });
  let res = await go(s.accessToken);
  if (res.status === 401) {
    const fresh = await refresh(env, s);
    if (!fresh) throw new SalesforceError("auth", "session expired");
    s.accessToken = fresh;
    res = await go(fresh);
  }
  if (res.status === 401) throw new SalesforceError("auth", "unauthorized");
  if (res.status === 403) {
    // A staff member opening their own participant record is told so (WCF_AppSafety); any other refusal is just "no access".
    const why = await bodyOf(res) as { error?: unknown } | null;
    // The org is out of Salesforce calls for now. That is trouble to wait out, not a missing permission.
    if (overLimit(why)) throw new SalesforceError("upstream", "salesforce call limit");
    throw new SalesforceError("forbidden", why?.error === OWN_RECORD ? OWN_RECORD : "no access", apexCodeIn(why));
  }
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 400) throw new SalesforceError("bad_request", "rejected", apexCodeIn(await bodyOf(res)));
  if (res.status === 409) {
    const b = await bodyOf(res);
    throw new SalesforceError("upstream", "salesforce 409", apexCodeIn(b), b);
  }
  if (!res.ok) throw new SalesforceError("upstream", `salesforce ${res.status}`);
  return res;
}
