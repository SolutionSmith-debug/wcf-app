// Store orders for staff: the website shop's orders from paid, to printed, to shipped (Seth, Dec 22 2026).
//
//   GET  /api/store/orders               open orders, the last 30 days' shipped ones, and what is still to print
//   POST /api/store/orders/:id/printed   {"printed": true|false}  mark one order's ornaments printed, or undo it
//   POST /api/store/orders/:id/status    {"to": "packed"} and the other moves in STORE_MOVES; "shipped" may carry a tracking number
//        /api/store/orders/:id/label     shipping labels, in store-label.ts
//
// Orders stay in WooCommerce: nothing is kept here. "Printed" is the mark the shop's print-ticket email sets and
// "shipped" is what ShipStation tells WooCommerce, so the emails, the website and this page always agree.
// The shop isn't in Salesforce, so Salesforce is asked first, on every call, whether this person may see it
// (WCF_AppStore; permission set WCF_Store_Orders). Marks go in the activity log with the order number, never a name.

import { Hono } from "hono";
import {
  CARRIERS, LATE_DAYS, SHIPSTATION_HOURS, STORE_MOVES, TRACKING, type PrintRow, type StoreMove, type StoreData, type StoreItem, type StoreOrder, type StoreStep, type StoreTracking,
} from "../src/lib/store";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import { labelsConfigured } from "./shipstation";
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
  const step: StoreStep = status === "completed" ? "shipped" : status === "on-hold" ? (iso(o.heldAt) ? "held" : "payment") : toPrint > 0 && !printedAt ? "print" : "ship";
  const age = placedAt ? Math.max(0, now - Date.parse(placedAt)) : 0;
  const days = Math.floor(age / DAY);
  return {
    id, number: line(o.number, 20) || String(id), step, placedAt, printedAt, packedAt: iso(o.packedAt), shippedAt: step === "shipped" ? iso(o.shippedAt) : null,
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

export function cleanStore(x: unknown, base: URL | null, now = Date.now(), labels = false): StoreData {
  const o = obj(x);
  const all = list(o.orders).slice(0, 400).flatMap((r) => cleanOrder(r, base, now) ?? []);
  const orders = [
    ...all.filter((r) => r.step !== "shipped").sort(byTime("placedAt", false)),
    ...all.filter((r) => r.step === "shipped").sort(byTime("shippedAt", true)),
  ];
  const days = o.shippedDays;
  return {
    configured: true, available: Array.isArray(o.orders), changes: o.changes === true, labels, asOf: iso(o.asOf) ?? new Date(now).toISOString(),
    shippedDays: typeof days === "number" && Number.isInteger(days) && days > 0 && days <= 365 ? days : 30,
    truncated: o.truncated === true, orders, printList: printList(orders),
  };
}

const nothing = (configured: boolean): StoreData => ({
  configured, available: false, changes: false, labels: false, asOf: new Date().toISOString(), shippedDays: 30, truncated: false, orders: [], printList: [],
});

// ── routes ───────────────────────────────────────────────────────────────────

export const store = new Hono<{ Bindings: Env; Variables: Vars }>();
store.use("*", requireSession);

/** Salesforce says whether this person holds WCF Store Orders. Throws its 403 when they don't. */
export async function mayUse(c: C): Promise<void> {
  const a = obj(await apex<unknown>(c.env, c.get("session"), "GET", "/store/access"));
  if (a.allowed !== true) throw new SalesforceError("forbidden", "store_only");
}
export function storeFail(c: C, e: unknown) {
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
  if (useMock(c.env, c.req.url)) return c.json(cleanStore(mockAnswer(), null, Date.now(), true));
  try {
    await mayUse(c);
  } catch (e) {
    return storeFail(c, e);
  }
  if (!shopConfigured(c.env)) return c.json(nothing(false));
  try {
    return c.json(cleanStore(await shopCall(c.env, "list"), shopBase(c.env), Date.now(), labelsConfigured(c.env)));
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    console.error("shop_list", e.code, e.message);
    return c.json(nothing(true));
  }
});

