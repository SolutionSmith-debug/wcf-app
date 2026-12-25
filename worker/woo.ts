// The WCF website shop's totals, for the Development page and the donor map. Read through WCF's own add-on on the website
// (shop.ts, website/app-orders.php), which sends these and nothing more: order number, date, status, total, refunds,
// product names and quantities, and the state and 5-digit ZIP it ships to (the ZIP only to count orders by county, in the
// Worker). Never a buyer's name, email, phone or street address.

import { STATES } from "../src/lib/development";
import { ShopError, shopCall } from "./shop";
import type { Env } from "./types";

export interface WooOrder {
  number: string; date: string | null; status: string; items: number; total: number; refunded: number;
  state: string | null; zip: string | null; lines: { name: string; quantity: number; total: number }[];
}

/** Orders that are paid for. "on-hold" waits for payment; "refunded" is counted apart. */
export const PAID = ["processing", "completed"];
const STATUSES = [...PAID, "on-hold", "refunded"];
export const MAX_PAGES = 20;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const money = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) / 100 : 0);
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** One order, field by field. */
export function shapeOrder(x: unknown): WooOrder | null {
  const o = obj(x);
  const number = text(o.number, 20), status = text(o.status, 20);
  if (!number || !STATUSES.includes(status)) return null;
  const lines = (Array.isArray(o.items) ? o.items : []).map((l) => {
    const li = obj(l);
    const quantity = typeof li.qty === "number" && Number.isInteger(li.qty) && li.qty > 0 ? li.qty : 0;
    return { name: text(li.name, 80) || "Item", quantity, total: money(li.total) };
  }).slice(0, 50);
  const date = /^\d{4}-\d{2}-\d{2}$/.exec(text(o.date, 30));
  const state = text(o.state, 4), zip = /^\d{5}$/.exec(text(o.zip, 12));
  return {
    number, status, date: date ? date[0] : null, total: money(o.total), refunded: Math.abs(money(o.refunded)),
    items: lines.reduce((s, l) => s + l.quantity, 0), lines, state: STATES[state] ? state : null, zip: STATES[state] && zip ? zip[0] : null,
  };
}

/** Orders placed on or after `after` (YYYY-MM-DD, the shop's own time zone), newest first, up to MAX_PAGES pages. */
export async function fetchOrders(env: Env, after: string): Promise<{ orders: WooOrder[]; truncated: boolean }> {
  const orders: WooOrder[] = [];
  // The shop keeps selling while its pages are read. A new order moves every older one down a row, so the last order of
  // one page comes again at the top of the next: each order number is counted once.
  const seen = new Set<string>();
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, MAX_PAGES); page++) {
    const got = await shopCall(env, "sales", { after, page });
    if (!Array.isArray(got.orders)) throw new ShopError("unavailable", "shop answered oddly");
    for (const x of got.orders) {
      const o = shapeOrder(x);
      if (!o || seen.has(o.number)) continue;
      seen.add(o.number);
      orders.push(o);
    }
    pages = typeof got.pages === "number" && Number.isInteger(got.pages) && got.pages > 0 ? got.pages : 1;
  }
  return { orders, truncated: pages > MAX_PAGES };
}
