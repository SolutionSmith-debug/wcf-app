// Store orders for staff: the website shop's orders from paid, to printed, to shipped (Seth, Dec 22 2026).
//
//   GET  /api/store/orders               open orders, the last 30 days' shipped ones, and what is still to print
//   POST /api/store/orders/:id/printed   {"printed": true|false}  mark one order's ornaments printed, or undo it
//
// Orders stay in WooCommerce: nothing is kept here. "Printed" is the mark the shop's print-ticket email sets and
// "shipped" is what ShipStation tells WooCommerce, so the emails, the website and this page always agree.
// The shop isn't in Salesforce, so Salesforce is asked first, on every call, whether this person may see it
// (WCF_AppStore; permission set WCF_Store_Orders). Marks go in the activity log with the order number, never a name.

import { Hono } from "hono";
import {
  LATE_DAYS, SHIPSTATION_HOURS, type PrintRow, type StoreData, type StoreItem, type StoreOrder, type StoreStep, type StoreTracking,
} from "../src/lib/store";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { ShopError, shopBase, shopCall, shopConfigured } from "./shop";
import type { Env, Vars } from "./types";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const iso = (x: unknown): string | null => (typeof x === "string" && ISO.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);

/** The carrier's own tracking page, for the carriers the shop's emails link to. */
export function trackingUrl(carrier: string, number: string): string | null {
  const c = carrier.toLowerCase(), n = encodeURIComponent(number);
  if (c.includes("usps") || c.includes("stamps")) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
  if (c.includes("ups")) return `https://www.ups.com/track?tracknum=${n}`;
  if (c.includes("fedex")) return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
  if (c.includes("dhl")) return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}`;
  return null;
}

function cleanTracking(x: unknown): StoreTracking[] {
  return list(x).flatMap((t) => {
    const carrier = line(t.carrier, 40), number = line(t.number, 60);
    return /^[A-Za-z0-9-]{4,60}$/.test(number) ? [{ carrier: carrier || "Carrier", number, url: trackingUrl(carrier, number) }] : [];
  }).slice(0, 5);
}

/** One order, field by field; null for anything that isn't an open or shipped order. */
export function cleanOrder(x: unknown, base: URL | null, now: number): StoreOrder | null {
  const o = obj(x);
  const id = typeof o.id === "number" && Number.isSafeInteger(o.id) && o.id > 0 ? o.id : 0;
  const status = o.status;
  if (!id || (status !== "processing" && status !== "on-hold" && status !== "completed")) return null;
  const items: StoreItem[] = list(o.items).slice(0, 50).map((i) => ({
    name: line(i.name, 120) || "Item", options: line(i.options, 200) || null,
    quantity: typeof i.qty === "number" && Number.isInteger(i.qty) && i.qty > 0 && i.qty < 10_000 ? i.qty : 0, print: i.print === true,
  }));
  const toPrint = items.reduce((n, i) => n + (i.print ? i.quantity : 0), 0);
  const placedAt = iso(o.placedAt), printedAt = toPrint > 0 ? iso(o.printedAt) : null;
  const step: StoreStep = status === "completed" ? "shipped" : status === "on-hold" ? "payment" : toPrint > 0 && !printedAt ? "print" : "ship";
  const age = placedAt ? Math.max(0, now - Date.parse(placedAt)) : 0;
  const days = Math.floor(age / DAY);
  return {
    id, number: line(o.number, 20) || String(id), step, placedAt, printedAt, shippedAt: step === "shipped" ? iso(o.shippedAt) : null,
    name: line(o.name, 80) || "No name given", place: [line(o.city, 60), line(o.state, 30)].filter(Boolean).join(", ") || null,
    shipping: line(o.shipping, 80) || null, note: line(o.note, 500) || null, items, toPrint, days,
    late: step !== "shipped" && days >= LATE_DAYS,
    missing: status === "processing" && o.inShipStation !== true && age >= SHIPSTATION_HOURS * HOUR,
    tracking: step === "shipped" ? cleanTracking(o.tracking) : [],
    // WooCommerce sends this address to the right screen whichever way it stores orders.
    url: base ? new URL(`/wp-admin/admin.php?page=wc-orders&action=edit&id=${id}`, base).href : null,
  };
}

/** What is still to print in paid orders, added up by product and options. */
export function printList(orders: StoreOrder[]): PrintRow[] {
  const rows = new Map<string, PrintRow>();
  for (const o of orders) {
    if (o.step !== "print") continue;
    for (const i of o.items) {
      if (!i.print || i.quantity < 1) continue;
      const key = JSON.stringify([i.name, i.options]);
      const row = rows.get(key) ?? { name: i.name, options: i.options, quantity: 0, orders: [] };
      row.quantity += i.quantity;
      if (!row.orders.includes(o.number)) row.orders.push(o.number);
      rows.set(key, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}

const byTime = (k: "placedAt" | "shippedAt", newestFirst: boolean) => (a: StoreOrder, b: StoreOrder) =>
  (newestFirst ? -1 : 1) * (a[k] ?? "").localeCompare(b[k] ?? "") || a.id - b.id;

export function cleanStore(x: unknown, base: URL | null, now = Date.now()): StoreData {
  const o = obj(x);
  const all = list(o.orders).slice(0, 400).flatMap((r) => cleanOrder(r, base, now) ?? []);
  const orders = [
    ...all.filter((r) => r.step !== "shipped").sort(byTime("placedAt", false)),
    ...all.filter((r) => r.step === "shipped").sort(byTime("shippedAt", true)),
  ];
  const days = o.shippedDays;
  return {
    configured: true, available: Array.isArray(o.orders), asOf: iso(o.asOf) ?? new Date(now).toISOString(),
    shippedDays: typeof days === "number" && Number.isInteger(days) && days > 0 && days <= 365 ? days : 30,
    truncated: o.truncated === true, orders, printList: printList(orders),
  };
}

const nothing = (configured: boolean): StoreData => ({
  configured, available: false, asOf: new Date().toISOString(), shippedDays: 30, truncated: false, orders: [], printList: [],
});

// ── routes ───────────────────────────────────────────────────────────────────

export const store = new Hono<{ Bindings: Env; Variables: Vars }>();
store.use("*", requireSession);

/** Salesforce says whether this person holds WCF Store Orders. Throws its 403 when they don't. */
async function mayUse(c: C): Promise<void> {
  const a = obj(await apex<unknown>(c.env, c.get("session"), "GET", "/store/access"));
  if (a.allowed !== true) throw new SalesforceError("forbidden", "store_only");
}
function fail(c: C, e: unknown) {
  if (e instanceof SalesforceError && e.code === "forbidden") return c.json({ error: "store_only" }, 403);
  return handleSfError(c, e);
}

/** Open orders for My work (todo.ts), with the same check first. null when the shop didn't answer. Throws Salesforce's 403 for anyone else. */
export async function openOrders(c: C): Promise<StoreOrder[] | null> {
  if (useMock(c.env, c.req.url)) return cleanStore(mockAnswer(), null).orders.filter((o) => o.step !== "shipped");
  await mayUse(c);
  if (!shopConfigured(c.env)) return null;
  try {
    const got = cleanStore(await shopCall(c.env, "list"), shopBase(c.env));
    return got.available ? got.orders.filter((o) => o.step !== "shipped") : null;
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    console.error("shop_list", e.code, e.message);
    return null;
  }
}

store.get("/orders", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  if (useMock(c.env, c.req.url)) return c.json(cleanStore(mockAnswer(), null));
  try {
    await mayUse(c);
  } catch (e) {
    return fail(c, e);
  }
  if (!shopConfigured(c.env)) return c.json(nothing(false));
  try {
    return c.json(cleanStore(await shopCall(c.env, "list"), shopBase(c.env)));
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    console.error("shop_list", e.code, e.message);
    return c.json(nothing(true));
  }
});

store.post("/orders/:id/printed", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const body = await jsonObject(c);
  if (!/^[1-9]\d{0,14}$/.test(id) || !body || typeof body.printed !== "boolean" || Object.keys(body).length !== 1) return c.json({ error: "bad_request" }, 400);
  const printed = body.printed;
  const mock = useMock(c.env, c.req.url);
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: printed ? "store.printed" : "store.unprinted", outcome, detail: `order ${id}${detail ? `: ${detail}` : ""}` });
  if (!mock) {
    try {
      await mayUse(c);
    } catch (e) {
      const denied = e instanceof SalesforceError && e.code === "forbidden";
      await log(denied ? "denied" : "error", e instanceof SalesforceError ? e.code : "error");
      return fail(c, e);
    }
    if (!shopConfigured(c.env)) return c.json({ error: "shop_unavailable" }, 502);
  }
  try {
    const got = mock ? mockPrinted(Number(id), printed) : await shopCall(c.env, "printed", { order: Number(id), printed });
    const order = cleanOrder(got.order, mock ? null : shopBase(c.env), Date.now());
    if (!order || order.id !== Number(id) || Boolean(order.printedAt) !== printed) throw new ShopError("unavailable", "answer without the change");
    await log("ok");
    return c.json({ order });
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    await log("error", e.code);
    if (e.code === "not_found") return c.json({ error: "order_not_found" }, 404);
    if (e.code === "not_open" || e.code === "nothing_to_print") return c.json({ error: e.code }, 409);
    return c.json({ error: "shop_unavailable" }, 502);
  }
});

// ── sample data (localhost only; every name and order here is made up) ──────

const back = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString().replace(/\.\d{3}Z$/, "Z");
const item = (name: string, qty: number, print = false, options = "") => ({ name, options, qty, print });
function sampleOrders(): Record<string, unknown>[] {
  const o = (id: number, status: string, hours: number, name: string, city: string, state: string, items: unknown[], extra: Record<string, unknown> = {}) => ({
    id, number: String(id), status, placedAt: back(hours), shippedAt: null, printedAt: null, name, city, state, shipping: "USPS Ground Advantage",
    note: "", items, inShipStation: true, tracking: [], ...extra,
  });
  return [
    o(9001, "processing", 98, "Sample Buyer One", "Tampa", "FL", [item("Paw Print Ornament", 2, true), item("Dog Bone Ornament", 1, true)]),
    o(9003, "processing", 5, "Sample Buyer Two", "Ocala", "FL", [item("Paw Print Ornament", 1, true), item("Team Cap", 1, false, "Color: Black")], { note: "Please leave out the price, it is a gift.", inShipStation: false }),
    o(9004, "processing", 1, "Sample Buyer Three", "Dayton", "OH", [item("Wordmark Ornament", 1, true)], { inShipStation: false }),
    o(9002, "processing", 30, "Sample Buyer Four", "Macon", "GA", [item("Snowflake Ornament", 3, true)], { printedAt: back(6) }),
    o(9005, "processing", 20, "Sample Buyer Five", "Boise", "ID", [item("T-Shirt", 2, false, "Size: L")]),
    o(9006, "on-hold", 26, "Sample Buyer Six", "Austin", "TX", [item("Stocking Ornament", 1, true)]),
    o(8998, "completed", 120, "Sample Buyer Seven", "Reno", "NV", [item("Paw Print Ornament", 1, true)], { printedAt: back(100), shippedAt: back(74), tracking: [{ carrier: "USPS", number: "9400SAMPLE0001" }] }),
    o(8997, "completed", 200, "Sample Buyer Eight", "Mobile", "AL", [item("Team Cap", 1, false, "Color: Red")], { shippedAt: back(150) }),
  ];
}
let sample = sampleOrders();
export function resetStoreMock(): void { sample = sampleOrders(); }
export const mockAnswer = () => ({ version: 1, asOf: back(0), shippedDays: 30, truncated: false, orders: sample });
function mockPrinted(id: number, printed: boolean): Record<string, unknown> {
  const o = sample.find((x) => x.id === id);
  if (!o) throw new ShopError("not_found", "sample");
  if (o.status === "completed") throw new ShopError("not_open", "sample");
  if (!list(o.items).some((i) => i.print === true)) throw new ShopError("nothing_to_print", "sample");
  o.printedAt = printed ? (o.printedAt ?? back(0)) : null;
  return { order: o };
}