/** A change to one order in the shop: may they, is it still there, did the shop say it's done. Logged with the order number only. */
async function change(c: C, id: string, action: string, sample: () => Record<string, unknown>, ask: () => Promise<Record<string, unknown>>, done: (o: StoreOrder) => boolean) {
  const mock = useMock(c.env, c.req.url);
  const log = (outcome: "ok" | "denied" | "error", detail?: string) => logOrder(c, action, id, outcome, detail);
  if (!mock) {
    try {
      await mayUse(c);
    } catch (e) {
      const denied = e instanceof SalesforceError && e.code === "forbidden";
      await log(denied ? "denied" : "error", e instanceof SalesforceError ? e.code : "error");
      return storeFail(c, e);
    }
    if (!shopConfigured(c.env)) return c.json({ error: "shop_unavailable" }, 502);
  }
  try {
    const got = mock ? sample() : await ask();
    const order = cleanOrder(got.order, mock ? null : shopBase(c.env), Date.now());
    if (!order || order.id !== Number(id) || !done(order)) throw new ShopError("unavailable", "answer without the change");
    await log("ok");
    return c.json({ order });
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    await log("error", e.code);
    if (e.code === "not_found") return c.json({ error: "order_not_found" }, 404);
    if (e.code === "changes_off") return c.json({ error: "store_changes_off" }, 409);
    if (e.code === "moved") return c.json({ error: "order_moved" }, 409);
    if (e.code === "not_open" || e.code === "nothing_to_print") return c.json({ error: e.code }, 409);
    return c.json({ error: "shop_unavailable" }, 502);
  }
}
export const logOrder = (c: C, action: string, id: string, outcome: "ok" | "denied" | "error", detail?: string): Promise<void> => {
  const s = c.get("session");
  return audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, outcome, detail: `order ${id}${detail ? `: ${detail}` : ""}` });
};
export const ORDER_ID = /^[1-9]\d{0,14}$/;

store.post("/orders/:id/printed", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const body = await jsonObject(c);
  if (!ORDER_ID.test(id) || !body || typeof body.printed !== "boolean" || Object.keys(body).length !== 1) return c.json({ error: "bad_request" }, 400);
  const printed = body.printed;
  return change(c, id, printed ? "store.printed" : "store.unprinted", () => mockPrinted(Number(id), printed),
    () => shopCall(c.env, "printed", { order: Number(id), printed }), (o) => Boolean(o.printedAt) === printed);
});

/** How the order looks once a move is made. */
const MOVED: Record<StoreMove, (o: StoreOrder) => boolean> = {
  packed: (o) => o.packedAt !== null, unpacked: (o) => o.packedAt === null, hold: (o) => o.step === "held", unhold: (o) => o.step === "print" || o.step === "ship",
  shipped: (o) => o.step === "shipped", reopen: (o) => o.step === "print" || o.step === "ship",
};
const isOneOf = <T extends string>(all: readonly T[], x: unknown): x is T => (all as readonly unknown[]).includes(x);

store.post("/orders/:id/status", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  const body = await jsonObject(c);
  if (!ORDER_ID.test(id) || !body || !isOneOf(STORE_MOVES, body.to)) return c.json({ error: "bad_request" }, 400);
  const { to, carrier, number, ...rest } = body;
  const tracked = carrier !== undefined || number !== undefined;
  if (Object.keys(rest).length > 0 || (tracked && (to !== "shipped" || !isOneOf(CARRIERS, carrier) || typeof number !== "string" || !TRACKING.test(number)))) return c.json({ error: "bad_request" }, 400);
  const move = { to, ...(tracked ? { carrier, number } : {}) };
  return change(c, id, `store.${to}`, () => mockMove(Number(id), move), () => shopCall(c.env, "status", { order: Number(id), ...move }), MOVED[to]);
});

/** The shop opens a shipped order again (its label was voided). False when it couldn't. */
export async function reopenOrder(c: C, id: number): Promise<boolean> {
  try {
    const got = useMock(c.env, c.req.url) ? mockMove(id, { to: "reopen" }) : await shopCall(c.env, "status", { order: id, to: "reopen" });
    const o = cleanOrder(got.order, null, Date.now());
    return o !== null && o.id === id && MOVED.reopen(o);
  } catch (e) {
    if (!(e instanceof ShopError)) throw e;
    return false;
  }
}
/** One order as the shop has it now, open or shipped lately. */
export async function findOrder(c: C, id: number): Promise<StoreOrder | null> {
  const got = useMock(c.env, c.req.url) ? mockAnswer() : await shopCall(c.env, "list");
  const d = cleanStore(got, null);
  if (!d.available) throw new ShopError("unavailable", "no list");
  return d.orders.find((o) => o.id === id) ?? null;
}

