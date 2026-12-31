// Everything the app keeps about member accounts (D1): sessions, known devices, emailed codes,
// invitations and slow-downs. No route logic here, and no email address is ever stored as text.

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { isSignedToken, mac, randomToken, sameHex, seal, sha256Hex, signedToken, sixDigits } from "./crypto";
import { readAgain } from "./d1-read";
import { now } from "./session";
import type { Env, MemberSession, MemberVars } from "./types";
import type { ReminderStep, RemindersEnd } from "../src/lib/invites";

export type MC = Context<{ Bindings: Env; Variables: MemberVars }>;

/** Without activity. The page warns first, and any answer saved or button pressed starts it again. */
export const MEMBER_IDLE_S = 30 * 60;
export const MEMBER_ABSOLUTE_S = 12 * 3600;
/** A device stays known this long after its last sign-in. */
export const DEVICE_S = 90 * 86400;
export const CODE_S = 15 * 60;
export const INVITE_CODE_S = 7 * 86400;
/** An unused invitation can be renewed by the person ("send the code again") for this long. */
export const INVITE_S = 90 * 86400;
const TRIES_PER_CODE = 5;
const TOUCH_EVERY_S = 60;

/** The key behind every hash here. Throws when it isn't set: callers check `ready` first. */
export function memberKey(env: Env): string {
  if (!env.MEMBER_KEY) throw new Error("MEMBER_KEY is not set");
  return env.MEMBER_KEY;
}

/** Lower-cased address, or null when it can't be one. */
export function cleanEmail(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const e = x.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>",;:()[\]\\]{1,64}@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(e) && !e.includes("..") ? e : null;
}

export const emailMac = (env: Env, email: string): Promise<string> => mac(memberKey(env), "email", email);

// ── cookies ──────────────────────────────────────────────────────────────────

type CookieKind = "member" | "device" | "code" | "passkey";
const isHttps = (c: MC) => new URL(c.req.url).protocol === "https:";
/** __Host- prefix on HTTPS (no Domain, Path=/, Secure enforced by the browser). */
const cookieName = (c: MC, k: CookieKind) => `${isHttps(c) ? "__Host-" : ""}wcf_${k}`;

function put(c: MC, k: CookieKind, value: string, maxAge: number): void {
  setCookie(c, cookieName(c, k), value, { httpOnly: true, secure: isHttps(c), sameSite: "Lax", path: "/", maxAge });
}
export function dropCookie(c: MC, k: CookieKind): void {
  deleteCookie(c, cookieName(c, k), { path: "/", secure: isHttps(c) });
}
async function cookieHash(c: MC, k: CookieKind): Promise<string | null> {
  const raw = getCookie(c, cookieName(c, k));
  return raw && raw.length <= 128 ? sha256Hex(raw) : null;
}

const COOKIE_MARK = "member-cookie";
/** The browser sent a member cookie this app made. Says nothing about whether it still works. */
export const hasMemberCookie = async (c: MC): Promise<boolean> =>
  Boolean(c.env.MEMBER_KEY) && isSignedToken(memberKey(c.env), COOKIE_MARK, getCookie(c, cookieName(c, "member")));

// ── sessions ─────────────────────────────────────────────────────────────────

/**
 * A rough name for the browser and system, from a fixed list ("Safari on iPhone"), so a member can tell their devices
 * apart. Never the full browser string, and nothing that could single a person out.
 */
export function deviceLabel(ua: string | undefined): string {
  const u = (ua ?? "").slice(0, 512);
  const system = /iPhone|iPod/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /CrOS/.test(u) ? "Chromebook"
    : /Windows/.test(u) ? "Windows" : /Macintosh|Mac OS X/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : null;
  const browser = /Edg(e|A|iOS)?\//.test(u) ? "Edge" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox|FxiOS/.test(u) ? "Firefox"
    : /OPR\/|OPiOS/.test(u) ? "Opera" : /Chrome|CriOS/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : null;
  if (!system && !browser) return "Unknown device";
  return `${browser ?? "A browser"} on ${system ?? "another device"}`;
}
export const labelOf = (c: MC) => deviceLabel(c.req.header("User-Agent"));

