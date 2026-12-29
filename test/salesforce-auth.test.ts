import { env } from "cloudflare:test";
import { describe, it, expect, vi, afterEach } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { forgetMyTrack } from "../worker/my-track";
import { now } from "../worker/session";

const BASE = "https://app.warriorschoice.org";
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000TEST1AA";
const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

type Route = (url: string, init?: RequestInit) => Response | undefined;
function stubFetch(route: Route) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const r = route(url, init);
    if (!r) throw new Error("unexpected fetch " + url);
    return r;
  });
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

const usedRefresh = new Set<number>();
function salesforce(opts: { org?: string; apexStatus?: number[]; admin?: boolean; roles?: string[] } = {}) {
  usedRefresh.clear();
  const apexStatuses = [...(opts.apexStatus ?? [200])];
  const seen: { url: string; auth: string | null; body?: string }[] = [];
  const spy = stubFetch((url, init) => {
    const auth = new Headers(init?.headers).get("Authorization");
    seen.push({ url, auth, body: typeof init?.body === "string" ? init.body : undefined });
    if (url === "https://test.salesforce.com/services/oauth2/token") {
      const p = new URLSearchParams(String(init?.body));
      if (p.get("grant_type") === "refresh_token") {
        // Rotating refresh tokens, like a Salesforce External Client App: each refresh token works once.
        const n = Number(/^refresh-(\d+)$/.exec(p.get("refresh_token") ?? "")?.[1] ?? 0);
        if (!n || usedRefresh.has(n)) return json({ error: "invalid_grant" }, 400);
        usedRefresh.add(n);
        return json({ access_token: `access-${n + 1}`, refresh_token: `refresh-${n + 1}` });
      }
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: "https://example--sandbox.sandbox.my.salesforce.com", id: `https://test.salesforce.com/id/${opts.org ?? ORG}/${USER}` });
    }
    if (url.startsWith("https://test.salesforce.com/id/")) {
      return json({ user_id: USER, organization_id: opts.org ?? ORG, display_name: "Pat Staff", email: "pat@example.org", active: true });
    }
    if (url === "https://test.salesforce.com/services/oauth2/revoke") return new Response("", { status: 200 });
    if (url.startsWith("https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/home")) {
      const st = apexStatuses.length > 1 ? apexStatuses.shift()! : apexStatuses[0];
      if (st !== 200) return json([{ errorCode: "X" }], st);
      return json({ asOf: "2026-12-20T00:00:00Z", tiles: [{ key: "risk", label: "High-risk", count: 3, hint: "h", filter: "risk", secret: "leak" }], work: [], extra: "leak" });
    }
    if (url === "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/me") {
      return opts.roles ? json({ track: null, roles: opts.roles, flags: false }) : json([{ errorCode: "X" }], 500);
    }
    if (url === "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/systems") {
      return json({ asOf: "2026-12-21T00:00:00Z", admin: opts.admin === true, formErrors: { available: true, rows: [{ id: "a0WWK000000TEST1AA", ref: "FERR-1", rawBody: "leak" }] },
        failedJobs: { available: true, rows: [] }, scheduledJobs: { available: true, rows: [] }, appLog: [{ action: "forged" }] });
    }
    if (url.startsWith("https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/summary")) {
      return json({ asOf: "2026-12-21T00:00:00Z", program: "forged", days: 99, since: "2026-12-20", orphanFiles: null, skills: null,
        waiting: { available: true, rows: [{ outreachId: "a0XWK000000TEST1AA", ref: "OUT-1", reason: "Website Inquiry", name: "A Lead", leadId: "00QWK000000TEST1AA",
          leadUrl: "https://evil.example", details: "d".repeat(400), Log__c: "leak", score: 27, open: true, days: 2 }] },
        received: { available: false, rows: [{ name: "leak" }] } });
    }
    if (url === "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/people" && init?.method === "POST") {
      return json({ asOf: "x", query: (JSON.parse(String(init.body)) as { q: string }).q, people: [{ id: "003WK000000TEST1AA", name: "A Person", email: null, mobile: "leak" }] });
    }
    if (url === "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/staff") {
      return json({ staff: [{ id: USER, name: "Pat Staff", me: true, email: "leak@example.org" }, { id: "<script>", name: "Bad" }] });
    }
    if (url === "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/assign" && init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as { id: string; userId: string | null };
      return json({ ok: true, item: { id: b.id, ref: "OUT-1", reason: "New Interest", track: "resiliency", status: "Pending Outreach", priority: 2, personName: "A Person", assignedToId: b.userId, assignedToName: "Pat Staff", mine: true, followUpOn: "not-a-date", secret: "leak" } });
    }
    if (url === "https://example--sandbox.sandbox.my.salesforce.com/services/apexrest/wcfapp/v1/followup" && init?.method === "POST") {
      return json([{ errorCode: "bad_date" }], 400);
    }
    return undefined;
  });
  return { spy, seen };
}