// ── sample data (localhost only; every name and order here is made up) ──────

const back = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString().replace(/\.\d{3}Z$/, "Z");
const item = (name: string, qty: number, print = false, options = "") => ({ name, options, qty, print });
function sampleOrders(): Record<string, unknown>[] {
  const o = (id: number, status: string, hours: number, name: string, city: string, state: string, items: unknown[], extra: Record<string, unknown> = {}) => ({
    id, number: String(id), status, placedAt: back(hours), shippedAt: null, printedAt: null, packedAt: null, heldAt: null, name, city, state, shipping: "USPS Ground Advantage",
    note: "", items, inShipStation: true, tracking: [], ...extra,
  });
  return [
    o(9001, "processing", 98, "Sample Buyer One", "Tampa", "FL", [item("Paw Print Ornament", 2, true), item("Dog Bone Ornament", 1, true)]),
    o(9003, "processing", 5, "Sample Buyer Two", "Ocala", "FL", [item("Paw Print Ornament", 1, true), item("Team Cap", 1, false, "Color: Black")], { note: "Please leave out the price, it is a gift.", inShipStation: false }),
    o(9004, "processing", 1, "Sample Buyer Three", "Dayton", "OH", [item("Wordmark Ornament", 1, true)], { inShipStation: false }),
    o(9002, "processing", 30, "Sample Buyer Four", "Macon", "GA", [item("Snowflake Ornament", 3, true)], { printedAt: back(6) }),
    o(9005, "processing", 20, "Sample Buyer Five", "Boise", "ID", [item("T-Shirt", 2, false, "Size: L")]),
    o(9007, "on-hold", 50, "Sample Buyer Nine", "Naples", "FL", [item("Team Cap", 2, false, "Color: Black")], { heldAt: back(20) }),
    o(9006, "on-hold", 26, "Sample Buyer Six", "Austin", "TX", [item("Stocking Ornament", 1, true)]),
    o(8998, "completed", 120, "Sample Buyer Seven", "Reno", "NV", [item("Paw Print Ornament", 1, true)], { printedAt: back(100), shippedAt: back(74), tracking: [{ carrier: "USPS", number: "9400SAMPLE0001" }] }),
    o(8997, "completed", 200, "Sample Buyer Eight", "Mobile", "AL", [item("Team Cap", 1, false, "Color: Red")], { shippedAt: back(150) }),
  ];
}
let sample = sampleOrders();
export function resetStoreMock(): void { sample = sampleOrders(); }
export const mockAnswer = () => ({ version: 1, changes: true, asOf: back(0), shippedDays: 30, truncated: false, orders: sample });
function mockPrinted(id: number, printed: boolean): Record<string, unknown> {
  const o = sample.find((x) => x.id === id);
  if (!o) throw new ShopError("not_found", "sample");
  if (o.status === "completed") throw new ShopError("not_open", "sample");
  if (!list(o.items).some((i) => i.print === true)) throw new ShopError("nothing_to_print", "sample");
  o.printedAt = printed ? (o.printedAt ?? back(0)) : null;
  return { order: o };
}
/** What the website's add-on does with a move, for the sample orders. */
export function mockMove(id: number, m: { to: StoreMove; carrier?: unknown; number?: unknown }): Record<string, unknown> {
  const o = sample.find((x) => x.id === id);
  if (!o) throw new ShopError("not_found", "sample");
  const need = m.to === "unhold" ? "on-hold" : m.to === "reopen" ? "completed" : "processing";
  if (o.status !== need || (m.to === "unhold" && !o.heldAt)) throw new ShopError("moved", "sample");
  if (m.to === "packed") o.packedAt = o.packedAt ?? back(0);
  else if (m.to === "unpacked") o.packedAt = null;
  else if (m.to === "hold") Object.assign(o, { status: "on-hold", heldAt: back(0) });
  else if (m.to === "shipped") Object.assign(o, { status: "completed", shippedAt: back(0), tracking: m.number ? [{ carrier: m.carrier, number: m.number }] : [] });
  else Object.assign(o, { status: "processing", heldAt: null, shippedAt: null, tracking: [] });
  return { order: o };
}