/** deviceHash: the remembered device this sign-in came from (or was just remembered as), so "sign out this device" ends it too. */
export async function createMemberSession(c: MC, memberId: string, deviceHash: string | null): Promise<void> {
  const raw = await signedToken(memberKey(c.env), COOKIE_MARK), t = now(), old = await cookieHash(c, "member");
  await c.env.DB.batch([
    // Whoever was signed in on this browser before is signed out for good, not just replaced.
    c.env.DB.prepare("DELETE FROM member_sessions WHERE id_hash = ?").bind(old ?? ""),
    c.env.DB.prepare("INSERT INTO member_sessions (id_hash, member_id, created_at, last_seen_at, device_hash, label) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(await sha256Hex(raw), memberId, t, t, deviceHash, labelOf(c)),
    c.env.DB.prepare("UPDATE members SET last_signin_at = ? WHERE id = ?").bind(t, memberId),
  ]);
  put(c, "member", raw, MEMBER_ABSOLUTE_S);
}

/** Whose page this is, for a page to send back with every call (src/lib/page-mark.ts). The same each time this member signs in. */
export const pageMark = async (env: Env, memberId: string): Promise<string> => (await mac(memberKey(env), "page", memberId)).slice(0, 32);

/** The session and the one Contact it belongs to, or why there isn't one. Fails closed. */
export async function loadMember(c: MC): Promise<MemberSession | "none" | "idle" | "expired"> {
  const hash = (await hasMemberCookie(c)) ? await cookieHash(c, "member") : null;
  if (!hash) return "none";
  const row = await readAgain(() => c.env.DB.prepare(
    `SELECT s.member_id, s.created_at, s.last_seen_at, m.contact_id, m.notice_version, m.email_mac, d.tries AS today FROM member_sessions s
     JOIN members m ON m.id = s.member_id LEFT JOIN throttle d ON d.key = ?2 || m.email_mac WHERE s.id_hash = ?1`,
  ).bind(hash, dayPrefix(now())).first<{ member_id: string; created_at: number; last_seen_at: number; contact_id: string; notice_version: string; email_mac: string; today: number | null }>());
  if (!row) return "none";
  const t = now();
  const over = t - row.created_at > MEMBER_ABSOLUTE_S || t < row.created_at ? "expired" : t - row.last_seen_at > MEMBER_IDLE_S ? "idle" : null;
  if (over) {
    await endMemberSession(c.env, hash);
    return over;
  }
  // The time is noted once a minute at most, so seenAt can be up to a minute before this call: GET /session tells the page.
  let seenAt = row.last_seen_at;
  if (t - row.last_seen_at >= TOUCH_EVERY_S) {
    await c.env.DB.prepare("UPDATE member_sessions SET last_seen_at = ? WHERE id_hash = ?").bind(t, hash).run();
    seenAt = t;
  }
  return { idHash: hash, memberId: row.member_id, contactId: row.contact_id, createdAt: row.created_at, seenAt, noticeVersion: row.notice_version, countKey: row.email_mac, today: row.today ?? 0 };
}

/** One account's day. Far beyond what a person does by hand; after it the account slows to a few requests a minute, never locked out. */
export const DAY_MAX = 10_000;
/** One request in this many is written down, standing for all of them, so the count costs almost nothing. */
const DAY_SAMPLE = 20;
const dayPrefix = (t: number) => `day ${Math.floor(t / 86400)} `;
export async function countDay(env: Env, countKey: string, dice = Math.random()): Promise<void> {
  if (dice >= 1 / DAY_SAMPLE) return;
  const t = now();
  await env.DB.prepare("INSERT INTO throttle (key, tries, next_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT (key) DO UPDATE SET tries = tries + ?2, updated_at = ?3")
    .bind(dayPrefix(t) + countKey, DAY_SAMPLE, t).run();
}

export async function endMemberSession(env: Env, idHash: string): Promise<void> {
  await env.DB.prepare("DELETE FROM member_sessions WHERE id_hash = ?").bind(idHash).run();
}

/**
 * Signs the member out on every browser, forgets every known device and removes every passkey. Used by "sign out on
 * every device" (a lost phone) and by a new password (someone else may have got in): either way, nothing that worked
 * before still works, and only the new password and an emailed code get back in.
 */
export function endEverywhere(env: Env, memberId: string): D1PreparedStatement[] {
  return [
    env.DB.prepare("DELETE FROM member_sessions WHERE member_id = ?").bind(memberId),
    env.DB.prepare("DELETE FROM member_devices WHERE member_id = ?").bind(memberId),
    env.DB.prepare("DELETE FROM member_passkeys WHERE member_id = ?").bind(memberId),
    env.DB.prepare("DELETE FROM member_challenges WHERE member_id = ?").bind(memberId),
  ];
}

// ── known devices ────────────────────────────────────────────────────────────

/**
 * One browser can be known to several accounts: a couple who share a computer, or someone with an account of their own
 * and one they look after. So the device cookie holds one random token for each of them, the newest first, with a dot
 * between. It used to hold one, and each account signed in to made the browser forget the one before (Seth, Dec 29 2026).
 * A token is worth nothing for any account but its own.
 */
export const DEVICE_ACCOUNTS = 10;
const TOKEN = /^[\w-]{43}$/;
async function deviceTokens(c: MC): Promise<{ raw: string; hash: string }[]> {
  const parts = (getCookie(c, cookieName(c, "device")) ?? "").slice(0, DEVICE_ACCOUNTS * 44).split(".").filter((x) => TOKEN.test(x));
  return Promise.all([...new Set(parts)].map(async (raw) => ({ raw, hash: await sha256Hex(raw) })));
}
/** The browser's tokens that still work for somebody. */
async function liveTokens(c: MC): Promise<string[]> {
  const mine = await deviceTokens(c);
  if (!mine.length) return [];
  const r = await c.env.DB.prepare(`SELECT id_hash FROM member_devices WHERE id_hash IN (${mine.map(() => "?").join(", ")}) AND last_seen_at > ?`)
    .bind(...mine.map((x) => x.hash), now() - DEVICE_S).all<{ id_hash: string }>();
  const live = new Set(r.results.map((x) => x.id_hash));
  return mine.filter((x) => live.has(x.hash)).map((x) => x.raw);
}
const putDevices = (c: MC, raws: string[]) => put(c, "device", raws.slice(0, DEVICE_ACCOUNTS).join("."), DEVICE_S);

/** When this browser already passed an emailed code for this member: that device's hash. Otherwise null. */
export async function knownDevice(c: MC, memberId: string): Promise<string | null> {
  const mine = await deviceTokens(c);
  if (!mine.length) return null;
  const t = now();
  const r = await c.env.DB.prepare(`UPDATE member_devices SET last_seen_at = ? WHERE id_hash IN (${mine.map(() => "?").join(", ")}) AND member_id = ? AND last_seen_at > ? RETURNING id_hash`)
    .bind(t, ...mine.map((x) => x.hash), memberId, t - DEVICE_S).all<{ id_hash: string }>();
  const hit = mine.find((x) => r.results.some((y) => y.id_hash === x.hash));
  if (!hit) return null;
  putDevices(c, [hit.raw, ...mine.filter((x) => x !== hit).map((x) => x.raw)]);
  return hit.hash;
}

/** Remember this browser (it just passed an emailed code), beside any other account it is known to. Returns its hash. */
export async function rememberDevice(c: MC, memberId: string): Promise<string> {
  const raw = randomToken(), t = now(), hash = await sha256Hex(raw), others = await liveTokens(c);
  await c.env.DB.prepare("INSERT INTO member_devices (id_hash, member_id, created_at, last_seen_at, label) VALUES (?, ?, ?, ?, ?)")
    .bind(hash, memberId, t, t, labelOf(c)).run();
  putDevices(c, [raw, ...others]);
  return hash;
}

/** After a member's devices were forgotten: take theirs out of this browser's cookie, and leave anyone else's. */
export async function tidyDevices(c: MC): Promise<void> {
  const left = await liveTokens(c);
  if (left.length) putDevices(c, left);
  else dropCookie(c, "device");
}

// ── slow-down ────────────────────────────────────────────────────────────────

/**
 * quietS: how long without a try clears the count. A day unless it says so. Something people do every day needs less, or its count
 * only ever goes up; keep it longer than capS, so that waiting out the longest wait doesn't clear it.
 */
export interface Limit { free: number; capS: number; quietS?: number }
/** For something people do every day: a night away starts the count again. */
export const NIGHT_S = 6 * 3600;
/**
 * "Slow down, never lock out" has to hold for the owner while a stranger is guessing. So the strict
 * limits count one address from one network (or one known device), and only a loose limit counts an
 * address from everywhere.
 */
export const PASSWORD_LIMIT: Limit = { free: 5, capS: 900 };
export const PASSWORD_ALL_LIMIT: Limit = { free: 100, capS: 60 };
/** Typed codes. Each code also stops working after 5 wrong tries, wherever they come from. */
export const CODE_LIMIT: Limit = { free: 5, capS: 900 };
/** Emails a stranger could ask for (reset, invitation again). */
export const MAIL_LIMIT: Limit = { free: 3, capS: 1800 };
export const MAIL_ALL_LIMIT: Limit = { free: 70, capS: 1800 };
/** Everything from one network. Generous, because a clinic or a household shares one. */
export const NETWORK_LIMIT: Limit = { free: 40, capS: 300 };

const limitKey = (env: Env, kind: string, value: string) => mac(memberKey(env), "limit", `${kind}\n${value}`);

/**
 * Count one try BEFORE doing the work, in a single statement, so many tries at once can't slip
 * through. Returns 0 to go ahead, or how many seconds to wait. After the free tries the wait
 * doubles from 30 seconds up to the cap, and a quiet day (or the limit's own quietS) clears it.
 */
export async function slowDown(env: Env, kind: string, value: string, limit: Limit): Promise<number> {
  const key = await limitKey(env, kind, value), t = now();
  const ok = await env.DB.prepare(
    `INSERT INTO throttle (key, tries, next_at, updated_at) VALUES (?1, 1, ?2, ?2)
     ON CONFLICT (key) DO UPDATE SET
       tries = CASE WHEN updated_at < ?2 - ?5 THEN 1 ELSE tries + 1 END,
       next_at = ?2 + CASE WHEN updated_at < ?2 - ?5 OR tries + 1 < ?3 THEN 0
                           ELSE MIN(?4, 30 * (1 << MIN(tries + 1 - ?3, 10))) END,
       updated_at = ?2
     WHERE next_at <= ?2
     RETURNING tries`,
  ).bind(key, t, limit.free, limit.capS, limit.quietS ?? 86400).first();
  if (ok) return 0;
  const row = await env.DB.prepare("SELECT next_at FROM throttle WHERE key = ?").bind(key).first<{ next_at: number }>();
  return Math.max(1, (row?.next_at ?? t + 1) - t);
}

/** The try was right: forget the slow-down for it. */
export async function clearSlowDown(env: Env, kind: string, value: string): Promise<void> {
  await env.DB.prepare("DELETE FROM throttle WHERE key = ?").bind(await limitKey(env, kind, value)).run();
}
/** Take back one counted try (a network is shared, so one person's success doesn't clear it). */
export async function uncount(env: Env, kind: string, value: string): Promise<void> {
  await env.DB.prepare("UPDATE throttle SET tries = MAX(tries - 1, 0), next_at = ? WHERE key = ?").bind(now(), await limitKey(env, kind, value)).run();
}

// ── emailed codes (new device, password reset, signing up) ───────────────────

export type Purpose = "device" | "reset" | "signup";
export interface CodeRow { id_hash: string; member_id: string | null; email_mac: string; email_enc: string }

/** Start a code for this browser. memberId null = the address has no account; only signing up emails a code then. */
export async function startCode(c: MC, purpose: Purpose, memberId: string | null, email: string): Promise<string> {
  const raw = randomToken(), hash = await sha256Hex(raw), code = sixDigits(), t = now();
  const old = await cookieHash(c, "code");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM member_codes WHERE id_hash = ?").bind(old ?? ""),
    c.env.DB.prepare(
      "INSERT INTO member_codes (id_hash, purpose, member_id, email_mac, email_enc, code_mac, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(hash, purpose, memberId, await emailMac(c.env, email), await seal(c.env.TOKEN_ENC_KEY, email), await mac(memberKey(c.env), "code", `${hash}\n${code}`), t, t + CODE_S),
  ]);
  put(c, "code", raw, CODE_S);
  return code;
}

