// Sending email through Google as WCF's info address (Seth, Dec 24 2026: "Yes, through Google as info@").
//
//   GET  /api/mail-setup              is it connected, and which addresses emails go out from
//   POST /api/mail-setup/connect      {url}: Google's own page, where someone signed in as the info address says yes
//   GET  /auth/google-mail            Google sends them back here
//   POST /api/mail-setup/test         one test email from each address, to WCF's admin mailbox only
//   POST /api/mail-setup/disconnect   gives the key back to Google and forgets it
//
// Salesforce admins only, like the rest of Systems & Governance. The app asks Google for one thing, to send: it can't read
// any mailbox. The connection's key is in D1, encrypted (app_state). The program addresses are "Send mail as" addresses of
// that one mailbox, so there is one connection. If one isn't set up there, Google sends from the info address instead.
// worker/mail.ts decides who may receive anything. The activity log gets connect, test and disconnect.

import { Hono } from "hono";
import { CONTACT_EMAIL } from "../src/legal/links";
import { SENDER_KEYS, type MailSetup, type SenderKey } from "../src/lib/mail-setup";
import { b64ToBytes, b64url, bytesToB64, open, randomToken, seal, sha256Hex } from "./crypto";
import { useMock } from "./data";
import { handleSfError, needsProfile, requireAppWrite, requireSession, source, type C } from "./guard";
import { deliver } from "./mail";
import { audit, loadSession, now } from "./session";
import type { Env, Vars } from "./types";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const SCOPE = "https://www.googleapis.com/auth/gmail.send";
const LINK = "google-mail", ASKED = "google-mail-asked:";
const TIMEOUT_MS = 15_000, ASK_S = 600;

/** busy and refused: it certainly didn't go. off: nobody has connected Google, or the connection ended. unsure: it may have gone. */
export class GoogleMailError extends Error {
  constructor(readonly code: "busy" | "refused" | "off" | "unsure", message: string) {
    super(message);
  }
}

export const googleMail = (env: Env): boolean => Boolean(env.GOOGLE_MAIL_CLIENT_ID && env.GOOGLE_MAIL_CLIENT_SECRET);

/** The address each kind of email goes out from. One that isn't set (MAIL_SENDERS) uses the info address. */
export function senderAddress(env: Env, from: SenderKey): string {
  try {
    const x = (JSON.parse(env.MAIL_SENDERS || "{}") as Record<string, unknown>)[from];
    if (typeof x === "string" && /^[a-z0-9._-]{1,64}@warriorschoice\.org$/.test(x)) return x;
  } catch {
    console.error("mail_senders_unreadable");
  }
  const box = adminBox(env);
  return from === "admin" && box.endsWith("@warriorschoice.org") ? box : CONTACT_EMAIL;
}
/** WCF's admin mailbox, the only one that gets real email while MAIL_MODE is "admin". */
export const adminBox = (env: Env): string => (env.STAFF_ALERT_TO ?? "").trim().toLowerCase();

// ── the connection ───────────────────────────────────────────────────────────

interface Link { refresh: string; lapsed: number }
async function link(env: Env): Promise<Link | null> {
  const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?").bind(LINK).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as Link) : null;
}
export async function mailState(env: Env): Promise<MailSetup["state"]> {
  if (!googleMail(env)) return "off";
  const l = await link(env);
  return !l ? "ready" : l.lapsed ? "lapsed" : "ok";
}

let kept: { refresh: string; key: string; until: number } | null = null;
/** Tests, and a new or ended connection. */
export function forgetMailKey(): void {
  kept = null;
}

const ask = (form: Record<string, string>, url = TOKEN) => fetch(url, {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
  body: new URLSearchParams(form).toString(), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
});

