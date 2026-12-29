import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import worker from "../worker/index";
import type { Env } from "../worker/types";

export type TestEnv = Env;

const real = env as unknown as Env;
/** The flood counts as wrangler.jsonc sets them (worker/flood.ts), for a test that is about them: makeEnv({ ...FLOOD_COUNTS }). */
export const FLOOD_COUNTS = { NET_LIMIT: real.NET_LIMIT, DOOR_LIMIT: real.DOOR_LIMIT, DOOR_ALL_LIMIT: real.DOOR_ALL_LIMIT, PERSON_LIMIT: real.PERSON_LIMIT };

/**
 * A test's settings, without the PIN screen or the flood counts unless the test passes them. Those counts last a minute by the clock and are
 * not in the test's database, and every test's browser comes from one made-up network. Left on, a whole file adds up to one
 * flood: a long file on a fast computer passed 3,000 calls in a minute and was turned away near its end (Dec 25 2026).
 */
export function makeEnv(over: Partial<Env> = {}): Env {
  return { ...real, NET_LIMIT: undefined, DOOR_LIMIT: undefined, DOOR_ALL_LIMIT: undefined, PERSON_LIMIT: undefined, STAFF_PROFILES: "0", ...over };
}

export async function call(
  e: Env,
  url: string,
  init: RequestInit & { cookie?: string; write?: boolean } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("Cookie", init.cookie);
  if (init.write) headers.set("X-WCF-App", "1");
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(url, { ...init, headers, redirect: "manual" }), e, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

export function cookieFrom(res: Response): string {
  const h = res.headers as unknown as { getSetCookie?: () => string[] };
  const all: string[] = h.getSetCookie ? h.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
  const c = all.find((x: string) => x.includes("wcf_session=") && !x.includes("Max-Age=0"));
  return c ? c.split(";")[0] : "";
}

const latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join("");
/** The words on a PDF made by worker/pdf-pages.ts, in the order they were drawn, and how many pages it has. */
export function pdfWords(pdf: Uint8Array): { words: string; pages: number } {
  const all = latin1(pdf);
  const words = [...all.matchAll(/<([0-9a-f]*)> Tj/g)].map((m) => (m[1].match(/../g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16))).join("")).join(" ").replace(/\s+/g, " ");
  return { words, pages: (all.match(/\/Type \/Page\b(?!s)/g) ?? []).length };
}
