// A member's own sign-in security (Dec 22 2026): which devices are signed in, "sign out this device", optional
// passkeys, and the key for the bot check on creating an account and choosing a new password (turnstile.ts).
// Everything here lives in D1: Salesforce isn't asked.
//
// The member side's rules hold. Whose devices and passkeys these are comes only from the session. A device or passkey
// is named by a ref made from this member's own account, and only this member's rows are ever searched for it, so a
// ref from anyone else's list matches nothing.

import { Hono } from "hono";
import { b64url, mac, open, sameHex, seal } from "./crypto";
import { readSmall, requireAppWrite } from "./guard";
import { sendMail } from "./mail";
import { log, network, noInput, origin, requireMember, wait } from "./member";
import {
  DEVICE_S, MEMBER_ABSOLUTE_S, MEMBER_IDLE_S, NETWORK_LIMIT, PASSWORD_LIMIT, cleanEmail, clearSlowDown, createMemberSession, deviceLabel, dropCookie, emailMac,
  isUnique, knownDevice, memberKey, slowDown, startChallenge, takeChallenge, tidyDevices, uncount, type Limit, type MC,
} from "./member-store";
import { verifyPassword, wastePasswordCheck } from "./password";
import { now } from "./session";
import { isShared, notShared } from "./shared-account";
import { botSiteKey } from "./turnstile";
import { PASSKEY_ALGS, PasskeyNo, checkNewPasskey, checkPasskeySignIn, credentialIdOf, type Expect } from "./webauthn";
import type { Env, MemberVars } from "./types";

export const access = new Hono<{ Bindings: Env; Variables: MemberVars }>();

/** Plenty for tidying a list, not enough to hammer it. */
const CHANGE_LIMIT: Limit = { free: 30, capS: 3600 };
/** Passkey sign-ins that fail, from one network. A cancelled prompt never gets this far. */
const PASSKEY_LIMIT: Limit = { free: 10, capS: 900 };
export const MAX_PASSKEYS = 10;
/** A passkey answer is a few kilobytes; anything much bigger isn't one. */
const PASSKEY_BODY_LIMIT = 48_000;
const TIMEOUT_MS = 5 * 60 * 1000;

const iso = (s: number | null) => (s ? new Date(s * 1000).toISOString() : null);
const expect = (c: MC, challenge: string): Expect => {
  const o = origin(c);
  return { challenge, origin: o, rpId: new URL(o).hostname };
};
const refFor = async (env: Env, memberId: string, kind: string, id: string) => (await mac(memberKey(env), "access-ref", `${memberId}\n${kind}\n${id}`)).slice(0, 32);
const isRef = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{32}$/.test(x);

/** The JSON body, read as text first so a long body is refused whether or not it says how long it is. */
async function smallJson(c: MC, limit: number): Promise<Record<string, unknown> | null> {
  if (new URL(c.req.url).search !== "") return null;
  const text = await readSmall(c.req.raw, limit);
  if (text === null) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ── bot check ────────────────────────────────────────────────────────────────

/** The public Turnstile key for the join and new-password pages, or null when there's no check. */
access.get("/bot-check", noInput, (c) => c.json({ siteKey: botSiteKey(c.env, c.req.url) }));

// ── signed-in devices ────────────────────────────────────────────────────────

export interface DeviceItem {
  ref: string;
  label: string;
  /** The device this list is being looked at on. */
  here: boolean;
  signedIn: boolean;
  /** Passed an emailed code here, so the next sign-in needs only the password. */
  remembered: boolean;
  since: string;
  lastActive: string;
}
interface DeviceRow extends DeviceItem { kind: "d" | "s"; hash: string }
interface SessionRow { id_hash: string; device_hash: string | null; label: string | null; created_at: number; last_seen_at: number }
interface RememberedRow { id_hash: string; label: string | null; created_at: number; last_seen_at: number }

/** Every remembered device and every live sign-in of the session's member, as one list. */
async function deviceRows(c: MC): Promise<DeviceRow[]> {
  const m = c.get("member"), t = now();
  const [d, s] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id_hash, label, created_at, last_seen_at FROM member_devices WHERE member_id = ? AND last_seen_at > ?").bind(m.memberId, t - DEVICE_S),
    c.env.DB.prepare("SELECT id_hash, device_hash, label, created_at, last_seen_at FROM member_sessions WHERE member_id = ? AND last_seen_at >= ? AND created_at >= ?")
      .bind(m.memberId, t - MEMBER_IDLE_S, t - MEMBER_ABSOLUTE_S),
  ]);
  const devices = d.results as unknown as RememberedRow[], sessions = s.results as unknown as SessionRow[];
  const current = sessions.find((x) => x.id_hash === m.idHash);
  const known = new Set(devices.map((x) => x.id_hash));
  const rows: DeviceRow[] = [];
  for (const dev of devices) {
    const on = sessions.filter((x) => x.device_hash === dev.id_hash);
    rows.push({
      kind: "d", hash: dev.id_hash, ref: await refFor(c.env, m.memberId, "d", dev.id_hash), label: dev.label ?? on[0]?.label ?? "Unknown device",
      here: current?.device_hash === dev.id_hash, signedIn: on.length > 0, remembered: true,
      since: iso(dev.created_at)!, lastActive: iso(Math.max(dev.last_seen_at, ...on.map((x) => x.last_seen_at)))!,
    });
  }
  for (const ses of sessions) {
    if (ses.device_hash && known.has(ses.device_hash)) continue;
    rows.push({
      kind: "s", hash: ses.id_hash, ref: await refFor(c.env, m.memberId, "s", ses.id_hash), label: ses.label ?? "Unknown device",
      here: ses.id_hash === m.idHash, signedIn: true, remembered: false, since: iso(ses.created_at)!, lastActive: iso(ses.last_seen_at)!,
    });
  }
  return rows.sort((a, b) => Number(b.here) - Number(a.here) || b.lastActive.localeCompare(a.lastActive)).slice(0, 50);
}
const shown = (rows: DeviceRow[]): DeviceItem[] => rows.map(({ kind: _k, hash: _h, ...item }) => item);

