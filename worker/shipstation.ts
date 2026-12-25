// WCF's own ShipStation account, for the shipping labels on Store orders (store-label.ts). Its API V2 (V1 is on its way out):
//
//   find      the shipment ShipStation made from a shop order, by its number
//   pack      save the packed weight and size on it, and what it is insured for
//   prices    what each service costs for it, and the postage left
//   choose    put the picked service on the shipment
//   buy       its label. This spends WCF's postage
//   labels    the labels a shipment has; pdf: one of them, to print again; void: cancel one and ask for the postage back
//
// SHIPSTATION_KEY is a secret. The key can do anything in the account, so nothing here takes a path or a shipment from the
// browser. A shipment holds the buyer's street address, email and phone: they stay in the Worker, except on the label itself.

import type { Box, BoughtLabel } from "../src/lib/store";
import { todayEt } from "./member-data";
import type { Env } from "./types";

const API = "https://api.shipstation.com/v2/";
const TIMEOUT_MS = 20_000;
/** A label waits on the carrier. */
const BUY_TIMEOUT_MS = 45_000;
const PDF_MAX = 5_000_000;
const SE_ID = /^[A-Za-z0-9-]{1,64}$/;

/** refused: ShipStation said no, nothing happened. unknown: no clear answer, so it may have. */
export class ShipError extends Error {
  /** said: ShipStation's own reason. It can hold the buyer's details, so it only leaves through withoutBuyer(). */
  constructor(readonly code: "refused" | "unknown" | "bad_key" | "no_funds" | "bad_address", message: string, readonly said = "") { super(message); }
}

export const labelsConfigured = (env: Env): boolean => Boolean(env.SHIPSTATION_KEY);

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const text = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").trim().slice(0, max) : "");
const seId = (x: unknown): string | null => (typeof x === "string" && SE_ID.test(x) ? x : null);
const when = (x: unknown): string | null => (typeof x === "string" && !Number.isNaN(Date.parse(x)) ? new Date(Date.parse(x)).toISOString() : null);
/** Dollars as cents; null for anything that isn't US dollars. Only a currency that is missing counts as none owed. */
function cents(x: unknown): number | null {
  const m = obj(x);
  if (x === undefined || x === null) return 0;
  return typeof m.amount === "number" && Number.isFinite(m.amount) && m.amount >= 0 && String(m.currency).toLowerCase() === "usd" ? Math.round(m.amount * 100) : null;
}

