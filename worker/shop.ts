// The website shop (WooCommerce on WCF's website), through WCF's own small add-on on the site: three POST routes and
// nothing else. The add-on, not this app, decides what leaves the shop: see "Store orders" in README.md.
//
//   list      open orders and the last 30 days' shipped ones
//   printed   set or undo one order's "ornaments printed" mark (the same mark the shop's print-ticket email sets)
//   sales     dates, totals, products, state and ZIP code, with no names (the Development page)
//
// Needs WC_URL (the site's address, a var) and SHOP_ORDERS_KEY (a secret WCF's admin makes on the website). The key opens
// these three routes only: it is not a WooCommerce key and can't change an order's status, price or refund.

import type { Env } from "./types";

const TIMEOUT_MS = 15_000;
export const SHOP_ROUTES = "/wp-json/wcf/v1/app-orders/";

/** code: the add-on's own word (not_open, nothing_to_print, not_found), "refused" for a bad key, or "unavailable". */
export class ShopError extends Error {
  constructor(readonly code: "refused" | "not_open" | "nothing_to_print" | "not_found" | "unavailable", message: string) {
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

/** One call to the add-on. Always POST: the site's host keeps copies of GET answers. Never follows a redirect with the key. */
export async function shopCall(env: Env, route: "list" | "printed" | "sales", body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const base = shopBase(env);
  if (!base || !env.SHOP_ORDERS_KEY) throw new ShopError("unavailable", "not configured");
  let res: Response;
  try {
    res = await fetch(new URL(SHOP_ROUTES + route, base).href, {
      method: "POST",
      headers: { "X-WCF-App-Key": env.SHOP_ORDERS_KEY, "Content-Type": "application/json", Accept: "application/json", "User-Agent": "WCF-staff-app" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new ShopError("unavailable", e instanceof Error ? e.name : "no answer");
  }
  const got = (await res.json().catch(() => null)) as unknown;
  const o = got && typeof got === "object" && !Array.isArray(got) ? (got as Record<string, unknown>) : null;
  if (res.ok && o) return o;
  if (res.status === 401 || res.status === 403) throw new ShopError("refused", `shop ${res.status}`);
  if ((res.status === 404 || res.status === 409) && (o?.error === "not_found" || o?.error === "not_open" || o?.error === "nothing_to_print")) {
    throw new ShopError(o.error, `shop ${res.status}`);
  }
  throw new ShopError("unavailable", `shop ${res.status}`);
}
