// Finances, "Money received": only staff Salesforce gives the Development or Spending role, totals only (never a donor or
// a record), the website shop read only after Salesforce says yes, and the sums the page shows.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanReceived, withShop } from "../worker/finance";
import { isPeriod, periodMonths, running, sum, totals, type Received } from "../src/lib/finance";
import type { WooOrder } from "../worker/woo";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const SHOP = "https://shop.example.org";

const answer = {
  asOf: "2026-08-10T10:00:00.000Z", today: "2026-08-10", from: "2025-01-01", truncated: false, development: false,
  rows: [
    { month: "2025-07", name: "gifts", amount: 40, count: 1 }, { month: "2026-07", name: "gifts", amount: 100.105, count: 2, donor: "Ann Donor", id: "006WK0000000AAAAAA" },
    { month: "2026-08", name: "events", amount: 300, count: 1 }, { month: "2026-08", name: "unsorted", amount: 75, count: 1 },
  ],
  campaigns: [{ month: "2026-08", name: "Example Gala", amount: 300, count: 1 }],
  notCounted: [{ month: "2026-08", name: "not_paid", amount: 0, count: 1 }],
  lastYearToDate: { gifts: 40 },
};
const order = (over: Partial<WooOrder> = {}): WooOrder =>
  ({ number: "1", date: "2026-08-02", status: "completed", items: 1, total: 31, refunded: 0, state: "FL", zip: "33458", lines: [], ...over });

describe("shaping", () => {
  it("keeps totals only, field by field, and drops anything it doesn't know", () => {
    const d = cleanReceived({
      ...answer, extra: "x",
      rows: [...answer.rows, { month: "2026-13", name: "gifts", amount: 5 }, { month: "2026-08", name: "pledges", amount: 5 }, { month: "2026-08", name: "shop", amount: 5 }, { month: "2026-08", name: "grants", amount: -5, count: 1.5 }],
      notCounted: [...answer.notCounted, { month: "2026-08", name: "secret", count: 1 }], lastYearToDate: { gifts: 40, shop: 9, pledges: 9 },
    });
    expect(d.rows).toEqual([
      { month: "2025-07", name: "gifts", amount: 40, count: 1 }, { month: "2026-07", name: "gifts", amount: 100.11, count: 2 },
      { month: "2026-08", name: "events", amount: 300, count: 1 }, { month: "2026-08", name: "unsorted", amount: 75, count: 1 }, { month: "2026-08", name: "grants", amount: 0, count: 0 },
    ]);
    expect(d.notCounted.map((n) => n.name)).toEqual(["not_paid"]);
    expect(d).toMatchObject({ lastYearToDate: { gifts: 40 }, shop: "off", canSort: false });
    expect(JSON.stringify(d)).not.toMatch(/Ann|006WK|extra|secret/);
  });

  it("adds the shop's paid orders, less refunds, and leaves out the rest", () => {
    const d = withShop(cleanReceived(answer), [
      order(), order({ status: "processing", total: 20, refunded: 5 }), order({ status: "on-hold", total: 500 }), order({ status: "refunded", total: 60, refunded: 60 }),
      order({ date: "2025-08-10", total: 10 }), order({ date: "2025-08-11", total: 7 }), order({ date: "2024-12-31", total: 900 }), order({ date: null }),
    ], false);
    expect(d.rows.filter((r) => r.name === "shop")).toEqual([{ month: "2026-08", name: "shop", amount: 46, count: 2 }, { month: "2025-08", name: "shop", amount: 17, count: 2 }]);
    expect(d.lastYearToDate).toEqual({ gifts: 40, shop: 10 }); // up to the same day, so not August 11
    expect(d.shop).toBe("ok");
    expect(withShop(cleanReceived(answer), [], true)).toMatchObject({ shop: "short", lastYearToDate: { gifts: 40 } });
  });
});

