// Connected AI agents: what a connection needs in D1 (migrations/0005_agents.sql). Salesforce stays the record.
//
// A staff member's agent gets its OWN Salesforce keys (a second "Log in with Salesforce" when they allow it): the
// browser session's keys can't be shared, because Salesforce replaces a refresh key each time it is used. The agent
// never sees those keys. It gets the app's own keys instead: an access key (1 hour) and a refresh key that works once.
// Only their SHA-256 is stored. A refresh key or code shown a second time ends the whole connection.

import { open, pkceChallenge, randomToken, sameHex, seal, sha256Hex } from "./crypto";
import { apex, revoke } from "./salesforce";
import { now } from "./session";
import { personById } from "./staff-people";
import type { Env, StaffSession } from "./types";

/** Salesforce's own limit for the app's refresh keys is 12 hours, so a connection can't outlive it. */
export const GRANT_S = 12 * 3600;
export const ACCESS_S = 3600;
export const CODE_S = 120;
export const REQUEST_S = 600;
/** How often Salesforce is asked again whether this person may still connect agents. */
export const CHECK_EVERY_S = 300;
export const CALLS_PER_MINUTE = 60;
/** Connections one staff member can have at once. A new one ends the oldest. */
export const MAX_PER_USER = 5;

export const SCOPE_READ = "dashboard.read";
export const SCOPE_WRITE = "dashboard.write";
export const SCOPES = [SCOPE_READ, SCOPE_WRITE] as const;

/** The custom permission (and permission set) that lets a staff member connect an agent. */
export const AGENT_PERMISSION = "WCF_App_Agent";

export const agentsOn = (env: Env): boolean => env.AGENTS === "1";

/** Sample-data mode (localhost only): connections made there hold no real Salesforce keys. */
export const SAMPLE_INSTANCE = "https://sample.my.salesforce.com";

export interface Grant {
  id: string;
  clientId: string;
  clientName: string;
  redirectHost: string;
  sfUserId: string;
  sfOrgId: string;
  displayName: string;
  profileId: string | null;
  instanceUrl: string;
  accessEnc: string;
  refreshEnc: string | null;
  scope: string;
  resource: string;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number;
  checkedAt: number;
}

interface GrantRow {
  id: string; client_id: string; client_name: string; redirect_host: string; sf_user_id: string; sf_org_id: string;
  display_name: string; instance_url: string; access_enc: string; refresh_enc: string | null; scope: string; resource: string;
  created_at: number; expires_at: number; last_used_at: number; checked_at: number; profile_id: string | null;
}

function toGrant(r: GrantRow): Grant {
  return {
    id: r.id, clientId: r.client_id, clientName: r.client_name, redirectHost: r.redirect_host, sfUserId: r.sf_user_id, sfOrgId: r.sf_org_id,
    displayName: r.display_name, profileId: r.profile_id, instanceUrl: r.instance_url, accessEnc: r.access_enc, refreshEnc: r.refresh_enc, scope: r.scope,
    resource: r.resource, createdAt: r.created_at, expiresAt: r.expires_at, lastUsedAt: r.last_used_at, checkedAt: r.checked_at,
  };
}

export const hasScope = (g: Pick<Grant, "scope">, s: string): boolean => g.scope.split(" ").includes(s);

/** A connection's Salesforce keys as a session, so every data call runs as that staff member (salesforce.ts). */
export async function grantSession(env: Env, g: Grant): Promise<StaffSession> {
  return {
    idHash: g.id,
    agentGrant: true,
    sfUserId: g.sfUserId,
    sfOrgId: g.sfOrgId,
    displayName: g.displayName,
    profileId: g.profileId,
    ownContact: g.profileId && ((await personById(env, g.profileId))?.contact_id ?? null),
    instanceUrl: g.instanceUrl,
    accessToken: await open(env.TOKEN_ENC_KEY, g.accessEnc),
    refreshToken: g.refreshEnc ? await open(env.TOKEN_ENC_KEY, g.refreshEnc) : null,
    createdAt: g.createdAt,
    lastSeenAt: g.lastUsedAt,
  };
}

