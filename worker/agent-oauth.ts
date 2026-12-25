// Sign-in for staff members' own AI agents (MCP clients). The Worker is the OAuth 2.1 authorization server for its
// own MCP endpoint (/mcp, mcp.ts), as the MCP authorization spec (2026-07-28) describes:
//
//   /.well-known/oauth-protected-resource[/mcp]   which server signs agents in (RFC 9728)
//   /.well-known/oauth-authorization-server       this server's endpoints (RFC 8414)
//   /oauth/register                               an agent app registers itself (RFC 7591; kept for older agents)
//   /oauth/authorize                              the staff member's browser arrives here from the agent
//   /oauth/token, /oauth/revoke                   the agent trades a code for keys, refreshes, hands keys back
//
// Agents may also identify themselves with the HTTPS address of a client metadata document instead of registering.
// Any agent can ask (Seth, Dec 21 2026: "Any agent staff approve"); nothing happens until a staff member whose
// Salesforce user has the WCF App Agent permission set allows it on /connect-agent, signed in as themselves. Then a
// second "Log in with Salesforce" gives the agent its own Salesforce keys, and the app sends the agent a one-time code.

import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, requireSession, sfAnswer } from "./guard";
import { slowDown } from "./member-store";
import { pkceChallenge, randomToken, seal, sha256Hex } from "./crypto";
import { audit, now } from "./session";
import { authorizeUrl, SalesforceError, type Identity, type TokenSet, revoke } from "./salesforce";
import {
  REQUEST_S, SAMPLE_INSTANCE, SCOPE_READ, SCOPE_WRITE, SCOPES, agentsAllowed, agentsOn, createGrant, endGrant, grantsOf, hasScope,
  issueCode, redeemCode, revokeKey, useRefresh,
} from "./agent-store";
import type { Env, Vars } from "./types";

type C = Context<{ Bindings: Env; Variables: Vars }>;

// ── addresses ────────────────────────────────────────────────────────────────

export const issuer = (url: string): string => new URL(url).origin;
export const mcpResource = (url: string): string => `${new URL(url).origin}/mcp`;
export const resourceMetadataUrl = (url: string): string => `${new URL(url).origin}/.well-known/oauth-protected-resource/mcp`;

