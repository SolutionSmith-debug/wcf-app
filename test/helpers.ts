import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import worker from "../worker/index";
import type { Env } from "../worker/types";

export type TestEnv = Env;

export function makeEnv(over: Partial<Env> = {}): Env {
  return { ...(env as unknown as Env), ...over };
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
