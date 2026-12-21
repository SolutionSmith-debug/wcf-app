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
