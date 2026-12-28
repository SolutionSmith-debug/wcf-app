// Finances, "Stripe to QuickBooks": only the Spending role, closed unless it is switched on, one run at a time, a page that
// says how far the books are and what went wrong, and no amount or name in what is kept or shown. All data here is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { booksDaily } from "../worker/books-page";
import { dayAfter, etDay } from "../worker/books-sort";
import { seal } from "../worker/crypto";
import { now } from "../worker/session";
import type { StripeBooks } from "../src/lib/stripe-books";

const APP = "https://app.warriorschoice.org", ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com", COMPANY = "9130000000000009";
const ACCOUNTS = { gift: "1", puppy: "2", dogFee: "3", store: "4", event: "5", training: "6", unsorted: "7", fees: "8", holding: "9", bank: "10" };
const ago = (days: number) => Date.parse(`${dayAfter(etDay(now()), -days)}T17:00:00Z`) / 1000;
const day = (days: number) => etDay(ago(days));

type Env = ReturnType<typeof makeEnv>;
const on = (over = {}) => makeEnv({
  DEV_MOCK: "0", SF_ORG_ID: ORG, QBO_CLIENT_ID: "real-id", QBO_CLIENT_SECRET: "real-secret", QBO_TEST_CLIENT_ID: "test-id", QBO_TEST_CLIENT_SECRET: "test-secret", BOOKS_WRITE: "practice",
  BOOKS_STRIPE_KEY: ["rk", "test", "unit".repeat(4)].join("_"), BOOKS_ACCOUNTS: JSON.stringify(ACCOUNTS), BOOKS_FROM: String(ago(2) - 60), ...over,
});

