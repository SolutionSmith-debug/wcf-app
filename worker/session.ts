// Server-side staff sessions in D1. The browser holds only a random id (HttpOnly cookie);
// D1 stores its SHA-256, the Salesforce identity, and AES-GCM-encrypted tokens.

import type { Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { isSignedToken, open, seal, sha256Hex, signedToken } from "./crypto";
import { readAgain } from "./d1-read";
import { OUTBOX_S } from "./mail";
import { DEVICE_S, INVITE_S, MEMBER_ABSOLUTE_S, MEMBER_IDLE_S } from "./member-store";
import type { Env, StaffSession, Vars } from "./types";

/** Sliding idle window. Staff screens show participant data, so keep it short. */
export const IDLE_S = 30 * 60;
/** Hard cap regardless of activity; the person signs in with Salesforce again. */
export const ABSOLUTE_S = 12 * 60 * 60;
/** Touch D1 at most once a minute per session (keeps writes low). */
const TOUCH_EVERY_S = 60;
/** app_state keys of the requests renewing a Salesforce token right now (salesforce.ts). Gone in seconds. */
export const REFRESH_LEASE = "refresh:";
/** app_state rows that say a staff message has been handed to the mail service (worker/reach.ts): the message's Salesforce Id and what became of it. */
export const SENT_ONCE = "sent-once:";

type C = Context<{ Bindings: Env; Variables: Vars }>;

export const now = (): number => Math.floor(Date.now() / 1000);

function isHttps(c: C): boolean {
  return new URL(c.req.url).protocol === "https:";
}

/** __Host- prefix on HTTPS (no Domain, Path=/, Secure enforced by the browser). */
export function cookieName(c: C): string {
  return isHttps(c) ? "__Host-wcf_session" : "wcf_session";
}

const COOKIE_MARK = "staff-cookie";
/** The browser sent a staff cookie this app made. Says nothing about whether it still works. */
export const hasStaffCookie = (c: C): Promise<boolean> => isSignedToken(c.env.TOKEN_ENC_KEY, COOKIE_MARK, getCookie(c, cookieName(c)));

export interface NewSession {
  sfUserId: string;
  sfOrgId: string;
  displayName: string;
  instanceUrl: string;
  accessToken: string;
  refreshToken: string | null;
  /** "<mark> <address>" to go to once the person has given their PIN. */
  returnTo?: string;
}

/** "Since you were last here": the staff member's last activity in the app before this sign-in (null = none on record). Kept by profile for someone who has one. */
export const visitUpsert = (env: Env, sfUserId: string, t: number) =>
  env.DB.prepare("INSERT INTO staff_visits (sf_user_id, last_seen_at) VALUES (?, ?) ON CONFLICT (sf_user_id) DO UPDATE SET last_seen_at = excluded.last_seen_at")
    .bind(sfUserId, t);

export async function createSession(c: C, s: NewSession): Promise<void> {
  const raw = await signedToken(c.env.TOKEN_ENC_KEY, COOKIE_MARK);
  const t = now();
  const key = c.env.TOKEN_ENC_KEY;
  const prev = await c.env.DB.prepare("SELECT last_seen_at FROM staff_visits WHERE sf_user_id = ?").bind(s.sfUserId)
    .first<{ last_seen_at: number }>();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO sessions (id_hash, sf_user_id, sf_org_id, display_name, instance_url, access_enc, refresh_enc, created_at, last_seen_at, since_at, return_to)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      await sha256Hex(raw),
      s.sfUserId,
      s.sfOrgId,
      s.displayName,
      s.instanceUrl,
      await seal(key, s.accessToken),
      s.refreshToken ? await seal(key, s.refreshToken) : null,
      t,
      t,
      prev?.last_seen_at ?? null,
      s.returnTo ?? null,
    ),
    visitUpsert(c.env, s.sfUserId, t),
  ]);
  setCookie(c, cookieName(c), raw, {
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    path: "/",
    maxAge: ABSOLUTE_S,
  });
}

interface Row {
  id_hash: string;
  sf_user_id: string;
  sf_org_id: string;
  display_name: string;
  instance_url: string;
  access_enc: string;
  refresh_enc: string | null;
  created_at: number;
  last_seen_at: number;
  profile_id: string | null;
  profile_name: string | null;
  contact_id: string | null;
}

export type LoadResult = { ok: true; session: StaffSession } | { ok: false; reason: "none" | "idle" | "expired" | "down" };

/**
 * Load + validate + slide the idle window. Fails closed on any D1 or decrypt error. "down" = the sign-in couldn't be checked
 * just now: nobody gets in on it, and it isn't ended either.
 */
export async function loadSession(c: C): Promise<LoadResult> {
  const raw = getCookie(c, cookieName(c));
  if (!raw || !(await hasStaffCookie(c))) return { ok: false, reason: "none" };
  let row: Row | null;
  try {
    const hash = await sha256Hex(raw);
    row = await readAgain(() => c.env.DB.prepare("SELECT s.*, p.contact_id FROM sessions s LEFT JOIN staff_profiles p ON p.id = s.profile_id WHERE s.id_hash = ?").bind(hash).first<Row>());
  } catch {
    return { ok: false, reason: "down" };
  }
  if (!row) return { ok: false, reason: "none" };
  const t = now();
  if (t - row.created_at > ABSOLUTE_S || t < row.created_at) {
    await destroyByHash(c.env, row.id_hash);
    return { ok: false, reason: "expired" };
  }
  if (t - row.last_seen_at > IDLE_S) {
    await destroyByHash(c.env, row.id_hash);
    return { ok: false, reason: "idle" };
  }
  if (t - row.last_seen_at >= TOUCH_EVERY_S) {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?").bind(t, row.id_hash),
      visitUpsert(c.env, row.profile_id ?? row.sf_user_id, t),
    ]);
  }
  try {
    const key = c.env.TOKEN_ENC_KEY;
    return {
      ok: true,
      session: {
        idHash: row.id_hash,
        sfUserId: row.sf_user_id,
        sfOrgId: row.sf_org_id,
        displayName: row.profile_name ?? row.display_name,
        profileId: row.profile_id,
        ownContact: row.contact_id,
        loginName: row.display_name,
        instanceUrl: row.instance_url,
        accessToken: await open(key, row.access_enc),
        refreshToken: row.refresh_enc ? await open(key, row.refresh_enc) : null,
        createdAt: row.created_at,
        lastSeenAt: t,
      },
    };
  } catch {
    await destroyByHash(c.env, row.id_hash);
    return { ok: false, reason: "none" };
  }
}

