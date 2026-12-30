// Staff members' own AI agents (MCP): the sign-in a staff member approves, the agent's keys, and what the dashboard
// tools hand over. Salesforce is faked; the rules checked here are the Worker's own: only a staff member Salesforce
// allows, only from the browser that started it, as that same Salesforce user; keys that work once; and never scores,
// safety follow-ups or safety roles, whoever the agent works for.
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";

const BASE = "https://app.warriorschoice.org";
const MCP = `${BASE}/mcp`;
const ORG = "00DWK000000TEST1AA";
const USER = "005WK000000AGNT1AA";
const OTHER_USER = "005WK000000AGNT2AA";
const INSTANCE = "https://example--sandbox.sandbox.my.salesforce.com";
const SF = `${INSTANCE}/services/apexrest/wcfapp/v1`;
const PERSON = "003WK000001AGNTAAA";
const RISK_ITEM = "a0XWK000001RISKAAA";
const OPEN_ITEM = "a0XWK000002OPENAAA";
const REDIRECT = "https://agent.example.com/callback";
const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, AGENTS: "1" });

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

const item = (id: string, reason: string, personName = "Ann Example") => ({
  id, ref: "OUT-1", reason, track: "resiliency", status: "Pending Outreach", priority: 2, personId: PERSON, personName,
  openedOn: "2026-12-20T00:00:00Z", ageDays: 1, overdue: false, nextAction: "Call", mine: false, phone: "(555) 010-0177", email: "row@example.org",
});

interface Fake { agents: boolean; identityUser: string; seen: { url: string; method: string; body: string | null }[]; cimd: unknown; more: number }

/** Salesforce (and an agent app's metadata document) as this test needs them. */
function salesforce(over: Partial<Fake> = {}): Fake {
  const f: Fake = { agents: true, identityUser: USER, seen: [], cimd: null, more: 0, ...over };
  let n = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const body = typeof init?.body === "string" ? init.body : null;
    f.seen.push({ url, method: init?.method ?? "GET", body });
    if (url === "https://test.salesforce.com/services/oauth2/token") {
      n++;
      return json({ access_token: `sf-access-${n}`, refresh_token: `sf-refresh-${n}`, instance_url: INSTANCE, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    }
    if (url === "https://test.salesforce.com/services/oauth2/revoke") return new Response("", { status: 200 });
    if (url.startsWith("https://test.salesforce.com/id/")) {
      // The browser sign-in is always USER; the agent's own sign-in may come back as someone else.
      const who = n >= 2 ? f.identityUser : USER;
      return json({ user_id: who, organization_id: ORG, display_name: who === USER ? "Sam Staff" : "Other Person", active: true });
    }
    if (url === `${SF}/me`) return json({ agents: f.agents });
    if (url === `${SF}/home`) {
      return json({
        asOf: "x", safety: { lead: "Lee Lead", deputy: "Dee Deputy", flags: true, scores: true },
        tiles: [{ key: "risk", label: "High-risk follow-ups", count: 1, hint: "", filter: "risk" }, { key: "interest", label: "New interest", count: 2, hint: "", filter: "interest" }],
        work: [item(RISK_ITEM, "High-Risk Result"), item(OPEN_ITEM, "New Interest"), item("a0XWK000003CHKAAAA", "Check-in Follow-up")],
      });
    }
    if (url.startsWith(`${SF}/work?`)) return json({ asOf: "x", more: f.more, items: [item(RISK_ITEM, "High-Risk Result"), item(OPEN_ITEM, "New Interest")] });
    if (url.startsWith(`${SF}/person?`)) {
      return json({
        asOf: "x", person: { id: PERSON, name: "Ann Example", email: "ann@example.org" }, canViewScores: true,
        tracks: [{ key: "resiliency", label: "Resiliency Program", current: "In a cohort", steps: [] }],
        outreach: [
          { id: RISK_ITEM, ref: "OUT-1", reason: "High-Risk Result", status: "Pending Outreach", log: ["flagged at baseline"], open: true },
          { id: OPEN_ITEM, ref: "OUT-2", reason: "New Interest", status: "Pending Outreach", log: ["opened"], open: true, memberNote: "why I want a call" },
        ],
      });
    }
    if (url === `${SF}/outreach` && init?.method === "POST") return json({ ok: true, item: { ...item(OPEN_ITEM, "New Interest"), status: "Contacted" } });
    if (url.startsWith(`${SF}/summary?`)) return json(summary());
    if (url === `${SF}/people` && init?.method === "POST") return json(OVERVIEWS.find_people);
    for (const [path, tool] of [["intake", "intake_overview"], ["resiliency", "resiliency_overview"], ["k9", "service_dog_overview"], ["staff", "list_staff"]] as const)
      if (url === `${SF}/${path}`) return json(OVERVIEWS[tool]);
    if (url === "https://agent.example.com/client.json") return json(f.cimd);
    throw new Error("unexpected fetch " + url);
  });
  return f;
}