/** A key that works for the next hour. Google's lasting key stays the same as it is used, so nothing has to be saved again. */
async function accessKey(env: Env): Promise<string> {
  const l = await link(env);
  if (!l || l.lapsed) throw new GoogleMailError("off", "not connected");
  if (kept && kept.refresh === l.refresh && kept.until > now() + 60) return kept.key;
  let res: Response, refresh: string;
  try {
    refresh = await open(env.TOKEN_ENC_KEY, l.refresh);
  } catch {
    throw new GoogleMailError("off", "key unreadable");
  }
  try {
    res = await ask({ client_id: env.GOOGLE_MAIL_CLIENT_ID!, client_secret: env.GOOGLE_MAIL_CLIENT_SECRET!, grant_type: "refresh_token", refresh_token: refresh });
  } catch {
    throw new GoogleMailError("refused", "sign-in, no answer");
  }
  const o = (await res.json().catch(() => ({}))) as { access_token?: unknown; expires_in?: unknown; error?: unknown };
  if (res.status === 400 && o.error === "invalid_grant") {
    // Someone took the permission away, or the mailbox's password changed. Only this connection is marked, never a newer one.
    await env.DB.prepare("UPDATE app_state SET value = ?, updated_at = ? WHERE key = ? AND value = ?")
      .bind(JSON.stringify({ ...l, lapsed: 1 }), now(), LINK, JSON.stringify(l)).run();
    throw new GoogleMailError("off", "connection ended");
  }
  if (!res.ok || typeof o.access_token !== "string") throw new GoogleMailError("refused", `sign-in ${res.status}`);
  kept = { refresh: l.refresh, key: o.access_token, until: now() + (typeof o.expires_in === "number" ? Math.min(o.expires_in, 3600) : 600) };
  return kept.key;
}

// ── sending ──────────────────────────────────────────────────────────────────

const enc = new TextEncoder();
const lines76 = (s: string) => bytesToB64(enc.encode(s)).replace(/.{76}/g, "$&\r\n");
/** A header's words: one line, and safe whatever letters are in them. Each piece stays under the 75 characters mail allows. */
function headerWords(s: string): string {
  const flat = s.replace(/[\u0000-\u001F\u007F]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(flat) && flat.length < 60 && !flat.includes("=?")) return flat;
  const parts: string[] = [];
  let part = "";
  for (const ch of flat) {
    if (enc.encode(part + ch).length > 42) { parts.push(part); part = ""; }
    part += ch;
  }
  return [...parts, part].map((p) => `=?UTF-8?B?${bytesToB64(enc.encode(p))}?=`).join("\r\n ");
}
const address = (a: string): string => {
  if (!/^[^\s<>",;:\\]+@[^\s<>",;:\\]+$/.test(a)) throw new GoogleMailError("refused", "address");
  return a;
};

export interface Outgoing { from: string; to: string; subject: string; text: string; html: string }
/** The email itself, plain and designed versions together. Replies go to the address it came from. */
export function mime(m: Outgoing): string {
  const edge = `wcf-${randomToken()}`, from = address(m.from);
  const part = (type: string, body: string) => `--${edge}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines76(body)}\r\n`;
  return [
    `From: Warriors Choice Foundation <${from}>`, `To: <${address(m.to)}>`, `Reply-To: <${from}>`, `Subject: ${headerWords(m.subject)}`,
    "MIME-Version: 1.0", `Content-Type: multipart/alternative;\r\n boundary="${edge}"`, "", "",
  ].join("\r\n") + part("text/plain", m.text) + part("text/html", m.html) + `--${edge}--\r\n`;
}

