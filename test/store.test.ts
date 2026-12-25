// Store orders: who may see them, what may come from the shop, and the printed mark.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { cleanStore, resetStoreMock, trackingUrl } from "../worker/store";
import type { StoreData, StoreOrder } from "../src/lib/store";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const SHOP = "https://shop.example.org";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const KEY = "wcfo_" + "a".repeat(64);
const NOW = Date.parse("2026-12-22T17:00:00Z");
const E = (over: Record<string, string> = {}) => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, WC_URL: SHOP, SHOP_ORDERS_KEY: KEY, ...over });

const order = (over: Record<string, unknown> = {}) => ({
  id: 3801, number: "3801", status: "processing", placedAt: "2026-12-22T13:00:00Z", shippedAt: null, printedAt: null,
  name: "Pat Sample", city: "Tampa", state: "FL", shipping: "USPS Ground Advantage", note: "", inShipStation: true, tracking: [],
  items: [{ name: "Paw Ornament", options: "", qty: 2, print: true }, { name: "Cap", options: "Color: Black", qty: 1, print: false }],
  // Things the shop's add-on never sends; if it ever did, they must stop here.
  email: "pat@example.com", phone: "8135550100", address: "1 Secret St", total: 45.5, orderKey: "wc_order_SECRET", ...over,
});
const answer = (orders: unknown[]) => ({ version: 1, asOf: "2026-12-22T17:00:00Z", shippedDays: 30, truncated: false, orders });
const one = (over: Record<string, unknown> = {}) => cleanStore(answer([order(over)]), new URL(SHOP), NOW).orders[0];

describe("store orders: re-shaping the shop's answer", () => {
  it("keeps only the known fields", () => {
    const d = cleanStore(answer([order()]), new URL(SHOP), NOW);
    const text = JSON.stringify(d);
    for (const never of ["pat@example.com", "8135550100", "Secret St", "45.5", "wc_order_SECRET"]) expect(text).not.toContain(never);
    expect(d.orders[0]).toMatchObject({ id: 3801, number: "3801", step: "print", name: "Pat Sample", place: "Tampa, FL", toPrint: 2, days: 0, late: false, missing: false });
    expect(d.orders[0].url).toBe(`${SHOP}/wp-admin/admin.php?page=wc-orders&action=edit&id=3801`);
  });

  it("puts each order on the right step", () => {
    expect(one().step).toBe("print");
    expect(one({ printedAt: "2026-12-22T14:00:00Z" }).step).toBe("ship");
    expect(one({ items: [{ name: "Cap", options: "", qty: 1, print: false }] })).toMatchObject({ step: "ship", toPrint: 0 });
    expect(one({ status: "on-hold" }).step).toBe("payment");
    expect(one({ status: "completed", shippedAt: "2026-12-22T15:00:00Z" })).toMatchObject({ step: "shipped", shippedAt: "2026-12-22T15:00:00Z", late: false });
    for (const status of ["failed", "cancelled", "refunded", "pending", "wc-processing", null]) expect(one({ status })).toBeUndefined();
  });

  it("tells an order staff put on hold from one that isn't paid, and changes and labels are off unless said", () => {
    expect(one({ status: "on-hold", heldAt: "2026-12-22T14:00:00Z" }).step).toBe("held");
    expect(cleanStore(answer([]), null)).toMatchObject({ changes: false, labels: false });
    expect(cleanStore({ ...answer([]), changes: true }, null).changes).toBe(true);
  });

  it("flags late orders and ones ShipStation never got, at the shop email's limits", () => {
    expect(one({ placedAt: "2026-12-19T17:00:00Z" })).toMatchObject({ days: 3, late: true });
    expect(one({ placedAt: "2026-12-19T17:00:01Z" })).toMatchObject({ days: 2, late: false });
    expect(one({ inShipStation: false, placedAt: "2026-12-22T15:00:00Z" }).missing).toBe(true);
    expect(one({ inShipStation: false, placedAt: "2026-12-22T15:00:01Z" }).missing).toBe(false);
    expect(one({ inShipStation: false, status: "on-hold" }).missing).toBe(false);
  });

  it("adds up what is still to print in paid orders only", () => {
    const d = cleanStore(answer([
      order(), order({ id: 2, number: "2" }), order({ id: 3, number: "3", printedAt: "2026-12-22T14:00:00Z" }), order({ id: 4, number: "4", status: "on-hold" }),
      order({ id: 5, number: "5", items: [{ name: "Paw Ornament", options: "Size: Large", qty: 1, print: true }] }),
    ]), null, NOW);
    expect(d.printList).toEqual([
      { name: "Paw Ornament", options: null, quantity: 4, orders: ["2", "3801"] },
      { name: "Paw Ornament", options: "Size: Large", quantity: 1, orders: ["5"] },
    ]);
  });

  it("links tracking only to known carriers, and drops odd numbers and odd answers", () => {
    const shipped = (tracking: unknown) => one({ status: "completed", tracking }).tracking;
    expect(shipped([{ carrier: "USPS", number: "9400123" }])[0].url).toBe("https://tools.usps.com/go/TrackConfirmAction?tLabels=9400123");
    expect(trackingUrl("UPS", "1Z999")).toContain("www.ups.com");
    expect(shipped([{ carrier: "Pony Express", number: "ABC123" }])).toEqual([{ carrier: "Pony Express", number: "ABC123", url: null }]);
    expect(shipped([{ carrier: "USPS", number: "javascript:alert(1)" }, "x", null])).toEqual([]);
    expect(cleanStore("nonsense", null)).toMatchObject({ available: false, orders: [], printList: [] });
    expect(cleanStore(answer([null, "x", { id: "3801", status: "processing" }, order({ id: -1 })]), null).orders).toEqual([]);
  });
});

