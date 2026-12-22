// Store orders: the website shop's orders, from paid to shipped. Shared by the page and the Worker (worker/store.ts).

/** Where an order is. "print" = paid, with ornaments nobody has marked printed yet. */
export type StoreStep = "payment" | "print" | "ship" | "shipped";
export const STORE_STEPS: StoreStep[] = ["print", "ship", "payment", "shipped"];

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
  asOf: string;
  shippedDays: number;
  /** More orders than the shop sends at once. */
  truncated: boolean;
  orders: StoreOrder[];
  /** Everything still to print in paid orders, added up. */
  printList: PrintRow[];
}
