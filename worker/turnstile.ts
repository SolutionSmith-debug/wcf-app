// Cloudflare Turnstile: a check that a person, not a program, is creating an account or asking for a new password.
// Free. Off until both keys are set: TURNSTILE_SITE_KEY (a var; it is shown to every browser anyway) and
// TURNSTILE_SECRET (wrangler secret put TURNSTILE_SECRET). Seth adds them himself.
//
// The token is checked here with Cloudflare, once, for the form it was made on and for this site's own address.
// If Cloudflare can't be asked, the form waits: a bot check that waves everyone through when it is down isn't one.

import { useMock } from "./data";
import type { MC } from "./member-store";
import type { Env } from "./types";

export const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export type BotAction = "join" | "reset" | "signup";
export type BotNo = "bot_check" | "bot_check_unavailable";

/** On when the secret is set (sample data on localhost never asks). */
export const botCheckOn = (env: Env, url: string): boolean => Boolean(env.TURNSTILE_SECRET) && !useMock(env, url);

/** The public site key for the page, or null when there's no check to show. */
export const botSiteKey = (env: Env, url: string): string | null =>
  botCheckOn(env, url) && env.TURNSTILE_SITE_KEY && /^[\w-]{1,100}$/.test(env.TURNSTILE_SITE_KEY) ? env.TURNSTILE_SITE_KEY : null;

/** Null when the person passed (or the check is off). Otherwise why not. */
export async function botCheck(c: MC, action: BotAction, token: unknown, appOrigin: string): Promise<BotNo | null> {
  if (!botCheckOn(c.env, c.req.url)) return null;
  if (typeof token !== "string" || token.length < 1 || token.length > 2048) return "bot_check";
  let answer: { success?: unknown; action?: unknown; hostname?: unknown; "error-codes"?: unknown };
  try {
    const res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: c.env.TURNSTILE_SECRET, response: token, remoteip: c.req.header("CF-Connecting-IP") ?? undefined, idempotency_key: crypto.randomUUID(),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`http_${res.status}`);
    answer = await res.json();
  } catch (e) {
    console.error("turnstile_unavailable", e instanceof Error ? e.message : "unknown");
    return "bot_check_unavailable";
  }
  const codes = Array.isArray(answer["error-codes"]) ? answer["error-codes"].map(String) : [];
  if (codes.some((x) => x.includes("secret") || x === "internal-error")) {
    console.error("turnstile_trouble", codes.join(","));
    return "bot_check_unavailable";
  }
  if (answer.success !== true) return "bot_check";
  // A token made on another form, or on another site using the same key, doesn't count here.
  if (answer.action !== action || answer.hostname !== new URL(appOrigin).hostname) return "bot_check";
  return null;
}
