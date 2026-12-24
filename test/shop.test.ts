// Shop products (staff): who may see and change them, what may come from the website, and what may go to it.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { testJpeg } from "./photo-fake";
import { cleanCatalog, cleanProducts, readCart, readChanges } from "../worker/shop-control";
import { resetShopMock } from "../worker/shop-sample";
import { fromCents, priceRange, toCents, type ShopProduct, type ShopProductsData } from "../src/lib/shop";

const APP = "https://app.warriorschoice.org";
const LOCAL = "http://localhost:5173";
const SHOP = "https://shop.example.org";
const ORG = "00DWK000000TEST1AA";
const STAFF = "005WK000000TEST1AA";
const SF = "https://example--sandbox.sandbox.my.salesforce.com";
const KEY = "wcfs_" + "b".repeat(64);
const V = "a".repeat(24);
const PHOTO = btoa(String.fromCharCode(...testJpeg(480, 480)));
const E = (over: Parameters<typeof makeEnv>[0] = {}) => makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, WC_URL: SHOP, SHOP_ORDERS_KEY: "wcfo_orders", SHOP_PRODUCTS_KEY: KEY, ...over });

const product = (over: Record<string, unknown> = {}) => ({
  id: 991, version: V, kind: "one", place: "website", name: "Cap", text: "A cap.", styled: false, price: 2500, sale: null, inStock: true, qty: null, ounces: 5, shipClass: 5, categories: [1],
  picture: `${SHOP}/wp-content/uploads/cap.jpg`, choices: [], cost: 700, supplier: "SECRET Supplier", ...over,
});
const answer = (products: unknown[]) => ({ version: 1, asOf: "2026-12-23T17:00:00Z", canChange: true, membersOpen: false, truncated: false, categories: [{ id: 1, name: "Hats", count: 3 }], shipClasses: [], products });
const one = (over: Record<string, unknown>) => cleanProducts(answer([product(over)]), new URL(SHOP)).products[0];

describe("shop: amounts", () => {
  it("reads dollars exactly and refuses what isn't an amount", () => {
    for (const [s, c] of [["24.99", 2499], ["$1,200", 120000], ["15", 1500], ["0.5", 50], [" 19.90 ", 1990], ["1.005", null], ["", null], ["-5", null], ["1e3", null], ["12,00", null], ["abc", null]] as const) expect([s, toCents(s)]).toEqual([s, c]);
    for (const c of [1, 1999, 2010, 500000]) expect(toCents(fromCents(c))).toBe(c);
    expect([priceRange([]), priceRange([1500, 1500]), priceRange([2000, 1500])]).toEqual(["No price", "$15.00", "$15.00 to $20.00"]);
  });
});

describe("shop: re-shaping what the website says", () => {
  it("keeps only the known fields, and pictures only from the shop's own site", () => {
    const d = cleanProducts(answer([product()]), new URL(SHOP));
    expect(JSON.stringify(d)).not.toMatch(/SECRET|cost|supplier|count/);
    expect(d.products[0]).toMatchObject({ id: 991, place: "website", price: 2500, picture: `${SHOP}/wp-content/uploads/cap.jpg`, url: `${SHOP}/wp-admin/post.php?post=991&action=edit` });
    for (const picture of ["https://evil.example/wp-content/x.jpg", "javascript:alert(1)", `${SHOP}/?track=1`, "data:image/svg+xml,x", 7]) expect(one({ picture }).picture).toBeNull();
  });
  it("drops what it can't read instead of guessing", () => {
    for (const bad of [{ id: "991" }, { id: -1 }, { version: "x" }, { place: "everywhere" }]) expect(one(bad), JSON.stringify(bad)).toBeUndefined();
    expect(one({ price: "25", sale: 1.5, qty: "3" })).toMatchObject({ price: null, sale: null, qty: null });
    expect(cleanProducts("nonsense", null)).toMatchObject({ available: false, canChange: false, membersOpen: false, products: [] });
  });
  it("members get no stock count, only how many they can take at once", () => {
    const c = cleanCatalog({ products: [{ id: 1, name: "Coin", text: "x", picture: null, only: true, place: "members", qty: 40, offers: [{ id: 1, name: "", price: 1500, was: 1800, most: 99, qty: 40 }] }, { id: 2, name: "No offers", offers: [] }] }, null);
    expect(c).toEqual({ open: true, products: [{ id: 1, name: "Coin", text: "x", picture: null, only: true, offers: [{ id: 1, name: "", price: 1500, was: 1800, most: 0 }] }] });
  });
});

