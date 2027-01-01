// The whole app's front door, checked in one place so a new route or Salesforce class can't be left open by accident:
// every address refuses a stranger, a member's sign-in opens nothing for staff (or the other way round), and every
// Salesforce class the app calls is given to the right role.
import { env as real } from "cloudflare:test";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../worker/index";
import { createSession } from "../worker/session";
import type { Env, Vars } from "../worker/types";
import { call, cookieFrom, makeEnv } from "./helpers";
import { Browser, SF_SERVICE } from "./member-helpers";

const LOCAL = "http://localhost:5173";

/** The only addresses that answer someone who isn't signed in: signing in itself, for staff, members and agents. */
const OPEN = new Set([
  "GET /auth/login", "GET /auth/callback", "POST /api/logout",
  "POST /api/member/signin", "POST /api/member/code", "POST /api/member/code/resend", "POST /api/member/reset", "POST /api/member/reset/finish",
  "POST /api/member/join", "POST /api/member/join/resend", "POST /api/member/signout", "GET /api/member/bot-check",
  "POST /api/member/passkey/start", "POST /api/member/passkey/finish",
  "GET /api/member/signup", "POST /api/member/signup/start", "POST /api/member/signup/finish",
  "GET /.well-known/oauth-protected-resource", "GET /.well-known/oauth-protected-resource/mcp", "GET /.well-known/oauth-authorization-server",
  "POST /oauth/register", "GET /oauth/authorize", "POST /oauth/token", "POST /oauth/revoke",
]);

const ROUTES = [...new Set(app.routes.filter((r) => r.method !== "ALL" && !r.path.includes("*")).map((r) => `${r.method} ${r.path}`))];
const isMember = (route: string) => / \/api\/member(\/|$)/.test(route);
/** A real-looking address for a route: "1" for a week or a number, a made-up record otherwise. */
const address = (path: string) => path.replace(/:(\w+)(\{[^}]*\})?\??/g, (_m, name: string) => (/^(n|week)$/.test(name) ? "1" : "003SAMPLE0000001"));

/** Sent away: refused, 404 ("off", or hidden from whoever asked), or shown the sign-in page. */
const refused = (res: Response) => [401, 403, 404].includes(res.status) || (res.status === 302 && /^\/login(\?|$)/.test(res.headers.get("location") ?? ""));

async function knock(route: string, env = makeEnv(), base = "https://app.test", cookie?: string): Promise<Response> {
  const [method, path] = route.split(" ");
  const body = method === "GET" ? undefined : "{}";
  return call(env, base + address(path), { method, body, write: method !== "GET", cookie });
}
/** The routes that didn't refuse. */
async function letIn(routes: string[], ...how: [ReturnType<typeof makeEnv>?, string?, string?]): Promise<string[]> {
  const out: string[] = [];
  for (const r of routes) {
    const res = await knock(r, ...how);
    if (!refused(res)) out.push(`${res.status} ${r}`);
  }
  return out;
}

describe("every address in the app", () => {
  it("refuses a stranger, except to sign in", async () => {
    expect(ROUTES.length).toBeGreaterThan(200);
    expect(await letIn(ROUTES.filter((r) => !OPEN.has(r)))).toEqual([]);
  });

  it("opens nothing for staff to a signed-in member", async () => {
    const env = makeEnv({ DEV_MOCK: "1" }), m = new Browser(env, LOCAL);
    expect((await m.go("/api/member/sample")).status).toBe(302);
    expect((await m.go("/api/member/session")).status).toBe(200);
    const open: string[] = [];
    for (const r of ROUTES.filter((x) => !OPEN.has(x) && !isMember(x))) {
      const [method, path] = r.split(" ");
      const res = await m.go(address(path), method === "GET" ? {} : { method, body: {} });
      if (!refused(res)) open.push(`${res.status} ${r}`);
    }
    expect(open).toEqual([]);
  });

  it("opens nothing for members to signed-in staff", async () => {
    const env = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(env, `${LOCAL}/auth/login?return=/`));
    expect((await call(env, `${LOCAL}/api/session`, { cookie })).status).toBe(200);
    // The sample sign-ins are for this computer only.
    expect(await letIn(ROUTES.filter((x) => !OPEN.has(x) && isMember(x) && !x.includes("/sample")), env, LOCAL, cookie)).toEqual([]);
  });
});

/**
 * Staff addresses that answer although Salesforce refused, each with why that is all right. A new one here needs the same: who is signed in, or
 * nothing about WCF's work. Anything the app keeps itself (D1, R2, another service) asks first who this is: onlyFor or trackNow in worker/my-track.ts.
 */
const OWN_ANSWER = new Set([
  "GET /api/session",                 // who is signed in
  "POST /api/tools/since/seen",       // when they were last here
  "GET /api/dog-lessons",             // which 3D lessons there are: no person, no record
  "GET /api/app-events", "GET /api/event-signups", "GET /api/website-events",   // "you don't have this", with nothing in it
]);

