// Meta's side of Social messages: sending as WCF's Facebook Page and Instagram account, checking that a call really came from Meta,
// and what the app keeps so nothing is said twice. Meta documentation read Dec 30 2026 (Messenger Platform, Graph API v27.0).
//
// The key is a Page access token of WCF's own Meta app (secret META_PAGE_TOKEN), sent in a header and never logged. D1 keeps one-way
// marks only: that a message was taken, and that these words went to this person, so Meta's echo of them isn't taken for a colleague's.

import { SOCIAL_MAX, type SocialPlatform } from "../src/lib/social";
import { dropState, getState, setState } from "./app-state";
import { mac } from "./crypto";
import { SENT_ONCE, now } from "./session";
import type { Pick } from "./social-menu";
import type { Env } from "./types";

const GRAPH = "https://graph.facebook.com/v27.0";
const TIMEOUT_MS = 10_000;
/** Comes back on Meta's echo of what the app sent. */
export const OURS = "wcf-app";

/** Switched on and set up. Instagram is optional: without its account number only the Page's messages come in. */
export const socialOn = (env: Env): boolean => env.SOCIAL_INBOX === "1" && Boolean(env.META_APP_SECRET && env.META_PAGE_TOKEN && digits(env.META_PAGE_ID));
const digits = (x: string | undefined): string | null => (/^\d{3,40}$/.test(x?.trim() ?? "") ? x!.trim() : null);
/** WCF's own account on a platform, or null when it isn't set up. */
export const accountOf = (env: Env, p: SocialPlatform): string | null => (p === "facebook" ? digits(env.META_PAGE_ID) : p === "instagram" ? digits(env.META_IG_ID) : null);

const keys = new Map<string, Promise<CryptoKey>>();
/** Meta signs every call with the app's secret: "sha256=" and the HMAC of the body as it was sent. */
export async function signedByMeta(env: Env, header: string | undefined, body: string): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/.exec(header ?? "")?.[1], secret = env.META_APP_SECRET;
  if (!hex || !secret) return false;
  let k = keys.get(secret);
  if (!k) keys.set(secret, k = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]));
  return crypto.subtle.verify("HMAC", await k, new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16))), new TextEncoder().encode(body));
}

// ── what the app keeps ───────────────────────────────────────────────────────

/** A one-way mark of Meta's own id for a message, the only form of it that is kept anywhere. */
export const markOf = (env: Env, p: SocialPlatform, mid: string): Promise<string> => mac(env.TOKEN_ENC_KEY, "social-message", `${p}|${mid}`);
const TAKEN = `${SENT_ONCE}social-in:`, SAID = `${SENT_ONCE}social-out:`, HELPED = `${SENT_ONCE}social-help:`;
export const wasTaken = async (env: Env, mark: string): Promise<boolean> => (await getState(env, TAKEN + mark)) !== null;
export const setTaken = (env: Env, mark: string): Promise<void> => setState(env, TAKEN + mark, "1");

const wordsMark = (env: Env, p: SocialPlatform, to: string, text: string) => mac(env.TOKEN_ENC_KEY, "social-words", `${p}|${to}|${text.replace(/\s+/g, " ").trim()}`);
export const weSaid = async (env: Env, p: SocialPlatform, to: string, text: string): Promise<boolean> => (await getState(env, SAID + (await wordsMark(env, p, to, text)))) !== null;

/** The crisis lines go out once for each message, and at most once an hour to one person. */
const HELP_AGAIN_S = 3600;
const helpKey = async (env: Env, p: SocialPlatform, to: string) => HELPED + (await mac(env.TOKEN_ENC_KEY, "social-help", `${p}|${to}`));
export async function wasHelped(env: Env, p: SocialPlatform, to: string, mark: string): Promise<boolean> {
  const had = await getState(env, await helpKey(env, p, to));
  return had !== null && (had.value === mark || now() - had.at < HELP_AGAIN_S);
}
export const setHelped = async (env: Env, p: SocialPlatform, to: string, mark: string): Promise<void> => setState(env, await helpKey(env, p, to), mark);

/** Since when Meta refuses the app's key: it ended, or a permission was taken away. */
export const META_REFUSED = "social_refused";
/** When a message was last left out for good: Salesforce wouldn't take it at all, or not within a week. */
export const SKIPPED = "social_skipped";
/** Messages Salesforce couldn't take yet (social-hook.ts), by when they were written. */
export const HELD = "social-held:";
export async function heldNow(env: Env): Promise<{ n: number; since: number } | null> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n, MIN(key) AS first FROM app_state WHERE key >= ? AND key < ?").bind(HELD, `${HELD}~`).first<{ n: number; first: string | null }>();
  return r?.first ? { n: r.n, since: Math.floor(Number(r.first.slice(HELD.length, HELD.length + 13)) / 1000) } : null;
}