/** One try. Anything but a plain yes throws, saying whether the email can be sent again safely. */
export async function sendByGoogle(env: Env, m: Outgoing): Promise<void> {
  const body = JSON.stringify({ raw: b64url(enc.encode(mime(m))) });
  for (let again = false; ; again = true) {
    const key = await accessKey(env);
    let res: Response;
    try {
      res = await fetch(SEND, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new GoogleMailError("unsure", "no answer");
    }
    if (res.ok) return void (await res.body?.cancel());
    const o = (await res.json().catch(() => ({}))) as { error?: { errors?: { reason?: unknown }[] } };
    // A key can stop working before its hour is up. Google refused it, so nothing went out: ask once more with a new one.
    if (res.status === 401 && !again) { forgetMailKey(); continue; }
    if (res.status >= 500) throw new GoogleMailError("unsure", `send ${res.status}`);
    const why = o.error?.errors?.[0]?.reason;
    if (res.status === 429 || (res.status === 403 && (why === "rateLimitExceeded" || why === "userRateLimitExceeded"))) throw new GoogleMailError("busy", `send ${res.status}`);
    throw new GoogleMailError("refused", `send ${res.status}`);
  }
}

// ── routes ───────────────────────────────────────────────────────────────────

const callbackUrl = (c: C) => new URL("/auth/google-mail", c.req.url).toString();
const log = (c: C, what: "connect" | "test" | "disconnect", outcome: "ok" | "denied" | "error", detail?: string) => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `mail.${what}`, outcome, detail });
};

export const mailSetup = new Hono<{ Bindings: Env; Variables: Vars }>();
mailSetup.use("*", requireSession);
mailSetup.use("*", async (c, next) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  try {
    if (!(await source(c).systems()).admin) return c.json({ error: "forbidden" }, 403);
  } catch (e) {
    return handleSfError(c, e);
  }
  await next();
});

mailSetup.get("/", async (c) => {
  const real = c.env.MAIL_MODE === "admin" ? "admin" : c.env.MAIL_MODE === "send" ? (c.env.MAIL_ALLOW === "*" ? "everyone" : "listed") : "nobody";
  return c.json({
    state: useMock(c.env, c.req.url) ? "ready" : await mailState(c.env), real,
    senders: SENDER_KEYS.map((key) => ({ key, address: senderAddress(c.env, key) })),
  } satisfies MailSetup);
});

mailSetup.post("/connect", requireAppWrite, async (c) => {
  if (useMock(c.env, c.req.url) || !googleMail(c.env)) return c.json({ error: "not_set_up" }, 409);
  const state = randomToken(), s = c.get("session");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM app_state WHERE key LIKE ? AND (value = ? OR updated_at < ?)").bind(`${ASKED}%`, s.idHash, now() - ASK_S),
    c.env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)").bind(ASKED + (await sha256Hex(state)), s.idHash, now()),
  ]);
  const u = new URL(AUTHORIZE);
  // offline + consent: Google gives a lasting key only when it is asked for and agreed to.
  u.search = new URLSearchParams({
    client_id: c.env.GOOGLE_MAIL_CLIENT_ID!, response_type: "code", scope: `openid email ${SCOPE}`, redirect_uri: callbackUrl(c), state,
    access_type: "offline", prompt: "consent", login_hint: CONTACT_EMAIL,
  }).toString();
  return c.json({ url: u.href });
});

mailSetup.post("/test", requireAppWrite, async (c) => {
  const to = adminBox(c.env);
  if (!to || !["admin", "send"].includes(c.env.MAIL_MODE ?? "") || (await mailState(c.env)) !== "ok") return c.json({ error: "not_set_up" }, 409);
  const results: { key: SenderKey; result: "sent" | "outbox" | "failed" }[] = [];
  for (const key of SENDER_KEYS) {
    results.push({ key, result: await deliver(c.env, "test", to, {
      subject: `Test from the WCF app: ${senderAddress(c.env, key)}`, from: key, hello: "Hello WCF Admin,",
      lead: `This test should show ${senderAddress(c.env, key)} as the sender. If it shows ${CONTACT_EMAIL} instead, that address still has to be added in Gmail under "Send mail as".`,
      after: ["Nobody but WCF's admin mailbox gets this."],
    }) });
  }
  const bad = results.filter((r) => r.result !== "sent").length;
  await log(c, "test", bad ? "error" : "ok", bad ? `${bad} of ${results.length} not sent` : undefined);
  return c.json({ results });
});