describe("someone with a staff sign-in that opens nothing", () => {
  const APP = "https://app.test", STAFF = ROUTES.filter((r) => / \/api\//.test(r) && !isMember(r) && r !== "POST /api/logout");
  /** me: what Salesforce says about who they are. Everything else it refuses. */
  async function signedIn(me: () => Response) {
    const env = makeEnv({ DEV_MOCK: "0", ...SF_SERVICE, DOG_FOOD: "1", SOCIAL_INBOX: "1", ZOOM_IN_APP: "1", WC_URL: "https://shop.example.org", SHOP_ORDERS_KEY: "k" });
    const door = new Hono<{ Bindings: Env; Variables: Vars }>();
    door.get("/in", async (c) => {
      await createSession(c, { sfUserId: "005WK000000TEST1AA", sfOrgId: "00DWK000000TEST1AA", displayName: "Nobody Much", instanceUrl: "https://t.my.salesforce.com", accessToken: "a", refreshToken: null, returnTo: "/" } as Parameters<typeof createSession>[1]);
      return c.text("in");
    });
    const cookie = cookieFrom(await door.request(`${APP}/in`, {}, env));
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (u.pathname.endsWith("/wcfapp/v1/me")) return me();
      return new Response(JSON.stringify({ error: "forbidden" }), { status: u.hostname === "t.my.salesforce.com" ? 403 : 503, headers: { "content-type": "application/json" } });
    });
    return (r: string) => knock(r, env, APP, cookie);
  }
  /** One sign-up and one interest form wait, and one person had every reminder: the app's own lists have something to give away. */
  async function waiting() {
    await real.DB.exec("DELETE FROM member_invites");
    const add = (id: string, source: string, status: string, end: string | null) => real.DB.prepare("INSERT INTO member_invites (id, contact_id, email_mac, status, source, reason, created_at, reminders_end) VALUES (?, ?, ?, ?, ?, 'same_email', 1, ?)").bind(id.repeat(43), `003WK00000${id.repeat(5)}AAA`, id, status, source, end).run();
    await add("a", "signup", "review", null);
    await add("b", "form", "review", null);
    await add("c", "staff", "sent", "limit");
  }
  afterEach(async () => { vi.restoreAllMocks(); await real.DB.exec("DELETE FROM member_invites"); });
  const no = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("gets nothing from any address, whatever the app keeps itself", async () => {
    await waiting();
    const ask = await signedIn(() => no({ error: "forbidden" }, 403));
    expect(STAFF.length).toBeGreaterThan(400);
    const gave = (await Promise.all(STAFF.map(async (r) => { const res = await ask(r); return res.status < 400 ? r : null; }))).filter((r) => r !== null);
    expect(gave.filter((r) => !OWN_ANSWER.has(r))).toEqual([]);
  }, 60_000);

  it("who only runs classes settles no accounts and merges nobody", async () => {
    await waiting();
    const ask = await signedIn(() => no({ track: "facilitator", roles: [], flags: false }, 200));
    for (const r of ["GET /api/accounts/review", "GET /api/accounts/to-call", "GET /api/merge/person/:id", "POST /api/merge/ask"]) expect([r, (await ask(r)).status]).toEqual([r, 403]);
    expect((await ask(`POST /api/accounts/review/${"a".repeat(43)}/close`)).status).toBe(403);
    expect((await real.DB.prepare("SELECT COUNT(*) AS n FROM member_invites WHERE status = 'review'").first<{ n: number }>())!.n).toBe(2);
  });

  it("sees only sign-ups to approve on another program's track, and can't close an interest form", async () => {
    await waiting();
    const ask = await signedIn(() => no({ track: "k9", roles: [], flags: false }, 200));
    const list = await (await ask("GET /api/accounts/review")).json<{ count: number; signups: number; rows: { from: string }[] }>();
    expect([list.count, list.signups, list.rows.map((r) => r.from)]).toEqual([1, 1, ["signup"]]);
    expect((await ask(`POST /api/accounts/review/${"b".repeat(43)}/close`)).status).toBe(404);
    expect((await ask(`POST /api/accounts/review/${"a".repeat(43)}/close`)).status).toBe(200);
  });
});

describe("every Salesforce class the app calls", () => {
  const classes = import.meta.glob("../salesforce/classes/*.cls", { query: "?raw", import: "default", eager: true });
  const sets = import.meta.glob("../salesforce/permissionsets/*.permissionset-meta.xml", { query: "?raw", import: "default", eager: true });
  const name = (file: string) => /([^/]+?)\.(cls|permissionset-meta\.xml)$/.exec(file)![1];
  const rest = Object.entries(classes).filter(([, src]) => src.includes("@RestResource")).map(([file, src]) => ({ cls: name(file), shares: !/global without sharing class/.test(src) }));
  const givenBy = (cls: string) => Object.entries(sets)
    .filter(([, xml]) => new RegExp(`<apexClass>${cls}</apexClass>\\s*<enabled>true</enabled>`).test(xml)).map(([file]) => name(file)).sort();

  // The public site calls these two itself: Stripe its own, and WCF's website the group numbers on its results page.
  const SITE = ["WCF_PublicResults", "WCF_StripeWebhook"];

  it("is given to at least one role", () => {
    expect(rest.length).toBeGreaterThan(25);
    expect(rest.filter((c) => !SITE.includes(c.cls) && givenBy(c.cls).length === 0).map((c) => c.cls)).toEqual([]);
  });

  it("belongs to the app's own service sign-in alone when it reads past sharing rules", () => {
    for (const c of rest.filter((x) => !x.shares && !SITE.includes(x.cls))) {
      expect([c.cls, givenBy(c.cls)]).toEqual([c.cls, [c.cls === "WCF_ChatAlerts" ? "WCF_Alert_Service" : "WCF_Member_Service"]]);
    }
  });

  it("is for no role when the public site calls it, and the results page's class only answers: it takes nothing from whoever asks", () => {
    for (const cls of SITE) expect([cls, givenBy(cls)]).toEqual([cls, []]);
    const src = classes["../salesforce/classes/WCF_PublicResults.cls"] as string;
    expect(src.match(/@Http\w+/g)).toEqual(["@HttpGet"]);
    expect(src).not.toMatch(/RestContext\.request|\b(insert|update|upsert|delete)\s+\w|Database\.(insert|update|upsert|delete)/);
  });
});
