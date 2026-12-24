// The shop, from the app: staff change the products, and signed-in members shop (Seth, Dec 23 2026: "a store that only our
// app users can access", and "the regular website and this website shop controls").
//
// Staff, with the Shop manager role (asked of Salesforce on every call; Apex WCF_AppStore /store/manage):
//   GET  /api/shop/products               every product on the website, and where it shows
//   POST /api/shop/products               {"changes":{...}}  add one
//   POST /api/shop/products/:id           {"version":"...","changes":{...}}  change one
//   POST /api/shop/products/:id/picture   {"version":"...","photo":"base64"}  a new main picture
// Members, any account (off unless MEMBER_SHOP is "1"):
//   GET  /api/member/shop                 what they can buy
//   POST /api/member/shop/checkout        {"items":[{"id","qty"}]}  the address of the website's checkout with those in the cart
//
// Products live in WooCommerce and nothing is copied here. Everything goes through WCF's own add-on on the site
// (website/app-shop.php), which checks it all again and has its own switches: until an administrator turns them on there,
// nothing can be changed and members can't check out. Nothing here deletes a product or touches orders, customers,
// payments, shipping rates or settings. Members pay on the website. The website is sent what they picked and never who
// they are. The log gets the product's number and which fields changed: never the words or amounts.

import { Hono } from "hono";
import {
  PLACES, SHOP_MAX, type CartItem, type MemberOffer, type MemberProduct, type MemberShop, type OfferChanges, type Place, type ShopChanges, type ShopChoice, type ShopNamed, type ShopOffer, type ShopProduct,
  type ShopProductsData,
} from "../src/lib/shop";
import { bytesToB64 } from "./crypto";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { noInput, requireMember, wait } from "./member";
import { slowDown, type Limit } from "./member-store";
import { photoField } from "./photo-data";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { notShared } from "./shared-account";
import { ShopError, productsCall, productsConfigured, shopBase, shopOpen } from "./shop";
import { drawn, sampleCatalog, sampleCheckout, samplePicture, sampleProducts, sampleSave } from "./shop-sample";
import type { Env, MemberVars, Vars } from "./types";

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter((i): i is Obj => Boolean(i) && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const prose = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, " ").trim().slice(0, max) : "");
const whole = (x: unknown, min: number, max: number): number | null => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null);
const recordNo = (x: unknown) => whole(x, 1, Number.MAX_SAFE_INTEGER);
const isPlace = (x: unknown): x is Place => (PLACES as readonly unknown[]).includes(x);

// ── re-shaping what the website says ─────────────────────────────────────────

/** A picture only from the shop's own site. */
function picture(x: unknown, base: URL | null): string | null {
  if (typeof x !== "string" || !base) return null;
  try {
    const u = new URL(x);
    return u.origin === base.origin && u.pathname.startsWith("/wp-content/") ? u.href : null;
  } catch {
    return null;
  }
}
const offer = (o: Obj): ShopOffer => ({
  price: whole(o.price, 0, 100_000_000), sale: whole(o.sale, 0, 100_000_000), inStock: o.inStock === true, qty: whole(o.qty, -1_000_000, 10_000_000),
});
const named = (x: unknown): ShopNamed[] => list(x).slice(0, 300).flatMap((o) => { const id = recordNo(o.id), name = line(o.name, 80); return id && name ? [{ id, name }] : []; });