/** What Salesforce sends for the tools that list people, with contact details, flags and scores no agent may have. */
const LEAK = { phone: "(555) 010-0199", email: "leak@example.org", flags: 3, flagged: true, score: 41, notes: "leak note" };
const PERSON_ROW = { personId: PERSON, name: "Lia Listed", status: "Intake Invited", date: "2026-12-20", days: 3, ...LEAK };
const block = (row: unknown) => ({ available: true, count: 1, rows: [row] });
const OVERVIEWS: Record<string, unknown> = {
  find_people: { asOf: "x", query: "lia", people: [{ id: PERSON, name: "Lia Listed", place: "Jupiter, FL", status: "Awaiting Cohort", by: "email", ...LEAK }] },
  intake_overview: { asOf: "x", recentDays: 14, newInterest: block(PERSON_ROW), invited: block(PERSON_ROW), awaitingCohort: block(PERSON_ROW), newIntake: block(PERSON_ROW), ...LEAK },
  resiliency_overview: {
    asOf: "x", available: true, rosters: true, checkins: true, riskAvailable: true, ratingsAvailable: true, riskNoCohort: [{ outreachId: RISK_ITEM, ref: "OUT-1", personId: PERSON, name: "Rae Risky", ...LEAK }],
    cohorts: [{ id: "a0YWK000001COHTAAA", name: "Sample Cohort", status: "Active", type: "Resiliency", start: "2026-12-01", end: null, capacity: 12, finished: false, enrolled: 1, lapsed: 0,
      people: [{ personId: PERSON, name: "Lia Listed", ...LEAK }], checkins: [], ratings: [], risk: [{ outreachId: RISK_ITEM, ref: "OUT-1", personId: PERSON, name: "Rae Risky" }], openRisk: 1, closedRisk: 1, ...LEAK }],
  },
  service_dog_overview: {
    asOf: "x", available: true, outreachAvailable: true, total: 1, stages: [{ stage: "Under review", count: 1, closed: false }],
    open: [{ id: "a0XWK000001K9APAAA", ref: "K9-1", personId: PERSON, name: "Lia Listed", stage: "Under review", submittedOn: "2026-12-01", daysWaiting: 19, feePaid: true, feeWaived: false, outreachStatus: null, owner: null, references: { total: 2, tried: 1, confirmed: 0, concern: 1 }, ...LEAK }],
  },
  list_staff: { staff: [{ id: USER, name: "Sam Staff", me: true, responder: true, role: "lead", track: "k9", ...LEAK }] },
};

/** A summary as Salesforce sends it, with one made-up person on every list that names people. One answer serves all three programs. */
function summary() {
  const who = { personId: PERSON, name: "Lia Listed", phone: "(555) 010-0188", email: "listed@example.org", label: "New", on: "2026-12-20", days: 3 };
  const followUp = { ...who, outreachId: OPEN_ITEM, ref: "OUT-2", reason: "New Interest", open: true };
  const dog = { id: "a0YWK000001DOGCAAA", dog: "Sample Dog", personId: PERSON, name: "Lia Listed", phone: "(555) 010-0188", email: "listed@example.org", checkIn: "3-Month", on: "2026-12-20", reminders: 1, flagged: true };
  const app = { id: "a0XWK000001K9APAAA", ref: "K9-1", personId: PERSON, name: "Lia Listed", stage: "Under review", submittedOn: "2026-12-01", days: 19, fee: "Paid", flags: 2, resiliency: "Completed", resiliencyDone: true, cohort: null };
  const signup = { id: "a0ZWK000001SIGNAAA", event: "Sample event", personId: PERSON, name: "Lia Listed", phone: "(555) 010-0188", email: "listed@example.org", status: "Confirmed", on: "2026-12-20" };
  const list = (row: unknown) => ({ available: true, rows: [row] });
  const none = { available: true, rows: [] };
  return {
    asOf: "x", since: "2026-12-17", updated: list(followUp), earlier: list(followUp), unreached: list(followUp), formErrors: none, orphanFiles: 0,
    risk: none, notContacted: list(followUp), newInterest: list(who), newIntake: list(who), invited: list(who), awaiting: list(who),
    current: none, past: none, checkins: none, changes: none, newlyLapsed: 0,
    newApps: list(app), waiting: list(followUp), open: list(app), stages: [],
    dogDone: list(dog), dogWaiting: list(dog), dogOverdue: list(dog), dogNotSent: list(dog), dogUpcoming: list(dog), dogReminderMax: 3,
    received: list(followUp), signups: list(signup), events: none, skills: null,
  };
}

function cookieNamed(res: Response, name: string): string {
  const h = res.headers as unknown as { getSetCookie?: () => string[] };
  const all: string[] = h.getSetCookie ? h.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
  const c = all.find((x) => x.startsWith(`${name}=`) && !x.includes("Max-Age=0"));
  return c ? c.split(";")[0] : "";
}

