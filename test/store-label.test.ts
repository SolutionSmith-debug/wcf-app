// Shipping labels: who may, which orders, one purchase and never two, and what never leaves the Worker.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { resetStoreMock } from "../worker/store";
import type { LabelLook, LabelPrices, StoreData } from "../src/lib/store";

const APP = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", SHOP = "https://shop.example.org", SHIP = "https://api.shipstation.com";
const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = "https://example--sandbox.sandbox.my.salesforce.com";
const KEY = "ship-secret-key";
const E = (over: Record<string, string> = {}) => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, WC_URL: SHOP, SHOP_ORDERS_KEY: "wcfo_" + "a".repeat(64), SHIPSTATION_KEY: KEY, ...over });
const BOX = { ounces: 20, length: 8, width: 6, height: 4 };
const usd = (amount: number) => ({ currency: "usd", amount });

describe("shipping labels", () => {
  let allowed = true, cookie = "", seen: Seen[] = [];
  let order: Record<string, unknown>, shipments: Record<string, unknown>[], labels: Record<string, unknown>[], rates: Record<string, unknown>[];
  /** What answers a purchase or a void; null = as usual. */
  let onBuy: (() => Response | Promise<Response>) | null = null, onVoid: (() => Response) | null = null, onPut: (() => Response) | null = null;

  const label = (over: Record<string, unknown> = {}) => ({
    label_id: "se-900", shipment_id: "se-1", status: "completed", voided: false, tracking_number: "9400111", carrier_code: "stamps_com", service_code: "usps_ground_advantage",
    shipment_cost: usd(5.12), created_at: "2026-12-22T16:00:00Z", label_download: { pdf: `${SHIP}/v2/downloads/1/label.pdf` }, ship_to: { name: "Pat", address_line1: "1 Secret St" }, ...over,
  });
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log", "app_state"]) await env.DB.exec(`DELETE FROM ${t}`);
    allowed = true; onBuy = onVoid = onPut = null; labels = [];
    order = { id: 3801, number: "3801", status: "processing", placedAt: "2026-12-22T13:00:00Z", printedAt: null, name: "Pat Sample", city: "Tampa", state: "FL", shipping: "Standard", items: [{ name: "Cap", qty: 1, print: false }], tracking: [] };
    shipments = [{
      shipment_id: "se-1", shipment_number: "3801", shipment_status: "pending", created_at: "2026-12-22T14:00:00Z", modified_at: "x", requested_shipment_service: "Standard", warehouse_id: "se-w", tags: [], total_weight: {},
      ship_to: { name: "Pat", phone: "8135550100", email: "pat@example.com", address_line1: "1 Secret St", state_province: "FL" }, items: [{ name: "Cap", quantity: 1 }],
      packages: [{ package_code: "package", weight: { value: 1, unit: "pound" }, dimensions: { unit: "inch", length: 8, width: 6, height: 4 } }],
    }];
    rates = [
      { rate_id: "se-r2", carrier_id: "se-c2", service_code: "ups_ground_saver", carrier_friendly_name: "UPS", service_type: "UPS Ground Saver", package_type: null, trackable: true, validation_status: "valid", shipping_amount: usd(6), other_amount: usd(0.55), delivery_days: 5 },
      { rate_id: "se-r1", carrier_id: "se-c1", service_code: "usps_ground_advantage", carrier_friendly_name: "USPS", service_type: "USPS Ground Advantage", package_type: "package", trackable: true, validation_status: "valid", shipping_amount: usd(5.12), insurance_amount: usd(0), delivery_days: 4 },
      { rate_id: "se-flat", carrier_id: "se-c1", service_code: "x_y", carrier_friendly_name: "USPS", service_type: "Priority", package_type: "small_flat_rate_box", trackable: true, validation_status: "valid", shipping_amount: usd(1) },
      { rate_id: "se-bad", carrier_id: "se-c1", service_code: "x_y", carrier_friendly_name: "USPS", service_type: "Bad", trackable: true, validation_status: "invalid", shipping_amount: usd(1) },
      ...[["USPS Media Mail", "usps_media_mail"], ["USPS First Class Mail", "usps_first_class_mail"], ["USPS Parcel Select Ground", "usps_parcel_select"], ["FedEx 2Day® One Rate", "fedex_2day"]].map(([service_type, service_code], i) => (
        { rate_id: `se-no${i}`, carrier_id: "se-c1", carrier_friendly_name: "X", service_type, service_code, trackable: true, validation_status: "valid", shipping_amount: usd(1) })),
      { rate_id: "se-cad", carrier_id: "se-c1", service_code: "x_y", carrier_friendly_name: "X", service_type: "Canada", trackable: true, validation_status: "valid", shipping_amount: { currency: "cad", amount: 1 } },
    ];
    seen = outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "a", refresh_token: "r", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.origin === SF) return allowed ? json({ allowed: true }) : json({ error: "not_allowed" }, 403);
      if (u.origin === SHOP) {
        if (u.pathname.endsWith("/status")) order = { ...order, status: "processing", tracking: [] };
        return json(u.pathname.endsWith("/status") ? { order } : { changes: true, orders: [order] });
      }
      if (u.origin !== SHIP) return undefined;
      expect(new Headers(init?.headers).get("API-Key")).toBe(KEY);
      expect(init?.redirect).toBe("manual");
      const path = u.pathname.slice(4), method = init?.method ?? "GET";
      if (path === "shipments") return json({ shipments });
      if (path === "labels" && method === "GET") return json({ labels });
      if (path === "carriers") return json({ carriers: [{ carrier_id: "se-c1", balance: 57.6 }, { carrier_id: "se-c2", balance: 0 }] });
      if (path === "rates") return json({ rate_response: { rates } });
      if (path.startsWith("shipments/") && method === "PUT") return onPut ? onPut() : json({});
      if (path.startsWith("labels/shipment/")) { if (onBuy) return onBuy(); labels = [label()]; return json(label()); }
      if (path.endsWith("/void")) { if (onVoid) return onVoid(); labels = []; return json({ approved: true, message: "ok" }); }
      if (path.startsWith("downloads/")) return new Response("%PDF-1.4 label");
      return undefined;
    });
    const login = await call(E(), `${APP}/auth/login`);
    cookie = cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${new URL(login.headers.get("location")!).searchParams.get("state")!}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const post = (step: string, body: unknown = {}, id = "3801", e = E(), write = true) =>
    call(e, `${APP}/api/store/orders/${id}/label${step}`, { method: "POST", write, cookie, body: JSON.stringify(body) });
  const code = async (r: Response) => (await r.json<{ error: string }>()).error;
  const priced = async () => (await (await post("/prices", BOX)).json<LabelPrices>());
  const buys = () => seen.filter((s) => s.url.includes("/labels/shipment/"));
  const logs = async () => (await env.DB.prepare("SELECT action, outcome, detail FROM audit_log WHERE action LIKE 'store.%' ORDER BY id").all()).results;

  it("is for WCF Store Orders only, from the app itself, and off without a key", async () => {
    expect((await call(E(), `${APP}/api/store/orders/3801/label`, { method: "POST", write: true, body: "{}" })).status).toBe(401);
    expect((await post("", {}, "3801", E(), false)).status).toBe(403);
    expect(await code(await post("", {}, "3801", E({ SHIPSTATION_KEY: "" })))).toBe("labels_off");
    allowed = false;
    for (const s of ["", "/print", "/void"]) expect((await post(s)).status).toBe(403);
    expect((await post("/prices", BOX)).status).toBe(403);
    expect((await post("/buy", { ref: "x" })).status).toBe(403);
    expect(seen.some((s) => s.url.startsWith(SHIP) || s.url.startsWith(SHOP))).toBe(false);
  });

  it("shows the box and what the customer picked, never the address, key or ids", async () => {
    const t = await (await post("")).text();
    expect(JSON.parse(t)).toEqual({ state: "ready", box: { ounces: 16, length: 8, width: 6, height: 4 }, asked: "Standard" });
    labels = [label()];
    const l = await (await post("")).text();
    expect(JSON.parse(l)).toMatchObject({ state: "bought", label: { carrier: "USPS", service: "USPS Ground Advantage", number: "9400111", cents: 512 } });
    for (const x of [t, l]) expect(x).not.toMatch(/Secret|8135550100|pat@|se-|ship-secret|download/);
  });

  it("only takes the order's own shipment", async () => {
    const [s] = shipments;
    for (const wrong of [{ shipment_number: "38011" }, { created_at: "2025-01-01T00:00:00Z" }, { ship_to: { state_province: "GA" } }, { shipment_status: "cancelled" }]) {
      shipments = [{ ...s, ...wrong }];
      expect([wrong, await code(await post(""))]).toEqual([wrong, "not_in_shipstation"]);
    }
    shipments = [s, { ...s, shipment_id: "se-2" }];
    expect(await code(await post(""))).toBe("split_order");
  });

  it("prices the packed box, cheapest first, and saves the weight only when it changed", async () => {
    const got = await priced();
    expect(got.prices.map((p) => [p.carrier, p.cents, p.days])).toEqual([["USPS", 512, 4], ["UPS", 655, 5]]);
    expect(got.balance).toBe(5760);
    expect(JSON.stringify(got)).not.toContain("se-r");
    const put = JSON.parse(seen.find((s) => s.method === "PUT")!.body!) as Record<string, unknown>;
    expect(put.packages).toEqual([{ package_code: "package", weight: { value: 20, unit: "ounce" }, dimensions: { unit: "inch", length: 8, width: 6, height: 4 } }]);
    expect(put.ship_to).toEqual(shipments[0].ship_to);
    for (const k of ["shipment_id", "shipment_status", "created_at", "modified_at", "tags", "total_weight"]) expect(put).not.toHaveProperty(k);
    seen.length = 0;
    expect((await post("/prices", { ...BOX, ounces: 16 })).status).toBe(200);
    expect(seen.some((s) => s.method === "PUT")).toBe(false);
    for (const bad of [{ ...BOX, ounces: 0 }, { ...BOX, ounces: "20" }, { ...BOX, height: null }, { ...BOX, length: 200 }, { ounces: 5 }, { ...BOX, to: "x" }]) expect((await post("/prices", bad)).status).toBe(400);
  });

  it("insures an order for what was paid when ShipStation insures it without saying for how much", async () => {
    const [s] = shipments, put = () => JSON.parse(seen.find((x) => x.method === "PUT")!.body!) as { insurance_provider: string; packages: { insured_value?: unknown }[] };
    const same = { ...BOX, ounces: 16 }, insured = { ...s, insurance_provider: "parcelguard", amount_paid: usd(38.21) };
    const [pack] = s.packages as Record<string, unknown>[];
    for (const [ship, value, by] of [
      [insured, usd(38.21), "parcelguard"],
      [{ ...insured, packages: [{ ...pack, insured_value: usd(0) }] }, usd(38.21), "parcelguard"],
      [{ ...insured, amount_paid: undefined, items: [{ quantity: 2, unit_price: 15 }], shipping_paid: usd(6.78) }, usd(36.78), "parcelguard"],
      [{ ...insured, amount_paid: usd(0), items: [] }, undefined, "none"],
    ] as const) {
      shipments = [ship]; seen.length = 0;
      expect((await post("/prices", same)).status).toBe(200);
      expect([put().packages[0].insured_value, put().insurance_provider]).toEqual([value, by]);
    }
    for (const ship of [{ ...s, insurance_provider: "none" }, { ...insured, packages: [{ ...pack, insured_value: usd(20) }] }]) {
      shipments = [ship]; seen.length = 0;
      expect((await post("/prices", same)).status).toBe(200);
      expect(seen.some((x) => x.method === "PUT")).toBe(false);
    }
    shipments = [{ ...insured, amount_paid: undefined }]; seen.length = 0;
    expect(await code(await post("/prices", same))).toBe("label_refused");
    expect(seen.some((x) => x.url.endsWith("/v2/rates"))).toBe(false);
  });

  it("moves a day to ship that has gone by to today, and leaves a later one", async () => {
    const [s] = shipments, puts = () => seen.filter((x) => x.method === "PUT").map((x) => (JSON.parse(x.body!) as { ship_date: string }).ship_date);
    shipments = [{ ...s, ship_date: "2026-01-02T00:00:00Z" }];
    await post("/prices", { ...BOX, ounces: 16 });
    expect(puts()).toEqual([`${new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" })}T00:00:00Z`]);
    shipments = [{ ...s, ship_date: "2099-01-02T00:00:00Z" }]; seen.length = 0;
    await post("/prices", BOX);
    expect(puts()).toEqual(["2099-01-02T00:00:00Z"]);
  });

  it("buys nothing when the service can't be put on the shipment", async () => {
    const { prices } = await priced();
    for (const [answer, want] of [[() => json({ errors: [{ message: "No such service" }] }, 400), { error: "label_refused", said: "No such service" }], [() => json({}, 500), { error: "shipstation_unavailable" }]] as const) {
      onPut = answer;
      expect(await (await post("/buy", { ref: prices[0].ref })).json()).toEqual(want);
    }
    expect(buys()).toHaveLength(0);
    onPut = null;
    expect((await post("/buy", { ref: prices[0].ref })).status).toBe(200);
  });

  it("counts insurance in the price and in what the label cost", async () => {
    rates = [{ ...rates[1], insurance_amount: usd(1.09) }];
    expect((await priced()).prices[0]).toMatchObject({ cents: 621, insurance: 109 });
    labels = [label({ insurance_cost: usd(1.09) })];
    expect(await (await post("")).json()).toMatchObject({ label: { cents: 621 } });
  });

  it("buys once at the price shown, and logs the order number only", async () => {
    const { prices } = await priced();
    const r = await post("/buy", { ref: prices[0].ref });
    expect(await r.json()).toMatchObject({ state: "bought", label: { number: "9400111", cents: 512 } });
    expect(buys().map((s) => s.url)).toEqual([`${SHIP}/v2/labels/shipment/se-1`]);
    const put = JSON.parse(seen.filter((x) => x.method === "PUT").at(-1)!.body!) as Record<string, unknown>;
    expect(put).toMatchObject({ carrier_id: "se-c1", service_code: "usps_ground_advantage", ship_to: shipments[0].ship_to, items: shipments[0].items });
    expect(await logs()).toEqual([{ action: "store.label_bought", outcome: "ok", detail: "order 3801" }]);
    expect((await post("/buy", { ref: prices[0].ref })).status).toBe(409);
    expect(buys()).toHaveLength(1);
  });

  it("two presses at once buy one label", async () => {
    const { prices } = await priced();
    onBuy = async () => { await new Promise((f) => setTimeout(f, 30)); return json(label()); };
    const rs = await Promise.all([0, 1, 1].map((i) => post("/buy", { ref: prices[i].ref })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(buys()).toHaveLength(1);
  });

  it("never buys for an order that isn't ready, or at a price that isn't this order's or is too old", async () => {
    const { prices } = await priced(), ref = prices[0].ref, ready = order;
    for (const change of [{ status: "on-hold" }, { status: "completed" }, { items: [{ name: "Ornament", qty: 1, print: true }] }]) {
      order = { ...ready, ...change };
      expect(await code(await post("/buy", { ref }))).toBe("not_ready_to_ship");
    }
    order = { ...ready, status: "refunded" };
    expect((await post("/buy", { ref })).status).toBe(404);
    order = { ...ready, id: 3802 };
    expect((await post("/buy", { ref }, "3802")).status).toBe(400);
    for (const bad of [{ ref: "se-r1" }, { ref: 1 }, {}, { ref, order: 1 }]) expect((await post("/buy", bad)).status).toBe(400);
    order = ready;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 21 * 60_000 });
    try { expect(await code(await post("/buy", { ref }))).toBe("price_old"); } finally { vi.useRealTimers(); }
    expect(buys()).toHaveLength(0);
    expect((await post("/buy", { ref })).status).toBe(200);
  });

  it("won't buy when ShipStation already has a label", async () => {
    const { prices } = await priced();
    labels = [label()];
    expect(await code(await post("/buy", { ref: prices[0].ref }))).toBe("has_label");
    expect(await code(await post("/prices", BOX))).toBe("has_label");
    expect(buys()).toHaveLength(0);
  });

  it("looks before it speaks when the answer to a purchase is lost, and never lets a second one through", async () => {
    let { prices } = await priced();
    onBuy = () => { labels = [label()]; return json({}, 504); };
    expect(await (await post("/buy", { ref: prices[0].ref })).json()).toMatchObject({ state: "bought", label: { number: "9400111" } });
    labels = [];
    await env.DB.exec("DELETE FROM app_state");
    prices = (await priced()).prices;
    onBuy = () => { throw new TypeError("down"); };
    expect(await code(await post("/buy", { ref: prices[0].ref }))).toBe("label_unknown");
    onBuy = null;
    expect(await code(await post("/buy", { ref: prices[0].ref }))).toBe("label_busy");
    expect(buys()).toHaveLength(2);
  });

  it("a plain no buys nothing, repeats no address, and can be tried again", async () => {
    const { prices } = await priced();
    for (const [message, want] of [
      ["Insufficient funds", { error: "label_no_funds" }], ["1 secret st (pat@example.com, 813-555-0100) is not a valid address", { error: "label_address", said: "… … …) is not a valid address" }],
      ["Shipment se-1 can't ship on this day", { error: "label_refused", said: "Shipment … can't ship on this day" }], ["", { error: "label_refused" }],
    ] as const) {
      onBuy = () => json({ errors: [{ message }] }, 400);
      expect(await (await post("/buy", { ref: prices[0].ref })).json()).toEqual(want);
    }
    onBuy = () => json({}, 401);
    expect(await code(await post("/buy", { ref: prices[0].ref }))).toBe("label_key");
    onBuy = null;
    expect((await post("/buy", { ref: prices[0].ref })).status).toBe(200);
  });

  it("prints only a PDF from ShipStation's own address", async () => {
    expect(await code(await post("/print"))).toBe("no_label");
    labels = [label()];
    const r = await post("/print");
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(await r.text()).toBe("%PDF-1.4 label");
    for (const pdf of ["https://evil.example/label.pdf", "http://api.shipstation.com/x", "https://api.shipstation.com.evil.example/x", null]) {
      labels = [label({ label_download: { pdf } })];
      expect((await post("/print")).status).toBe(409);
    }
    expect(seen.some((s) => s.url.includes("evil"))).toBe(false);
  });

  it("voids, and opens a shipped order again", async () => {
    labels = [label()];
    order = { ...order, status: "completed", shippedAt: "2026-12-22T16:00:00Z", tracking: [{ carrier: "USPS", number: "9400111" }] };
    onVoid = () => json({ approved: false, message: "no" });
    expect(await code(await post("/void"))).toBe("void_refused");
    expect(seen.some((s) => s.url.endsWith("/status"))).toBe(false);
    onVoid = null;
    expect(await (await post("/void")).json()).toEqual({ voided: true, reopened: true });
    expect(JSON.parse(seen.find((s) => s.url.endsWith("/status"))!.body!)).toEqual({ order: 3801, to: "reopen" });
    expect((await logs()).map((l) => [l.action, l.outcome])).toEqual([["store.label_voided", "error"], ["store.label_voided", "ok"]]);
  });

  it("sample data goes from ready to bought, printed, voided and back, with nothing outside", async () => {
    resetStoreMock();
    const e = makeEnv({ DEV_MOCK: "1" }), c = cookieFrom(await call(e, `${LOCAL}/auth/login?return=/`));
    const p = (step: string, body: unknown = {}) => call(e, `${LOCAL}/api/store/orders/9005/${step}`, { method: "POST", write: true, cookie: c, body: JSON.stringify(body) });
    const step = async () => (await (await call(e, `${LOCAL}/api/store/orders`, { cookie: c })).json<StoreData>()).orders.find((o) => o.id === 9005)!.step;
    seen.length = 0;
    expect((await p("status", { to: "packed" })).status).toBe(200);
    expect((await (await p("label")).json<LabelLook>()).state).toBe("ready");
    const { prices } = await (await p("label/prices", BOX)).json<LabelPrices>();
    expect((await p("label/buy", { ref: prices[1].ref })).status).toBe(200);
    expect(await step()).toBe("shipped");
    expect((await (await p("label/print")).text()).startsWith("%PDF-")).toBe(true);
    expect(await (await p("label/void")).json()).toEqual({ voided: true, reopened: true });
    expect(await step()).toBe("ship");
    expect(seen).toHaveLength(0);
    resetStoreMock();
  });
});
