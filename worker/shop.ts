// The website shop (WooCommerce on WCF's website), through WCF's own small add-on on the site: four POST routes and
// nothing else. The add-on, not this app, decides what leaves the shop: see "Store orders" in README.md.
//
//   list      open orders and the last 30 days' shipped ones
//   printed   set or undo one order's "ornaments printed" mark (the same mark the shop's print-ticket email sets)
//   status    packed, on hold, shipped or not shipped (off until an administrator lets staff do it there)
//   sales     dates, totals, products, state and ZIP code, with no names (the Development page)
//
// Needs WC_URL (the site's address, a var) and SHOP_ORDERS_KEY (a secret WCF's admin makes on the website). The key opens
// these four routes only: it is not a WooCommerce key and can't cancel an order, take a payment, or change a price or refund.
//
// Products and the members' shop (shop-control.ts) use a second add-on, website/app-shop.php, with a key of its own
// (SHOP_PRODUCTS_KEY): products, save, picture, catalog, checkout. Neither key opens the other's routes.

import { useMock } from "./data";
import type { Env } from "./types";

const TIMEOUT_MS = 15_000;
const PICTURE_TIMEOUT_MS = 40_000;   // the site makes several sizes of a new picture before it answers
export const SHOP_ROUTES = "/wp-json/wcf/v1/app-orders/";
export const PRODUCT_ROUTES = "/wp-json/wcf/v1/app-shop/";

/** The add-ons' own words for no. Anything else they say reads as "unavailable". */
const ORDER_NO = ["not_found", "not_open", "nothing_to_print", "changes_off", "moved"] as const;
const PRODUCT_NO = [
  "not_found", "changed", "changes_off", "closed", "not_available", "styled", "needs_price", "bad_name", "bad_text", "bad_price", "bad_sale", "bad_qty", "bad_weight", "bad_category",
  "bad_ship_class", "bad_file",
] as const;
export type ProductNo = (typeof PRODUCT_NO)[number];

/** code: the add-on's own word, "refused" for a bad key, or "unavailable". body: the rest of what it said. */
export class ShopError extends Error {
  constructor(readonly code: "refused" | "unavailable" | (typeof ORDER_NO)[number] | ProductNo, message: string, readonly body: Record<string, unknown> = {}) {
    super(message);
  }
}

/** The shop's address when it is a plain https site address, else null. */
export function shopBase(env: Env): URL | null {
  try {
    const u = new URL(env.WC_URL ?? "");
    return u.protocol === "https:" && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}
export function shopConfigured(env: Env): boolean {
  return Boolean(env.SHOP_ORDERS_KEY && shopBase(env));
}

export function productsConfigured(env: Env): boolean {
  return Boolean(env.SHOP_PRODUCTS_KEY && shopBase(env));
}

/** The members' shop is in the app here. On the website an administrator still has to open it. */
export const shopOpen = (env: Env, url: string): boolean => useMock(env, url) || (env.MEMBER_SHOP === "1" && productsConfigured(env));

export const shopCall = (env: Env, route: "list" | "printed" | "status" | "sales", body: Record<string, unknown> = {}): Promise<Record<string, unknown>> =>
  ask(env, SHOP_ROUTES + route, "X-WCF-App-Key", env.SHOP_ORDERS_KEY, body, ORDER_NO, TIMEOUT_MS);
export const productsCall = (env: Env, route: "products" | "save" | "picture" | "catalog" | "checkout", body: Record<string, unknown> = {}): Promise<Record<string, unknown>> =>
  ask(env, PRODUCT_ROUTES + route, "X-WCF-Shop-Key", env.SHOP_PRODUCTS_KEY, body, PRODUCT_NO, route === "picture" ? PICTURE_TIMEOUT_MS : TIMEOUT_MS);

/** One call to an add-on. Always POST: the site's host keeps copies of GET answers. Never follows a redirect with the key. */
async function ask(env: Env, path: string, header: string, key: string | undefined, body: Record<string, unknown>, no: readonly ShopError["code"][], timeout: number): Promise<Record<string, unknown>> {
  const base = shopBase(env);
  if (!base || !key) throw new ShopError("unavailable", "not configured");
  let res: Response;
  try {
    res = await fetch(new URL(path, base).href, {
      method: "POST",
      headers: { [header]: key, "Content-Type": "application/json", Accept: "application/json", "User-Agent": "WCF-staff-app" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw new ShopError("unavailable", e instanceof Error ? e.name : "no answer");
  }
  const got = (await res.json().catch(() => null)) as unknown;
  const o = got && typeof got === "object" && !Array.isArray(got) ? (got as Record<string, unknown>) : null;
  if (res.ok && o) return o;
  if (res.status === 401 || res.status === 403) throw new ShopError("refused", `shop ${res.status}`);
  const said = [400, 404, 409].includes(res.status) ? no.find((n) => n === o?.error) : undefined;
  if (said) throw new ShopError(said, `shop ${res.status}`, o ?? {});
  throw new ShopError("unavailable", `shop ${res.status}`);
}