describe("shop: checking what is sent", () => {
  it("takes known fields within limits, and nothing else", () => {
    expect(readChanges({ price: 2499, sale: 1999, qty: 5, name: "  Cap  ", place: "both" }, false)).toEqual({ price: 2499, sale: 1999, qty: 5, name: "Cap", place: "both" });
    expect(readChanges({ sale: null, qty: null, inStock: false }, false)).toEqual({ sale: null, qty: null, inStock: false });
    for (const [x, why] of [
      [{}, "bad_request"], [{ status: "publish" }, "bad_request"], [{ price: 49 }, "bad_price"], [{ price: 24.5 }, "bad_price"], [{ price: "2500" }, "bad_price"], [{ price: null }, "bad_price"], [{ price: 500001 }, "bad_price"],
      [{ price: 1000, sale: 1000 }, "bad_sale"], [{ qty: -1 }, "bad_qty"], [{ qty: 1.5 }, "bad_qty"], [{ name: "" }, "bad_name"], [{ name: "x".repeat(121) }, "bad_name"], [{ text: 7 }, "bad_text"], [{ place: "trash" }, "bad_request"],
      [{ ounces: 0 }, "bad_weight"], [{ category: "1" }, "bad_category"], [{ choices: [] }, "bad_request"], [{ choices: [{ id: 5 }] }, "bad_request"], [{ choices: [{ id: 5, price: 1 }] }, "bad_price"],
      [{ choices: [{ id: 5, price: 100 }, { id: 5, price: 200 }] }, "bad_request"], [{ choices: [{ id: 5, name: "x" }] }, "bad_request"],
    ] as const) expect([x, readChanges(x, false)]).toEqual([x, why]);
    expect(readChanges({ name: "Cap", price: 2500 }, true)).toBe("bad_request");
  });
  it("reads a cart", () => {
    expect(readCart({ items: [{ id: 5, qty: 2 }] })).toEqual([{ id: 5, qty: 2 }]);
    for (const x of [null, {}, { items: [] }, { items: [{ id: 5, qty: 0 }] }, { items: [{ id: 5, qty: 11 }] }, { items: [{ id: "5", qty: 1 }] }, { items: [{ id: 5, qty: 1, price: 1 }] }, { items: [{ id: 5, qty: 1 }], percent: 10 }, { items: [{ id: 5, qty: 1 }, { id: 5, qty: 1 }] }])
      expect(readCart(x as never), JSON.stringify(x)).toBeNull();
  });
});