/** The code this browser is waiting for, if it is still running. */
export async function pendingCode(c: MC): Promise<(CodeRow & { purpose: Purpose }) | null> {
  const hash = await cookieHash(c, "code");
  return hash
    ? c.env.DB.prepare("SELECT id_hash, purpose, member_id, email_mac, email_enc FROM member_codes WHERE id_hash = ? AND expires_at > ?").bind(hash, now()).first()
    : null;
}

/** Check a typed code. "gone" = expired, used, or too many wrong tries: ask for a new one. */
export async function checkCode(c: MC, purpose: Purpose, code: string): Promise<CodeRow | "wrong" | "gone"> {
  const hash = await cookieHash(c, "code");
  if (!hash) return "gone";
  const row = await c.env.DB.prepare(
    `UPDATE member_codes SET attempts = attempts + 1 WHERE id_hash = ? AND purpose = ? AND attempts < ${TRIES_PER_CODE} AND expires_at > ?
     RETURNING id_hash, member_id, email_mac, email_enc, code_mac`,
  ).bind(hash, purpose, now()).first<CodeRow & { code_mac: string }>();
  if (!row) return "gone";
  const right = sameHex(row.code_mac, await mac(memberKey(c.env), "code", `${hash}\n${code}`));
  // A code to sign up belongs to an address with no account yet. Any other needs the account it was made for.
  return right && (row.member_id || purpose === "signup") ? row : "wrong";
}