/** The resource an agent names must be this server's /mcp (RFC 8707). Case of scheme and host and a final slash are forgiven. */
export function sameResource(given: string, ours: string): boolean {
  try {
    const g = new URL(given);
    if (g.hash || g.search || g.username || g.password) return false;
    return `${g.origin}${g.pathname.replace(/\/+$/, "")}` === ours;
  } catch {
    return false;
  }
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Where an agent may ask the staff member's browser to be sent back: an https address, or a loopback address on this
 * computer (agents that run on the staff member's own machine, such as Claude Code). No other schemes: any app on a
 * device could claim one.
 */
export function okRedirect(u: string): boolean {
  if (typeof u !== "string" || u.length > 500) return false;
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return false;
  }
  if (x.hash || x.username || x.password || u.includes("#")) return false;
  if (x.protocol === "http:") return LOOPBACK.has(x.hostname);
  return x.protocol === "https:" && x.hostname.includes(".") && !IPV4.test(x.hostname) && !x.hostname.startsWith("[");
}

export const isLoopback = (u: string): boolean => {
  try {
    const x = new URL(u);
    return x.protocol === "http:" && LOOPBACK.has(x.hostname);
  } catch {
    return false;
  }
};

/** A registered redirect matches exactly; a loopback one matches on any port (RFC 8252 7.3), as agents pick a free port each time. */
export function redirectMatches(registered: string[], asked: string): boolean {
  if (registered.includes(asked)) return true;
  if (!isLoopback(asked)) return false;
  const a = new URL(asked);
  return registered.some((r) => {
    if (!isLoopback(r)) return false;
    const x = new URL(r);
    return x.hostname === a.hostname && x.pathname === a.pathname && x.search === a.search;
  });
}

/** What an agent calls itself: printable, one line, short. Always shown as its own claim. */
export function cleanName(x: unknown, fallback: string): string {
  const s = typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim() : "";
  return (s || fallback).slice(0, 60);
}

// ── agent apps (client registry) ─────────────────────────────────────────────

export interface AgentClient {
  clientId: string;
  kind: "dcr" | "cimd";
  name: string;
  redirectUris: string[];
}

const CIMD_TTL_S = 86400;
const CIMD_MAX_BYTES = 5120;

/** A client id that is the address of the agent app's own metadata document (Client ID Metadata Documents). */
export function cimdUrl(id: string): URL | null {
  if (!id.startsWith("https://") || id.length > 300) return null;
  try {
    const u = new URL(id);
    const h = u.hostname;
    if (u.href !== id || u.hash || u.username || u.password || u.port || u.pathname === "/" || /\/\.\.?(\/|$)/.test(u.pathname)) return null;
    if (!h.includes(".") || IPV4.test(h) || h.startsWith("[") || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local")) return null;
    return u;
  } catch {
    return null;
  }
}

/** Reads at most `max` bytes of a body as text ("" when there is none); null when longer. */
export async function readSmall(res: { body: ReadableStream<Uint8Array> | null }, max: number): Promise<string | null> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** Read and check an agent app's metadata document. No redirects followed, 5 seconds, 5 KB. */
async function fetchCimd(u: URL): Promise<AgentClient | null> {
  let res: Response;
  try {
    res = await fetch(u.href, { headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(5000) });
  } catch {
    return null;
  }
  if (res.status !== 200) return null;
  const text = await readSmall(res, CIMD_MAX_BYTES);
  if (text === null) return null;
  let d: Record<string, unknown>;
  try {
    const j: unknown = JSON.parse(text);
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    d = j as Record<string, unknown>;
  } catch {
    return null;
  }
  if (d.client_id !== u.href) return null;
  // A public document can't hold a secret, and the app signs in agents as public clients only.
  if ("client_secret" in d || (d.token_endpoint_auth_method !== undefined && d.token_endpoint_auth_method !== "none")) return null;
  const uris = Array.isArray(d.redirect_uris) ? d.redirect_uris : [];
  if (uris.length < 1 || uris.length > 10 || !uris.every((x) => typeof x === "string" && okRedirect(x))) return null;
  if (d.grant_types !== undefined && !(Array.isArray(d.grant_types) && d.grant_types.includes("authorization_code"))) return null;
  return { clientId: u.href, kind: "cimd", name: cleanName(d.client_name, u.hostname), redirectUris: uris as string[] };
}

export async function findClient(env: Env, clientId: string): Promise<AgentClient | null> {
  if (!clientId || clientId.length > 300) return null;
  const row = await env.DB.prepare("SELECT client_id, kind, name, redirect_uris, fetched_at FROM agent_clients WHERE client_id = ?")
    .bind(clientId).first<{ client_id: string; kind: "dcr" | "cimd"; name: string; redirect_uris: string; fetched_at: number }>();
  const u = cimdUrl(clientId);
  if (row && (row.kind === "dcr" || now() - row.fetched_at < CIMD_TTL_S)) {
    return { clientId: row.client_id, kind: row.kind, name: row.name, redirectUris: JSON.parse(row.redirect_uris) as string[] };
  }
  if (!u) return null;
  const c = await fetchCimd(u);
  if (!c) return null;
  const t = now();
  await env.DB.prepare(
    `INSERT INTO agent_clients (client_id, kind, name, redirect_uris, created_at, fetched_at) VALUES (?, 'cimd', ?, ?, ?, ?)
     ON CONFLICT (client_id) DO UPDATE SET name = excluded.name, redirect_uris = excluded.redirect_uris, fetched_at = excluded.fetched_at`,
  ).bind(c.clientId, c.name, JSON.stringify(c.redirectUris), t, t).run();
  return c;
}

// ── the staff member's browser: cookie tying a waiting connection to the browser that started it ──

const BROWSER_COOKIE_HTTPS = "__Host-wcf_agent";
const BROWSER_COOKIE_HTTP = "wcf_agent";
const https = (c: C) => new URL(c.req.url).protocol === "https:";
const browserCookie = (c: C) => (https(c) ? BROWSER_COOKIE_HTTPS : BROWSER_COOKIE_HTTP);

async function sameBrowser(c: C, browserHash: string): Promise<boolean> {
  const raw = getCookie(c, browserCookie(c));
  return !!raw && raw.length <= 100 && (await sha256Hex(raw)) === browserHash;
}

const REQ_ID = /^[A-Za-z0-9_-]{43}$/;

interface RequestRow {
  id_hash: string; browser_hash: string; client_id: string; redirect_uri: string; code_challenge: string; state: string | null;
  scope: string; resource: string; approved_by: string | null; approved_scope: string | null; created_at: number;
}

async function loadRequest(env: Env, rawId: string): Promise<RequestRow | null> {
  if (!REQ_ID.test(rawId)) return null;
  return env.DB.prepare("SELECT * FROM agent_requests WHERE id_hash = ? AND created_at >= ?").bind(await sha256Hex(rawId), now() - REQUEST_S).first<RequestRow>();
}

/** Send the browser back to the agent (RFC 6749 4.1.2, with the issuer per RFC 9207). */
export function backToAgent(redirectUri: string, params: Record<string, string | null>, iss: string): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== null) u.searchParams.set(k, v);
  u.searchParams.set("iss", iss);
  return u.toString();
}

