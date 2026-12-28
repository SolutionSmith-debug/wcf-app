// Member passwords: policy, breached-password check, hashing.
//
// Hash: scrypt (N=2^14, r=8, p=5: the OWASP setting that fits a Worker's memory) with a random
// salt, over an HMAC of the password keyed with MEMBER_KEY. A copy of the database alone is not
// enough to start guessing.

import { scrypt } from "node:crypto";
import { normalPassword as normal } from "../src/lib/new-account";
import { b64url, b64ToBytes, mac } from "./crypto";

export { localProblem } from "../src/lib/new-account";

const N = 16384, R = 8, P = 5, LEN = 32;

export type PasswordProblem = "password_spaces" | "password_short" | "password_long" | "password_weak" | "password_breached" | "password_check_unavailable";

function derive(input: string, salt: Uint8Array, n: number, r: number, p: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    scrypt(input, salt, LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(new Uint8Array(key))));
  });
}

export async function hashPassword(memberKey: string, pw: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(await mac(memberKey, "password", normal(pw)), salt, N, R, P);
  return ["scrypt", N, R, P, b64url(salt), b64url(key)].join("$");
}

export async function verifyPassword(memberKey: string, pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt" || !salt || !key) return false;
  const want = b64ToBytes(key);
  const got = await derive(await mac(memberKey, "password", normal(pw)), b64ToBytes(salt), Number(n), Number(r), Number(p));
  return want.byteLength === got.byteLength && crypto.subtle.timingSafeEqual(want, got);
}

/** Do the same work when there is no such account, so the answer takes as long either way. */
export async function wastePasswordCheck(memberKey: string, pw: string): Promise<void> {
  await derive(await mac(memberKey, "password", normal(pw)), new Uint8Array(16), N, R, P);
}

/**
 * Known breached passwords (Have I Been Pwned, Pwned Passwords). Only the first 5 characters of the
 * password's SHA-1 leave the app; the matching is done here. If the service can't answer, the
 * password is not accepted: the rule is "checked", not "checked when convenient".
 */
export async function breachProblem(pw: string): Promise<PasswordProblem | null> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(normal(pw))));
  const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  const prefix = hex.slice(0, 5), rest = hex.slice(5);
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
        headers: { "Add-Padding": "true", "User-Agent": "password-check" },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) { await res.body?.cancel(); continue; }
      const hit = (await res.text()).split(/\r?\n/).find((l) => l.startsWith(rest + ":"));
      return hit && Number(hit.slice(rest.length + 1)) > 0 ? "password_breached" : null; // padding rows have a count of 0
    } catch {
      /* one more try */
    }
  }
  return "password_check_unavailable";
}