/**
 * Store refreshed tokens. Salesforce External Client Apps always rotate refresh tokens, so the
 * new refresh token (when one is returned) must replace the old one, which stops working.
 */
export async function updateTokens(env: Env, s: Pick<StaffSession, "idHash" | "agentGrant">, accessToken: string, refreshToken: string | null): Promise<void> {
  const key = env.TOKEN_ENC_KEY;
  // A connected agent keeps its own Salesforce keys (agent-store.ts), keyed by the connection's id.
  const [table, idCol] = s.agentGrant ? ["agent_grants", "id"] : ["sessions", "id_hash"];
  if (refreshToken) {
    await env.DB.prepare(`UPDATE ${table} SET access_enc = ?, refresh_enc = ? WHERE ${idCol} = ?`)
      .bind(await seal(key, accessToken), await seal(key, refreshToken), s.idHash)
      .run();
  } else {
    await env.DB.prepare(`UPDATE ${table} SET access_enc = ? WHERE ${idCol} = ?`).bind(await seal(key, accessToken), s.idHash).run();
  }
}

/** The session's (or connected agent's) current access token, or null if it is gone or unreadable. */
export async function currentAccessToken(env: Env, s: Pick<StaffSession, "idHash" | "agentGrant">): Promise<string | null> {
  try {
    const row = await env.DB.prepare(s.agentGrant ? "SELECT access_enc FROM agent_grants WHERE id = ?" : "SELECT access_enc FROM sessions WHERE id_hash = ?")
      .bind(s.idHash).first<{ access_enc: string }>();
    return row ? await open(env.TOKEN_ENC_KEY, row.access_enc) : null;
  } catch {
    return null;
  }
}

export async function destroyByHash(env: Env, idHash: string): Promise<void> {
  await env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(idHash).run();
}

export function clearCookie(c: C): void {
  deleteCookie(c, cookieName(c), { path: "/", secure: isHttps(c) });
}

/** Daily and hourly: drop dead sessions + stale OAuth states; keep audit 1 year. */
export async function prune(env: Env): Promise<void> {
  const t = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE last_seen_at < ? OR created_at < ?").bind(t - IDLE_S, t - ABSOLUTE_S),
    env.DB.prepare("DELETE FROM app_state WHERE key LIKE ? AND updated_at < ?").bind(`${REFRESH_LEASE}%`, t - 3600),
    env.DB.prepare("DELETE FROM app_state WHERE key LIKE ? AND updated_at < ?").bind(`${SENT_ONCE}%`, t - 7 * 86400),
    env.DB.prepare("DELETE FROM oauth_states WHERE created_at < ?").bind(t - 600),
    env.DB.prepare("DELETE FROM quickbooks_states WHERE created_at < ?").bind(t - 600),
    env.DB.prepare("DELETE FROM audit_log WHERE at < ?").bind(t - 365 * 24 * 3600),
    env.DB.prepare("DELETE FROM staff_visits WHERE last_seen_at < ?").bind(t - 365 * 24 * 3600),
    env.DB.prepare("DELETE FROM member_sessions WHERE last_seen_at < ? OR created_at < ?").bind(t - MEMBER_IDLE_S, t - MEMBER_ABSOLUTE_S),
    env.DB.prepare("DELETE FROM member_devices WHERE last_seen_at < ?").bind(t - DEVICE_S),
    env.DB.prepare("DELETE FROM member_codes WHERE expires_at < ?").bind(t),
    env.DB.prepare("DELETE FROM member_challenges WHERE expires_at < ?").bind(t),
    // Settled or never-used invitations go after 90 days. Ones waiting for staff stay until settled.
    env.DB.prepare("DELETE FROM member_invites WHERE status <> 'review' AND created_at < ?").bind(t - INVITE_S),
    env.DB.prepare("DELETE FROM throttle WHERE updated_at < ?").bind(t - 86400),
    env.DB.prepare("DELETE FROM outbox WHERE at < ?").bind(t - OUTBOX_S),
  ]);
}

export async function audit(
  env: Env,
  e: { sfUserId?: string | null; actorName?: string | null; action: string; recordId?: string | null; outcome: "ok" | "denied" | "error"; detail?: string | null },
): Promise<void> {
  try {
    await env.DB.prepare(
      "INSERT INTO audit_log (at, sf_user_id, actor_name, action, record_id, outcome, detail) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(now(), e.sfUserId ?? null, e.actorName ?? null, e.action, e.recordId ?? null, e.outcome, (e.detail ?? "").slice(0, 200) || null)
      .run();
  } catch (err) {
    console.error("audit_write_failed", err instanceof Error ? err.message : String(err));
  }
}