const hostOf = (u: string): string => new URL(u).host;

// ── OAuth endpoints and metadata (mounted at the site root) ─────────────────

export const agentOAuth = new Hono<{ Bindings: Env; Variables: Vars }>();

/** Each route checks the switch itself: this app is mounted at the site root, where a catch-all would cover every page. */
const on = createMiddleware<{ Bindings: Env; Variables: Vars }>(async (c, next) => {
  if (!agentsOn(c.env)) return c.json({ error: "not_found" }, 404);
  await next();
});

function protectedResource(c: C) {
  return c.json({
    resource: mcpResource(c.req.url),
    authorization_servers: [issuer(c.req.url)],
    scopes_supported: [SCOPE_READ],
    bearer_methods_supported: ["header"],
    resource_name: "WCF staff dashboard",
  });
}
agentOAuth.get("/.well-known/oauth-protected-resource", on, protectedResource);
agentOAuth.get("/.well-known/oauth-protected-resource/mcp", on, protectedResource);

agentOAuth.get("/.well-known/oauth-authorization-server", on, (c) => {
  const base = issuer(c.req.url);
  return c.json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [...SCOPES],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${base}/agents`,
  });
});

/** Older agents register themselves (RFC 7591). Public clients only; https or loopback redirects only. */
agentOAuth.post("/oauth/register", on, async (c) => {
  const bad = (d: string, code = "invalid_client_metadata") => c.json({ error: code, error_description: d }, 400);
  if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) return bad("Send JSON.");
  if (Number(c.req.header("content-length") ?? "0") > 8192) return bad("Too large.");
  const ip = c.req.header("CF-Connecting-IP") ?? "local";
  if (c.env.MEMBER_KEY) {
    const wait = await slowDown(c.env, "agent-register", ip, { free: 30, capS: 600 });
    if (wait > 0) return c.json({ error: "slow_down", error_description: `Try again in ${wait} seconds.` }, 429, { "Retry-After": String(wait) });
  }
  const b = await jsonObject(c);
  if (!b) return bad("Send a JSON object.");
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10) return bad("redirect_uris: 1 to 10 addresses.", "invalid_redirect_uri");
  if (!uris.every((u) => typeof u === "string" && okRedirect(u))) return bad("Each redirect address must be https, or http on localhost.", "invalid_redirect_uri");
  if (b.grant_types !== undefined && !(Array.isArray(b.grant_types) && b.grant_types.includes("authorization_code"))) return bad("grant_types must include authorization_code.");
  if (b.response_types !== undefined && !(Array.isArray(b.response_types) && b.response_types.includes("code"))) return bad("response_types must include code.");
  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM agent_clients WHERE kind = 'dcr'").first<{ n: number }>();
  if ((total?.n ?? 0) >= 1000) return c.json({ error: "temporarily_unavailable", error_description: "Too many registered apps. Try again tomorrow." }, 503);

  const clientId = "wcf_agent_" + randomToken();
  const name = cleanName(b.client_name, "An agent app");
  const t = now();
  await c.env.DB.prepare("INSERT INTO agent_clients (client_id, kind, name, redirect_uris, created_at, fetched_at) VALUES (?, 'dcr', ?, ?, ?, ?)")
    .bind(clientId, name, JSON.stringify(uris), t, t).run();
  return c.json({
    client_id: clientId,
    client_id_issued_at: t,
    client_name: name,
    redirect_uris: uris,
    // Registered as a public client whatever was asked: the app never issues client secrets.
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  }, 201);
});

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/** Scopes the agent asked for that the app knows; reading is always included. Others (such as offline_access) are ignored. */
export function knownScopes(raw: string | undefined): string {
  const asked = new Set((raw ?? "").split(/\s+/).filter(Boolean));
  return [SCOPE_READ, ...(asked.has(SCOPE_WRITE) ? [SCOPE_WRITE] : [])].join(" ");
}

agentOAuth.get("/oauth/authorize", on, async (c) => {
  const q = (k: string) => c.req.query(k);
  const iss = issuer(c.req.url);
  const page = (msg: string) => c.text(`${msg}\n\nGo back to your agent and start connecting again.`, 400);

  const client = await findClient(c.env, q("client_id") ?? "");
  if (!client) return page("This agent app isn't known to the WCF app, or its details couldn't be read.");
  const redirectUri = q("redirect_uri") ?? "";
  if (!okRedirect(redirectUri) || !redirectMatches(client.redirectUris, redirectUri)) return page("This agent asked to be sent back to an address it didn't register.");

  const state = q("state") ?? null;
  const fail = (error: string, d: string) => c.redirect(backToAgent(redirectUri, { error, error_description: d, state }, iss), 302);
  if (state !== null && (state.length > 500 || /[\u0000-\u001F\u007F]/.test(state))) return fail("invalid_request", "state is too long");
  if (q("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code");
  const challenge = q("code_challenge") ?? "";
  if (q("code_challenge_method") !== "S256" || !CHALLENGE.test(challenge)) return fail("invalid_request", "PKCE with S256 is required");
  const ours = mcpResource(c.req.url);
  const resource = q("resource");
  if (resource !== undefined && !sameResource(resource, ours)) return fail("invalid_target", "This server signs agents in for its own /mcp only");

  const id = randomToken();
  const browser = randomToken();
  await c.env.DB.prepare(
    `INSERT INTO agent_requests (id_hash, browser_hash, client_id, redirect_uri, code_challenge, state, scope, resource, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(await sha256Hex(id), await sha256Hex(browser), client.clientId, redirectUri, challenge, state, knownScopes(q("scope")), ours, now()).run();
  setCookie(c, browserCookie(c), browser, { httpOnly: true, secure: https(c), sameSite: "Lax", path: "/", maxAge: REQUEST_S });
  return c.redirect(`/connect-agent?request=${id}`, 302);
});

/** RFC 6749 token endpoint: form-encoded, public clients, PKCE. */
agentOAuth.post("/oauth/token", on, async (c) => {
  const err = (error: string, status: 400 | 401 = 400) => c.json({ error }, status, { "Cache-Control": "no-store", Pragma: "no-cache" });
  if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return err("invalid_request");
  const text = await readSmall(c.req.raw, 8192);
  if (text === null) return err("invalid_request");
  const f = new URLSearchParams(text);
  const clientId = f.get("client_id") ?? basicClientId(c.req.header("authorization"));
  if (!clientId) return err("invalid_client", 401);
  const rawResource = f.get("resource");
  if (rawResource !== null && !sameResource(rawResource, mcpResource(c.req.url))) return err("invalid_target");
  const resource = rawResource === null ? null : mcpResource(c.req.url);

  let a;
  if (f.get("grant_type") === "authorization_code") {
    const code = f.get("code"), redirectUri = f.get("redirect_uri"), verifier = f.get("code_verifier");
    if (!code || !redirectUri || !verifier) return err("invalid_request");
    a = await redeemCode(c.env, code, { clientId, redirectUri, verifier, resource });
  } else if (f.get("grant_type") === "refresh_token") {
    const rt = f.get("refresh_token");
    if (!rt) return err("invalid_request");
    a = await useRefresh(c.env, rt, clientId, resource);
  } else {
    return err("unsupported_grant_type");
  }
  if (!a.ok) return err(a.error);
  await c.env.DB.prepare("UPDATE agent_clients SET last_used_at = ? WHERE client_id = ?").bind(now(), clientId).run();
  return c.json({
    access_token: a.issued.accessToken,
    token_type: "Bearer",
    expires_in: a.issued.expiresIn,
    refresh_token: a.issued.refreshToken,
    scope: a.issued.scope,
  }, 200, { "Cache-Control": "no-store", Pragma: "no-cache" });
});

/** Only the client id is read from a Basic header: the app issues no client secrets. */
function basicClientId(h: string | undefined): string | null {
  if (!h || !h.startsWith("Basic ")) return null;
  try {
    const id = decodeURIComponent(atob(h.slice(6)).split(":")[0] ?? "");
    return id || null;
  } catch {
    return null;
  }
}

/** RFC 7009: always 200, whether or not the key was known. */
agentOAuth.post("/oauth/revoke", on, async (c) => {
  const text = await readSmall(c.req.raw, 8192);
  if (text !== null) {
    const f = new URLSearchParams(text);
    const token = f.get("token");
    if (token) await revokeKey(c.env, token, f.get("client_id") ?? basicClientId(c.req.header("authorization")));
  }
  return c.body(null, 200);
});

// ── the staff member's side: allow or deny, and their connected agents (/api/agents) ──

export const agentsApi = new Hono<{ Bindings: Env; Variables: Vars }>();

agentsApi.use("*", async (c, next) => {
  if (!agentsOn(c.env)) return c.json({ error: "agents_off" }, 404);
  await next();
});

const allowedFor = async (c: C): Promise<boolean> => useMock(c.env, c.req.url) || (await agentsAllowed(c.env, c.get("session")));

async function sfTrouble(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "auth") return c.json({ error: "signin_required" }, 401);
  const a = sfAnswer(e);
  return c.json({ error: a.error }, a.status);
}