/** Whether Salesforce lets this staff member connect agents (WCF_AppApi GET /me, custom permission WCF_App_Agent). */
export async function agentsAllowed(env: Env, s: StaffSession): Promise<boolean> {
  const r = await apex<unknown>(env, s, "GET", "/me");
  return !!r && typeof r === "object" && (r as Record<string, unknown>).agents === true;
}

export interface NewGrant {
  clientId: string;
  clientName: string;
  redirectHost: string;
  sfUserId: string;
  sfOrgId: string;
  displayName: string;
  /** The person who allowed it, under a shared login. */
  profileId?: string | null;
  instanceUrl: string;
  accessToken: string;
  refreshToken: string | null;
  scope: string;
  resource: string;
}

export async function createGrant(env: Env, g: NewGrant): Promise<string> {
  const id = randomToken();
  const t = now();
  const key = env.TOKEN_ENC_KEY;
  await env.DB.prepare(
    `INSERT INTO agent_grants (id, client_id, client_name, redirect_host, sf_user_id, sf_org_id, display_name, instance_url,
       access_enc, refresh_enc, scope, resource, created_at, expires_at, last_used_at, checked_at, profile_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id, g.clientId, g.clientName, g.redirectHost, g.sfUserId, g.sfOrgId, g.displayName, g.instanceUrl,
      await seal(key, g.accessToken), g.refreshToken ? await seal(key, g.refreshToken) : null,
      g.scope, g.resource, t, t + GRANT_S, t, t, g.profileId ?? null,
    )
    .run();
  // Keep each person's connections to a handful: the oldest beyond that ends (rowid: the order added, within one second).
  const extra = await env.DB.prepare("SELECT id FROM agent_grants WHERE sf_user_id = ? AND profile_id IS ? ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?")
    .bind(g.sfUserId, g.profileId ?? null, MAX_PER_USER).all<{ id: string }>();
  for (const r of extra.results) await endGrant(env, r.id);
  return id;
}

export async function loadGrant(env: Env, id: string): Promise<Grant | null> {
  const r = await env.DB.prepare("SELECT * FROM agent_grants WHERE id = ? AND expires_at > ?").bind(id, now()).first<GrantRow>();
  return r ? toGrant(r) : null;
}

/** A login's connections, newest first. profile: only that person's (null = made without a profile). */
export async function grantsOf(env: Env, sfUserId: string, profile?: string | null): Promise<Grant[]> {
  const r = await env.DB.prepare("SELECT * FROM agent_grants WHERE sf_user_id = ? AND expires_at > ? ORDER BY created_at DESC")
    .bind(sfUserId, now()).all<GrantRow>();
  return r.results.map(toGrant).filter((g) => profile === undefined || g.profileId === profile);
}

/** End a connection: its keys stop working at once, and Salesforce is asked to cancel its own keys too. */
export async function endGrant(env: Env, id: string): Promise<void> {
  const r = await env.DB.prepare("DELETE FROM agent_grants WHERE id = ? RETURNING access_enc, refresh_enc, instance_url")
    .bind(id).first<{ access_enc: string; refresh_enc: string | null; instance_url: string }>();
  await env.DB.prepare("DELETE FROM agent_tokens WHERE grant_id = ?").bind(id).run();
  if (!r || r.instance_url === SAMPLE_INSTANCE) return;
  try {
    // Cancelling the refresh key cancels the access keys made from it.
    await revoke(env, await open(env.TOKEN_ENC_KEY, r.refresh_enc ?? r.access_enc));
  } catch {
    // best effort: the connection is gone from the app regardless
  }
}

// ── one-time codes and the agent's own keys ─────────────────────────────────

export interface Issued { accessToken: string; refreshToken: string; expiresIn: number; scope: string }

export async function issueCode(env: Env, grantId: string, clientId: string, redirectUri: string, challenge: string): Promise<string> {
  const raw = randomToken();
  await env.DB.prepare(
    "INSERT INTO agent_tokens (token_hash, grant_id, kind, client_id, redirect_uri, code_challenge, expires_at) VALUES (?, ?, 'code', ?, ?, ?, ?)",
  ).bind(await sha256Hex(raw), grantId, clientId, redirectUri, challenge, now() + CODE_S).run();
  return raw;
}

async function issue(env: Env, g: Grant): Promise<Issued> {
  const t = now();
  const access = "wcf_at_" + randomToken();
  const refresh = "wcf_rt_" + randomToken();
  const accessEnds = Math.min(t + ACCESS_S, g.expiresAt);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO agent_tokens (token_hash, grant_id, kind, client_id, expires_at) VALUES (?, ?, 'access', ?, ?)")
      .bind(await sha256Hex(access), g.id, g.clientId, accessEnds),
    env.DB.prepare("INSERT INTO agent_tokens (token_hash, grant_id, kind, client_id, expires_at) VALUES (?, ?, 'refresh', ?, ?)")
      .bind(await sha256Hex(refresh), g.id, g.clientId, g.expiresAt),
  ]);
  return { accessToken: access, refreshToken: refresh, expiresIn: Math.max(1, accessEnds - t), scope: g.scope };
}

export type TokenAnswer = { ok: true; issued: Issued } | { ok: false; error: "invalid_grant" | "invalid_request" | "invalid_target" };

const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/**
 * Trade a one-time code for keys. The code must be unused and fresh, for this client and redirect address, and the
 * PKCE verifier must match. A code shown again, or with the wrong verifier, ends the connection it was made for.
 */
export async function redeemCode(
  env: Env, raw: string, a: { clientId: string; redirectUri: string; verifier: string; resource: string | null },
): Promise<TokenAnswer> {
  if (!raw || raw.length > 100 || !VERIFIER.test(a.verifier)) return { ok: false, error: raw && raw.length <= 100 ? "invalid_grant" : "invalid_request" };
  const hash = await sha256Hex(raw);
  const t = now();
  const row = await env.DB.prepare(
    "UPDATE agent_tokens SET used_at = ? WHERE token_hash = ? AND kind = 'code' AND used_at IS NULL AND expires_at >= ? RETURNING grant_id, client_id, redirect_uri, code_challenge",
  ).bind(t, hash, t).first<{ grant_id: string; client_id: string; redirect_uri: string; code_challenge: string }>();
  if (!row) {
    const seen = await env.DB.prepare("SELECT grant_id, used_at FROM agent_tokens WHERE token_hash = ? AND kind = 'code'").bind(hash).first<{ grant_id: string; used_at: number | null }>();
    if (seen?.used_at) await endGrant(env, seen.grant_id);
    return { ok: false, error: "invalid_grant" };
  }
  const challenge = await pkceChallenge(a.verifier);
  if (row.client_id !== a.clientId || row.redirect_uri !== a.redirectUri || !sameHex(challenge, row.code_challenge)) {
    await endGrant(env, row.grant_id);
    return { ok: false, error: "invalid_grant" };
  }
  const g = await loadGrant(env, row.grant_id);
  if (!g) return { ok: false, error: "invalid_grant" };
  if (a.resource !== null && a.resource !== g.resource) return { ok: false, error: "invalid_target" };
  return { ok: true, issued: await issue(env, g) };
}

/** Trade a refresh key for new keys. Each refresh key works once: shown again, the connection ends. */
export async function useRefresh(env: Env, raw: string, clientId: string, resource: string | null): Promise<TokenAnswer> {
  if (!raw || raw.length > 100) return { ok: false, error: "invalid_request" };
  const hash = await sha256Hex(raw);
  const t = now();
  const row = await env.DB.prepare(
    "UPDATE agent_tokens SET used_at = ? WHERE token_hash = ? AND kind = 'refresh' AND used_at IS NULL AND expires_at >= ? RETURNING grant_id, client_id",
  ).bind(t, hash, t).first<{ grant_id: string; client_id: string }>();
  if (!row) {
    const seen = await env.DB.prepare("SELECT grant_id, used_at FROM agent_tokens WHERE token_hash = ? AND kind = 'refresh'").bind(hash).first<{ grant_id: string; used_at: number | null }>();
    if (seen?.used_at) await endGrant(env, seen.grant_id);
    return { ok: false, error: "invalid_grant" };
  }
  if (row.client_id !== clientId) {
    await endGrant(env, row.grant_id);
    return { ok: false, error: "invalid_grant" };
  }
  const g = await loadGrant(env, row.grant_id);
  if (!g) return { ok: false, error: "invalid_grant" };
  if (resource !== null && resource !== g.resource) return { ok: false, error: "invalid_target" };
  return { ok: true, issued: await issue(env, g) };
}

/** The connection an access key belongs to, while both are current. */
export async function grantForAccessKey(env: Env, raw: string): Promise<Grant | null> {
  if (!raw.startsWith("wcf_at_") || raw.length > 100) return null;
  const t = now();
  const r = await env.DB.prepare(
    `SELECT g.* FROM agent_tokens k JOIN agent_grants g ON g.id = k.grant_id
     WHERE k.token_hash = ? AND k.kind = 'access' AND k.expires_at >= ? AND g.expires_at > ?`,
  ).bind(await sha256Hex(raw), t, t).first<GrantRow>();
  return r ? toGrant(r) : null;
}

/** RFC 7009: an access or refresh key the agent hands back ends its connection. Unknown keys are ignored. */
export async function revokeKey(env: Env, raw: string, clientId: string | null): Promise<void> {
  if (!raw || raw.length > 100) return;
  const r = await env.DB.prepare("SELECT grant_id, client_id FROM agent_tokens WHERE token_hash = ? AND kind IN ('access', 'refresh')")
    .bind(await sha256Hex(raw)).first<{ grant_id: string; client_id: string }>();
  if (r && (clientId === null || clientId === r.client_id)) await endGrant(env, r.grant_id);
}

/**
 * Count one call for this connection's per-minute limit and mark it used. Returns the count in this minute
 * (0 when the connection is gone).
 */
export async function countCall(env: Env, id: string): Promise<number> {
  const t = now();
  const minute = Math.floor(t / 60);
  const r = await env.DB.prepare(
    `UPDATE agent_grants SET call_count = CASE WHEN call_window = ?1 THEN call_count + 1 ELSE 1 END, call_window = ?1, last_used_at = ?2
     WHERE id = ?3 RETURNING call_count`,
  ).bind(minute, t, id).first<{ call_count: number }>();
  return r?.call_count ?? 0;
}

export async function markChecked(env: Env, id: string): Promise<void> {
  await env.DB.prepare("UPDATE agent_grants SET checked_at = ? WHERE id = ?").bind(now(), id).run();
}

/** Daily: drop ended connections, old keys and codes, stale requests, and agent apps nobody has used for a while. */
export async function pruneAgents(env: Env): Promise<void> {
  const t = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM agent_tokens WHERE grant_id IN (SELECT id FROM agent_grants WHERE expires_at <= ?)").bind(t),
    env.DB.prepare("DELETE FROM agent_grants WHERE expires_at <= ?").bind(t),
    env.DB.prepare("DELETE FROM agent_tokens WHERE expires_at < ? OR grant_id NOT IN (SELECT id FROM agent_grants)").bind(t),
    env.DB.prepare("DELETE FROM agent_requests WHERE created_at < ?").bind(t - REQUEST_S),
    // Registered apps: a day if never used, 30 days after last use. Metadata documents are simply read again.
    env.DB.prepare(
      `DELETE FROM agent_clients WHERE client_id NOT IN (SELECT client_id FROM agent_grants)
         AND ((last_used_at IS NULL AND created_at < ?) OR last_used_at < ?)`,
    ).bind(t - 86400, t - 30 * 86400),
  ]);
}

/** Hash for the browser-binding cookie and request ids. */
export const hashOf = sha256Hex;
