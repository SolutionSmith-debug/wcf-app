// The website shop's totals (Development page, donor map, Finances) are read 100 orders at a time, newest first. The shop
// keeps selling while the pages are read: a new order pushes every older one down a row, so the last order of one page
// comes again as the first order of the next. It must be counted once.
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { json, outside } from "./member-helpers";
import { shopSummary } from "../worker/development";
import { fetchOrders } from "../worker/woo";

const SHOP = "https://shop.example.org";
const order = (number: string) => ({ number, status: "completed", date: "2026-12-10", total: 25, refunded: 0, state: "FL", zip: "33458", items: [{ name: "Holiday Ornament", qty: 1, total: 25 }] });

describe("the shop's totals, read page by page", () => {
  afterEach(() => vi.restoreAllMocks());

  it("counts an order once when a new order comes in between two pages", async () => {
    const e = makeEnv({ DEV_MOCK: "0", WC_URL: SHOP, SHOP_ORDERS_KEY: "wcfo_test" });
    // Page 1 was read just before order 5403 was placed. By page 2 the list had moved down one row, so 5401 comes again.
    const pages = [[order("5402"), order("5401")], [order("5401"), order("5400")]];
    const seen = outside((u, init) => (u.origin === SHOP ? json({ version: 1, pages: 2, orders: pages[(JSON.parse(String(init?.body)) as { page: number }).page - 1] }) : undefined));
    const { orders, truncated } = await fetchOrders(e, "2026-01-01");
    expect(seen.map((s) => (JSON.parse(s.body!) as { page: number }).page)).toEqual([1, 2]);
    expect(orders.map((o) => o.number)).toEqual(["5402", "5401", "5400"]);
    expect(truncated).toBe(false);
    expect(shopSummary(orders, "2026-12-24", false).yearToDate).toEqual({ orders: 3, sales: 75 });
  });
});