/** Use the code up. False when another request got there first. */
export async function useCode(c: MC, row: CodeRow): Promise<boolean> {
  const r = await c.env.DB.prepare("DELETE FROM member_codes WHERE id_hash = ?").bind(row.id_hash).run();
  dropCookie(c, "code");
  return r.meta.changes === 1;
}

/** The code was right but something else on the form wasn't (say, the new password): don't charge a try. */
export async function keepCode(env: Env, row: CodeRow): Promise<void> {
  await env.DB.prepare("UPDATE member_codes SET attempts = MAX(attempts - 1, 0) WHERE id_hash = ?").bind(row.id_hash).run();
}

/** Signing up takes a few steps in Salesforce. Take the code first, so two tries at once can't both go on. */
export async function claimCode(env: Env, row: CodeRow): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE member_codes SET purpose = 'claimed' WHERE id_hash = ? AND purpose = 'signup'").bind(row.id_hash).run();
  return r.meta.changes === 1;
}
/** It didn't work out (the photo wouldn't save, say): the same code works again. */
export async function releaseCode(env: Env, row: CodeRow): Promise<void> {
  await env.DB.prepare("UPDATE member_codes SET purpose = 'signup', attempts = MAX(attempts - 1, 0) WHERE id_hash = ? AND purpose = 'claimed'").bind(row.id_hash).run();
}