describe("shop: staff routes", () => {
  let allowed = true, cookie = "", seen: Seen[] = [];
  let shop: (path: string, body: Record<string, unknown>) => Response;
  const toShop = () => seen.filter((s) => s.url.startsWith(SHOP));
  beforeEach(async () => {
    for (const t of ["sessions", "oauth_states", "audit_log"]) await env.DB.exec(`DELETE FROM ${t}`);
    allowed = true;
    shop = (p, b) => (p.endsWith("/products") ? json(answer([product()])) : json({ product: product({ id: b.id ?? 1200, version: "b".repeat(24) }) }));
    seen = outside((u, init) => {
      if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
      if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
      if (u.origin === SF && u.pathname === "/services/apexrest/wcfapp/v1/store/manage") return allowed ? json({ allowed: true }) : json({ error: "not_allowed" }, 403);
      if (u.origin === SHOP) {
        const h = new Headers(init?.headers);
        expect([init?.redirect, init?.method, h.get("X-WCF-Shop-Key"), h.get("X-WCF-App-Key")]).toEqual(["manual", "POST", KEY, null]);
        return shop(u.pathname, JSON.parse(String(init?.body)) as Record<string, unknown>);
      }
      return undefined;
    });
    const login = await call(E(), `${APP}/auth/login`);
    const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
    cookie = cookieFrom(await call(E(), `${APP}/auth/callback?code=abc&state=${state}`));
    seen.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());
  const get = (e = E()) => call(e, `${APP}/api/shop/products`, { cookie });
  const post = (path: string, body: unknown, e = E(), write = true) => call(e, `${APP}/api/shop/products${path}`, { method: "POST", write, cookie, body: JSON.stringify(body) });
  const lastLog = () => env.DB.prepare("SELECT action, outcome, detail FROM audit_log ORDER BY id DESC LIMIT 1").first();

  it("asks Salesforce first, every time, and stops there for anyone without the role", async () => {
    allowed = false;
    expect([(await get()).status, await (await get()).json()]).toEqual([403, { error: "shop_only" }]);
    for (const [p, b] of [["", { changes: { name: "Cap", price: 2500, ounces: 5, category: 1 } }], ["/991", { version: V, changes: { price: 100 } }], ["/991/picture", { version: V, photo: PHOTO }]] as const) {
      expect([p, (await post(p, b)).status]).toEqual([p, 403]);
      expect(await lastLog()).toMatchObject({ outcome: "denied" });
    }
    expect(toShop()).toEqual([]);
    expect((await call(E(), `${APP}/api/shop/products`)).status).toBe(401);
    expect((await post("/991", { version: V, changes: { price: 100 } }, E(), false)).status).toBe(403);
  });

  it("lists products, and says so when the website isn't connected or doesn't answer", async () => {
    const d = await (await get()).json<ShopProductsData>();
    expect([d.available, d.canChange, d.products.length]).toEqual([true, true, 1]);
    for (const over of [{ SHOP_PRODUCTS_KEY: "" }, { WC_URL: "http://shop.example.org" }]) expect(await (await get(E(over))).json()).toMatchObject({ configured: false, products: [] });
    for (const r of [json({}, 500), json({ code: "rest_forbidden" }, 401), new Response("<html>"), new Response(null, { status: 302, headers: { location: "https://evil.example" } })]) {
      shop = () => r;
      expect(await (await get()).json()).toMatchObject({ configured: true, available: false });
    }
  });

  it("saves exactly what was changed, and logs which fields, never the words or amounts", async () => {
    const r = await post("/991", { version: V, changes: { price: 2699, name: "Better Cap" } });
    expect([r.status, (await r.json<{ product: ShopProduct }>()).product.id]).toEqual([200, 991]);
    expect(toShop().map((s) => [new URL(s.url).pathname, JSON.parse(s.body!)])).toEqual([["/wp-json/wcf/v1/app-shop/save", { id: 991, version: V, changes: { price: 2699, name: "Better Cap" } }]]);
    expect(await lastLog()).toEqual({ action: "shop.change", outcome: "ok", detail: "product 991: name, price" });
    await post("", { changes: { name: "New", price: 1000, ounces: 3, category: 1 } });
    expect(await lastLog()).toEqual({ action: "shop.add", outcome: "ok", detail: "product 1200: added" });
    expect((await post("/991/picture", { version: V, photo: PHOTO })).status).toBe(200);
    expect(await lastLog()).toEqual({ action: "shop.picture", outcome: "ok", detail: "product 991: picture" });
  });

  it("refuses bad input before the website hears of it", async () => {
    for (const [p, b, status] of [["/991", { changes: { price: 100 } }, 400], ["/991", { version: V, changes: { price: 1 } }, 400], ["/abc", { version: V, changes: { price: 100 } }, 400], ["/991", { version: V, changes: { price: 100 }, id: 5 }, 400], ["/991/picture", { version: V, photo: btoa("<svg/>") }, 400], ["", { changes: { name: "x" } }, 400], ["", "x", 400]] as const)
      expect([JSON.stringify(b), (await post(p, b)).status]).toEqual([JSON.stringify(b), status]);
    expect(toShop()).toEqual([]);
  });

  it("passes on the website's own reasons, and never calls an unclear answer a success", async () => {
    for (const [r, status, error] of [[json({ error: "changed" }, 409), 409, "changed"], [json({ error: "changes_off" }, 409), 409, "changes_off"], [json({ error: "needs_price" }, 400), 400, "needs_price"], [json({ error: "not_found" }, 404), 404, "product_not_found"],
      [json({ error: "<b>odd</b>" }, 400), 502, "shop_unavailable"], [json({ product: product({ id: 5 }) }), 502, "shop_unavailable"], [json({ ok: true }), 502, "shop_unavailable"]] as const) {
      shop = () => r;
      const got = await post("/991", { version: V, changes: { price: 2699 } });
      expect([got.status, await got.json()]).toEqual([status, { error }]);
      expect(await lastLog()).toMatchObject({ outcome: "error" });
    }
  });

  it("works with sample data on localhost, and asks nobody", async () => {
    resetShopMock();
    vi.restoreAllMocks();
    const fetched = outside();
    const e = makeEnv({ DEV_MOCK: "1" });
    const login = await call(e, `${LOCAL}/auth/login`);
    const ck = cookieFrom(login);
    const read = async () => (await call(e, `${LOCAL}/api/shop/products`, { cookie: ck })).json<ShopProductsData>();
    const save = (p: ShopProduct, changes: unknown) => call(e, `${LOCAL}/api/shop/products/${p.id}`, { method: "POST", write: true, cookie: ck, body: JSON.stringify({ version: p.version, changes }) });
    const cap = (await read()).products.find((p) => p.name.includes("Cap"))!;
    expect((await save(cap, { price: 2600 })).status).toBe(200);
    expect((await save(cap, { price: 2700 })).status).toBe(409);
    expect((await read()).products.find((p) => p.id === cap.id)?.price).toBe(2600);
    expect(fetched).toEqual([]);
  });
});