// ── sending ──────────────────────────────────────────────────────────────────

/** over: too long since they wrote. away: they blocked WCF or left. refused: WCF's key or permission. unsure: no answer, so it may have gone. */
export type SendTrouble = "over" | "away" | "refused" | "down" | "unsure";
export type Went = { ok: true; key: string | null } | { ok: false; why: SendTrouble };

const num = (x: unknown): number => (typeof x === "number" ? x : 0);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const OVER = [1545041, 2018278, 2534022];

export async function sendTo(env: Env, p: SocialPlatform, to: string, what: { text: string; picks?: Pick[] }, person = false): Promise<Went> {
  if (!env.META_PAGE_TOKEN || !accountOf(env, p)) return { ok: false, why: "refused" };
  // Before it goes: the echo can be here before Meta's answer.
  await setState(env, SAID + (await wordsMark(env, p, to, what.text)), "1");
  let res: Response;
  try {
    res = await fetch(`${GRAPH}/me/messages`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${env.META_PAGE_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        recipient: { id: to }, ...(person ? { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" } : { messaging_type: "RESPONSE" }),
        message: { text: what.text, metadata: OURS, ...(what.picks?.length ? { quick_replies: what.picks.map(([title, payload]) => ({ content_type: "text", title, payload })) } : {}) },
      }),
    });
  } catch (e) {
    console.error("social_send_failed", p, e instanceof Error ? e.name : "unknown");
    return { ok: false, why: "unsure" };
  }
  const o = obj(await res.json().catch(() => null));
  if (res.ok) {
    await dropState(env, META_REFUSED);
    return { ok: true, key: typeof o.message_id === "string" && o.message_id ? await markOf(env, p, o.message_id) : null };
  }
  const err = obj(o.error), code = num(err.code), sub = num(err.error_subcode);
  console.error("social_send_failed", p, res.status, code, sub);
  if (OVER.includes(sub)) return { ok: false, why: "over" };
  if (code === 551 || (code === 100 && sub === 2018001)) return { ok: false, why: "away" };
  if (res.status === 401 || res.status === 403 || code === 190 || code === 10 || (code >= 200 && code < 300)) {
    if (!(await getState(env, META_REFUSED))) await setState(env, META_REFUSED, "1");
    return { ok: false, why: "refused" };
  }
  return { ok: false, why: "down" };
}

/** Whether Meta still sends the Page's messages here: it stops after an hour of failed calls, and nothing else would show it. Null = couldn't tell. */
export async function stillSent(env: Env): Promise<boolean | null> {
  try {
    const res = await fetch(`${GRAPH}/me/subscribed_apps`, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { Authorization: `Bearer ${env.META_PAGE_TOKEN}`, Accept: "application/json" } });
    const o = obj(await res.json());
    if (!res.ok) {
      if (num(obj(o.error).code) === 190 && !(await getState(env, META_REFUSED))) await setState(env, META_REFUSED, "1");
      return null;
    }
    return Array.isArray(o.data) ? o.data.some((a) => { const f = obj(a).subscribed_fields; return Array.isArray(f) && f.includes("messages"); }) : null;
  } catch {
    return null;
  }
}

/** Their name as it reads on the platform. Meta may not give it, and nothing waits for it. */
export async function nameOf(env: Env, p: SocialPlatform, id: string): Promise<string | null> {
  try {
    const res = await fetch(`${GRAPH}/${id}?fields=${p === "facebook" ? "first_name,last_name" : "name,username"}`, {
      redirect: "manual", signal: AbortSignal.timeout(5000), headers: { Authorization: `Bearer ${env.META_PAGE_TOKEN}`, Accept: "application/json" },
    });
    if (!res.ok) return null;
    const o = obj(await res.json()), part = (k: string) => (typeof o[k] === "string" ? (o[k] as string).replace(/[\u0000-\u001F\u007F]+/g, " ").trim() : "");
    const name = p === "facebook" ? [part("first_name"), part("last_name")].filter(Boolean).join(" ") : part("name") || (part("username") && `@${part("username")}`);
    return name.slice(0, SOCIAL_MAX.name) || null;
  } catch {
    return null;
  }
}