// ── passkey challenges ───────────────────────────────────────────────────────

export const CHALLENGE_S = 5 * 60;
export type ChallengePurpose = "add" | "signin";
export interface ChallengeRow { member_id: string | null; challenge: string; email_enc: string | null }

/** A fresh one-time challenge for this browser (a new one replaces any it had). */
export async function startChallenge(c: MC, purpose: ChallengePurpose, memberId: string | null, emailEnc: string | null = null): Promise<string> {
  const raw = randomToken(), challenge = randomToken(), t = now(), old = await cookieHash(c, "passkey");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM member_challenges WHERE id_hash = ? OR expires_at < ?").bind(old ?? "", t),
    c.env.DB.prepare("INSERT INTO member_challenges (id_hash, purpose, member_id, challenge, email_enc, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(await sha256Hex(raw), purpose, memberId, challenge, emailEnc, t + CHALLENGE_S),
  ]);
  put(c, "passkey", raw, CHALLENGE_S);
  return challenge;
}

/** This browser's challenge, used up whatever happens next, so it can never be answered twice. */
export async function takeChallenge(c: MC, purpose: ChallengePurpose): Promise<ChallengeRow | null> {
  const hash = await cookieHash(c, "passkey");
  dropCookie(c, "passkey");
  if (!hash) return null;
  return c.env.DB.prepare("DELETE FROM member_challenges WHERE id_hash = ? AND purpose = ? AND expires_at > ? RETURNING member_id, challenge, email_enc")
    .bind(hash, purpose, now()).first<ChallengeRow>();
}

/** The hash of this browser's member cookie (to tell "this device" in the devices list). */
export const memberCookieHash = (c: MC) => cookieHash(c, "member");

// ── invitations ──────────────────────────────────────────────────────────────

/** source: an interest form, a staff member, or the person signing up by themselves (worker/signup.ts). */
export interface NewInvite { contactId: string; email: string; source: "form" | "staff" | "signup"; outreachId?: string }

/**
 * An invitation's code, worked out from its secret Id and the app's key. So every email about one invitation carries the same code, and an
 * older one that somebody opens later still works. Once a code's tries are used up, the next email has the next one.
 */
async function inviteCode(env: Env, id: string, n: number): Promise<{ code: string; codeMac: string }> {
  const code = String(Number(`0x${(await mac(memberKey(env), "invite-code", `${id}\n${n}`)).slice(0, 13)}`) % 1_000_000).padStart(6, "0");
  return { code, codeMac: await mac(memberKey(env), "invite", `${id}\n${code}`) };
}

/** Reminders somebody stopped (the person, or staff) stay stopped after a new invitation from staff too. A new form is the person asking. */
const STILL_STOPPED = "(SELECT reminders_end FROM member_invites WHERE ?4 = 'staff' AND contact_id = ?2 AND email_mac = ?3 AND reminders_end IN ('asked', 'staff') ORDER BY created_at DESC LIMIT 1)";

