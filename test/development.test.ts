// Development page: only staff Salesforce gives the WCF Development permission set, field-by-field shaping, the shop
// read without anyone's name or address, and the donor map with no ZIP code reaching the browser.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanGrants, cleanOutcomes, cleanOverview, countyRows, donorGeography, monthsTo, shopSummary } from "../worker/development";
import { shapeOrder } from "../worker/woo";
import { countyOf } from "../worker/zip-county";
import { frameOn, placeOf, share, stateView, withState } from "../src/lib/donor-map";
import { shapes, type Topology } from "../src/lib/topo";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const SHOP = "https://shop.example.org";
const DONOR = "003WK0000000AAAAAA";
const GIFT = "006WK0000000AAAAAA";

/** A shop order as the website's add-on sends it, plus buyer details it never sends: if it ever did, they must stop here. */
const wooOrder = (over: Record<string, unknown> = {}) => ({
  number: "5401", status: "completed", date: "2026-12-10", total: 31, refunded: 0, state: "FL", zip: "33458",
  items: [{ name: "Holiday Ornament", qty: 1, total: 25, options: "Color: Blue", words: "Pat" }],
  name: "Pat Buyer", email: "pat.buyer@example.org", phone: "555-0100", address: "1 Main St", city: "Jupiter", note: "Leave at the door", ...over,
});