export function cleanProduct(x: unknown, base: URL | null): ShopProduct | null {
  const o = obj(x), id = recordNo(o.id);
  if (!id || typeof o.version !== "string" || !/^[0-9a-f]{24}$/.test(o.version) || !isPlace(o.place)) return null;
  return {
    id, version: o.version, kind: o.kind === "choices" ? "choices" : "one", place: o.place, name: line(o.name, SHOP_MAX.name) || "No name", text: prose(o.text, SHOP_MAX.text), styled: o.styled === true,
    ...offer(o), ounces: typeof o.ounces === "number" && o.ounces > 0 && o.ounces < 100_000 ? o.ounces : null, shipClass: recordNo(o.shipClass),
    categories: (Array.isArray(o.categories) ? o.categories : []).flatMap((c) => recordNo(c) ?? []).slice(0, 50), picture: picture(o.picture, base),
    choices: list(o.choices).slice(0, 200).flatMap((c): ShopChoice[] => { const n = recordNo(c.id); return n ? [{ id: n, name: line(c.name, 120) || "Choice", ...offer(c) }] : []; }),
    url: base && base.hostname !== "sample.invalid" ? new URL(`/wp-admin/post.php?post=${id}&action=edit`, base).href : null,
  };
}
export function cleanProducts(x: unknown, base: URL | null): ShopProductsData {
  const o = obj(x);
  return {
    configured: true, available: Array.isArray(o.products), asOf: typeof o.asOf === "string" && !Number.isNaN(Date.parse(o.asOf)) ? o.asOf : new Date().toISOString(),
    canChange: o.canChange === true, membersOpen: o.membersOpen === true, truncated: o.truncated === true,
    categories: named(o.categories), shipClasses: named(o.shipClasses), products: list(o.products).slice(0, 300).flatMap((p) => cleanProduct(p, base) ?? []),
  };
}
const nothing = (configured: boolean): ShopProductsData => ({
  configured, available: false, asOf: new Date().toISOString(), canChange: false, membersOpen: false, truncated: false, categories: [], shipClasses: [], products: [],
});

export function cleanCatalog(x: unknown, base: URL | null): MemberShop {
  const products = list(obj(x).products).slice(0, 300).flatMap((o): MemberProduct[] => {
    const id = recordNo(o.id), name = line(o.name, SHOP_MAX.name);
    const offers = list(o.offers).slice(0, 200).flatMap((f): MemberOffer[] => {
      const n = recordNo(f.id), cents = whole(f.price, 0, 100_000_000), was = whole(f.was, 1, 100_000_000);
      return n && cents !== null ? [{ id: n, name: line(f.name, 120), price: cents, was: was !== null && was > cents ? was : null, most: whole(f.most, 0, SHOP_MAX.each) ?? 0 }] : [];
    });
    return id && name && offers.length > 0 ? [{ id, name, text: prose(o.text, SHOP_MAX.text), picture: picture(o.picture, base), only: o.only === true, offers }] : [];
  });
  return { open: true, products };
}

// ── checking what staff send ─────────────────────────────────────────────────