describe("the page's sums", () => {
  it("knows the months of a period", () => {
    expect(periodMonths("2026-02-10", "12m")).toEqual(["2025-03", "2025-04", "2025-05", "2025-06", "2025-07", "2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(periodMonths("2026-02-10", "2026")).toEqual(["2026-01", "2026-02"]);
    expect(periodMonths("2026-02-10", "2025")).toHaveLength(12);
    expect(periodMonths("2026-02-10", "2027")).toEqual([]);
    expect(["12m", "2026", "26", "1999", "", null].map(isPeriod)).toEqual([true, true, false, false, false, false]);
  });

  it("adds up a period by source, and a year as it runs", () => {
    const { rows } = cleanReceived(answer);
    expect(totals(rows, periodMonths(answer.today, "2026"))).toEqual([{ name: "events", amount: 300, count: 1 }, { name: "gifts", amount: 100.11, count: 2 }, { name: "unsorted", amount: 75, count: 1 }]);
    expect(running(rows, answer.today, 2026)).toEqual([0, 0, 0, 0, 0, 0, 100.11, 475.11, null, null, null, null]);
    expect(running(rows, answer.today, 2025).at(-1)).toBe(40);
    expect(sum([0.1, 0.2])).toBe(0.3);
  });
});

describe("GET /api/finance/received", () => {
  const shopEnv = { WC_URL: SHOP, SHOP_ORDERS_KEY: "wcfo_test" };
  let allowed = true, shopUp = true;
  const world = () => outside((u) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname === "/services/apexrest/wcfapp/v1/finance/received") return allowed ? json({ ...answer, today: undefined }) : json({ error: "not_allowed" }, 403);
    if (u.origin === SHOP) {
      return shopUp ? json({ version: 1, pages: 1, orders: [{ number: "5401", status: "completed", date: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 8) + "01", total: 31, refunded: 0, state: "FL", zip: "33458", items: [], name: "Pat Buyer" }] }) : json({}, 500);
    }
    return undefined;
  });
  async function staff(e: ReturnType<typeof makeEnv>): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    allowed = shopUp = true;
  });
  afterEach(() => vi.restoreAllMocks());

  it("needs staff sign-in, and one of the two roles; the shop is never read for anyone else", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    const seen = world();
    expect((await call(e, `${APP}/api/finance/received`)).status).toBe(401);
    const cookie = await staff(e);
    allowed = false;
    const r = await call(e, `${APP}/api/finance/received`, { cookie });
    expect([r.status, await r.json()]).toEqual([403, { error: "finance_only" }]);
    expect(seen.some((s) => s.url.startsWith(SHOP))).toBe(false);
  });

  it("answers with totals and the shop's sales, and no one's name", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    world();
    const r = await call(e, `${APP}/api/finance/received`, { cookie: await staff(e) });
    const d = await r.json<Received>();
    expect(r.status).toBe(200);
    expect(d.shop).toBe("ok");
    expect(d.rows.find((x) => x.name === "shop")).toMatchObject({ amount: 31, count: 1 });
    expect(JSON.stringify(d)).not.toMatch(/Pat|Buyer|Ann|Donor|33458|006WK/);
  });

  it("still answers when the shop doesn't, and says so", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    world();
    shopUp = false;
    const cookie = await staff(e);
    const d = await (await call(e, `${APP}/api/finance/received`, { cookie })).json<Received>();
    expect(d.shop).toBe("down");
    expect(d.rows).toHaveLength(4);
    const off = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, WC_URL: "", SHOP_ORDERS_KEY: "" });
    expect(await (await call(off, `${APP}/api/finance/received`, { cookie })).json()).toMatchObject({ shop: "off" });
  });

  it("takes no input, and has sample data on localhost", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
    const seen = world();
    expect((await call(e, `${APP}/api/finance/received?from=2020-01-01`, { cookie: await staff(e) })).status).toBe(400);
    expect(seen.some((s) => s.url.includes("/finance/"))).toBe(false);
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    const d = await (await call(m, `${LOCAL}/api/finance/received`, { cookie })).json<Received>();
    expect(new Set(d.rows.map((r) => r.name))).toEqual(new Set(["gifts", "grants", "events", "shop", "fees", "unsorted"]));
  });
});