async function signIn(): Promise<string> {
  const start = await call(e, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(40)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}

async function register(redirect = REDIRECT, name = "Test Agent"): Promise<string> {
  const res = await call(e, `${BASE}/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: name, redirect_uris: [redirect] }) });
  expect(res.status).toBe(201);
  return (await res.json<{ client_id: string }>()).client_id;
}

/** Agent → browser → allow page → second Salesforce sign-in → code. Returns what the agent and browser hold. */
async function connect(opts: { write?: boolean; started?: boolean; clientId?: string; redirect?: string; scope?: string } = {}) {
  const clientId = opts.clientId ?? (await register(opts.redirect));
  const redirect = opts.redirect ?? REDIRECT;
  const { verifier, challenge } = await pkce();
  const staff = await signIn();
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256",
    state: "agent-state-1", scope: opts.scope ?? "dashboard.read offline_access", resource: MCP,
  });
  const auth = await call(e, `${BASE}/oauth/authorize?${q}`);
  expect(auth.status).toBe(302);
  const page = new URL(auth.headers.get("location")!, BASE);
  expect(page.pathname).toBe("/connect-agent");
  const requestId = page.searchParams.get("request")!;
  const browser = `${staff}; ${cookieNamed(auth, "__Host-wcf_agent")}`;
  const approve = await call(e, `${BASE}/api/agents/requests/${requestId}/approve`, { method: "POST", write: true, cookie: browser, body: JSON.stringify({ write: !!opts.write, started: opts.started ?? true }) });
  return { clientId, redirect, verifier, requestId, browser, staff, approve };
}

/** Finish the second Salesforce sign-in and trade the code for keys. */
async function keys(c: Awaited<ReturnType<typeof connect>>) {
  expect(c.approve.status).toBe(200);
  const next = new URL((await c.approve.json<{ next: string }>()).next);
  expect(next.origin).toBe("https://test.salesforce.com");
  const cb = await call(e, `${BASE}/auth/callback?code=agent-code&state=${encodeURIComponent(next.searchParams.get("state")!)}`, { cookie: c.browser });
  expect(cb.status).toBe(302);
  const back = new URL(cb.headers.get("location")!);
  expect(`${back.origin}${back.pathname}`).toBe(c.redirect);
  expect(back.searchParams.get("state")).toBe("agent-state-1");
  expect(back.searchParams.get("iss")).toBe(BASE);
  const code = back.searchParams.get("code")!;
  const tok = await token({ grant_type: "authorization_code", code, redirect_uri: c.redirect, client_id: c.clientId, code_verifier: c.verifier, resource: MCP });
  expect(tok.status).toBe(200);
  expect(tok.headers.get("Cache-Control")).toBe("no-store");
  const t = await tok.json<{ access_token: string; refresh_token: string; expires_in: number; scope: string; token_type: string }>();
  return { ...t, code };
}

function token(form: Record<string, string>) {
  return call(e, `${BASE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
}

let rpcId = 0;
/** An MCP request. modern = 2026-07-28 (version in _meta and headers); otherwise an older client. */
async function rpc(access: string | null, method: string, params: Record<string, unknown> = {}, modern = false, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers };
  if (access) h.authorization = `Bearer ${access}`;
  let p = params;
  if (modern) {
    p = { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } };
    h["mcp-protocol-version"] ??= "2026-07-28";
    h["mcp-method"] ??= method;
    if (method === "tools/call") h["mcp-name"] ??= String(params.name);
  } else {
    h["mcp-protocol-version"] ??= "2025-11-25";
  }
  return call(e, MCP, { method: "POST", headers: h, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params: p }) });
}
type ToolResult = { result: { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError: boolean; resultType?: string } };

async function auditRows(action: string) {
  return (await env.DB.prepare("SELECT action, record_id, outcome, detail, sf_user_id FROM audit_log WHERE action = ? ORDER BY id").bind(action)
    .all<{ action: string; record_id: string | null; outcome: string; detail: string | null; sf_user_id: string | null }>()).results;
}

afterEach(() => vi.restoreAllMocks());