/** Devices this member is signed in on, or that skip the emailed code. Never another member's. */
access.get("/devices", requireMember, noInput, async (c) => {
  const rows = await deviceRows(c);
  // On the shared account the other devices are other people's.
  return c.json({ devices: shown(isShared(c.env, c.get("member").contactId) ? rows.filter((r) => r.here) : rows) });
});

/** Sign out one device: end its sign-ins, and if it was remembered, forget it so it needs an emailed code again. */
access.post("/devices/signout", requireMember, notShared, requireAppWrite, async (c) => {
  const b = await smallJson(c, 200);
  if (!b || Object.keys(b).length !== 1 || !isRef(b.ref)) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-access", m.memberId, CHANGE_LIMIT);
  if (w) return wait(c, w);
  const rows = await deviceRows(c);
  const hit = rows.find((x) => x.ref === b.ref);
  if (!hit) return c.json({ error: "not_found" }, 404);
  await c.env.DB.batch(hit.kind === "d"
    ? [
      c.env.DB.prepare("DELETE FROM member_sessions WHERE member_id = ? AND device_hash = ?").bind(m.memberId, hit.hash),
      c.env.DB.prepare("DELETE FROM member_devices WHERE member_id = ? AND id_hash = ?").bind(m.memberId, hit.hash),
    ]
    : [c.env.DB.prepare("DELETE FROM member_sessions WHERE member_id = ? AND id_hash = ?").bind(m.memberId, hit.hash)]);
  await log(c, "member.signout", m.contactId, "ok", hit.here ? "this device" : "another device");
  if (hit.here) {
    dropCookie(c, "member");
    if (hit.kind === "d") await tidyDevices(c);
    return c.json({ here: true, devices: [] });
  }
  return c.json({ here: false, devices: shown(await deviceRows(c)) });
});

// ── passkeys: the member's own list ──────────────────────────────────────────

export interface PasskeyItem { ref: string; label: string; addedOn: string; lastUsedOn: string | null }
interface PasskeyRow { id: string; label: string | null; created_at: number; last_used_at: number | null }

async function passkeyRows(c: MC): Promise<(PasskeyItem & { id: string })[]> {
  const m = c.get("member");
  const rows = await c.env.DB.prepare("SELECT id, label, created_at, last_used_at FROM member_passkeys WHERE member_id = ? ORDER BY created_at")
    .bind(m.memberId).all<PasskeyRow>();
  return Promise.all(rows.results.map(async (r) => ({
    id: r.id, ref: await refFor(c.env, m.memberId, "p", r.id), label: r.label ?? "Unknown device", addedOn: iso(r.created_at)!, lastUsedOn: iso(r.last_used_at),
  })));
}
const passkeyList = async (c: MC) => ({ passkeys: (await passkeyRows(c)).map(({ id: _id, ...p }) => p), max: MAX_PASSKEYS });