/** Create a live invitation and return its code. Null when the address is already spoken for by someone else. */
export async function createInvite(env: Env, v: NewInvite): Promise<string | null> {
  return (await newInvite(env, v))?.code ?? null;
}
export async function newInvite(env: Env, v: NewInvite): Promise<{ id: string; code: string } | null> {
  const id = randomToken(), { code, codeMac } = await inviteCode(env, id, 0), t = now(), eMac = await emailMac(env, v.email);
  try {
    await env.DB.batch([
      // A newer invitation for the same person replaces the old one, and settles any review. It also settles a sign-up from this
      // address that was waiting on another record: staff found whose it is.
      env.DB.prepare("UPDATE member_invites SET status = 'closed', closed_at = ?, code_mac = NULL, typed_name_enc = NULL WHERE (contact_id = ? AND status IN ('sent', 'review')) OR (email_mac = ? AND source = 'signup' AND status = 'review')").bind(t, v.contactId, eMac),
      env.DB.prepare(
        `INSERT INTO member_invites (id, contact_id, email_mac, source, outreach_id, status, code_mac, created_at, code_sent_at, code_expires_at, reminders_end)
         VALUES (?1, ?2, ?3, ?4, ?5, 'sent', ?6, ?7, ?7, ?8, ${STILL_STOPPED})`,
      ).bind(id, v.contactId, eMac, v.source, v.outreachId ?? null, codeMac, t, t + INVITE_CODE_S),
    ]);
    return { id, code };
  } catch (e) {
    if (isUnique(e)) return null;
    throw e;
  }
}

/**
 * One of several people invited at once (worker/invite-many.ts). Never in place of a live invitation: the table holds one for a person and one
 * for an address, so when two staff members press at the same time only one of them gets an answer other than null, and one email goes out.
 */
export async function firstInvite(env: Env, contactId: string, email: string): Promise<{ id: string; code: string } | null> {
  const id = randomToken(), { code, codeMac } = await inviteCode(env, id, 0), t = now(), eMac = await emailMac(env, email);
  try {
    await env.DB.batch([
      // One too old for a new code, and one whose email didn't go out: neither is an invitation any more.
      env.DB.prepare("UPDATE member_invites SET status = 'closed', closed_at = ?1, code_mac = NULL WHERE contact_id = ?2 AND ((status = 'sent' AND created_at <= ?3) OR (status = 'review' AND reason = 'email_failed'))")
        .bind(t, contactId, t - INVITE_S),
      env.DB.prepare(`INSERT INTO member_invites (id, contact_id, email_mac, source, status, code_mac, created_at, code_sent_at, code_expires_at, reminders_end) VALUES (?1, ?2, ?3, ?4, 'sent', ?5, ?6, ?6, ?7, ${STILL_STOPPED})`)
        .bind(id, contactId, eMac, "staff", codeMac, t, t + INVITE_CODE_S),
    ]);
    return { id, code };
  } catch (e) {
    if (isUnique(e)) return null;
    throw e;
  }
}

/** Nobody is at the screen to see that this one's email failed, so it goes on the list staff work from. */
export async function inviteNotSent(env: Env, id: string): Promise<void> {
  await env.DB.prepare("UPDATE member_invites SET status = 'review', reason = 'email_failed', code_mac = NULL WHERE id = ? AND status = 'sent'").bind(id).run();
}

interface CodeState { id: string; code_n: number; code_mac: string | null; attempts: number }
/**
 * The code for the next email about an invitation, good for another 7 days. Tries already made still count while the code is the same, so asking
 * for the email again gives nobody more guesses at it. `only` narrows down when it may change (the reminder's once a day). Null: it didn't.
 */
async function sendAgain(env: Env, row: CodeState, set = "", only = "", more: number[] = []): Promise<string | null> {
  const t = now(), used = row.attempts >= TRIES_PER_CODE, n = used ? row.code_n + 1 : row.code_n, { code, codeMac } = await inviteCode(env, row.id, n);
  // One made before codes stayed the same (Dec 31 2026) had a random one: the first email after that starts over with its own.
  const tries = !used && codeMac === row.code_mac ? "attempts" : "0";
  const done = await env.DB.prepare(`UPDATE member_invites SET code_mac = ?, code_n = ?, attempts = ${tries}, code_sent_at = ?, code_expires_at = ?${set} WHERE id = ? AND status = 'sent' AND code_n = ?${only} RETURNING id`)
    .bind(codeMac, n, t, t + INVITE_CODE_S, row.id, row.code_n, ...more).first();
  return done ? code : null;
}

