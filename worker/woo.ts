// The WCF website shop (WooCommerce), read only, for the Development page and the donor map.
//
// Needs a READ-ONLY REST API key made in WooCommerce (Settings > Advanced > REST API): the secrets WC_KEY and WC_SECRET
// (wrangler secret put, never committed) and the var WC_URL (the site's address). Without them the shop block says
// "not connected yet". Only these leave this file: order number, date, status, item count, total, refunds, product
// names and quantities, and the shipping state and 5-digit ZIP (the ZIP only to count orders by county, in the Worker).
// Never a buyer's name, email, phone or street address.

import { STATES } from "../src/lib/development";
import type { Env } from "./types";

export interface WooOrder {
  number: string; date: string | null; status: string; items: number; total: number; refunded: number;
  state: string | null; zip: string | null; lines: { name: string; quantity: number; total: number }[];
}

/** Orders that are paid for. "on-hold" waits for payment; "refunded" is counted apart. */
export const PAID = ["processing", "completed"];
const STATUSES = "processing,completed,on-hold,refunded";
const FIELDS = "id,number,status,date_created,total,line_items,refunds,shipping.state,shipping.postcode,shipping.country,billing.state,billing.postcode,billing.country";
const TIMEOUT_MS = 15_000;
export const MAX_PAGES = 20;

export class WooError extends Error {}

export function wooConfigured(env: Env): boolean {
  return Boolean(env.WC_KEY && env.WC_SECRET && shopBase(env));
}
function shopBase(env: Env): URL | null {
  try {
    const u = new URL(env.WC_URL ?? "");
    return u.protocol === "https:" && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const money = (x: unknown): number => {
  const n = typeof x === "number" ? x : typeof x === "string" ? Number(x) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A U.S. state and 5-digit ZIP from the shipping address, else the billing address. Nothing else is kept. */
function place(o: Record<string, unknown>): { state: string | null; zip: string | null } {
  for (const a of [obj(o.shipping), obj(o.billing)]) {
    const country = text(a.country, 4).toUpperCase();
    const state = text(a.state, 4).toUpperCase();
    if (!state) continue;
    if (country && country !== "US") return { state: null, zip: null };
    const zip = /^(\d{5})(-?\d{4})?$/.exec(text(a.postcode, 12));
    return { state: STATES[state] ? state : null, zip: zip ? zip[1] : null };
  }
  return { state: null, zip: null };
}

/** One order, field by field. */
export function shapeOrder(x: unknown): WooOrder | null {
  const o = obj(x);
  const number = text(o.number, 20) || (typeof o.id === "number" ? String(o.id) : "");
  const status = text(o.status, 20);
  if (!number || !status) return null;
  const lines = (Array.isArray(o.line_items) ? o.line_items : []).map((l) => {
    const li = obj(l);
    const quantity = typeof li.quantity === "number" && Number.isInteger(li.quantity) && li.quantity > 0 ? li.quantity : 0;
    return { name: text(li.parent_name, 80) || text(li.name, 80) || "Item", quantity, total: money(li.total) };
  }).slice(0, 50);
  const refunded = (Array.isArray(o.refunds) ? o.refunds : []).reduce((s: number, r) => s + Math.abs(money(obj(r).total)), 0);
  const date = /^\d{4}-\d{2}-\d{2}/.exec(text(o.date_created, 30));
  return {
    number, status, date: date ? date[0] : null, total: money(o.total), refunded: Math.round(refunded * 100) / 100,
    items: lines.reduce((s, l) => s + l.quantity, 0), lines, ...place(o),
  };
}

/** Orders created on or after `after` (YYYY-MM-DD, the shop's own time zone), newest first, up to MAX_PAGES pages. */
export async function fetchOrders(env: Env, after: string): Promise<{ orders: WooOrder[]; truncated: boolean }> {
  const base = shopBase(env);
  if (!base || !env.WC_KEY || !env.WC_SECRET) throw new WooError("not configured");
  const auth = "Basic " + btoa(`${env.WC_KEY}:${env.WC_SECRET}`);
  const orders: WooOrder[] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, MAX_PAGES); page++) {
    const u = new URL("/wp-json/wc/v3/orders", base);
    u.search = new URLSearchParams({
      after: `${after}T00:00:00`, status: STATUSES, per_page: "100", page: String(page), orderby: "date", order: "desc", _fields: FIELDS,
    }).toString();
    // "manual", since the Workers runtime refuses "error": a redirect then fails the ok check below.
    const res = await fetch(u.toString(), { headers: { Authorization: auth, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new WooError(`shop ${res.status}`);
    const body = await res.json().catch(() => null);
    if (!Array.isArray(body)) throw new WooError("shop answered oddly");
    for (const x of body) {
      const o = shapeOrder(x);
      if (o) orders.push(o);
    }
    const total = Number(res.headers.get("X-WP-TotalPages"));
    pages = Number.isInteger(total) && total > 0 ? total : 1;
  }
  return { orders, truncated: pages > MAX_PAGES };
}