async function fullSignIn(): Promise<string> {
  const start = await call(e, `${BASE}/auth/login?return=/work`);
  expect(start.status).toBe(302);
  const loc = new URL(start.headers.get("location")!);
  expect(loc.origin).toBe("https://test.salesforce.com");
  expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
  expect(loc.searchParams.get("redirect_uri")).toBe(`${BASE}/auth/callback`);
  const state = loc.searchParams.get("state")!;
  const cb = await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`);
  expect(cb.status).toBe(302);
  expect(cb.headers.get("location")).toBe("/work");
  const ck = cookieFrom(cb);
  expect(ck.startsWith("__Host-wcf_session=")).toBe(true);
  return ck;
}

afterEach(() => vi.restoreAllMocks());

describe("Log in with Salesforce", () => {
  it("signs in with PKCE, stores tokens encrypted, and calls Apex as the user", async () => {
    const { seen } = salesforce();
    const ck = await fullSignIn();

    const row = await env.DB.prepare("SELECT access_enc, refresh_enc, sf_user_id FROM sessions WHERE sf_user_id = ?").bind(USER).first<{ access_enc: string; refresh_enc: string }>();
    expect(row).not.toBeNull();
    expect(row!.access_enc).not.toContain("access-1");
    expect(row!.refresh_enc).not.toContain("refresh-1");

    const tokenCall = seen.find((s) => s.url.endsWith("/services/oauth2/token"));
    expect(new URLSearchParams(tokenCall!.body).get("code_verifier")?.length).toBeGreaterThanOrEqual(43);

    const home = await call(e, `${BASE}/api/home`, { cookie: ck });
    expect(home.status).toBe(200);
    const body = await home.json<Record<string, unknown>>();
    expect(body.extra).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("leak");
    const apexCall = seen.find((s) => s.url.includes("/apexrest/wcfapp/v1/home"));
    expect(apexCall!.auth).toBe("Bearer access-1");
  });

  it("rejects a replayed or unknown state", async () => {
    salesforce();
    const start = await call(e, `${BASE}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const first = await call(e, `${BASE}/auth/callback?code=abc&state=${state}`);
    expect(first.headers.get("location")).toBe("/");
    const replay = await call(e, `${BASE}/auth/callback?code=abc&state=${state}`);
    expect(replay.headers.get("location")).toBe("/login?error=expired");
    const forged = await call(e, `${BASE}/auth/callback?code=abc&state=nope`);
    expect(forged.headers.get("location")).toBe("/login?error=expired");
  });

  it("refuses a sign-in from another Salesforce org", async () => {
    salesforce({ org: "00DOTHERORG0000AAA" });
    const start = await call(e, `${BASE}/auth/login`);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const cb = await call(e, `${BASE}/auth/callback?code=abc&state=${state}`);
    expect(cb.headers.get("location")).toBe("/login?error=org");
    expect(cookieFrom(cb)).toBe("");
  });

  it("without WCF's org id, the member side's Salesforce address decides, and with neither nobody signs in", async () => {
    const other = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: undefined, SF_MEMBER_URL: "https://someone-else.my.salesforce.com" });
    const same = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: undefined, SF_MEMBER_URL: "https://Example--sandbox.sandbox.my.salesforce.com/" });
    const told = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: undefined, SF_MEMBER_URL: "" });
    salesforce({ admin: true });
    const signIn = async (on: typeof e) => {
      const start = await call(on, `${BASE}/auth/login`);
      return call(on, `${BASE}/auth/callback?code=abc&state=${new URL(start.headers.get("location")!).searchParams.get("state")!}`);
    };
    const refused = await signIn(other);
    expect(refused.headers.get("location")).toBe("/login?error=org");
    expect(cookieFrom(refused)).toBe("");
    expect(cookieFrom(await signIn(same))).not.toBe("");
    expect((await call(told, `${BASE}/auth/login`)).status).toBe(503);
  });

  it("never redirects off-site after sign-in", async () => {
    salesforce();
    for (const evil of ["//evil.example", "https://evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\t\\evil.example", "/x\\y", "/a b"]) {
      const start = await call(e, `${BASE}/auth/login?return=${encodeURIComponent(evil)}`);
      const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
      const cb = await call(e, `${BASE}/auth/callback?code=abc&state=${state}`);
      expect(cb.headers.get("location")).toBe("/");
    }
  });

  it("after a quiet sign-out only the person whose page it was comes back to it", async () => {
    salesforce();
    const mine = (await (await call(e, `${BASE}/api/session`, { cookie: await fullSignIn() })).json<{ page: string }>()).page;
    expect(mine).toMatch(/^[0-9a-f]{32}$/);
    const lands = async (whose: string, path = "/person/003WK000000TEST1AA?tab=a") => {
      const start = await call(e, `${BASE}/auth/login?return=${encodeURIComponent(path)}&for=${encodeURIComponent(whose)}`);
      return (await call(e, `${BASE}/auth/callback?code=abc&state=${new URL(start.headers.get("location")!).searchParams.get("state")!}`)).headers.get("location");
    };
    expect(await lands(mine)).toBe("/person/003WK000000TEST1AA?tab=a");
    expect(await lands("0".repeat(32))).toBe("/");
    for (const bad of ["", "x", `${mine} `, mine.toUpperCase() + "0"]) expect(await lands(bad), bad).toBe("/");
    for (const evil of ["//evil.example", "https://evil.example", "/a b"]) expect(await lands(mine, evil)).toBe("/");
  });

  it("refreshes an expired access token once, then signs out if Salesforce refuses", async () => {
    const { seen } = salesforce({ apexStatus: [401, 200] });
    const ck = await fullSignIn();
    const ok = await call(e, `${BASE}/api/home`, { cookie: ck });
    expect(ok.status).toBe(200);
    expect(seen.filter((s) => s.url.includes("/apexrest/")).map((s) => s.auth)).toEqual(["Bearer access-1", "Bearer access-2"]);

    vi.restoreAllMocks();
    salesforce({ apexStatus: [401] });
    // refresh succeeds but Apex still 401 -> session ends
    const dead = await call(e, `${BASE}/api/home`, { cookie: ck });
    expect(dead.status).toBe(401);
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(401);
  });

  it("stores the rotated refresh token so the next refresh still works", async () => {
    const { seen } = salesforce({ apexStatus: [401, 200, 401, 200] });
    const ck = await fullSignIn();
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(200);
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(200);
    const refreshes = seen
      .filter((x) => x.url.endsWith("/services/oauth2/token") && x.body?.includes("grant_type=refresh_token"))
      .map((x) => new URLSearchParams(x.body).get("refresh_token"));
    expect(refreshes).toEqual(["refresh-1", "refresh-2"]);
    expect(seen.filter((x) => x.url.includes("/apexrest/")).map((x) => x.auth).at(-1)).toBe("Bearer access-3");
    const row = await env.DB.prepare("SELECT refresh_enc FROM sessions WHERE sf_user_id = ?").bind(USER).first<{ refresh_enc: string }>();
    expect(row!.refresh_enc).not.toContain("refresh-");
  });

  /** Salesforce where access-1 has ended. renew() answers for the token renewal. */
  function ended(renew: () => Response) {
    let renewals = 0;
    stubFetch((url, init) => {
      if (url.endsWith("/services/oauth2/token")) {
        renewals++;
        return renew();
      }
      if (new Headers(init?.headers).get("Authorization") !== "Bearer access-2") return json([{ errorCode: "INVALID_SESSION_ID" }], 401);
      return json({ asOf: "x", tiles: [], work: [] });
    });
    return () => renewals;
  }

  it("a page whose calls all find the token ended renews it once, and nobody is signed out", async () => {
    salesforce();
    const ck = await fullSignIn();
    vi.restoreAllMocks();
    // Each refresh token works once: a second try is refused, as Salesforce does.
    let used = false;
    const renewals = ended(() => {
      if (used) return json({ error: "invalid_grant" }, 400);
      used = true;
      return json({ access_token: "access-2", refresh_token: "refresh-2" });
    });
    const all = await Promise.all(Array.from({ length: 12 }, () => call(e, `${BASE}/api/home`, { cookie: ck })));
    expect(all.map((r) => r.status)).toEqual(Array(12).fill(200));
    expect(renewals()).toBe(1);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM app_state WHERE key LIKE 'refresh:%'").first<{ n: number }>())!.n).toBe(0);
  });

  it("trouble that passes says so and keeps the sign-in; a refusal ends it", async () => {
    salesforce();
    const ck = await fullSignIn();
    for (const busy of [json({ error: "server_error" }, 503), json({ error: "temporarily_unavailable" }, 400)]) {
      vi.restoreAllMocks();
      ended(() => busy);
      const r = await call(e, `${BASE}/api/home`, { cookie: ck });
      expect([r.status, await r.json()]).toEqual([502, { error: "salesforce_unavailable" }]);
    }
    vi.restoreAllMocks();
    ended(() => json({ error: "invalid_grant" }, 400));
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(401);
    vi.restoreAllMocks();
    salesforce();
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(401);
  });

  it("Salesforce out of calls for the day is trouble, not a missing permission", async () => {
    salesforce();
    const ck = await fullSignIn();
    vi.restoreAllMocks();
    stubFetch(() => json([{ errorCode: "REQUEST_LIMIT_EXCEEDED", message: "TotalRequests Limit exceeded." }], 403));
    const r = await call(e, `${BASE}/api/home`, { cookie: ck });
    expect([r.status, await r.json()]).toEqual([502, { error: "salesforce_unavailable" }]);
  });

  it("a sign-in that can't be read just now isn't ended", async () => {
    salesforce();
    const ck = await fullSignIn();
    const broken = { ...e, DB: { ...env.DB, prepare: () => { throw new Error("D1 down"); } } as unknown as D1Database };
    const r = await call(broken, `${BASE}/api/home`, { cookie: ck });
    expect([r.status, r.headers.get("set-cookie")]).toEqual([503, null]);
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(200);
  });

  it("maps Salesforce 403 to forbidden without ending the session", async () => {
    salesforce({ apexStatus: [403] });
    const ck = await fullSignIn();
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(403);
    vi.restoreAllMocks();
    salesforce();
    expect((await call(e, `${BASE}/api/home`, { cookie: ck })).status).toBe(200);
  });

  it("expires idle sessions", async () => {
    salesforce();
    const ck = await fullSignIn();
    await env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE sf_user_id = ?").bind(now() - 31 * 60, USER).run();
    const r = await call(e, `${BASE}/api/home`, { cookie: ck });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "idle" });
  });

  it("writes an audit row for each sign-in without tokens", async () => {
    salesforce();
    await fullSignIn();
    const rows = await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'login' AND sf_user_id = ?").bind(USER).all();
    expect(rows.results.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows.results)).not.toContain("access-1");
  });

  it("keeps only the staff details it needs (no email stored or returned)", async () => {
    salesforce();
    const ck = await fullSignIn();
    const row = await env.DB.prepare("SELECT * FROM sessions WHERE sf_user_id = ?").bind(USER).first<Record<string, unknown>>();
    expect(Object.keys(row!).sort()).toEqual(
      ["access_enc", "created_at", "display_name", "id_hash", "instance_url", "last_seen_at", "profile_id", "profile_name", "refresh_enc", "return_to", "sf_org_id", "sf_user_id", "since_at"],
    );
    // "Since you were last here": a user Id and a time, nothing else.
    const visit = await env.DB.prepare("SELECT * FROM staff_visits WHERE sf_user_id = ?").bind(USER).first<Record<string, unknown>>();
    expect(Object.keys(visit!).sort()).toEqual(["last_seen_at", "sf_user_id"]);
    expect(JSON.stringify(row)).not.toContain("pat@example.org");
    const me = await call(e, `${BASE}/api/session`, { cookie: ck });
    expect(JSON.stringify(await me.json())).not.toContain("pat@example.org");
  });

  it("assign, staff and follow-up go to Salesforce as the user and are re-shaped", async () => {
    const { seen } = salesforce();
    const ck = await fullSignIn();
    const staff = await call(e, `${BASE}/api/staff`, { cookie: ck });
    expect(await staff.json()).toEqual({ staff: [{ id: USER, name: "Pat Staff", me: true, responder: false, role: null, track: null }] });

    const r = await call(e, `${BASE}/api/assign/a1eWK000000TEST1AA`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ userId: USER }) });
    expect(r.status).toBe(200);
    const item = (await r.json<{ item: Record<string, unknown> }>()).item;
    expect(item.secret).toBeUndefined();
    expect(item).toMatchObject({ assignedToId: USER, mine: true, followUpOn: null });
    const sent = seen.find((x) => x.url.endsWith("/wcfapp/v1/assign"))!;
    expect(sent.auth).toBe("Bearer access-1");
    expect(JSON.parse(sent.body!)).toEqual({ id: "a1eWK000000TEST1AA", userId: USER });

    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const f = await call(e, `${BASE}/api/followup/a1eWK000000TEST1AA`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ date: future }) });
    expect(f.status).toBe(400);

    const rows = await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action IN ('outreach.assign','outreach.followup') AND sf_user_id = ? ORDER BY id").bind(USER).all<{ action: string; outcome: string; detail: string }>();
    expect(rows.results.map((x) => `${x.action}:${x.outcome}:${x.detail}`)).toEqual(["outreach.assign:ok:claimed", "outreach.followup:error:bad_request"]);
  });

  it("shows the app's activity log only to Salesforce admins, and never trusts one sent by Salesforce", async () => {
    salesforce({ admin: false });
    const ck = await fullSignIn();
    const plain = await (await call(e, `${BASE}/api/systems`, { cookie: ck })).json<Record<string, unknown>>();
    expect(plain.admin).toBe(false);
    expect(plain.appLog).toBeNull();
    expect(plain.failedJobs).toBeNull();
    expect(JSON.stringify(plain)).not.toContain("leak");
    vi.restoreAllMocks();

    salesforce({ admin: true });
    const ck2 = await fullSignIn();
    const admin = await (await call(e, `${BASE}/api/systems`, { cookie: ck2 })).json<{ appLog: { action: string }[] }>();
    expect(admin.appLog.length).toBeGreaterThan(0);
    expect(admin.appLog.some((r) => r.action === "forged")).toBe(false);
    expect(admin.appLog.some((r) => r.action === "login")).toBe(true);
  });

  it("keeps who reported a post or message in the log, and shows it to community moderators only", async () => {
    const REPORTER = "003WK00000REPRTAAA", OTHER = "003WK00000OTHERAAA";
    const add = (action: string, detail: string, record: string) => env.DB.prepare("INSERT INTO audit_log (at, sf_user_id, actor_name, action, record_id, outcome, detail) VALUES (?, 'member', 'Member', ?, ?, 'ok', ?)").bind(now(), action, record, detail).run();
    await add("member.forum", "report", REPORTER);
    await add("member.messages", "report", REPORTER);
    await add("member.forum", "post", OTHER);
    const look = async (roles?: string[]) => {
      forgetMyTrack(USER);
      salesforce({ admin: true, roles });
      const r = await (await call(e, `${BASE}/api/systems`, { cookie: await fullSignIn() })).json<{ appLog: { action: string; detail: string; recordId: string | null }[] }>();
      vi.restoreAllMocks();
      return r.appLog.filter((x) => x.action.startsWith("member.")).map((x) => `${x.action} ${x.detail} ${x.recordId}`).sort();
    };
    const without = ["member.forum post " + OTHER, "member.forum report null", "member.messages report null"];
    // A Salesforce admin, a super admin and someone Salesforce can't answer for read that there was a report, not whose.
    expect(await look([])).toEqual(without);
    expect(await look(["WCF_Super_Admin", "WCF_Spending_Admin"])).toEqual(without);
    expect(await look()).toEqual(without);
    expect(await look(["WCF_Community_Moderator"])).toEqual(["member.forum post " + OTHER, `member.forum report ${REPORTER}`, `member.messages report ${REPORTER}`]);
    // It stays in the log either way.
    expect((await env.DB.prepare("SELECT record_id FROM audit_log WHERE detail = 'report'").all<{ record_id: string }>()).results.map((x) => x.record_id)).toEqual([REPORTER, REPORTER]);
  });

  it("asks Salesforce for one summary as the user and re-shapes it", async () => {
    const { seen } = salesforce();
    const ck = await fullSignIn();
    const r = await call(e, `${BASE}/api/summary/community?days=7`, { cookie: ck });
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(text).not.toMatch(/leak|evil|score|27/);
    const d = JSON.parse(text) as { program: string; days: number; orphanFiles: null; waiting: { count: number; rows: { leadUrl: string; details: string; personId: null }[] }; received: { available: boolean; rows: unknown[] } };
    expect(d).toMatchObject({ program: "community", days: 7, orphanFiles: null, received: { available: false, rows: [] } });
    expect(d.waiting.rows[0]).toMatchObject({ personId: null, leadUrl: "https://example--sandbox.sandbox.my.salesforce.com/lightning/r/Lead/00QWK000000TEST1AA/view" });
    expect(d.waiting.rows[0].details.length).toBe(300);
    const asked = seen.find((x) => x.url.includes("/summary"))!;
    expect(asked.auth).toBe("Bearer access-1");
    expect(new URL(asked.url).search).toBe("?program=community&days=7");
  });

  it("keeps the search text out of every address, both to the app and to Salesforce, and re-shapes the results", async () => {
    const { seen } = salesforce();
    const ck = await fullSignIn();
    const r = await call(e, `${BASE}/api/people`, { method: "POST", cookie: ck, write: true, body: JSON.stringify({ q: "o'brien & co" }) });
    expect(r.status).toBe(200);
    const body = await r.json<{ people: Record<string, unknown>[] }>();
    expect(body.people[0]).toEqual({ id: "003WK000000TEST1AA", name: "A Person", email: null, place: null, status: null, by: "name", phone: null });
    const sent = seen.find((x) => x.url.includes("/wcfapp/v1/people"))!;
    expect(sent.url.endsWith("/wcfapp/v1/people")).toBe(true); // nothing in the address
    expect(JSON.parse(sent.body!)).toEqual({ q: "o'brien & co" });
  });
});