/** The code for a live invitation to this address (even if it ran out). Null when there is none. */
export async function renewInvite(env: Env, email: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT id, code_n, code_mac, attempts FROM member_invites WHERE email_mac = ? AND status = 'sent' AND created_at > ?")
    .bind(await emailMac(env, email), now() - INVITE_S).first<CodeState>();
  return row ? sendAgain(env, row) : null;
}

// ── the daily reminder (worker/invite-reminders.ts) ──────────────────────────

export interface DueReminder extends CodeState { contact_id: string; email_mac: string }
/** Invited by staff or from the form, still without an account, and sent no code since `since`: the longest wait first. */
export async function dueReminders(env: Env, since: number, most: number): Promise<DueReminder[]> {
  return (await env.DB.prepare(`SELECT id, contact_id, email_mac, code_n, code_mac, attempts FROM member_invites i
      WHERE status = 'sent' AND created_at > ? AND source != 'signup' AND reminders_end IS NULL AND code_sent_at < ?
        AND NOT EXISTS (SELECT 1 FROM members m WHERE m.contact_id = i.contact_id OR m.email_mac = i.email_mac)
      ORDER BY code_sent_at, id LIMIT ?`).bind(now() - INVITE_S, since, most).all<DueReminder>()).results;
}
/** Takes this day's reminder for one invitation, before it is sent, so two runs at once can't both send it. */
export const takeReminder = (env: Env, row: DueReminder, since: number): Promise<string | null> =>
  sendAgain(env, row, ", reminders = reminders + 1", " AND reminders_end IS NULL AND code_sent_at < ?", [since]);