/** The staff member's connected agents. */
agentsApi.get("/", requireSession, async (c) => {
  const s = c.get("session");
  let allowed = false;
  try {
    allowed = await allowedFor(c);
  } catch (e) {
    return sfTrouble(c, e);
  }
  const rows = await grantsOf(c.env, s.sfUserId);
  return c.json({
    mcpUrl: mcpResource(c.req.url),
    allowed,
    agents: rows.map((g) => ({
      id: g.id, name: g.clientName, host: g.redirectHost, canWrite: hasScope(g, SCOPE_WRITE),
      connectedAt: new Date(g.createdAt * 1000).toISOString(), endsAt: new Date(g.expiresAt * 1000).toISOString(),
      lastUsedAt: new Date(g.lastUsedAt * 1000).toISOString(),
    })),
  });
});

agentsApi.post("/:id/disconnect", requireSession, requireAppWrite, async (c) => {
  const s = c.get("session");
  const id = c.req.param("id");
  const mine = REQ_ID.test(id) && (await grantsOf(c.env, s.sfUserId)).some((g) => g.id === id);
  if (!mine) return c.json({ error: "not_found" }, 404);
  await endGrant(c.env, id);
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "agent.disconnect", outcome: "ok" });
  return c.json({ ok: true });
});

/** What the waiting connection asks for, for the allow page. Only in the browser that started it. */
agentsApi.get("/requests/:id", requireSession, async (c) => {
  const r = await loadRequest(c.env, c.req.param("id"));
  if (!r) return c.json({ error: "request_gone" }, 404);
  if (!(await sameBrowser(c, r.browser_hash))) return c.json({ error: "other_browser" }, 403);
  const client = await findClient(c.env, r.client_id);
  if (!client) return c.json({ error: "request_gone" }, 404);
  let allowed: boolean;
  try {
    allowed = await allowedFor(c);
  } catch (e) {
    return sfTrouble(c, e);
  }
  return c.json({
    agent: {
      name: client.name,
      // A metadata document was read from this address, so the address is checked; a registered name is not.
      verifiedHost: client.kind === "cimd" ? new URL(client.clientId).host : null,
      returnsTo: hostOf(r.redirect_uri),
      onThisComputer: isLoopback(r.redirect_uri),
    },
    asksToWrite: r.scope.split(" ").includes(SCOPE_WRITE),
    allowed,
    user: c.get("session").displayName,
    expiresIn: Math.max(0, r.created_at + REQUEST_S - now()),
  });
});

