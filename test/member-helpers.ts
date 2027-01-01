import { vi } from "vitest";
import { call } from "./helpers";
import { PHOTO_PATH, testJpeg } from "./photo-fake";
import { readOutbox } from "../worker/mail";
import type { Env, OutboxMail } from "../worker/types";

export const APP = "https://app.warriorschoice.org";
export const GOOD_PW = "Quiet-river-lantern-42";
/** The photo every create-account form carries, as the page sends it. */
export const GOOD_PHOTO = btoa(String.fromCharCode(...testJpeg(480, 480)));
/** The Salesforce service user's settings: creating an account saves the photo there. */
export const SF_SERVICE = { SF_MEMBER_URL: "https://example--sandbox.sandbox.my.salesforce.com", SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" };
export const CONTACT_A = "003WK0000000AAAAAA";
export const CONTACT_B = "003WK0000000BBBBBB";
const BREACHED = "Password-password-1";

export const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
export async function sha1(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export interface Seen { url: string; method: string; auth: string | null; body: string | null }
/** What creating an account asks of Salesforce, for tests that don't answer for it themselves: a sign-in, and the photo saved. */
function joinFake(u: URL, init?: RequestInit): Response | undefined {
  if (u.href === `${SF_SERVICE.SF_MEMBER_URL}/services/oauth2/token`) return json({ access_token: "svc-1" });
  return u.pathname === `${PHOTO_PATH}photo` && init?.method === "POST" ? json({ contactId: u.searchParams.get("contact"), photo: true }) : undefined;
}
/** Stub the outside world: the breached-password list, plus whatever the test adds. */
export function outside(extra: (u: URL, init?: RequestInit) => Response | Promise<Response | undefined> | undefined = () => undefined, opts: { breachDown?: boolean } = {}): Seen[] {
  const seen: Seen[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    seen.push({ url: u.href, method: init?.method ?? "GET", auth: new Headers(init?.headers).get("Authorization"), body: typeof init?.body === "string" ? init.body : null });
    if (u.hostname === "api.pwnedpasswords.com") {
      if (opts.breachDown) return new Response("", { status: 503 });
      const bad = await sha1(BREACHED);
      return new Response(u.pathname.endsWith(bad.slice(0, 5)) ? `0000000000000000000000000000000000A:0\r\n${bad.slice(5)}:93` : "0000000000000000000000000000000000A:0");
    }
    // Who a staff member is, when a test doesn't say: leadership, on no track and with no role of its own.
    const r = (await extra(u, init)) ?? (u.pathname === "/services/apexrest/wcfapp/v1/me" ? json({ track: null, roles: [], flags: false }) : joinFake(u, init));
    if (!r) throw new Error("unexpected fetch " + u.href);
    return r;
  });
  return seen;
}
export { BREACHED };

/** A browser: keeps its cookies between calls. */
export class Browser {
  jar = new Map<string, string>();
  /** ua: the browser's User-Agent, for the signed-in devices list. */
  constructor(private e: Env, private base = APP, private ip = "203.0.113.7", private ua?: string) {}
  async go(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; write?: boolean } = {}): Promise<Response> {
    const method = init.method ?? (init.body === undefined ? "GET" : "POST");
    const res = await call(this.e, this.base + path, {
      method, write: init.write ?? method !== "GET",
      cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") || undefined,
      headers: { "CF-Connecting-IP": this.ip, ...(this.ua ? { "User-Agent": this.ua } : {}), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    for (const line of (res.headers as unknown as { getSetCookie(): string[] }).getSetCookie()) {
      const [pair, ...attrs] = line.split("; ");
      const eq = pair.indexOf("=");
      if (attrs.includes("Max-Age=0")) this.jar.delete(pair.slice(0, eq));
      else this.jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return res;
  }
  async post(path: string, body: unknown = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const r = await this.go(path, { method: "POST", body });
    return { status: r.status, body: await r.json<Record<string, unknown>>() };
  }
}

export const mails = (e: Env): Promise<OutboxMail[]> => readOutbox(e);
export async function lastCode(e: Env, to: string): Promise<string> {
  const m = (await readOutbox(e)).find((x) => x.to === to);
  const code = /Your code: (\d{6})/.exec(m?.text ?? "")?.[1];
  if (!code) throw new Error("no code email to " + to);
  return code;
}
/** A 6-digit code that is certainly not this one. */
export const notCode = (code: string, n = 1) => String((Number(code) + n) % 1_000_000).padStart(6, "0");