export async function endReminders(env: Env, inviteId: string, why: RemindersEnd): Promise<void> {
  await env.DB.prepare("UPDATE member_invites SET reminders_end = ? WHERE id = ? AND reminders_end IS NULL").bind(why, inviteId).run();
}
/** Whoever has had the last one, and still has no account the day after: over to staff. */
export async function endAfter(env: Env, most: number, since: number): Promise<void> {
  await env.DB.prepare("UPDATE member_invites SET reminders_end = 'limit' WHERE status = 'sent' AND reminders_end IS NULL AND reminders >= ? AND code_sent_at < ?").bind(most, since).run();
}
/** What staff decide about one person's reminders. False: there was nothing to change. */
export async function setReminders(env: Env, contactId: string, step: ReminderStep): Promise<boolean> {
  const sql = {
    stop: "UPDATE member_invites SET reminders_end = 'staff' WHERE contact_id = ? AND status = 'sent' AND reminders_end IS NULL RETURNING id",
    start: "UPDATE member_invites SET reminders_end = NULL WHERE contact_id = ? AND reminders_end = 'staff' RETURNING id",
    called: "UPDATE member_invites SET reminders_end = 'called' WHERE contact_id = ? AND status = 'sent' AND reminders_end = 'limit' RETURNING id",
  }[step];
  return (await env.DB.prepare(sql).bind(contactId).all()).results.length > 0;
}
/** The person themselves, from the link in any of their emails: it holds for a later invitation to them too. The Contact, when it changed something. */
export async function askedToStop(env: Env, inviteId: string, stop: boolean): Promise<string | null> {
  const [to, only] = stop ? ["'asked'", "(reminders_end IS NULL OR reminders_end = 'staff')"] : ["NULL", "reminders_end = 'asked'"];
  return (await env.DB.prepare(`UPDATE member_invites SET reminders_end = ${to} WHERE ${only} AND (contact_id, email_mac) = (SELECT contact_id, email_mac FROM member_invites WHERE id = ?) RETURNING contact_id`)
    .bind(inviteId).first<{ contact_id: string }>())?.contact_id ?? null;
}
/** Everyone staff should call: all the reminders and still no account. */
const TO_CALL = "FROM member_invites i WHERE status = 'sent' AND reminders_end = 'limit' AND NOT EXISTS (SELECT 1 FROM members m WHERE m.contact_id = i.contact_id OR m.email_mac = i.email_mac)";
export async function countToCall(env: Env): Promise<{ n: number; since: number | null }> {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n, MIN(code_sent_at) AS since ${TO_CALL}`).first<{ n: number; since: number | null }>()) ?? { n: 0, since: null };
}
export async function listToCall(env: Env, most: number): Promise<{ contact_id: string; created_at: number; code_sent_at: number | null }[]> {
  return (await env.DB.prepare(`SELECT contact_id, created_at, code_sent_at ${TO_CALL} ORDER BY code_sent_at, id LIMIT ?`).bind(most).all<{ contact_id: string; created_at: number; code_sent_at: number | null }>()).results;
}
/** The end of the link that stops the reminders. It says nothing about who it is for and opens nothing. */
const STOP_MARK = "stop-reminders";
export const stopToken = async (env: Env, inviteId: string): Promise<string> => `${inviteId}.${(await mac(memberKey(env), STOP_MARK, inviteId)).slice(0, 32)}`;
export const readStopToken = async (env: Env, token: unknown): Promise<string | null> =>
  typeof token === "string" && (await isSignedToken(memberKey(env), STOP_MARK, token)) ? token.slice(0, 43) : null;

/** The live invitation for this address, if the code is right. One answer for every kind of "no". */
export async function checkInvite(env: Env, email: string, code: string): Promise<{ id: string; contactId: string } | null> {
  const row = await env.DB.prepare(
    `UPDATE member_invites SET attempts = attempts + 1 WHERE email_mac = ? AND status = 'sent' AND attempts < ${TRIES_PER_CODE} AND code_expires_at > ?
     RETURNING id, contact_id, code_mac`,
  ).bind(await emailMac(env, email), now()).first<{ id: string; contact_id: string; code_mac: string }>();
  const got = await mac(memberKey(env), "invite", `${row?.id ?? ""}\n${code}`);
  return row && sameHex(row.code_mac, got) ? { id: row.id, contactId: row.contact_id } : null;
}

/** Whether the person or the address this invitation is for already has an account. */
export async function alreadyJoined(env: Env, inviteId: string): Promise<boolean> {
  return (await env.DB.prepare("SELECT 1 FROM member_invites i JOIN members m ON m.contact_id = i.contact_id OR m.email_mac = i.email_mac WHERE i.id = ?").bind(inviteId).first()) !== null;
}

/** The live invitation for an address the person has just proved is theirs. */
export async function liveInvite(env: Env, eMac: string): Promise<{ id: string; contactId: string } | null> {
  const row = await env.DB.prepare("SELECT id, contact_id FROM member_invites WHERE email_mac = ? AND status = 'sent' AND created_at > ?")
    .bind(eMac, now() - INVITE_S).first<{ id: string; contact_id: string }>();
  return row ? { id: row.id, contactId: row.contact_id } : null;
}

/** Whether staff already have this address on "Accounts to approve". */
export async function waitsForStaff(env: Env, eMac: string): Promise<boolean> {
  return (await env.DB.prepare("SELECT 1 FROM member_invites WHERE email_mac = ? AND status = 'review'").bind(eMac).first()) !== null;
}

/**
 * Put someone who signed up by themselves on "Accounts to approve": a person decides which record is theirs. The name
 * they typed is kept encrypted until then, because the people who share an address have to be told apart.
 */
export async function askStaff(env: Env, contactId: string, eMac: string, reason: string, typedName: string): Promise<void> {
  await env.DB.prepare("INSERT INTO member_invites (id, contact_id, email_mac, source, status, reason, created_at, typed_name_enc) VALUES (?, ?, ?, 'signup', 'review', ?, ?, ?)")
    .bind(randomToken(), contactId, eMac, reason, now(), await seal(env.TOKEN_ENC_KEY, typedName)).run();
}

export async function keepInvite(env: Env, id: string): Promise<void> {
  await env.DB.prepare("UPDATE member_invites SET attempts = MAX(attempts - 1, 0) WHERE id = ?").bind(id).run();
}

/**
 * Turn an invitation into an account, once. The Contact comes from the invitation, never from the person.
 * adult_at stays 0: the join page no longer asks about age (the terms still say 18 or older).
 */
export async function openAccount(env: Env, inviteId: string, pwHash: string, noticeVersion: string): Promise<string | null> {
  const id = randomToken(), t = now();
  try {
    const [made] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO members (id, contact_id, email_mac, pw_hash, adult_at, notice_version, created_at, pw_changed_at)
         SELECT ?1, contact_id, email_mac, ?2, 0, ?4, ?3, ?3 FROM member_invites WHERE id = ?5 AND status = 'sent'`,
      ).bind(id, pwHash, t, noticeVersion, inviteId),
      env.DB.prepare("UPDATE member_invites SET status = 'used', closed_at = ?, code_mac = NULL WHERE id = ? AND status = 'sent'").bind(t, inviteId),
    ]);
    return made.meta.changes === 1 ? id : null;
  } catch (e) {
    if (isUnique(e)) return null;
    throw e;
  }
}

export function isUnique(e: unknown): boolean {
  return e instanceof Error && e.message.includes("UNIQUE constraint failed");
}