agentsApi.post("/requests/:id/deny", requireSession, requireAppWrite, async (c) => {
  const s = c.get("session");
  const r = await loadRequest(c.env, c.req.param("id"));
  if (!r) return c.json({ error: "request_gone" }, 404);
  if (!(await sameBrowser(c, r.browser_hash))) return c.json({ error: "other_browser" }, 403);
  await c.env.DB.prepare("DELETE FROM agent_requests WHERE id_hash = ?").bind(r.id_hash).run();
  deleteCookie(c, browserCookie(c), { path: "/", secure: https(c) });
  await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "agent.connect", outcome: "denied", detail: "declined" });
  return c.json({ next: backToAgent(r.redirect_uri, { error: "access_denied", error_description: "The staff member declined", state: r.state }, issuer(c.req.url)) });
});

/**
 * Allow: checks Salesforce still lets this person connect agents, then sends the browser to "Log in with Salesforce"
 * once more for the agent's own keys (/auth/callback finishes it with finishAgent). In sample-data mode there is no
 * Salesforce, so the code goes straight back to the agent.
 */
agentsApi.post("/requests/:id/approve", requireSession, requireAppWrite, async (c) => {
  const s = c.get("session");
  const r = await loadRequest(c.env, c.req.param("id"));
  if (!r) return c.json({ error: "request_gone" }, 404);
  if (!(await sameBrowser(c, r.browser_hash))) return c.json({ error: "other_browser" }, 403);
  const body = await jsonObject(c);
  if (!body || typeof body.write !== "boolean") return c.json({ error: "bad_request" }, 400);
  // Anyone can register an agent under any name and send staff its link, so they say here that they started this themselves.
  if (body.started !== true) return c.json({ error: "not_started" }, 400);
  let allowed: boolean;
  try {
    allowed = await allowedFor(c);
  } catch (e) {
    return sfTrouble(c, e);
  }
  if (!allowed) {
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "agent.connect", outcome: "denied", detail: "no_permission" });
    return c.json({ error: "agents_not_allowed" }, 403);
  }
  const scope = body.write ? `${SCOPE_READ} ${SCOPE_WRITE}` : SCOPE_READ;
  await c.env.DB.prepare("UPDATE agent_requests SET approved_by = ?, approved_scope = ? WHERE id_hash = ?").bind(s.sfUserId, scope, r.id_hash).run();

  if (useMock(c.env, c.req.url)) {
    const next = await finishAgent(c, r.id_hash, {
      accessToken: "sample", refreshToken: null, instanceUrl: SAMPLE_INSTANCE, idUrl: "",
    }, { userId: s.sfUserId, orgId: s.sfOrgId, displayName: s.displayName, active: true });
    return c.json({ next });
  }
  if (!c.env.SF_CLIENT_ID || !c.env.SF_CLIENT_SECRET) return c.json({ error: "salesforce_unavailable" }, 503);
  const state = randomToken();
  const verifier = randomToken() + randomToken();
  await c.env.DB.prepare("INSERT INTO oauth_states (state_hash, verifier_enc, return_to, created_at, agent_request) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256Hex(state), await seal(c.env.TOKEN_ENC_KEY, verifier), "/agents", now(), r.id_hash)
    .run();
  return c.json({ next: authorizeUrl(c.env, new URL("/auth/callback", c.req.url).toString(), state, await pkceChallenge(verifier)) });
});