describe("store orders: routes", () => {
  let allowed = true;
  let shop: (path: string, body: Record<string, unknown>) => Response = () => json(answer([order()]));
  let keys: (string | null)[] = [];
  let cookie = "";
  /** The outside world, and a signed-in staff member. Answers what was asked after signing in. */
  const world = async () => {
    const seen = outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token")
        return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.origin === SF && u.pathname === "/services/apexrest/wcfapp/v1/store/access") return allowed ? json({ allowed: true }) : json({ error: "not_allowed" }, 403);
      if (u.origin === SHOP) {
        expect(init?.redirect).toBe("manual");
        keys.push(new Headers(init?.headers).get("X-WCF-App-Key"));
        return shop(u.pathname, JSON.parse(String(init?.body)) as Record<string, unknown>);
      }
      return undefined;
    });
    const login = await call(E(), `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${state}`));
    seen.length = 0;
    return seen;
  };
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    allowed = true; keys = []; shop = () => json(answer([order()]));
  });
  afterEach(() => vi.restoreAllMocks());
  const get = (e = E()) => call(e, `${APP}/api/store/orders`, { cookie });
  const mark = (id: string, body: unknown, e = E(), write = true) =>
    call(e, `${APP}/api/store/orders/${id}/printed`, { method: "POST", write, cookie, body: JSON.stringify(body) });
  const lastLog = () => env.DB.prepare("SELECT action, outcome, detail FROM audit_log ORDER BY id DESC LIMIT 1").first();

  it("needs a sign-in", async () => {
    const seen = await world();
    expect((await call(E(), `${APP}/api/store/orders`)).status).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it("asks Salesforce first, and never calls the shop for staff without the permission", async () => {
    allowed = false;
    await world();
    const r = await get();
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "store_only" });
    const m = await mark("3801", { printed: true });
    expect(m.status).toBe(403);
    expect(keys).toEqual([]);
    expect(await lastLog()).toEqual({ action: "store.printed", outcome: "denied", detail: "order 3801: forbidden" });
  });

  it("reads the shop with a POST that carries the key and never puts it in the address or the answer", async () => {
    const seen = await world();
    const r = await get();
    expect(r.status).toBe(200);
    const text = await r.text();
    expect((JSON.parse(text) as StoreData).orders).toHaveLength(1);
    expect(text).not.toContain(KEY);
    const s = seen.find((x) => x.url.startsWith(SHOP))!;
    expect(s).toMatchObject({ url: `${SHOP}/wp-json/wcf/v1/app-orders/list`, method: "POST" });
    expect(keys).toEqual([KEY]);
  });

  it("says so when the shop isn't connected, refuses the key, redirects or answers oddly", async () => {
    await world();
    expect(await (await get(E({ SHOP_ORDERS_KEY: "" }))).json()).toMatchObject({ configured: false, available: false });
    expect(await (await get(E({ WC_URL: "http://shop.example.org" }))).json()).toMatchObject({ configured: false });
    for (const bad of [() => json({ code: "rest_forbidden" }, 401), () => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }), () => new Response("<html>", { status: 200 }), () => { throw new TypeError("down"); }]) {
      shop = bad;
      const r = await get();
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ configured: true, available: false, orders: [] });
    }
  });

  it("marks printed and undoes it, and logs the order number only", async () => {
    const asked: unknown[] = [];
    shop = (path, body) => { asked.push([path, body]); return json({ order: order({ printedAt: body.printed ? "2026-12-22T16:00:00Z" : null }) }); };
    await world();
    const r = await mark("3801", { printed: true });
    expect(r.status).toBe(200);
    expect((await r.json<{ order: StoreOrder }>()).order).toMatchObject({ id: 3801, step: "ship", printedAt: "2026-12-22T16:00:00Z" });
    expect(await lastLog()).toEqual({ action: "store.printed", outcome: "ok", detail: "order 3801" });
    expect((await mark("3801", { printed: false })).status).toBe(200);
    expect(await lastLog()).toEqual({ action: "store.unprinted", outcome: "ok", detail: "order 3801" });
    expect(asked).toEqual([
      ["/wp-json/wcf/v1/app-orders/printed", { order: 3801, printed: true }], ["/wp-json/wcf/v1/app-orders/printed", { order: 3801, printed: false }],
    ]);
  });

  it("never reports a mark the shop didn't confirm", async () => {
    await world();
    for (const bad of [json({ order: order() }), json({ order: order({ id: 9, printedAt: "2026-12-22T16:00:00Z" }) }), json({}), json({ error: "x" }, 500)]) {
      shop = () => bad;
      const r = await mark("3801", { printed: true });
      expect(r.status).toBe(502);
      expect(await r.json()).toEqual({ error: "shop_unavailable" });
    }
    shop = () => json({ error: "not_open" }, 409);
    expect(await (await mark("3801", { printed: true })).json()).toEqual({ error: "not_open" });
    shop = () => json({ error: "not_found" }, 404);
    expect(await (await mark("3801", { printed: true })).json()).toEqual({ error: "order_not_found" });
  });

  const go = (id: string, body: unknown) => call(E(), `${APP}/api/store/orders/${id}/status`, { method: "POST", write: true, cookie, body: JSON.stringify(body) });
  it("moves an order along, logs the move and never the tracking number", async () => {
    const asked: unknown[] = [];
    const after: Record<string, Record<string, unknown>> = {
      packed: { packedAt: "2026-12-22T16:00:00Z", printedAt: "2026-12-22T15:00:00Z" }, unpacked: {}, hold: { status: "on-hold", heldAt: "2026-12-22T16:00:00Z" }, unhold: {},
      shipped: { status: "completed", tracking: [{ carrier: "USPS", number: "9400123" }] }, reopen: {},
    };
    shop = (path, body) => { asked.push([path, body]); return json({ order: order(after[String(body.to)]) }); };
    await world();
    for (const to of Object.keys(after)) {
      expect((await go("3801", to === "shipped" ? { to, carrier: "USPS", number: "9400123" } : { to })).status).toBe(200);
      expect(await lastLog()).toEqual({ action: `store.${to}`, outcome: "ok", detail: "order 3801" });
    }
    expect(asked[4]).toEqual(["/wp-json/wcf/v1/app-orders/status", { order: 3801, to: "shipped", carrier: "USPS", number: "9400123" }]);
  });

  it("never reports a move the shop didn't make, and says why it wouldn't", async () => {
    await world();
    for (const to of ["packed", "hold", "shipped"]) { shop = () => json({ order: order() }); expect((await go("3801", { to })).status).toBe(502); }
    shop = () => json({ error: "changes_off" }, 409);
    expect(await (await go("3801", { to: "packed" })).json()).toEqual({ error: "store_changes_off" });
    shop = () => json({ error: "moved" }, 409);
    expect(await (await go("3801", { to: "packed" })).json()).toEqual({ error: "order_moved" });
    allowed = false; keys = [];
    expect((await go("3801", { to: "packed" })).status).toBe(403);
    expect(keys).toEqual([]);
  });

  it("takes only the known moves", async () => {
    await world();
    for (const body of [{}, { to: "refunded" }, { to: "cancelled" }, { to: "packed", carrier: "USPS", number: "9400" }, { to: "shipped", carrier: "USPS" }, { to: "shipped", number: "9400" },
      { to: "shipped", carrier: "Pony", number: "9400" }, { to: "shipped", carrier: "USPS", number: "<b>9400" }, { to: "packed", price: 1 }]) expect([body, (await go("3801", body)).status]).toEqual([body, 400]);
    expect(keys).toEqual([]);
  });

  it("takes only an order number and one true or false, from the app itself", async () => {
    await world();
    for (const id of ["0", "-1", "3801x", "3801%2F..", "9".repeat(20)]) expect((await mark(id, { printed: true })).status).toBeGreaterThanOrEqual(400);
    for (const body of [{}, { printed: 1 }, { printed: "true" }, { printed: true, status: "completed" }, [true]]) expect((await mark("3801", body)).status).toBe(400);
    expect((await mark("3801", { printed: true }, E(), false)).status).toBe(403);
    expect(keys).toEqual([]);
  });
});

describe("store orders: sample data", () => {
  it("shows every step, marks printed and undoes it", async () => {
    resetStoreMock();
    const e = makeEnv({ DEV_MOCK: "1" });
    const cookie = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
    const read = async () => (await call(e, `${LOCAL}/api/store/orders`, { cookie })).json<StoreData>();
    const d = await read();
    expect(new Set(d.orders.map((o) => o.step))).toEqual(new Set(["print", "ship", "held", "payment", "shipped"]));
    const first = d.orders.find((o) => o.step === "print")!;
    const send = (printed: boolean) => call(e, `${LOCAL}/api/store/orders/${first.id}/printed`, { method: "POST", write: true, cookie, body: JSON.stringify({ printed }) });
    expect((await send(true)).status).toBe(200);
    expect((await read()).orders.find((o) => o.id === first.id)?.step).toBe("ship");
    expect((await send(false)).status).toBe(200);
    expect((await read()).orders.find((o) => o.id === first.id)?.step).toBe("print");
  });
});