access.get("/passkeys", requireMember, noInput, async (c) => c.json(await passkeyList(c)));

/**
 * Adding a passkey asks for the email address and password again, so a sign-in left open on a shared computer can't
 * be turned into a way back in. The address is checked against this account's own and becomes the passkey's name in
 * the member's password manager; it isn't stored here.
 */
access.post("/passkeys/add/start", requireMember, notShared, requireAppWrite, async (c) => {
  const b = await smallJson(c, 2000);
  const email = cleanEmail(b?.email), pw = b?.password;
  if (!b || !email || typeof pw !== "string" || pw.length < 1 || pw.length > 600) return c.json({ error: "bad_signin" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "reauth", m.memberId, PASSWORD_LIMIT);
  if (w) return wait(c, w);
  const row = await c.env.DB.prepare("SELECT email_mac, pw_hash, passkey_user FROM members WHERE id = ?").bind(m.memberId)
    .first<{ email_mac: string; pw_hash: string; passkey_user: string | null }>();
  if (!row) return c.json({ error: "unauthenticated" }, 401);
  const sameAddress = sameHex(row.email_mac, await emailMac(c.env, email));
  // The password is checked either way, so a wrong address takes as long as a wrong password.
  const rightPassword = sameAddress ? await verifyPassword(memberKey(c.env), pw, row.pw_hash) : (await wastePasswordCheck(memberKey(c.env), pw), false);
  if (!sameAddress || !rightPassword) {
    await log(c, "member.passkey", m.contactId, "denied", "wrong email or password");
    return c.json({ error: "bad_signin" }, 400);
  }
  await clearSlowDown(c.env, "reauth", m.memberId);
  const existing = await c.env.DB.prepare("SELECT id FROM member_passkeys WHERE member_id = ?").bind(m.memberId).all<{ id: string }>();
  if (existing.results.length >= MAX_PASSKEYS) return c.json({ error: "too_many_passkeys" }, 409);

  // A random name this account goes by in every passkey, made once.
  let handle = row.passkey_user;
  if (!handle) {
    await c.env.DB.prepare("UPDATE members SET passkey_user = ? WHERE id = ? AND passkey_user IS NULL")
      .bind(b64url(crypto.getRandomValues(new Uint8Array(32))), m.memberId).run();
    handle = (await c.env.DB.prepare("SELECT passkey_user FROM members WHERE id = ?").bind(m.memberId).first<{ passkey_user: string }>())!.passkey_user;
  }
  const challenge = await startChallenge(c, "add", m.memberId, await seal(c.env.TOKEN_ENC_KEY, email));
  const x = expect(c, challenge);
  return c.json({
    options: {
      challenge,
      rp: { id: x.rpId, name: "Warriors Choice Foundation" },
      user: { id: handle, name: email, displayName: email },
      pubKeyCredParams: PASSKEY_ALGS.map((alg) => ({ type: "public-key", alg })),
      timeout: TIMEOUT_MS,
      attestation: "none",
      authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
      excludeCredentials: existing.results.map((p) => ({ type: "public-key", id: p.id })),
    },
  });
});

access.post("/passkeys/add/finish", requireMember, notShared, requireAppWrite, async (c) => {
  const b = await smallJson(c, PASSKEY_BODY_LIMIT);
  if (!b || Object.keys(b).length !== 1 || !b.credential) return c.json({ error: "bad_passkey" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-access", m.memberId, CHANGE_LIMIT);
  if (w) return wait(c, w);
  const ch = await takeChallenge(c, "add");
  if (!ch || ch.member_id !== m.memberId) return c.json({ error: "passkey_expired" }, 400);
  let pk;
  try {
    pk = await checkNewPasskey(b.credential, expect(c, ch.challenge));
  } catch (e) {
    if (!(e instanceof PasskeyNo)) throw e;
    await log(c, "member.passkey", m.contactId, "denied", `not added: ${e.why}`);
    return c.json({ error: "bad_passkey" }, 400);
  }
  const t = now();
  try {
    // Counted again in the same statement, so two at once can't pass the limit.
    const r = await c.env.DB.prepare(
      `INSERT INTO member_passkeys (id, member_id, public_key, alg, sign_count, label, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM member_passkeys WHERE member_id = ?2) < ?8`,
    ).bind(pk.id, m.memberId, pk.publicKey, pk.alg, pk.signCount, deviceLabel(c.req.header("User-Agent")), t, MAX_PASSKEYS).run();
    if (r.meta.changes !== 1) return c.json({ error: "too_many_passkeys" }, 409);
  } catch (e) {
    if (isUnique(e)) return c.json({ error: "already_added" }, 409);
    throw e;
  }
  await log(c, "member.passkey", m.contactId, "ok", "added");
  if (ch.email_enc) {
    const email = await open(c.env.TOKEN_ENC_KEY, ch.email_enc);
    c.executionCtx.waitUntil(sendMail(c.env, origin(c), "passkey", email));
  }
  return c.json(await passkeyList(c));
});

access.post("/passkeys/remove", requireMember, notShared, requireAppWrite, async (c) => {
  const b = await smallJson(c, 200);
  if (!b || Object.keys(b).length !== 1 || !isRef(b.ref)) return c.json({ error: "bad_request" }, 400);
  const m = c.get("member");
  const w = await slowDown(c.env, "member-access", m.memberId, CHANGE_LIMIT);
  if (w) return wait(c, w);
  const hit = (await passkeyRows(c)).find((p) => p.ref === b.ref);
  if (!hit) return c.json({ error: "not_found" }, 404);
  await c.env.DB.prepare("DELETE FROM member_passkeys WHERE id = ? AND member_id = ?").bind(hit.id, m.memberId).run();
  await log(c, "member.passkey", m.contactId, "ok", "removed");
  return c.json(await passkeyList(c));
});

// ── signing in with a passkey ────────────────────────────────────────────────
// No email address is typed, so there's nothing to say about whether one has an account. The passkey itself says
// which account it belongs to, and the face, fingerprint or PIN that unlocked it stands in for the emailed code.

access.post("/passkey/start", requireAppWrite, async (c) => {
  const w = await slowDown(c.env, "network", network(c), NETWORK_LIMIT);
  if (w) return wait(c, w);
  const challenge = await startChallenge(c, "signin", null);
  return c.json({ options: { challenge, rpId: expect(c, challenge).rpId, timeout: TIMEOUT_MS, userVerification: "required", allowCredentials: [] } });
});

access.post("/passkey/finish", requireAppWrite, async (c) => {
  const b = await smallJson(c, PASSKEY_BODY_LIMIT);
  if (!b || Object.keys(b).length !== 1 || !b.credential) return c.json({ error: "bad_passkey" }, 400);
  const net = network(c);
  const w = await slowDown(c.env, "passkey", net, PASSKEY_LIMIT);
  if (w) return wait(c, w);
  const ch = await takeChallenge(c, "signin");
  if (!ch) return c.json({ error: "passkey_expired" }, 400);
  const id = credentialIdOf(b.credential);
  if (!id) return c.json({ error: "bad_passkey" }, 400);
  const row = await c.env.DB.prepare(
    "SELECT p.public_key, p.sign_count, p.member_id, m.passkey_user, m.contact_id FROM member_passkeys p JOIN members m ON m.id = p.member_id WHERE p.id = ?",
  ).bind(id).first<{ public_key: string; sign_count: number; member_id: string; passkey_user: string | null; contact_id: string }>();
  if (!row || !row.passkey_user) return c.json({ error: "passkey_unknown" }, 400);
  let signCount: number;
  try {
    ({ signCount } = await checkPasskeySignIn(b.credential, { publicKey: row.public_key, signCount: row.sign_count, userHandle: row.passkey_user }, expect(c, ch.challenge)));
  } catch (e) {
    if (!(e instanceof PasskeyNo)) throw e;
    await log(c, "member.signin", row.contact_id, "denied", `passkey: ${e.why}`);
    return c.json({ error: "bad_passkey" }, 400);
  }
  // Only if nobody else used it in the meantime.
  const r = await c.env.DB.prepare("UPDATE member_passkeys SET sign_count = ?, last_used_at = ? WHERE id = ? AND sign_count = ?")
    .bind(signCount, now(), id, row.sign_count).run();
  if (r.meta.changes !== 1) return c.json({ error: "bad_passkey" }, 400);
  await uncount(c.env, "passkey", net);
  await createMemberSession(c, row.member_id, await knownDevice(c, row.member_id));
  await log(c, "member.signin", row.contact_id, "ok", "passkey");
  return c.json({ next: "home" });
});