describe("shaping", () => {
  it("keeps gift rows field by field and links only into the user's own org", () => {
    const d = cleanOverview({
      asOf: "2026-12-22T10:00:00.000Z", today: "2026-12-22", extra: "x",
      gifts: {
        available: true, yearToDate: { amount: 100.456, gifts: 2, donors: 1, email: "x@example.org" },
        months: [{ month: "2026-12", amount: 5, gifts: 1, donors: 1 }, { month: "2026-11", amount: 1, gifts: 1, donors: 1 }, { month: "nope" }],
        recentGifts: [{ id: GIFT, donorId: DONOR, donor: "Ann Donor", amount: 50, date: "2026-12-20", notes: "private" }, { id: "javascript:alert(1)", donor: "X" }],
      },
      lapsed: { available: true, count: 3, waiting: 1, leftOff: 2, rows: [{ donor: "Bea Lapsed", donorId: DONOR, priorYear: 500, email: "bea@example.org" }] },
      recurring: { available: false, active: 9 },
    }, SF);
    expect(d.gifts.yearToDate).toEqual({ amount: 100.46, gifts: 2, donors: 1 });
    expect(d.gifts.months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
    expect(d.gifts.recentGifts[0]).toMatchObject({ donor: "Ann Donor", giftUrl: `${SF}/${GIFT}`, donorUrl: `${SF}/${DONOR}` });
    expect(d.gifts.recentGifts[1].giftUrl).toBeNull();
    expect(d.lapsed).toMatchObject({ count: 3, waiting: 1, leftOff: 2 });
    expect(d.recurring).toMatchObject({ available: false, active: 0, attention: [] });
    expect(JSON.stringify(d)).not.toMatch(/extra|private|example\.org|javascript/);
  });

  it("keeps who gave to names, totals and counts, and money nobody has sorted apart", () => {
    const d = cleanOverview({
      gifts: { available: true, unsorted: { count: 2, amount: 90.5, names: ["Pat"] }, thanksToDo: 3 },
      donors: {
        available: true, donors: 3, gifts: 5, amount: 1200, fresh: 1, again: 1, typical: 50, largest: 1000, topAmount: 1100,
        months: [{ month: "2026-12", fresh: 1, back: 2 }, { month: "2026-11", fresh: 0, back: 1 }, { month: "13" }],
        sizes: [{ least: "1000", amount: 1000, gifts: 1 }, { least: "7", amount: 9, gifts: 9 }],
        top: [...Array(12)].map(() => ({ donor: "Ann Donor", donorId: DONOR, amount: 100, gifts: 1, since: "2026-01-02", email: "ann@example.org" })),
      },
    }, SF);
    expect(d.gifts.unsorted).toEqual({ count: 2, amount: 90.5 });
    expect(d.gifts.thanksToDo).toBe(3);
    expect(cleanOverview({ gifts: { available: true } }, SF).gifts.thanksToDo).toBeNull();
    expect(d.donors).toMatchObject({ donors: 3, fresh: 1, again: 1, typical: 50, topAmount: 1100 });
    expect(d.donors.months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
    expect(d.donors.sizes).toHaveLength(7);
    expect(d.donors.sizes.filter((s) => s.gifts > 0)).toEqual([{ least: 1000, amount: 1000, gifts: 1 }]);
    expect(d.donors.top).toHaveLength(10);
    expect(d.donors.top[0]).toEqual({ donor: "Ann Donor", donorUrl: `${SF}/${DONOR}`, amount: 100, gifts: 1, since: "2026-01-02" });
    expect(JSON.stringify(d)).not.toMatch(/example\.org|Pat/);
    expect(cleanOverview({ donors: { available: false, donors: 9 } }, SF).donors).toMatchObject({ available: false, donors: 0, sizes: [], top: [] });
  });

  it("keeps the funder report to whole-number counts", () => {
    const o = cleanOutcomes({ period: "12m", resiliency: { intakes: 4, names: ["Pat"], finished: 2.7, enrolled: -1 }, people: { served: "12" } }, "12m");
    expect(o.resiliency).toEqual({ intakes: 4, classesStarted: 0, enrolled: 0, finished: 2, checkins: 0, checkinPeople: 0 });
    expect(o.people.served).toBe(0);
    expect(JSON.stringify(o)).not.toContain("Pat");
  });

  it("never passes on a grant deliverable's requirements", () => {
    const g = cleanGrants({ available: true, deliverables: { available: true, rows: [{ type: "Final Report", requirements: "secret terms", dueOn: "2027-01-05" }] } }, SF);
    expect(g.deliverables.rows).toEqual([{ url: null, type: "Final Report", dueOn: "2027-01-05", overdue: false, grant: null, funder: null }]);
  });

  it("reads a shop order without the buyer's name, contact details, address or notes", () => {
    const o = shapeOrder(wooOrder())!;
    expect(o).toEqual({
      number: "5401", status: "completed", date: "2026-12-10", total: 31, refunded: 0, items: 1, state: "FL", zip: "33458",
      lines: [{ name: "Holiday Ornament", quantity: 1, total: 25 }],
    });
    expect(shapeOrder(wooOrder({ state: "ON", zip: "33458" }))).toMatchObject({ state: null, zip: null });
    expect(shapeOrder(wooOrder({ status: "cancelled" }))).toBeNull();
    const s = shopSummary([o, shapeOrder(wooOrder({ number: "5402", status: "processing", total: 10 }))!], "2026-12-22", false);
    expect(s).toMatchObject({ waitingToShip: 1, yearToDate: { orders: 2, sales: 41 } });
    // The time it was read is left out of the search: at 23:30:55.555 the clock itself holds "555".
    const { asOf, ...rest } = s;
    expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const text = JSON.stringify(rest);
    for (const leak of ["Pat", "Buyer", "example.org", "555", "Main", "Jupiter", "33458", "door", "Blue"]) expect(text).not.toContain(leak);
  });

  it("turns ZIP codes into counties, hides counties under 5 and never returns a ZIP code", () => {
    expect(countyOf("33458")).toBe("12099");
    expect(countyOf("00000")).toBeNull();
    const { rows, placed } = countyRows([["33458", 3], ["33477", 4], ["34994", 2], ["99999", 5], ["bad", 9]]);
    expect(rows).toEqual([{ code: "12099", count: 7, amount: null }, { code: "12085", count: null, amount: null }]);
    expect(placed).toBe(9);
    const g = donorGeography({
      available: true, donors: 12, abroad: 1, unknown: 1,
      states: [{ state: "FL", donors: 10, amount: 900 }, { state: "ZZ", donors: 1 }],
      zips: [{ zip: "33458", donors: 5 }, { zip: "34994", donors: 2 }],
    }, "county", 12);
    expect(g.rows).toEqual([{ code: "12099", count: 5, amount: null }, { code: "12085", count: null, amount: null }]);
    expect(g.unplaced).toBe(3);
    expect(JSON.stringify(g)).not.toMatch(/33458|34994|zip|900/);
    expect(donorGeography({ available: true, states: [{ state: "fl", donors: 2, amount: 40 }] }, "state", 24).rows).toEqual([{ code: "FL", count: 2, amount: 40 }]);
  });

  it("opens one state from the same answers, and never says how many a small county has", () => {
    const answer = {
      available: true, donors: 40,
      states: [{ state: "FL", donors: 20, amount: 900 }, { state: "GA", donors: 6, amount: 50 }],
      zips: [{ zip: "33458", donors: 9 }, { zip: "34994", donors: 3 }, { zip: "30303", donors: 6 }],
    };
    const by = (level: "state" | "county") => donorGeography(answer, level, 12);
    const fl = stateView(by("state"), by("county"), "FL");
    expect(fl).toEqual({
      row: { code: "FL", count: 20, amount: 900 }, hidden: true,
      counties: [{ code: "12099", count: 9, amount: null }, { code: "12085", count: null, amount: null }],
      rest: 11, // the 3 in Martin and the 8 with no usable ZIP code, as one number
    });
    expect(stateView(by("state"), by("county"), "GA")).toMatchObject({ rest: 0, hidden: false, counties: [{ code: "13121", count: 6 }] });
    expect(stateView(by("state"), by("county"), "MT")).toEqual({ row: null, counties: [], rest: 0, hidden: false });
    expect(withState({ ...by("state"), total: 40, abroad: 2, unknown: 3 })).toBe(35);
    expect(placeOf(fl.counties, 9)).toBe(1);
    expect([share(9, 20), share(1, 400), share(0, 5), share(1, 0)]).toEqual(["45%", "under 1%", "0%", null]);
  });

  it("knows the part of the map each area covers", () => {
    const t: Topology = { type: "Topology", arcs: [[[10, 20], [40, 20], [40, 30], [10, 20]]], objects: { states: { type: "GeometryCollection", geometries: [{ type: "Polygon", id: "12", properties: { name: "Florida" }, arcs: [[0]] }] } } };
    expect(shapes(t, "states")[0].box).toEqual([10, 20, 40, 30]);
    const [x, y, w, h] = frameOn([10, 20, 40, 30]);
    expect(w / h).toBeCloseTo(975 / 610);
    expect([x < 10, y < 20, x + w > 40, y + h > 30]).toEqual([true, true, true, true]);
    expect(frameOn([10, 10, 11, 11])[2]).toBe(24);
  });

  it("counts months back from today", () => {
    expect(monthsTo("2026-03-31", 4)).toEqual(["2025-12", "2026-01", "2026-02", "2026-03"]);
  });
});

describe("routes", () => {
  const shopEnv = { WC_URL: SHOP, SHOP_ORDERS_KEY: "wcfo_test" };
  const keys: (string | null)[] = [];
  let pages = 1;
  let allowed = true;
  function salesforce() {
    return outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.pathname.startsWith("/services/apexrest/wcfapp/v1/development/")) {
        if (!allowed) return json({ error: "not_allowed" }, 403);
        const route = u.pathname.split("/").pop();
        if (route === "access") return json({ allowed: true });
        if (route === "geography")
          return json({ available: true, donors: 6, states: [{ state: "FL", donors: 6, amount: 600 }], zips: [{ zip: "33458", donors: 6 }], months: u.searchParams.get("months") });
        if (route === "outcomes") return json({ period: u.searchParams.get("period"), resiliency: { intakes: 3 } });
        return json({ available: true });
      }
      if (u.origin === SHOP) {
        if (u.pathname !== "/wp-json/wcf/v1/app-orders/sales" || init?.method !== "POST") return undefined;
        keys.push(new Headers(init.headers).get("X-WCF-App-Key"));
        return json({ version: 1, pages, orders: [wooOrder(), wooOrder({ number: "5400" })] });
      }
      return undefined;
    });
  }
  async function staff(e: ReturnType<typeof makeEnv>): Promise<string> {
    const login = await call(e, `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${state}`));
  }
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    allowed = true;
    pages = 1;
    keys.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("says 'development only' to staff without the role, and never reads the shop for them", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    const seen = salesforce();
    const cookie = await staff(e);
    allowed = false;
    for (const p of ["overview", "signups", "shop", "grants", "outcomes?period=ytd", "geography?show=shop", "geography"]) {
      const r = await call(e, `${APP}/api/development/${p}`, { cookie });
      expect([p, r.status, await r.json()]).toEqual([p, 403, { error: "development_only" }]);
    }
    expect(seen.some((s) => s.url.startsWith(SHOP))).toBe(false);
  });

  it("reads the shop's totals with the app's shop key, and only after Salesforce says yes", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    const seen = salesforce();
    const cookie = await staff(e);
    const r = await call(e, `${APP}/api/development/shop`, { cookie });
    expect(r.status).toBe(200);
    const body = await r.json<{ configured: boolean; available: boolean; recent: unknown }>();
    expect(body).toMatchObject({ configured: true, available: true });
    expect(JSON.stringify(body)).not.toMatch(/Pat|Buyer|example\.org|Main St|33458/);
    const shopCall = seen.find((s) => s.url.startsWith(SHOP))!;
    expect(keys).toEqual(["wcfo_test"]);
    expect(shopCall.url).toBe(`${SHOP}/wp-json/wcf/v1/app-orders/sales`); // the key and the dates stay out of the address
    expect(JSON.parse(shopCall.body!)).toEqual({ after: expect.stringMatching(/^\d{4}-\d{2}-01$/), page: 1 });
    const access = seen.findIndex((s) => s.url.endsWith("/development/access"));
    expect(access).toBeGreaterThan(-1);
    expect(access).toBeLessThan(seen.indexOf(shopCall));
  });

  it("reads every page, and says so when there are more than it reads at once", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    const seen = salesforce();
    const cookie = await staff(e);
    const shop = async () => (await call(e, `${APP}/api/development/shop`, { cookie })).json<{ truncated: boolean }>();
    pages = 3;
    expect((await shop()).truncated).toBe(false);
    expect(seen.filter((s) => s.url.startsWith(SHOP)).map((s) => JSON.parse(s.body!).page)).toEqual([1, 2, 3]);
    pages = 21;
    expect((await shop()).truncated).toBe(true);
    expect(keys).toHaveLength(3 + 20);
  });

  it("says the shop isn't connected when there's no key", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, WC_URL: "", SHOP_ORDERS_KEY: "" });
    salesforce();
    const cookie = await staff(e);
    expect(await (await call(e, `${APP}/api/development/shop`, { cookie })).json()).toMatchObject({ configured: false, available: false });
  });

  it("maps donors and shop orders by county without sending a ZIP code", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, ...shopEnv });
    const seen = salesforce();
    const cookie = await staff(e);
    const donors = await (await call(e, `${APP}/api/development/geography?show=donors&level=county&months=24`, { cookie })).json<{ rows: unknown[] }>();
    expect(donors.rows).toEqual([{ code: "12099", count: 6, amount: null }]);
    expect(new URL(seen.find((s) => s.url.includes("/development/geography"))!.url).searchParams.get("months")).toBe("24");
    const shop = await (await call(e, `${APP}/api/development/geography?show=shop&level=county`, { cookie })).json<{ rows: unknown[]; total: number }>();
    expect(shop).toMatchObject({ total: 2, rows: [{ code: "12099", count: null, amount: null }] });
    expect(JSON.stringify([donors, shop])).not.toContain("33458");
  });

  it("refuses anything it doesn't expect, and needs staff sign-in", async () => {
    const e = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
    const seen = salesforce();
    const cookie = await staff(e);
    for (const p of ["overview?x=1", "geography?level=zip", "geography?months=6", "geography?show=donors&show=shop", "outcomes", "outcomes?period=forever", "grants?id=1"]) {
      expect([p, (await call(e, `${APP}/api/development/${p}`, { cookie })).status]).toEqual([p, 400]);
    }
    expect(seen.filter((s) => s.url.includes("/development/"))).toHaveLength(0);
    const o = await (await call(e, `${APP}/api/development/outcomes?period=last-year`, { cookie })).json<{ period: string; resiliency: { intakes: number } }>();
    expect(o).toMatchObject({ period: "last-year", resiliency: { intakes: 3 } });
    expect((await call(e, `${APP}/api/development/overview`)).status).toBe(401);
  });

  it("serves sample data on localhost", async () => {
    const m = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(m, `${LOCAL}/auth/login`));
    for (const p of ["overview", "signups", "shop", "grants", "outcomes?period=all", "geography?level=county", "geography?show=shop"]) {
      const r = await call(m, `${LOCAL}/api/development/${p}`, { cookie });
      expect([p, r.status]).toEqual([p, 200]);
    }
    const g = await (await call(m, `${LOCAL}/api/development/geography?level=county`, { cookie })).json<{ rows: { count: number | null }[] }>();
    expect(g.rows.some((r) => r.count === null)).toBe(true);
    expect(g.rows.some((r) => (r.count ?? 0) >= 5)).toBe(true);
  });
});