describe("the Stripe to QuickBooks page", () => {
  let spending = true, goodKey = "qb-access-0", signIn = 200, stripeUp = true, held = 0, inBooks = 0, seen: Seen[] = [];
  const charge = (id: string, created: number, amount: number, description: string | null) => ({
    id: `txn_${id}`, type: "charge", created, amount, fee: 0, net: amount, currency: "usd",
    source: { id: `ch_${id}`, object: "charge", description, metadata: {}, billing_details: { name: "Robin Sample", email: "robin@example.org" } },
  });
  const world = () => outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname === "/services/apexrest/wcfapptime/v1/mine") return json({ spendingAdmin: spending, entries: [] });
    if (u.href === "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer") return signIn === 200 ? json({ access_token: goodKey, refresh_token: "qb-refresh-1", expires_in: 3600 }) : json({ error: "invalid_grant" }, signIn);
    if (u.href === "https://developer.api.intuit.com/v2/oauth2/tokens/revoke") return json({});
    if (u.origin === "https://api.stripe.com") {
      if (!stripeUp) return json({}, 500);
      if (u.pathname.endsWith("/balance")) return json({ available: [{ amount: held, currency: "usd" }], pending: [] });
      if (u.pathname.endsWith("/balance_transactions")) return json({ data: [charge("b", ago(1), 700, null), charge("a", ago(2), 1000, "Gala")].filter((t) => t.created >= Number(u.searchParams.get("created[gte]"))), has_more: false });
      return json({ data: [] });
    }
    if (u.origin === "https://sandbox-quickbooks.api.intuit.com" || u.origin === "https://quickbooks.api.intuit.com") {
      if (new Headers(init?.headers).get("authorization") !== `Bearer ${goodKey}`) return json({ Fault: {} }, 401);
      if (u.pathname.includes("/companyinfo/")) return json({ CompanyInfo: { CompanyName: "Practice Company" } });
      if (u.pathname.endsWith("/query")) {
        const type = (k: string) => (k === "fees" ? "Expense" : k === "holding" || k === "bank" ? "Bank" : "Income");
        return json({ QueryResponse: u.searchParams.get("query")!.includes("from Account") ? { Account: Object.entries(ACCOUNTS).map(([k, Id]) => ({ Id, Active: true, AccountType: type(k), CurrentBalance: k === "holding" ? inBooks / 100 : 0 })) } : {} });
      }
      return json({ JournalEntry: { Id: "100" } });
    }
    return undefined;
  });
  async function staff(e: Env): Promise<string> {
    const login = await call(e, `${APP}/auth/login`), state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  const connect = async (e: Env, lapsed = 0) => env.DB.prepare("INSERT INTO quickbooks_practice_link (id, company_id, company_name, access_enc, refresh_enc, access_until, connected_at, lapsed) VALUES (1, ?, 'Practice Company', ?, ?, ?, ?, ?)")
    .bind(COMPANY, await seal(e.TOKEN_ENC_KEY, "qb-access-0"), await seal(e.TOKEN_ENC_KEY, "qb-refresh-0"), now() + 3000, now(), lapsed).run();
  const go = (e: Env, cookie: string, path = "", body?: unknown) => call(e, `${APP}/api/finance/stripe${path}`, path ? { method: "POST", cookie, write: true, ...(body ? { body: JSON.stringify(body) } : {}) } : { cookie });
  const page = async (r: Response) => { const d = await r.json<StripeBooks>(); if (d.state !== "on") throw new Error(JSON.stringify(d)); return d; };
  const writes = () => seen.filter((s) => s.method === "POST" && s.url.includes("sandbox-quickbooks"));

  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log", "quickbooks_link", "quickbooks_practice_link", "quickbooks_states", "books_entries", "books_unsorted", "app_state"]) await env.DB.exec(`DELETE FROM ${t}`);
    spending = stripeUp = true; goodKey = "qb-access-0"; signIn = 200; held = inBooks = 1700;
    seen = world();
  });
  afterEach(() => vi.restoreAllMocks());

  it("is closed to everyone without the Spending role, and to a request from elsewhere", async () => {
    const e = on(), cookie = await staff(e);
    await connect(e);
    expect((await call(e, `${APP}/api/finance/stripe`)).status).toBe(401);
    expect((await call(e, `${APP}/api/finance/stripe/run`, { method: "POST", cookie })).status).toBe(403);
    spending = false;
    for (const [path, body] of [[""], ["/run"], ["/connect"], ["/disconnect"], ["/done", { day: day(1), payment: "ch_b" }]] as const) expect((await go(e, cookie, path, body)).status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  it("is off, and never runs, unless it is switched on", async () => {
    for (const over of [{ BOOKS_WRITE: "0" }, { QBO_TEST_CLIENT_ID: "" }, { BOOKS_STRIPE_KEY: undefined }]) {
      const e = on(over), cookie = await staff(e);
      await env.DB.exec("DELETE FROM quickbooks_practice_link");
      await connect(e);
      expect(await (await go(e, cookie)).json()).toEqual({ state: "off" });
      expect((await go(e, cookie, "/run")).status).toBe(409);
      await booksDaily(e);
    }
    expect(seen.some((s) => /stripe\.com|intuit\.com/.test(s.url))).toBe(false);
  });

  it("asks for the QuickBooks connection first, and does nothing on its own without one", async () => {
    const e = on(), cookie = await staff(e);
    expect(await (await go(e, cookie)).json()).toEqual({ state: "connect", lapsed: false, real: false });
    await booksDaily(e);
    await connect(e, 1);
    expect(await (await go(e, cookie)).json()).toEqual({ state: "connect", lapsed: true, real: false });
    await booksDaily(e);
    expect((await go(e, cookie, "/run")).status).toBe(409);
    expect(seen.some((s) => /stripe\.com|intuit\.com/.test(s.url))).toBe(false);
  });

  it("connects the practice company on its own keys and row, and leaves the real connection alone", async () => {
    const e = on(), cookie = await staff(e);
    await env.DB.prepare("INSERT INTO quickbooks_link (id, company_id, company_name, access_enc, refresh_enc, access_until, connected_at) VALUES (1, '9130000000000001', 'Real Company', ?, ?, ?, ?)")
      .bind(await seal(e.TOKEN_ENC_KEY, "real-access"), await seal(e.TOKEN_ENC_KEY, "real-refresh"), now() + 3000, now()).run();
    const real = () => env.DB.prepare("SELECT * FROM quickbooks_link").first();
    const before = await real();
    // Only the real one is connected: nothing here may use it.
    expect(await (await go(e, cookie)).json()).toEqual({ state: "connect", lapsed: false, real: false });
    expect((await go(e, cookie, "/run")).status).toBe(409);
    await booksDaily(e);
    expect(seen.some((s) => /stripe\.com|intuit\.com/.test(s.url))).toBe(false);

    const u = new URL((await (await go(e, cookie, "/connect")).json<{ url: string }>()).url);
    expect(u.searchParams.get("client_id")).toBe("test-id");
    const back = await call(e, `${APP}/auth/quickbooks?state=${u.searchParams.get("state")}&code=c1&realmId=${COMPANY}`, { cookie });
    expect(back.headers.get("location")).toBe("/finance/stripe?quickbooks=connected");
    await go(e, cookie, "/run");
    expect(writes()).toHaveLength(2);
    const basics = seen.filter((s) => s.url.includes("tokens/bearer")).map((s) => s.auth);
    expect(basics).toEqual([`Basic ${btoa("test-id:test-secret")}`]);
    expect(await (await go(e, cookie, "/disconnect")).json()).toEqual({ state: "connect", lapsed: false, real: false });
    expect(await real()).toEqual(before);
    expect(seen.some((s) => s.url.includes("//quickbooks.api.intuit.com") || s.auth?.includes("real"))).toBe(false);
    expect((await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'quickbooks%' ORDER BY id").all()).results)
      .toEqual([{ action: "quickbooks.connect", detail: "practice" }, { action: "quickbooks.disconnect", detail: "practice" }]);
  });

  it("puts entries in WCF's real books over the Spending page's connection, which only that page can end", async () => {
    const e = on({ BOOKS_WRITE: "real", BOOKS_STRIPE_KEY: ["rk", "live", "unit".repeat(4)].join("_"), BOOKS_ACCOUNTS: "", BOOKS_REAL_ACCOUNTS: JSON.stringify(ACCOUNTS) }), cookie = await staff(e);
    await connect(e); // the practice company, still connected: nothing may go there now
    expect(await (await go(e, cookie)).json()).toEqual({ state: "connect", lapsed: false, real: true });
    await booksDaily(e);
    expect((await go(e, cookie, "/run")).status).toBe(409);
    await env.DB.prepare("INSERT INTO quickbooks_link (id, company_id, company_name, access_enc, refresh_enc, access_until, connected_at) VALUES (1, '9130000000000001', 'Real Company', ?, ?, ?, ?)")
      .bind(await seal(e.TOKEN_ENC_KEY, "qb-access-0"), await seal(e.TOKEN_ENC_KEY, "real-refresh"), now() + 3000, now()).run();
    await env.DB.prepare("INSERT INTO books_entries (company_id, kind, ref, request_id, state, at) VALUES ('9130000000000001', 'day', ?, '', 'done', 1)").bind(day(3)).run();
    await booksDaily(e);
    expect(await page(await go(e, cookie))).toMatchObject({ company: "Real Company", real: true, through: day(1), last: { added: 2, agrees: true } });
    const sent = seen.filter((s) => s.method === "POST" && s.url.includes("quickbooks.api.intuit.com"));
    expect(sent).toHaveLength(2);
    for (const s of sent) expect(s.url).toMatch(/^https:\/\/quickbooks\.api\.intuit\.com\/v3\/company\/9130000000000001\/journalentry\?/);
    for (const path of ["/connect", "/disconnect"]) expect((await go(e, cookie, path)).status).toBe(409);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM quickbooks_link").first()).toEqual({ n: 1 });
  });

  it("runs each day by itself, and the page says how far it got and what to sort by hand", async () => {
    const e = on(), cookie = await staff(e);
    await connect(e);
    expect(await page(await go(e, cookie))).toMatchObject({ through: null, last: null, unsorted: [] });
    await booksDaily(e);
    const r = await go(e, cookie), text = await r.clone().text(), d = await page(r);
    expect(d).toEqual({
      state: "on", company: "Practice Company", real: false, through: day(1), stripe: "https://dashboard.stripe.com/test/payments/", unsorted: [{ day: day(1), payment: "ch_b", why: "It has no description" }],
      last: { at: expect.any(String), added: 2, stopped: null, trouble: null, agrees: true },
    });
    expect(writes()).toHaveLength(2);
    const kept = JSON.stringify([(await env.DB.prepare("SELECT * FROM books_unsorted").all()).results, (await env.DB.prepare("SELECT * FROM app_state").all()).results]);
    // Whole numbers only: a clock time saved with them (1798170015) can hold the same digits as an amount.
    expect(text + kept).not.toMatch(/robin|\b1?700\b|qb-access/i);
  });

  it("takes a payment off the list once, for a person who says it is sorted", async () => {
    const e = on(), cookie = await staff(e);
    await connect(e);
    await go(e, cookie, "/run");
    for (const bad of [undefined, {}, { day: day(1), payment: "ch_b' or 1" }, { day: "today", payment: "ch_b" }]) expect((await go(e, cookie, "/done", bad)).status).toBe(400);
    expect((await go(e, cookie, "/done", { day: day(2), payment: "ch_b" })).status).toBe(404);
    expect((await page(await go(e, cookie, "/done", { day: day(1), payment: "ch_b" }))).unsorted).toEqual([]);
    expect((await go(e, cookie, "/done", { day: day(1), payment: "ch_b" })).status).toBe(404);
    expect((await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action LIKE 'books%' ORDER BY action").all()).results)
      .toEqual([{ action: "books.run", outcome: "ok", detail: null }, { action: "books.sorted", outcome: "ok", detail: null }]);
  });

  it("runs one at a time, and a run that died doesn't block the next for good", async () => {
    const e = on(), cookie = await staff(e);
    await connect(e);
    await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES ('books_running', '1', ?)").bind(now() - 30).run();
    const r = await go(e, cookie, "/run");
    expect([r.status, await r.json()]).toEqual([409, { error: "busy" }]);
    expect(writes()).toHaveLength(0);
    await env.DB.exec("UPDATE app_state SET updated_at = updated_at - 1000");
    expect((await page(await go(e, cookie, "/run"))).last).toMatchObject({ added: 2, trouble: null });
    expect((await page(await go(e, cookie, "/run"))).last).toMatchObject({ added: 0, trouble: null });
    expect(writes()).toHaveLength(2);
  });

  it("swaps a key QuickBooks turned down early, and carries on", async () => {
    const e = on(), cookie = await staff(e);
    await connect(e);
    goodKey = "qb-access-1";
    expect((await page(await go(e, cookie, "/run"))).last).toMatchObject({ added: 2, trouble: null, agrees: true });
  });

  it("says what went wrong: Stripe, the settings, a lapsed connection, or figures that don't agree", async () => {
    const e = on(), cookie = await staff(e);
    await connect(e);
    stripeUp = false;
    expect((await page(await go(e, cookie, "/run"))).last).toMatchObject({ added: 0, trouble: "stripe", agrees: null });
    stripeUp = true;
    expect((await page(await go(on({ BOOKS_ACCOUNTS: "" }), cookie, "/run"))).last).toMatchObject({ trouble: "setup" });
    held = 2000;
    expect((await page(await go(e, cookie, "/run"))).last).toMatchObject({ added: 2, trouble: null, agrees: false });
    goodKey = "something else"; signIn = 400;
    expect(await (await go(e, cookie, "/run")).json()).toEqual({ state: "connect", lapsed: true, real: false });
    expect((await env.DB.prepare("SELECT outcome, detail FROM audit_log WHERE action = 'books.run' ORDER BY id").all()).results.map((x) => x.detail)).toEqual(["stripe", "setup", null, "lapsed"]);
  });
});