const OFFER_KEYS = ["price", "sale", "inStock", "qty"];
const KEYS = ["name", "text", "place", "ounces", "shipClass", "category", "choices", ...OFFER_KEYS];
const only = (o: Obj, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

/** Price and stock, or what is wrong with them. */
function readOffer(o: Obj): OfferChanges | string {
  const out: OfferChanges = {};
  if ("price" in o) {
    const p = whole(o.price, SHOP_MAX.minCents, SHOP_MAX.cents);
    if (p === null) return "bad_price";
    out.price = p;
  }
  if ("sale" in o) {
    const s = o.sale === null ? null : whole(o.sale, SHOP_MAX.minCents, SHOP_MAX.cents);
    if (s === null && o.sale !== null) return "bad_sale";
    if (s !== null && out.price !== undefined && s >= out.price) return "bad_sale";
    out.sale = s;
  }
  if ("qty" in o) {
    const q = o.qty === null ? null : whole(o.qty, 0, SHOP_MAX.qty);
    if (q === null && o.qty !== null) return "bad_qty";
    out.qty = q;
  }
  if ("inStock" in o) {
    if (typeof o.inStock !== "boolean") return "bad_request";
    out.inStock = o.inStock;
  }
  return out;
}
/** The changes, field by field, or why not. The website checks them all again. */
export function readChanges(x: unknown, adding: boolean): ShopChanges | string {
  const o = obj(x);
  if (Object.keys(o).length === 0 || !only(o, KEYS)) return "bad_request";
  const offers = readOffer(o);
  if (typeof offers === "string") return offers;
  const out: ShopChanges = { ...offers };
  if ("name" in o) {
    const name = line(o.name, SHOP_MAX.name + 1);
    if (!name || name.length > SHOP_MAX.name) return "bad_name";
    out.name = name;
  }
  if ("text" in o) {
    if (typeof o.text !== "string" || o.text.length > SHOP_MAX.text) return "bad_text";
    out.text = prose(o.text, SHOP_MAX.text);
  }
  if ("place" in o) {
    if (!isPlace(o.place)) return "bad_request";
    out.place = o.place;
  }
  if ("ounces" in o) {
    if (typeof o.ounces !== "number" || !(o.ounces > 0) || o.ounces > SHOP_MAX.ounces) return "bad_weight";
    out.ounces = Math.round(o.ounces * 10) / 10 || 0.1;
  }
  if ("category" in o) {
    const id = recordNo(o.category);
    if (!id) return "bad_category";
    out.category = id;
  }
  if ("shipClass" in o) {
    const id = recordNo(o.shipClass);
    if (!id) return "bad_ship_class";
    out.shipClass = id;
  }
  if ("choices" in o) {
    if (adding || !Array.isArray(o.choices) || o.choices.length === 0 || o.choices.length > 200) return "bad_request";
    const seen = new Set<number>(), choices: NonNullable<ShopChanges["choices"]> = [];
    for (const c of o.choices) {
      const v = obj(c), id = recordNo(v.id);
      if (!id || seen.has(id) || !only(v, ["id", ...OFFER_KEYS]) || Object.keys(v).length < 2) return "bad_request";
      const f = readOffer(v);
      if (typeof f === "string") return f;
      seen.add(id);
      choices.push({ id, ...f });
    }
    out.choices = choices;
  }
  if (adding && (!out.name || out.price === undefined || out.ounces === undefined || !out.category)) return "bad_request";
  return out;
}

// ── staff routes ─────────────────────────────────────────────────────────────

export const shopStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
shopStaff.use("*", requireSession);

/** Salesforce says whether this person holds WCF Shop Manager. Throws its 403 when they don't. */
async function mayManage(c: C): Promise<void> {
  const a = obj(await apex<unknown>(c.env, c.get("session"), "GET", "/store/manage"));
  if (a.allowed !== true) throw new SalesforceError("forbidden", "shop_only");
}
const denied = (e: unknown) => e instanceof SalesforceError && e.code === "forbidden";
const fail = (c: C, e: unknown) => (denied(e) ? c.json({ error: "shop_only" }, 403) : handleSfError(c, e));
const SAMPLE_BASE = new URL("https://sample.invalid");

shopStaff.get("/products", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) {
    const d = cleanProducts(sampleProducts(), SAMPLE_BASE);
    return c.json({ ...d, products: drawn(d.products) });
  }
  try {
    await mayManage(c);
  } catch (e) {
    return fail(c, e);
  }
  if (!productsConfigured(c.env)) return c.json(nothing(false));
  try {
    return c.json(cleanProducts(await productsCall(c.env, "products"), shopBase(c.env)));
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    console.error("shop_products", e.code, e.message);
    return c.json(nothing(true));
  }
});

/** One change: the role first, then the website, then the log, whatever happened. */
async function change(c: C, action: "shop.add" | "shop.change" | "shop.picture", id: number | null, what: string, send: (mock: boolean) => Obj | Promise<Obj>) {
  const s = c.get("session"), mock = useMock(c.env, c.req.url);
  const log = (outcome: "ok" | "denied" | "error", no: number | null, detail: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, outcome, detail: `${no ? `product ${no}: ` : ""}${detail}` });
  if (!mock) {
    try {
      await mayManage(c);
    } catch (e) {
      await log(denied(e) ? "denied" : "error", id, e instanceof SalesforceError ? e.code : "error");
      return fail(c, e);
    }
    if (!productsConfigured(c.env)) return c.json({ error: "shop_unavailable" }, 502);
  }
  try {
    const product = cleanProduct((await send(mock)).product, mock ? SAMPLE_BASE : shopBase(c.env));
    if (!product || (id !== null && product.id !== id)) throw new ShopError("unavailable", "answer without the product");
    await log("ok", product.id, what);
    return c.json({ product: mock ? drawn([product])[0] : product });
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    await log("error", id, e.code);
    if (e.code === "unavailable" || e.code === "refused") return c.json({ error: "shop_unavailable" }, 502);
    return c.json({ error: e.code === "not_found" ? "product_not_found" : e.code }, e.code === "not_found" ? 404 : e.code.startsWith("bad_") || e.code === "needs_price" ? 400 : 409);
  }
}
const productId = (c: C) => { const id = c.req.param("id") ?? ""; return /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null; };
const isVersion = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{24}$/.test(x);