async function ask(env: Env, method: "GET" | "POST" | "PUT", path: string, body?: Obj, timeout = TIMEOUT_MS): Promise<Obj> {
  let res: Response;
  try {
    res = await fetch(API + path, {
      method, redirect: "manual", signal: AbortSignal.timeout(timeout),
      headers: { "API-Key": env.SHIPSTATION_KEY ?? "", Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ShipError("unknown", e instanceof Error ? e.name : "no answer");
  }
  const got = (await res.json().catch(() => null)) as unknown;
  if (res.ok) {
    if (got && typeof got === "object" && !Array.isArray(got)) return got as Obj;
    if (res.status === 204) return {};
    throw new ShipError("unknown", `shipstation ${res.status}, no answer to read`);
  }
  // 402 = the plan doesn't include the API.
  if (res.status === 401 || res.status === 402 || res.status === 403) throw new ShipError("bad_key", `shipstation ${res.status}`);
  if (res.status >= 400 && res.status < 500 && res.status !== 408) {
    const errors = list(obj(got).errors), said = errors.map((e) => text(e.message, 300)).filter(Boolean).join(" ");
    const all = `${errors.map((e) => text(e.error_code, 60)).join(" ")} ${said}`.toLowerCase();
    const code = /insufficient|balance|funds/.test(all) ? "no_funds" : /address|postal|zip/.test(all) ? "bad_address" : "refused";
    // ShipStation's words can repeat an address, so the log gets only its codes.
    const kinds = errors.flatMap((e) => [e.error_code, e.field_name]).filter((k): k is string => typeof k === "string" && /^[A-Za-z_.[\]0-9]{1,80}$/.test(k));
    throw new ShipError(code, `shipstation ${res.status} ${kinds.join(" ")}`.trim(), said);
  }
  throw new ShipError("unknown", `shipstation ${res.status}`);
}

/** raw: the whole shipment as ShipStation gave it, for saving it back. It never leaves the Worker. */
export interface Shipment { id: string; status: string; asked: string | null; box: Box | null; raw: Obj }

const PER_OUNCE: Record<string, number> = { ounce: 1, pound: 16, gram: 0.03527396, kilogram: 35.27396 };
const tenth = (n: number) => Math.round(n * 10) / 10;

function boxOf(p: Obj): Box | null {
  const w = obj(p.weight), d = obj(p.dimensions), per = PER_OUNCE[String(w.unit)];
  if (typeof w.value !== "number" || !(w.value > 0) || !per) return null;
  const side = (v: unknown) => (typeof v === "number" && v > 0 ? tenth(d.unit === "centimeter" ? v / 2.54 : v) : null);
  const [length, width, height] = [side(d.length), side(d.width), side(d.height)];
  return { ounces: tenth(w.value * per) || 0.1, ...(length && width && height ? { length, width, height } : { length: null, width: null, height: null }) };
}

/**
 * The shipment for a shop order. An order number alone could also be an old store's, so it has to be made no earlier than
 * the order and go to the same state. "many" = the order was split, which is for ShipStation itself.
 */
export async function findShipment(env: Env, o: { number: string; placedAt: string | null; state: string | null }): Promise<Shipment | "none" | "many"> {
  const got = await ask(env, "GET", `shipments?shipment_number=${encodeURIComponent(o.number)}&page_size=25`);
  const from = o.placedAt ? Date.parse(o.placedAt) - 86_400_000 : 0;
  const fits = list(got.shipments).filter((s) => {
    const state = text(obj(s.ship_to).state_province, 40).toUpperCase();
    return s.shipment_number === o.number && s.shipment_status !== "cancelled" && seId(s.shipment_id) && Date.parse(String(s.created_at)) >= from
      && (!o.state || state === o.state.toUpperCase());
  });
  if (fits.length !== 1) return fits.length ? "many" : "none";
  const s = fits[0], packages = list(s.packages);
  return { id: seId(s.shipment_id)!, status: text(s.shipment_status, 30), asked: text(s.requested_shipment_service, 80) || null, box: packages.length === 1 ? boxOf(packages[0]) : null, raw: s };
}

/** Why ShipStation said no, for staff, without anything that is the buyer's. Empty when it gave no reason. */
export function withoutBuyer(said: string, s: Shipment): string {
  let out = said;
  for (const v of [...Object.values(obj(s.raw.ship_to)), ...Object.values(obj(s.raw.return_to))]) {
    if (typeof v === "string" && v.trim().length > 2) out = out.replace(new RegExp(v.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "…");
  }
  return out.replace(/\S+@\S+/g, "…").replace(/\+?\d[\d ().-]{8,}\d/g, "…").replace(/\bse-[A-Za-z0-9-]+/g, "…").slice(0, 300);
}

/** ShipStation's own fields, which it doesn't take back. */
const READ_ONLY = ["shipment_id", "created_at", "modified_at", "shipment_status", "tags", "total_weight", "batch_ids", "sales_order_ids"];
const same = (a: Box | null, b: Box) => a !== null && a.ounces === b.ounces && a.length === b.length && a.width === b.width && a.height === b.height;

/** Dollars written as money or as a plain number, in cents; null when it isn't there. */
const paid = (x: unknown): number | null => (x === undefined || x === null ? null : typeof x === "number" ? cents({ amount: x, currency: "usd" }) : cents(x));

/**
 * What to insure a shipment for, in cents: what the customer paid, the same as ShipStation's own page. WCF's account insures
 * shop orders, but ShipStation leaves the value out of the API, then refuses the label. null = it isn't insured, or has a value.
 */
function toInsure(s: Shipment): number | null {
  const by = text(s.raw.insurance_provider, 40), items = list(s.raw.items);
  if (!by || by === "none" || (paid(obj(list(s.raw.packages)[0]).insured_value) ?? 0) > 0) return null;
  const total = paid(s.raw.amount_paid);
  if (total) return total;
  const each = items.map((i) => { const p = paid(i.unit_price); return p === null || typeof i.quantity !== "number" ? null : p * i.quantity; });
  if (each.length && each.every((n) => n !== null)) return Math.round(each.reduce<number>((n, p) => n + (p ?? 0), 0)) + (paid(s.raw.shipping_paid) ?? 0) + (paid(s.raw.tax_paid) ?? 0);
  if (total === 0) return 0;
  throw new ShipError("refused", "no value to insure", "The order is insured, but has no value to insure it for.");
}

/** A shipment as it can be saved back. A day to ship that has gone by becomes today: carriers don't sell a label for the past. */
function saved(s: Shipment): Obj {
  const body: Obj = { ...s.raw };
  for (const k of READ_ONLY) delete body[k];
  if (late(s)) body.ship_date = `${todayEt()}T00:00:00Z`;
  return body;
}
const late = (s: Shipment) => /^\d{4}-\d\d-\d\d/.test(String(s.raw.ship_date)) && String(s.raw.ship_date).slice(0, 10) < todayEt();

/** Saves the packed weight and size, and the insured value, only when they change. Everything else goes back as it came. */
export async function pack(env: Env, s: Shipment, box: Box): Promise<void> {
  const insure = toInsure(s);
  if (same(s.box, box) && insure === null && !late(s)) return;
  const { weight: _w, dimensions: _d, ...rest } = list(s.raw.packages)[0] ?? {};
  const body = saved(s);
  body.packages = [{
    ...rest, weight: { value: box.ounces, unit: "ounce" },
    ...(box.length ? { dimensions: { unit: "inch", length: box.length, width: box.width, height: box.height } } : {}),
    ...(insure ? { insured_value: { currency: "usd", amount: insure / 100 } } : {}),
  }];
  // Nothing was paid, so there is nothing to insure.
  if (insure === 0) body.insurance_provider = "none";
  await ask(env, "PUT", `shipments/${s.id}`, body);
}

/** Media and Library Mail are for books and the like, One Rate needs FedEx's own box, and the Postal Service folded the last two into Ground Advantage. */
const NOT_FOR_US = /media mail|library mail|one ?rate|first class mail(?! international)|parcel select/;

const SERVICE = /^[a-z0-9_]{2,80}$/;
/** cents: all of it. insurance: the part that is insurance. carrierId and code are ShipStation's own, for choose(). */
export interface Rate { carrierId: string; code: string; carrier: string; service: string; cents: number; insurance: number; days: number | null }

/** What each service costs, cheapest first, and the postage left (WCF's carriers share one balance, and each reports it). */
export async function prices(env: Env, shipmentId: string): Promise<{ rates: Rate[]; balance: number | null }> {
  const carriers = list((await ask(env, "GET", "carriers?include_extended_details=false")).carriers);
  const ids = carriers.flatMap((c) => seId(c.carrier_id) ?? []);
  const left = carriers.flatMap((c) => (typeof c.balance === "number" && Number.isFinite(c.balance) ? [c.balance] : []));
  if (ids.length === 0) throw new ShipError("refused", "no carriers");
  const got = obj((await ask(env, "POST", "rates", { shipment_id: shipmentId, rate_options: { carrier_ids: ids } }, BUY_TIMEOUT_MS)).rate_response);
  const rates = list(got.rates).flatMap((r): Rate[] => {
    const carrierId = seId(r.carrier_id), code = text(r.service_code, 80), parts = [r.shipping_amount, r.insurance_amount, r.confirmation_amount, r.other_amount, r.tax_amount].map(cents);
    const total = parts.reduce<number>((n, p) => n + (p ?? NaN), 0);
    // A flat-rate box is a price for the Postal Service's own box, not for the one that was measured.
    const own = r.package_type === null || r.package_type === undefined || r.package_type === "package";
    const names = `${text(r.service_type, 80)} | ${text(r.service_code, 80)} | ${text(r.package_type, 80)}`.toLowerCase().replace(/[-_®™]/g, (m) => (m === "®" || m === "™" ? "" : " "));
    if (!carrierId || !SERVICE.test(code) || !own || NOT_FOR_US.test(names) || !(total > 0) || r.validation_status === "invalid" || r.trackable !== true) return [];
    return [{ carrierId, code, carrier: text(r.carrier_friendly_name, 40) || "Carrier", service: text(r.service_type, 80) || text(r.service_code, 80), cents: total, insurance: cents(r.insurance_amount) ?? 0, days: typeof r.delivery_days === "number" && r.delivery_days > 0 ? r.delivery_days : null }];
  });
  rates.sort((a, b) => a.cents - b.cents);
  return { rates: rates.slice(0, 12), balance: left.length ? Math.round(Math.max(...left) * 100) : null };
}

/** Never leaves the Worker whole: pdf is where the label's file is. */
export interface Label { id: string; shipmentId: string; pdf: string | null; shown: BoughtLabel }

const CARRIER_NAME: [RegExp, string][] = [[/usps|stamps/, "USPS"], [/ups/, "UPS"], [/fedex/, "FedEx"], [/dhl/, "DHL"]];
export function carrierName(code: string): string {
  return CARRIER_NAME.find(([re]) => re.test(code.toLowerCase()))?.[1] ?? "Carrier";
}

/** "ups_ground_saver" reads "UPS Ground Saver". */
const serviceName = (code: string) => code.split("_").filter(Boolean).map((w) => ({ ups: "UPS", usps: "USPS", fedex: "FedEx", dhl: "DHL" })[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

function cleanLabel(x: unknown): Label | null {
  const l = obj(x), id = seId(l.label_id), shipmentId = seId(l.shipment_id), number = text(l.tracking_number, 60);
  if (!id || !shipmentId || l.voided === true || l.is_return_label === true || (l.status !== "completed" && l.status !== "processing")) return null;
  const cost = cents(l.shipment_cost), insurance = cents(l.insurance_cost);
  return {
    id, shipmentId, pdf: typeof obj(l.label_download).pdf === "string" ? String(obj(l.label_download).pdf) : null,
    shown: {
      carrier: carrierName(text(l.carrier_code, 40)), service: serviceName(text(l.service_code, 80)),
      number: /^[A-Za-z0-9-]{4,60}$/.test(number) ? number : null, url: null, cents: l.shipment_cost && cost !== null && insurance !== null ? cost + insurance : null, boughtAt: when(l.created_at),
    },
  };
}

/** Labels on this shipment that still count, newest first. */
export async function labels(env: Env, shipmentId: string): Promise<Label[]> {
  const got = await ask(env, "GET", `labels?shipment_id=${encodeURIComponent(shipmentId)}&page_size=25&sort_by=created_at&sort_dir=desc`);
  return list(got.labels).flatMap((l) => cleanLabel(l) ?? []).filter((l) => l.shipmentId === shipmentId);
}

/** Puts the picked service on the shipment. Nothing is bought yet. */
export async function choose(env: Env, s: Shipment, carrierId: string, code: string): Promise<void> {
  await ask(env, "PUT", `shipments/${s.id}`, { ...saved(s), carrier_id: carrierId, service_code: code });
}

/**
 * Buys the shipment's label, for the service choose() put on it. Not from the price itself (labels/rates): there ShipStation
 * loses what an order is insured for and refuses it (seen Dec 25 2026). When the answer isn't clear the caller looks at
 * labels() before saying anything.
 */
export async function buy(env: Env, shipmentId: string): Promise<Label> {
  const got = await ask(env, "POST", `labels/shipment/${encodeURIComponent(shipmentId)}`, { label_layout: "4x6", label_format: "pdf", label_download_type: "url" }, BUY_TIMEOUT_MS);
  if (got.status === "error") throw new ShipError("refused", "label error");
  const l = cleanLabel(got);
  if (!l || l.shipmentId !== shipmentId) throw new ShipError("unknown", "a label that doesn't read right");
  return l;
}

export async function voidLabel(env: Env, id: string): Promise<boolean> {
  return (await ask(env, "PUT", `labels/${encodeURIComponent(id)}/void`)).approved === true;
}

/** The label's file. Only from ShipStation's own addresses, and the key goes to its API alone. */
export async function labelPdf(env: Env, l: Label): Promise<ArrayBuffer> {
  let u: URL;
  try {
    u = new URL(l.pdf ?? "");
  } catch {
    throw new ShipError("refused", "no file");
  }
  if (u.protocol !== "https:" || !/(^|\.)(shipstation|shipengine)\.com$/.test(u.hostname)) throw new ShipError("refused", "a file somewhere else");
  let res: Response;
  try {
    res = await fetch(u.href, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: u.hostname === "api.shipstation.com" ? { "API-Key": env.SHIPSTATION_KEY ?? "" } : {} });
    if (!res.ok) throw new Error(`file ${res.status}`);
    const file = await res.arrayBuffer();
    if (file.byteLength > PDF_MAX || new TextDecoder().decode(file.slice(0, 5)) !== "%PDF-") throw new Error("not a PDF");
    return file;
  } catch (e) {
    throw new ShipError("unknown", e instanceof Error ? e.message : "no file");
  }
}
