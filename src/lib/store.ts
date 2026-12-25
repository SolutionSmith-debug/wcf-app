// Store orders: the website shop's orders, from paid to shipped. Shared by the page and the Worker (worker/store.ts).

/** Where an order is. "print" = paid, with ornaments nobody has marked printed yet. "held" = staff put it on hold; "payment" = the shop did. */
export type StoreStep = "payment" | "print" | "ship" | "held" | "shipped";
export const STORE_STEPS: StoreStep[] = ["print", "ship", "held", "payment", "shipped"];

/** What staff can do to an order's status. Only "shipped" emails the customer. The website's add-on checks each one again. */
export const STORE_MOVES = ["packed", "unpacked", "hold", "unhold", "shipped", "reopen"] as const;
export type StoreMove = (typeof STORE_MOVES)[number];
export const CARRIERS = ["USPS", "UPS", "FedEx", "DHL"] as const;
export type Carrier = (typeof CARRIERS)[number];
/** The same test as the website's add-on. */
export const TRACKING = /^[A-Za-z0-9-]{4,60}$/;

/** An open order this many days old is late, and a paid order this many hours old should be in ShipStation: the same limits as the shop's 7 AM email. */
export const LATE_DAYS = 3;
export const SHIPSTATION_HOURS = 2;

export interface StoreItem { name: string; options: string | null; quantity: number; print: boolean }
export interface StoreTracking { carrier: string; number: string; url: string | null }
export interface StoreOrder {
  id: number;
  number: string;
  step: StoreStep;
  placedAt: string | null;
  printedAt: string | null;
  packedAt: string | null;
  shippedAt: string | null;
  /** The name it ships to, and "City, ST". Never a street address, email address or phone number. */
  name: string;
  place: string | null;
  shipping: string | null;
  note: string | null;
  items: StoreItem[];
  /** How many ornaments it holds. 0 = nothing to print. */
  toPrint: number;
  /** Whole days since it was placed. */
  days: number;
  late: boolean;
  /** Paid a while ago and still not in ShipStation. */
  missing: boolean;
  tracking: StoreTracking[];
  /** The order in WooCommerce, for staff with a website sign-in; null with sample data. */
  url: string | null;
}
export interface PrintRow { name: string; options: string | null; quantity: number; orders: string[] }
export interface StoreData {
  /** False until the shop's key is set up. */
  configured: boolean;
  /** False when the shop didn't answer. */
  available: boolean;
  /** An administrator lets staff move orders along from here (WooCommerce > WCF App Link). */
  changes: boolean;
  /** ShipStation's key is set up, so labels can be bought here. */
  labels: boolean;
  asOf: string;
  shippedDays: number;
  /** More orders than the shop sends at once. */
  truncated: boolean;
  orders: StoreOrder[];
  /** Everything still to print in paid orders, added up. */
  printList: PrintRow[];
}

// ── shipping labels (worker/store-label.ts) ──────────────────────────────────

/** A packed box: ounces and inches. A size is all three sides or none. */
export interface Box { ounces: number; length: number | null; width: number | null; height: number | null }
export const BOX_MAX = { ounces: 2400, inches: 108 };

export function goodBox(x: Record<string, unknown>): Box | null {
  const n = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max;
  const { ounces, length, width, height } = x;
  if (!n(ounces, BOX_MAX.ounces)) return null;
  if (length === null && width === null && height === null) return { ounces, length, width, height };
  return n(length, BOX_MAX.inches) && n(width, BOX_MAX.inches) && n(height, BOX_MAX.inches) ? { ounces, length, width, height } : null;
}

export interface BoughtLabel { carrier: string; service: string; number: string | null; url: string | null; cents: number | null; boughtAt: string | null }
/** What ShipStation holds for an order: ready for a label, or the label it has. */
export type LabelLook = { state: "ready"; box: Box | null; asked: string | null } | { state: "bought"; label: BoughtLabel };
export interface LabelPrice {
  /** Sealed for this order: only a price that was shown can be bought. */
  ref: string;
  carrier: string; service: string; cents: number; days: number | null;
  /** The part of cents that insures the package. */
  insurance: number;
}
export interface LabelPrices { prices: LabelPrice[]; /** Postage left in ShipStation, in cents. */ balance: number | null }
export const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