/**
 * The second Salesforce sign-in came back (or sample-data mode): make the connection and send the agent its
 * one-time code. Returns where the browser goes next. Refuses unless the same staff member who allowed it signed in,
 * from the browser that started it, within the 10 minutes.
 */
export async function finishAgent(c: C, requestHash: string, tokens: TokenSet, who: Identity): Promise<string> {
  const r = await c.env.DB.prepare("DELETE FROM agent_requests WHERE id_hash = ? AND created_at >= ? RETURNING *")
    .bind(requestHash, now() - REQUEST_S).first<RequestRow>();
  const refuse = async (why: string) => {
    if (tokens.instanceUrl !== SAMPLE_INSTANCE) await revoke(c.env, tokens.refreshToken ?? tokens.accessToken);
    await audit(c.env, { sfUserId: who.userId, actorName: who.displayName, action: "agent.connect", outcome: "denied", detail: why });
    return `/agents?connect=${why}`;
  };
  if (!r || !r.approved_by || !r.approved_scope) return refuse("expired");
  if (!(await sameBrowser(c, r.browser_hash))) return refuse("other_browser");
  if (r.approved_by !== who.userId) return refuse("other_user");
  const client = await findClient(c.env, r.client_id);
  if (!client) return refuse("expired");

  const grantId = await createGrant(c.env, {
    clientId: client.clientId, clientName: client.name, redirectHost: hostOf(r.redirect_uri), sfUserId: who.userId, sfOrgId: who.orgId,
    displayName: who.displayName, instanceUrl: tokens.instanceUrl, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
    scope: r.approved_scope, resource: r.resource,
  });
  const code = await issueCode(c.env, grantId, client.clientId, r.redirect_uri, r.code_challenge);
  deleteCookie(c, browserCookie(c), { path: "/", secure: https(c) });
  await audit(c.env, {
    sfUserId: who.userId, actorName: who.displayName, action: "agent.connect", outcome: "ok",
    detail: `${client.name} (${hasScope({ scope: r.approved_scope }, SCOPE_WRITE) ? "read and record" : "read only"})`,
  });
  return backToAgent(r.redirect_uri, { code, state: r.state }, issuer(c.req.url));
}
