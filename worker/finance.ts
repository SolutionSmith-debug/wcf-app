// Finances, "Money received" (Seth, Dec 23 2026): what came in, by month and by where it came from. Staff only, and only
// those Salesforce gives the WCF Development or the WCF Spending Admin permission set.
//
//   GET /api/finance/received    money received since January 1 of last year: totals, never a donor or a record
//
// Salesforce (WCF_AppFinance) counts payments that came in, less refunds. The website shop's paid orders are added here,
// from WCF's own add-on on the site, and only after Salesforce has said this person may see the page. What staff time
// costs is worker/time.ts (Spending Admin only). There is no other spending in Salesforce, so none is shown.

import { Hono } from "hono";
import { LEFT_OUT, SOURCES, type LeftOut, type Received, type Source, type SourceRow } from "../src/lib/finance";
import { mockOrders, sampleGiving, todayEt } from "./development";
import { useMock } from "./data";
import { handleSfError, requireSession } from "./guard";
import { apex, SalesforceError } from "./salesforce";
import { ShopError, shopConfigured } from "./shop";
import type { Env, Vars } from "./types";
import { PAID, fetchOrders, type WooOrder } from "./woo";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const money = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : 0);
const int = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? Math.min(x, 1e9) : 0);
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const day = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
const oneOf = <T extends string>(all: readonly T[]) => (x: unknown): T | null => all.find((a) => a === x) ?? null;

function rows<K extends string>(x: unknown, name: (x: unknown) => K | null) {
  return (Array.isArray(x) ? x : []).slice(0, 5000).flatMap((r) => {
    const o = obj(r), n = name(o.name);
    return n && typeof o.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)
      ? [{ month: o.month, name: n, amount: money(o.amount), count: int(o.count) }] : [];
  });
}

/** Salesforce's answer, field by field. The shop is added by withShop. */
export function cleanReceived(x: unknown, today = todayEt()): Received {
  const o = obj(x), before = obj(o.lastYearToDate);
  const now = day(o.today) ?? today;
  return {
    asOf: text(o.asOf, 40), today: now, from: day(o.from) ?? `${Number(now.slice(0, 4)) - 1}-01-01`, truncated: o.truncated === true,
    // The shop's line is ours to add, so nothing Salesforce sends can stand in for it.
    rows: rows<Source>(o.rows, oneOf(SOURCES.filter((s) => s !== "shop"))),
    campaigns: rows(o.campaigns, (n) => text(n, 80) || null),
    notCounted: rows<LeftOut>(o.notCounted, oneOf(LEFT_OUT)),
    lastYearToDate: Object.fromEntries(SOURCES.flatMap((s) => (s !== "shop" && money(before[s]) ? [[s, money(before[s])]] : []))),
    shop: "off", canSort: o.development === true,
  };
}

/** Adds the shop's paid orders, less what was refunded, on the day each was placed. */
export function withShop(d: Received, orders: WooOrder[], truncated: boolean): Received {
  const byMonth = new Map<string, SourceRow>();
  const cut = `${Number(d.today.slice(0, 4)) - 1}${d.today.slice(4)}`;
  let before = 0;
  for (const o of orders) {
    const kept = money(o.total - o.refunded);
    if (!PAID.includes(o.status) || !o.date || o.date < d.from || o.date > d.today || kept <= 0) continue;
    const month = o.date.slice(0, 7), r = byMonth.get(month) ?? { month, name: "shop" as const, amount: 0, count: 0 };
    r.amount = money(r.amount + kept);
    r.count++;
    byMonth.set(month, r);
    if (o.date <= cut) before += kept;
  }
  return {
    ...d, rows: [...d.rows, ...byMonth.values()], shop: truncated ? "short" : "ok",
    lastYearToDate: before > 0 ? { ...d.lastYearToDate, shop: money(before) } : d.lastYearToDate,
  };
}

export const finance = new Hono<{ Bindings: Env; Variables: Vars }>();
finance.use("*", requireSession);

finance.get("/received", async (c) => {
  if (new URL(c.req.url).search) return c.json({ error: "bad_request" }, 400);
  const today = todayEt();
  if (useMock(c.env, c.req.url)) return c.json(withShop(cleanReceived(mockReceived(today)), mockOrders(today), false));
  let d: Received;
  try {
    d = cleanReceived(await apex<unknown>(c.env, c.get("session"), "GET", "/finance/received"));
  } catch (e) {
    // Salesforce's 403 here means this person holds neither role.
    if (e instanceof SalesforceError && e.code === "forbidden") return c.json({ error: "finance_only" }, 403);
    return handleSfError(c, e);
  }
  if (!shopConfigured(c.env)) return c.json(d);
  try {
    const { orders, truncated } = await fetchOrders(c.env, d.from);
    return c.json(withShop(d, orders, truncated));
  } catch (e) {
    if (e instanceof ShopError) return c.json({ ...d, shop: "down" });
    throw e;
  }
});

// ── sample data (localhost only; every figure and name here is made up) ──────

function mockReceived(today: string): unknown {
  const given = sampleGiving(today), months = given.map((g) => g.month);
  const out: { month: string; name: string; amount: number; count: number }[] = [];
  const campaigns: { month: string; name: string; amount: number; count: number }[] = [];
  const add = (month: string, name: string, amount: number, count: number) => { if (amount > 0) out.push({ month, name, amount, count }); };
  given.forEach(({ month, gifts, count, grants }, i) => {
    const m = Number(month.slice(5, 7)), more = month.slice(0, 4) === today.slice(0, 4) ? 1.25 : 1;
    add(month, "gifts", gifts, count);
    add(month, "grants", grants, 1);
    add(month, "events", m === 4 ? Math.round(9800 * more) : m === 10 ? Math.round(6400 * more) : m === 3 || m === 9 ? 1800 : 0, m === 4 ? 46 : 21);
    add(month, "fees", ((i * 3) % 4) * 35, (i * 3) % 4);
    add(month, "unsorted", more > 1 && i % 3 === 0 ? 900 + i * 25 : 0, 2);
    if (m === 4 || m === 3) campaigns.push({ month, name: "Spring Golf Outing", amount: m === 4 ? Math.round(9800 * more) : 1800, count: m === 4 ? 46 : 21 });
    if (m === 10 || m === 9) campaigns.push({ month, name: "Example Gala", amount: m === 10 ? Math.round(6400 * more) : 1800, count: 21 });
    if (m >= 11) campaigns.push({ month, name: "Year-End Appeal", amount: Math.round(gifts * 0.6), count: 12 });
    if (m === 7) campaigns.push({ month, name: "Summer 5K", amount: 1250, count: 18 });
  });
  const cut = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}`;
  const before: Record<string, number> = {};
  for (const r of out) if (r.month < cut) before[r.name] = (before[r.name] ?? 0) + r.amount;
  const last = months[months.length - 1], earlier = months[months.length - 4];
  return {
    asOf: new Date().toISOString(), today, truncated: false, development: true, rows: out, campaigns, lastYearToDate: before,
    notCounted: [
      { month: earlier, name: "refunded", amount: 400, count: 2 }, { month: earlier, name: "no_amount", amount: 0, count: 3 },
      { month: last, name: "unconfirmed", amount: 50, count: 1 }, { month: last, name: "not_paid", amount: 0, count: 1 }, { month: last, name: "goods", amount: 0, count: 2 },
    ],
  };
}