mailSetup.post("/disconnect", requireAppWrite, async (c) => {
  const l = await link(c.env);
  await c.env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(LINK).run();
  forgetMailKey();
  if (l) {
    // Forgotten here first: whatever Google answers, this app can no longer send as WCF.
    try {
      await ask({ token: await open(c.env.TOKEN_ENC_KEY, l.refresh) }, REVOKE);
    } catch {
      console.error("google_mail", "revoke");
    }
    await log(c, "disconnect", "ok");
  }
  return c.json({ ok: true });
});

/** Whose mailbox said yes. The answer came straight from Google over its own connection, so its signature needn't be checked. */
function whose(token: unknown, client: string): string | null {
  try {
    const p = JSON.parse(new TextDecoder().decode(b64ToBytes(String(token).split(".")[1]))) as { aud?: unknown; email?: unknown; email_verified?: unknown };
    return p.aud === client && p.email_verified === true && typeof p.email === "string" ? p.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Google's answer: the same signed-in browser that asked, the one-time value, an admin still, and the info mailbox itself. */
export async function googleMailCallback(c: C): Promise<Response> {
  const back = (said: string) => c.redirect(`/systems?tab=email&mail=${said}#mail-setup`, 302);
  const signedIn = await loadSession(c);
  if (!signedIn.ok || needsProfile(c.env, signedIn.session)) return c.redirect("/login?error=expired", 302);
  c.set("session", signedIn.session);
  const q = (k: string) => c.req.query(k) ?? "", state = q("state"), code = q("code");
  if (useMock(c.env, c.req.url) || !googleMail(c.env)) return back("failed");
  const asked = state && state.length <= 100
    ? await c.env.DB.prepare("DELETE FROM app_state WHERE key = ? RETURNING value, updated_at").bind(ASKED + (await sha256Hex(state))).first<{ value: string; updated_at: number }>()
    : null;
  if (!asked || asked.value !== signedIn.session.idHash || now() - asked.updated_at > ASK_S) return back("expired");
  if (q("error")) return back("cancelled");
  if (!code || code.length > 2000) return back("failed");
  try {
    if (!(await source(c).systems()).admin) {
      await log(c, "connect", "denied");
      return back("failed");
    }
    const res = await ask({ client_id: c.env.GOOGLE_MAIL_CLIENT_ID!, client_secret: c.env.GOOGLE_MAIL_CLIENT_SECRET!, grant_type: "authorization_code", code, redirect_uri: callbackUrl(c) });
    const o = (await res.json().catch(() => ({}))) as { refresh_token?: unknown; scope?: unknown; id_token?: unknown };
    if (!res.ok || typeof o.refresh_token !== "string") throw new GoogleMailError("refused", `connect ${res.status}`);
    const wrong = whose(o.id_token, c.env.GOOGLE_MAIL_CLIENT_ID!) !== CONTACT_EMAIL ? "wrong_mailbox" : !String(o.scope).split(" ").includes(SCOPE) ? "not_allowed" : null;
    if (wrong) {
      await ask({ token: o.refresh_token }, REVOKE).catch(() => null);
      await log(c, "connect", "denied", wrong);
      return back(wrong);
    }
    await c.env.DB.prepare("INSERT OR REPLACE INTO app_state (key, value, updated_at) VALUES (?, ?, ?)")
      .bind(LINK, JSON.stringify({ refresh: await seal(c.env.TOKEN_ENC_KEY, o.refresh_token), lapsed: 0 } satisfies Link), now()).run();
    forgetMailKey();
    await log(c, "connect", "ok");
    return back("connected");
  } catch (e) {
    console.error("google_mail", "connect", e instanceof GoogleMailError ? e.message : "error");
    await log(c, "connect", "error");
    return back("failed");
  }
}