shopStaff.post("/products", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!b || !only(b, ["changes"])) return c.json({ error: "bad_request" }, 400);
  const changes = readChanges(b.changes, true);
  if (typeof changes === "string") return c.json({ error: changes }, 400);
  return change(c, "shop.add", null, "added", (mock) => (mock ? sampleSave(null, null, changes) : productsCall(c.env, "save", { id: null, changes })));
});
shopStaff.post("/products/:id", requireAppWrite, async (c) => {
  const id = productId(c), b = await jsonObject(c);
  if (!id || !b || !only(b, ["version", "changes"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  const version = b.version, changes = readChanges(b.changes, false);
  if (typeof changes === "string") return c.json({ error: changes }, 400);
  return change(c, "shop.change", id, Object.keys(changes).sort().join(", "), (mock) => (mock ? sampleSave(id, version, changes) : productsCall(c.env, "save", { id, version, changes })));
});
shopStaff.post("/products/:id/picture", requireAppWrite, async (c) => {
  const id = productId(c), b = await jsonObject(c);
  if (!id || !b || !only(b, ["version", "photo"]) || !isVersion(b.version)) return c.json({ error: "bad_request" }, 400);
  const version = b.version, jpeg = photoField(b.photo);
  if (typeof jpeg === "string") return c.json({ error: jpeg === "photo_required" || jpeg === "no_file" ? "bad_file" : jpeg }, jpeg === "too_big" ? 413 : 400);
  return change(c, "shop.picture", id, "picture", (mock) => (mock ? samplePicture(id, version) : productsCall(c.env, "picture", { id, version, jpeg: bytesToB64(jpeg) })));
});

// ── member routes ────────────────────────────────────────────────────────────

const LOOK: Limit = { free: 120, capS: 60 };
const CHECKOUT: Limit = { free: 20, capS: 600 };

/** What a member picked, or null. */
export function readCart(b: Obj | null): CartItem[] | null {
  if (!b || !only(b, ["items"]) || !Array.isArray(b.items) || b.items.length === 0 || b.items.length > SHOP_MAX.lines) return null;
  const seen = new Set<number>(), out: CartItem[] = [];
  for (const x of b.items) {
    const o = obj(x), id = recordNo(o.id), qty = whole(o.qty, 1, SHOP_MAX.each);
    if (!id || !qty || seen.has(id) || !only(o, ["id", "qty"])) return null;
    seen.add(id);
    out.push({ id, qty });
  }
  return out;
}

export const memberShop = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberShop.use("*", requireMember, async (c, next) => {
  if (!shopOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  await next();
});

memberShop.get("/", noInput, async (c) => {
  if (useMock(c.env, c.req.url)) {
    const d = cleanCatalog(sampleCatalog(), SAMPLE_BASE);
    return c.json({ ...d, products: drawn(d.products) });
  }
  const w = await slowDown(c.env, "shop-look", c.get("member").memberId, LOOK);
  if (w) return wait(c, w);
  try {
    return c.json(cleanCatalog(await productsCall(c.env, "catalog"), shopBase(c.env)));
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    if (e.code === "closed") return c.json({ open: false, products: [] } satisfies MemberShop);
    console.error("shop_catalog", e.code, e.message);
    return c.json({ error: "shop_unavailable" }, 502);
  }
});

memberShop.post("/checkout", requireAppWrite, notShared, noInput, async (c) => {
  const items = readCart(await jsonObject(c));
  if (!items) return c.json({ error: "bad_request" }, 400);
  const mock = useMock(c.env, c.req.url);
  const w = mock ? 0 : await slowDown(c.env, "shop-checkout", c.get("member").memberId, CHECKOUT);
  if (w) return wait(c, w);
  try {
    if (mock) return c.json(sampleCheckout(items));
    const { ticket } = await productsCall(c.env, "checkout", { items });
    if (typeof ticket !== "string" || !/^[0-9a-f]{64}$/.test(ticket)) throw new ShopError("unavailable", "answer without a ticket");
    return c.json({ url: new URL(`/?wcf-members-cart=${ticket}`, shopBase(c.env)!).href });
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    if (e.code === "closed") return c.json({ error: "shop_closed" }, 409);
    if (e.code === "not_available") {
      const gone = Array.isArray(e.body.items) ? e.body.items : [];
      return c.json({ error: "not_available", items: items.filter((i) => gone.includes(i.id)).map((i) => i.id) }, 409);
    }
    console.error("shop_checkout", e.code, e.message);
    return c.json({ error: "shop_unavailable" }, 502);
  }
});