describe("discovery", () => {
  it("an agent without a key is told where to sign in", async () => {
    salesforce();
    const res = await rpc(null, "initialize", { protocolVersion: "2025-11-25" });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe(`Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp", scope="dashboard.read"`);
    const bad = await rpc("wcf_at_not-a-real-key", "tools/list");
    expect(bad.status).toBe(401);
    expect(bad.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');

    for (const p of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"]) {
      const pr = await (await call(e, BASE + p)).json<Record<string, unknown>>();
      expect(pr).toMatchObject({ resource: MCP, authorization_servers: [BASE], scopes_supported: ["dashboard.read"] });
    }
    const as = await (await call(e, `${BASE}/.well-known/oauth-authorization-server`)).json<Record<string, unknown>>();
    expect(as).toMatchObject({
      issuer: BASE, authorization_endpoint: `${BASE}/oauth/authorize`, token_endpoint: `${BASE}/oauth/token`,
      code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    });
  });

  it("switched off, nothing answers, and the rest of the app is untouched", async () => {
    salesforce();
    const off = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, AGENTS: "0" });
    for (const p of ["/mcp", "/.well-known/oauth-authorization-server", "/oauth/authorize?client_id=x", "/api/agents"]) {
      expect((await call(off, BASE + p)).status, p).toBe(404);
    }
    expect((await call(off, `${BASE}/api/session`)).status).toBe(401);
  });

  it("registration takes https or this-computer addresses only", async () => {
    salesforce();
    for (const bad of ["http://agent.example.com/cb", "myapp://callback", "https://agent.example.com/cb#x", "https://1.2.3.4/cb", "https://user:pw@agent.example.com/cb", "javascript:alert(1)"]) {
      const res = await call(e, `${BASE}/oauth/register`, { method: "POST", body: JSON.stringify({ redirect_uris: [bad] }) });
      expect(res.status, bad).toBe(400);
    }
    const ok = await call(e, `${BASE}/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Bot\u202Eevil", redirect_uris: ["http://127.0.0.1/callback"], token_endpoint_auth_method: "client_secret_post" }) });
    expect(ok.status).toBe(201);
    const reg = await ok.json<Record<string, unknown>>();
    expect(reg).toMatchObject({ client_name: "Botevil", token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] });
    expect(reg).not.toHaveProperty("client_secret");
  });
});

describe("connecting an agent", () => {
  it("allowed by the staff member: the agent gets keys and works as them, and it is logged", async () => {
    const sf = salesforce();
    const c = await connect();
    const t = await keys(c);
    expect(t).toMatchObject({ token_type: "Bearer", scope: "dashboard.read", expires_in: 3600 });
    expect(t.access_token).toMatch(/^wcf_at_/);

    const init = await rpc(t.access_token, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "x", version: "1" } });
    expect(init.status).toBe(200);
    expect(init.headers.get("Mcp-Session-Id")).toBeNull();
    const ir = await init.json<{ result: { protocolVersion: string; serverInfo: { name: string }; capabilities: unknown } }>();
    expect(ir.result).toMatchObject({ protocolVersion: "2025-11-25", serverInfo: { name: "wcf-staff-dashboard" }, capabilities: { tools: { listChanged: false } } });
    // With an id it is a request, and not one this server knows.
    expect(await (await rpc(t.access_token, "notifications/initialized")).json()).toMatchObject({ error: { code: -32601 } });
    const note = await call(e, MCP, { method: "POST", headers: { authorization: `Bearer ${t.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
    expect(note.status).toBe(202);

    const list = await (await rpc(t.access_token, "tools/list")).json<{ result: { tools: { name: string; scope?: string }[] } }>();
    const names = list.result.tools.map((x) => x.name);
    expect(names).toContain("dashboard_home");
    expect(names).not.toContain("record_outreach");
    expect(JSON.stringify(list)).not.toMatch(/"scope"|scores|risk/i);

    // The Salesforce calls carry the agent's own Salesforce key, not the browser session's.
    const home = await (await rpc(t.access_token, "tools/call", { name: "dashboard_home", arguments: {} })).json<ToolResult>();
    expect(home.result.isError).toBe(false);
    const homeCall = sf.seen.filter((s) => s.url === `${SF}/home`);
    expect(homeCall).toHaveLength(1);
    expect(home.result.structuredContent).toEqual({
      asOf: "x",
      tiles: [{ key: "interest", label: "New interest", count: 1, hint: "", filter: "interest" }],
      work: [expect.objectContaining({ id: OPEN_ITEM, reason: "New Interest" })],
    });
    expect(home.result.content[0].text).not.toMatch(/High-Risk|Check-in Follow-up|Lee Lead|Dee Deputy|safety/);
    // A list row carries no way to reach the person: get_person has that, for one person.
    expect(home.result.content[0].text).not.toMatch(/010-0177|row@example/);

    const person = await (await rpc(t.access_token, "tools/call", { name: "get_person", arguments: { personId: PERSON } })).json<ToolResult>();
    const p = person.result.structuredContent as { outreach: { id: string }[] };
    expect(p.outreach.map((o) => o.id)).toEqual([OPEN_ITEM]);
    expect(person.result.content[0].text).not.toMatch(/canViewScores|flagged at baseline|High-Risk|memberNote|why I want a call/);

    const connectLog = await auditRows("agent.connect");
    expect(connectLog.at(-1)).toMatchObject({ outcome: "ok", sf_user_id: USER, detail: "Test Agent (read only)" });
    expect((await auditRows("agent.get_person")).at(-1)).toMatchObject({ record_id: PERSON, outcome: "ok", detail: "Test Agent" });
    expect((await auditRows("agent.dashboard_home")).at(-1)).toMatchObject({ outcome: "ok", sf_user_id: USER });

    // The staff member sees it, and can end it.
    const mine = await (await call(e, `${BASE}/api/agents`, { cookie: c.staff })).json<{ mcpUrl: string; allowed: boolean; agents: { id: string; name: string; host: string; canWrite: boolean }[] }>();
    expect(mine).toMatchObject({ mcpUrl: MCP, allowed: true });
    expect(mine.agents).toEqual([expect.objectContaining({ name: "Test Agent", host: "agent.example.com", canWrite: false })]);
    const end = await call(e, `${BASE}/api/agents/${mine.agents[0].id}/disconnect`, { method: "POST", write: true, cookie: c.staff });
    expect(end.status).toBe(200);
    expect(sf.seen.some((s) => s.url.endsWith("/services/oauth2/revoke") && s.body?.includes("sf-refresh-2"))).toBe(true);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(401);
    expect((await token({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: c.clientId })).status).toBe(400);
  });

  it("MCP 2026-07-28: version on each request, headers must match the body", async () => {
    salesforce();
    const t = await keys(await connect());
    const disc = await (await rpc(t.access_token, "server/discover", {}, true)).json<{ result: Record<string, unknown> }>();
    expect(disc.result).toMatchObject({ resultType: "complete", supportedVersions: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"], cacheScope: "private" });
    expect(disc.result._meta).toEqual({ "io.modelcontextprotocol/serverInfo": expect.objectContaining({ name: "wcf-staff-dashboard" }) });
    const list = await (await rpc(t.access_token, "tools/list", {}, true)).json<{ result: { resultType: string; tools: unknown[]; ttlMs: number } }>();
    expect(list.result.resultType).toBe("complete");
    expect(list.result.tools.length).toBeGreaterThan(5);

    const r = await (await rpc(t.access_token, "tools/call", { name: "list_work", arguments: { filter: "all" } }, true)).json<ToolResult>();
    expect(r.result.resultType).toBe("complete");
    expect((r.result.structuredContent as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([OPEN_ITEM]);

    const mismatch = await rpc(t.access_token, "tools/call", { name: "list_work", arguments: {} }, true, { "mcp-name": "dashboard_home" });
    expect(mismatch.status).toBe(400);
    expect((await mismatch.json<{ error: { code: number } }>()).error.code).toBe(-32020);
    const b64 = await rpc(t.access_token, "tools/call", { name: "list_work", arguments: {} }, true, { "mcp-name": `=?base64?${btoa("list_work")}?=` });
    expect(b64.status).toBe(200);
    expect((await rpc(t.access_token, "tools/list", {}, true, { "mcp-method": "tools/call" })).status).toBe(400);
    expect((await rpc(t.access_token, "tools/list", {}, true, { "mcp-protocol-version": "2025-11-25" })).status).toBe(400);
    const ver = await call(e, MCP, {
      method: "POST", headers: { authorization: `Bearer ${t.access_token}`, "content-type": "application/json", "mcp-protocol-version": "2099-01-01", "mcp-method": "tools/list" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" } } }),
    });
    expect(ver.status).toBe(400);
    expect(await ver.json()).toMatchObject({ error: { code: -32022, data: { requested: "2099-01-01" } } });
    const unknown = await rpc(t.access_token, "resources/list", {}, true);
    expect(unknown.status).toBe(404);
    expect((await unknown.json<{ error: { code: number } }>()).error.code).toBe(-32601);
    // An older-style request claiming the new version without _meta is refused too.
    expect((await rpc(t.access_token, "tools/list", {}, false, { "mcp-protocol-version": "2026-07-28" })).status).toBe(400);
  });

  it("a page in someone's browser can't reach the endpoint, and GET has no stream", async () => {
    salesforce();
    const t = await keys(await connect());
    expect((await rpc(t.access_token, "tools/list", {}, false, { origin: "https://evil.example" })).status).toBe(403);
    const get = await call(e, MCP, { headers: { authorization: `Bearer ${t.access_token}` } });
    expect(get.status).toBe(405);
  });

  it("never asks for or gets the rest of My work: thank-yous, approvals, recordings, orders", async () => {
    const sf = salesforce();
    const t = await keys(await connect({ write: true, scope: "dashboard.read dashboard.write offline_access" }));
    const list = await (await rpc(t.access_token, "tools/list")).json<{ result: { tools: { name: string }[] } }>();
    expect(list.result.tools.map((x) => x.name).join(" ")).not.toMatch(/thank|todo|gift|donor|approv|recording|order|shop|binder/i);
    const work = await (await rpc(t.access_token, "tools/call", { name: "list_work", arguments: {} })).json<ToolResult>();
    expect(work.result.isError).toBe(false);
    expect(Object.keys(work.result.structuredContent!).sort()).toEqual(["asOf", "items"]);
    expect((work.result.structuredContent as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([OPEN_ITEM]);
    expect(sf.seen.some((s) => /\/(todo|store|thanks|giving)(\/|$|\?)/.test(new URL(s.url).pathname))).toBe(false);
    // The agent's key opens /mcp only, never the page's own address.
    for (const p of ["/api/todo", "/api/todo/shop"])
      expect((await call(e, `${BASE}${p}`, { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(401);
  });

  it("a work list that was cut short says there are more, and never how many", async () => {
    const f = salesforce();
    const t = await keys(await connect());
    const ask = async () => (await (await rpc(t.access_token, "tools/call", { name: "list_work", arguments: {} })).json<ToolResult>()).result;
    expect((await ask()).structuredContent).not.toHaveProperty("note");
    f.more = 4321;
    const cut = await ask();
    expect((cut.structuredContent as { note: string }).note).toMatch(/^There are more\./);
    expect(JSON.stringify(cut)).not.toContain("4321");
  });

  it("a summary's lists carry no way to reach the people on them either", async () => {
    salesforce();
    const t = await keys(await connect());
    // How many lists name people in each program's summary.
    for (const [program, lists] of [["resiliency", 8], ["service-dog", 11], ["community", 6]] as const) {
      const r = await (await rpc(t.access_token, "tools/call", { name: "program_summary", arguments: { program, days: 7 } })).json<ToolResult>();
      expect(r.result.isError, program).toBe(false);
      const text = r.result.content[0].text;
      // The people are still on every list, by name: get_person has the phone and email, for one person.
      expect(text.split("Lia Listed").length - 1, program).toBe(lists);
      expect(text, program).not.toMatch(/010-0188|listed@example|"phone"|"email"/);
      // Nor what marks a service dog application or a check-in for staff to look at.
      expect(text, program).not.toMatch(/"flags"|"flagged"/);
    }
  });

  it("each list tool answers with names and where people stand: no contact details, flags, risk, references or safety roles", async () => {
    const sf = salesforce();
    const t = await keys(await connect());
    const ask = async (name: string, args = {}) => (await (await rpc(t.access_token, "tools/call", { name, arguments: args })).json<ToolResult>()).result;
    const row = { personId: PERSON, name: "Lia Listed", status: "Intake Invited", date: "2026-12-20", days: 3 };
    const seen: Record<string, unknown> = {};
    for (const [name, args] of [["find_people", { query: "leak@example.org" }], ["intake_overview"], ["resiliency_overview"], ["service_dog_overview"], ["list_staff"]] as const) {
      const r = await ask(name, args);
      expect(r.isError, name).toBe(false);
      expect(r.content[0].text, name).not.toMatch(/010-0199|leak|"(email|phone|flags|flagged|score|risk|openRisk|closedRisk|riskNoCohort|references|responder|role|track|by)"|Rae Risky/);
      seen[name] = r.structuredContent;
    }
    // A search by email still finds the person; the answer just doesn't repeat it.
    expect(JSON.parse(sf.seen.find((s) => s.url === `${SF}/people`)!.body!)).toEqual({ q: "leak@example.org" });
    expect(seen.find_people).toMatchObject({ people: [{ id: PERSON, name: "Lia Listed", place: "Jupiter, FL", status: "Awaiting Cohort" }] });
    expect((seen.intake_overview as { invited: { rows: unknown[] } }).invited.rows).toEqual([row]);
    expect(Object.keys((seen.resiliency_overview as { cohorts: object[] }).cohorts[0]).sort()).toEqual(["capacity", "checkins", "end", "enrolled", "finished", "id", "lapsed", "name", "people", "ratings", "start", "status", "type"]);
    expect(Object.keys((seen.service_dog_overview as { open: object[] }).open[0]).sort()).toEqual(["daysWaiting", "feePaid", "feeWaived", "id", "name", "outreachStatus", "owner", "personId", "ref", "stage", "submittedOn"]);
    expect(seen.list_staff).toEqual({ staff: [{ id: USER, name: "Sam Staff", me: true }] });
  });

  it("only a staff member Salesforce allows can connect one", async () => {
    salesforce({ agents: false });
    const c = await connect();
    expect(c.approve.status).toBe(403);
    expect(await c.approve.json()).toEqual({ error: "agents_not_allowed" });
    expect((await auditRows("agent.connect")).at(-1)).toMatchObject({ outcome: "denied", detail: "no_permission" });
    const view = await (await call(e, `${BASE}/api/agents/requests/${c.requestId}`, { cookie: c.browser })).json<{ allowed: boolean }>();
    expect(view.allowed).toBe(false);
  });

  it("nothing is allowed until the person says they started it themselves", async () => {
    salesforce();
    const c = await connect({ started: false });
    expect(c.approve.status).toBe(400);
    expect(await c.approve.json()).toEqual({ error: "not_started" });
    const row = await env.DB.prepare("SELECT approved_by FROM agent_requests ORDER BY created_at DESC LIMIT 1").first<{ approved_by: string | null }>();
    expect(row?.approved_by).toBeNull();
  });

  it("a forwarded link can't be approved from another browser", async () => {
    salesforce();
    const clientId = await register();
    const { challenge } = await pkce();
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256" });
    const auth = await call(e, `${BASE}/oauth/authorize?${q}`);
    const id = new URL(auth.headers.get("location")!, BASE).searchParams.get("request")!;
    const someoneElse = await signIn();
    expect((await call(e, `${BASE}/api/agents/requests/${id}`, { cookie: someoneElse })).status).toBe(403);
    const res = await call(e, `${BASE}/api/agents/requests/${id}/approve`, { method: "POST", write: true, cookie: someoneElse, body: JSON.stringify({ write: false, started: true }) });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "other_browser" });
  });

  it("the second Salesforce sign-in must be the same person who allowed it", async () => {
    salesforce({ identityUser: OTHER_USER });
    const c = await connect();
    const next = new URL((await c.approve.json<{ next: string }>()).next);
    const cb = await call(e, `${BASE}/auth/callback?code=x&state=${encodeURIComponent(next.searchParams.get("state")!)}`, { cookie: c.browser });
    expect(cb.headers.get("location")).toBe("/agents?connect=other_user");
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM agent_grants WHERE sf_user_id = ?").bind(OTHER_USER).first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("deny sends the agent away with access_denied", async () => {
    salesforce();
    const clientId = await register();
    const { challenge } = await pkce();
    const staff = await signIn();
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "s1" });
    const auth = await call(e, `${BASE}/oauth/authorize?${q}`);
    const id = new URL(auth.headers.get("location")!, BASE).searchParams.get("request")!;
    const res = await call(e, `${BASE}/api/agents/requests/${id}/deny`, { method: "POST", write: true, cookie: `${staff}; ${cookieNamed(auth, "__Host-wcf_agent")}` });
    const next = new URL((await res.json<{ next: string }>()).next);
    expect(next.searchParams.get("error")).toBe("access_denied");
    expect(next.searchParams.get("state")).toBe("s1");
    expect(next.searchParams.get("iss")).toBe(BASE);
  });

  it("bad requests: unknown app or redirect get a page, never a redirect; the rest go back with an error", async () => {
    salesforce();
    const clientId = await register();
    const { challenge } = await pkce();
    const base = { response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256" };
    const go = (o: Record<string, string>) => call(e, `${BASE}/oauth/authorize?${new URLSearchParams({ ...base, ...o })}`);
    expect((await go({ client_id: "nobody" })).status).toBe(400);
    expect((await go({ redirect_uri: "https://evil.example.com/cb" })).status).toBe(400);
    const plain = await go({ code_challenge_method: "plain" });
    expect(new URL(plain.headers.get("location")!).searchParams.get("error")).toBe("invalid_request");
    const other = await go({ resource: "https://other.example.com/mcp" });
    expect(new URL(other.headers.get("location")!).searchParams.get("error")).toBe("invalid_target");
    expect((await go({ resource: `${BASE.toUpperCase().replace("HTTPS", "https")}/mcp/` })).headers.get("location")).toMatch(/^\/connect-agent\?request=/);
  });
});

describe("the agent's keys", () => {
  it("a refresh key works once; shown again, the connection ends", async () => {
    salesforce();
    const c = await connect();
    const t = await keys(c);
    const r1 = await token({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: c.clientId });
    expect(r1.status).toBe(200);
    const t2 = await r1.json<{ access_token: string; refresh_token: string }>();
    expect((await rpc(t2.access_token, "tools/list")).status).toBe(200);
    const replay = await token({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: c.clientId });
    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: "invalid_grant" });
    expect((await rpc(t2.access_token, "tools/list")).status).toBe(401);
  });

  it("a code works once, needs the right verifier, client and redirect", async () => {
    salesforce();
    let c = await connect();
    let t = await keys(c);
    const again = await token({ grant_type: "authorization_code", code: t.code, redirect_uri: c.redirect, client_id: c.clientId, code_verifier: c.verifier });
    expect(again.status).toBe(400);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(401); // code replay ends the connection

    c = await connect();
    const next = new URL((await c.approve.json<{ next: string }>()).next);
    const cb = await call(e, `${BASE}/auth/callback?code=x&state=${encodeURIComponent(next.searchParams.get("state")!)}`, { cookie: c.browser });
    const code = new URL(cb.headers.get("location")!).searchParams.get("code")!;
    const wrong = await token({ grant_type: "authorization_code", code, redirect_uri: c.redirect, client_id: c.clientId, code_verifier: "x".repeat(43) });
    expect(wrong.status).toBe(400);
    const right = await token({ grant_type: "authorization_code", code, redirect_uri: c.redirect, client_id: c.clientId, code_verifier: c.verifier });
    expect(right.status).toBe(400);
    t = { ...t };
    expect((await token({ grant_type: "password", client_id: c.clientId })).status).toBe(400);
    const json = await call(e, `${BASE}/oauth/token`, { method: "POST", body: JSON.stringify({ grant_type: "refresh_token" }) });
    expect(json.status).toBe(400);
  });

  it("revoking a key ends the connection", async () => {
    salesforce();
    const c = await connect();
    const t = await keys(c);
    const res = await call(e, `${BASE}/oauth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.refresh_token, client_id: c.clientId }).toString() });
    expect(res.status).toBe(200);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(401);
  });

  it("Salesforce taking the permission away ends the connection at the next check", async () => {
    const sf = salesforce();
    const t = await keys(await connect());
    sf.agents = false;
    // Within the check interval Salesforce isn't asked again.
    const asked = () => sf.seen.filter((s) => s.url === `${SF}/me`).length;
    const before = asked();
    expect((await rpc(t.access_token, "tools/call", { name: "dashboard_home", arguments: {} })).status).toBe(200);
    expect(asked()).toBe(before);
    await env.DB.prepare("UPDATE agent_grants SET checked_at = checked_at - 600 WHERE sf_user_id = ?").bind(USER).run();
    const res = await rpc(t.access_token, "tools/call", { name: "dashboard_home", arguments: {} });
    expect(res.status).toBe(401);
    expect((await auditRows("agent.access")).at(-1)).toMatchObject({ outcome: "denied" });
    expect((await rpc(t.access_token, "tools/list")).status).toBe(401);
  });

  it("calls are limited per minute", async () => {
    salesforce();
    const t = await keys(await connect());
    // The clock stands still: the count starts again each minute, and a slow run could cross into the next one.
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await rpc(t.access_token, "ping")).status;
    expect(last).toBe(429);
  });
});

describe("changes through an agent", () => {
  it("only when the staff member allowed it, and only to their open, non-safety work", async () => {
    const sf = salesforce();
    const ro = await keys(await connect());
    const refused = await rpc(ro.access_token, "tools/call", { name: "record_outreach", arguments: { outreachId: OPEN_ITEM, status: "Contacted" } });
    expect(refused.status).toBe(403);
    expect(refused.headers.get("WWW-Authenticate")).toContain('error="insufficient_scope"');

    const rw = await keys(await connect({ write: true }));
    expect(rw.scope).toBe("dashboard.read dashboard.write");
    const names = (await (await rpc(rw.access_token, "tools/list")).json<{ result: { tools: { name: string }[] } }>()).result.tools.map((x) => x.name);
    expect(names).toEqual(expect.arrayContaining(["record_outreach", "assign_work", "set_follow_up"]));

    const risk = await (await rpc(rw.access_token, "tools/call", { name: "record_outreach", arguments: { outreachId: RISK_ITEM, status: "Contacted" } })).json<ToolResult>();
    expect(risk.result.isError).toBe(true);
    expect(sf.seen.some((s) => s.url === `${SF}/outreach`)).toBe(false);

    const bad = await (await rpc(rw.access_token, "tools/call", { name: "record_outreach", arguments: { outreachId: OPEN_ITEM, status: "Deleted" } })).json<ToolResult>();
    expect(bad.result.isError).toBe(true);

    const ok = await (await rpc(rw.access_token, "tools/call", { name: "record_outreach", arguments: { outreachId: OPEN_ITEM, status: "Contacted", note: "Left a message\u0007" } })).json<ToolResult>();
    expect(ok.result.isError).toBe(false);
    const post = sf.seen.find((s) => s.url === `${SF}/outreach`)!;
    expect(JSON.parse(post.body!)).toEqual({ id: OPEN_ITEM, status: "Contacted", note: "Left a message", key: null });
    const log = (await auditRows("agent.record_outreach")).at(-1)!;
    expect(log).toMatchObject({ record_id: OPEN_ITEM, outcome: "ok", detail: "Test Agent: Contacted" });
    expect(JSON.stringify(log)).not.toContain("Left a message");
  });
});

describe("agent apps that identify themselves by a metadata document", () => {
  const CIMD = "https://agent.example.com/client.json";
  it("the document is read and must name itself", async () => {
    salesforce({ cimd: { client_id: CIMD, client_name: "Doc Agent", redirect_uris: ["http://localhost/callback"], token_endpoint_auth_method: "none" } });
    const c = await connect({ clientId: CIMD, redirect: "http://localhost:43123/callback" });
    const view = await (await call(e, `${BASE}/api/agents/requests/${c.requestId}`, { cookie: c.browser })).json<{ agent: Record<string, unknown> }>();
    expect(view.agent).toEqual({ name: "Doc Agent", verifiedHost: "agent.example.com", returnsTo: "localhost:43123", onThisComputer: true });
    const t = await keys(c);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(200);
  });

  it("a document that names someone else, or holds a secret, is refused; private addresses are never fetched", async () => {
    const sf = salesforce({ cimd: { client_id: "https://other.example.com/client.json", redirect_uris: [REDIRECT] } });
    const { challenge } = await pkce();
    const go = (id: string) => call(e, `${BASE}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256" })}`);
    expect((await go(CIMD)).status).toBe(400);
    sf.cimd = { client_id: CIMD, redirect_uris: [REDIRECT], client_secret: "x" };
    expect((await go(CIMD)).status).toBe(400);
    const before = sf.seen.length;
    for (const id of ["https://10.0.0.1/c.json", "https://localhost/c.json", "https://agent.example.com", "http://agent.example.com/c.json", "https://agent.example.com:8443/c.json"]) {
      expect((await go(id)).status, id).toBe(400);
    }
    expect(sf.seen.length).toBe(before);
  });
});
