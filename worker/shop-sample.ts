// Sample data for the shop pages (localhost with DEV_MOCK=1 only). Every product here is made up. It answers the way
// website/app-shop.php does, before anything is re-shaped.

import type { CartItem, OfferChanges, ShopChanges } from "../src/lib/shop";
import { ShopError, type ProductNo } from "./shop";

interface Offer { price: number | null; sale: number | null; inStock: boolean; qty: number | null }
interface Row extends Offer {
  id: number; saves: number; kind: "one" | "choices"; place: string; name: string; text: string; styled: boolean; ounces: number | null; shipClass: number; categories: number[]; choices: (Offer & { id: number; name: string })[];
}
const o = (price: number | null, qty: number | null = null, sale: number | null = null, inStock = true): Offer => ({ price, sale, inStock, qty });
const row = (id: number, name: string, place: string, text: string, category: number, ounces: number, offer: Offer, choices: Row["choices"] = [], styled = false): Row =>
  ({ id, saves: 0, kind: choices.length ? "choices" : "one", place, name, text, styled, ounces, shipClass: ounces > 16 ? 52 : 51, categories: [category], choices, ...offer });
const sizes = (first: number, price: number, left: (number | null)[]) => ["Small", "Medium", "Large", "XL"].map((s, i) => ({ id: first + i, name: `Size: ${s}`, ...o(price, left[i], null, left[i] !== 0) }));

const start = (): Row[] => [
  row(7001, "Sample Member Hoodie", "members", "Heavy fleece with the paw on the chest. Made only for people with an account in the app.", 62, 22, o(null), sizes(7101, 5500, [4, 9, 6, 0])),
  row(7002, "Sample Member Coin", "members", "A two-inch coin with a different design each year.", 63, 2, o(1800, 40)),
  row(7003, "Sample Team Cap", "both", "Adjustable cap with a stitched logo.", 61, 5, o(2500)),
  row(7004, "Sample T-Shirt", "both", "Soft cotton shirt in black.", 62, 7, o(null), sizes(7401, 2400, [null, null, null, null])),
  row(7005, "Sample Camp Mug", "both", "Steel mug that holds 12 ounces.", 63, 14, o(1600, 12, 1200)),
  row(7006, "Sample Paw Ornament", "website", "3D-printed, with a loop on top for hanging.", 64, 2, o(1500, null, null, false)),
  row(7007, "Sample Dog Bandana", "website", "Fits most medium and large dogs.", 65, 2, o(1200, 3), [], true),
  row(7008, "Sample Water Bottle", "hidden", "", 63, 11, o(null)),
];
let rows = start();
export function resetShopMock(): void { rows = start(); }

const version = (r: Row) => (r.id * 1000 + r.saves).toString(16).padStart(24, "0");
const out = (r: Row) => ({ ...r, version: version(r) });
const no = (code: ProductNo, body: Record<string, unknown> = {}) => new ShopError(code, "sample", body);
export const sampleProducts = () => ({
  version: 1, asOf: new Date().toISOString(), canChange: true, membersOpen: true, truncated: false,
  categories: [{ id: 61, name: "Hats" }, { id: 62, name: "Clothing" }, { id: 63, name: "Drinkware and gifts" }, { id: 64, name: "Ornaments" }, { id: 65, name: "For your dog" }],
  shipClasses: [{ id: 51, name: "Light packages" }, { id: 52, name: "Medium packages" }], products: rows.map(out),
});

function put(at: Offer, c: OfferChanges): void {
  if (c.price !== undefined) at.price = c.price;
  if (c.sale !== undefined) at.sale = c.sale;
  if (c.qty !== undefined) { at.qty = c.qty; if (c.qty !== null) at.inStock = c.qty > 0; }
  if (c.inStock !== undefined && at.qty === null) at.inStock = c.inStock;
  if (at.sale !== null && (at.price === null || at.sale >= at.price)) throw no("bad_sale");
}
const find = (id: number, v: string): Row => {
  const r = rows.find((x) => x.id === id);
  if (!r) throw no("not_found");
  if (version(r) !== v) throw no("changed");
  return structuredClone(r);
};
const keep = (r: Row) => {
  r.saves++;
  rows = rows.some((x) => x.id === r.id) ? rows.map((x) => (x.id === r.id ? r : x)) : [...rows, r];
  return { product: out(r) };
};

export function sampleSave(id: number | null, v: string | null, c: ShopChanges): Record<string, unknown> {
  if (id === null && !c.shipClass) throw no("bad_ship_class");
  const r = id === null ? row(Math.max(...rows.map((x) => x.id)) + 1, "", "hidden", "", 0, 1, o(null)) : find(id, v ?? "");
  if (c.name !== undefined) r.name = c.name;
  if (c.text !== undefined) { if (r.styled) throw no("styled"); r.text = c.text; }
  if (c.place !== undefined) r.place = c.place;
  if (c.ounces !== undefined) r.ounces = c.ounces;
  if (c.shipClass !== undefined) r.shipClass = c.shipClass;
  if (c.category !== undefined) r.categories = [c.category];
  put(r, c);
  for (const x of c.choices ?? []) {
    const at = r.choices.find((y) => y.id === x.id);
    if (!at) throw no("not_found");
    put(at, x);
  }
  if (r.place !== "hidden" && ![r, ...r.choices].some((x) => x.price !== null)) throw no("needs_price");
  return keep(r);
}
export const samplePicture = (id: number, v: string): Record<string, unknown> => keep(find(id, v));

const most = (x: Offer) => (x.qty === null ? (x.inStock ? 10 : 0) : Math.max(0, Math.min(10, x.qty)));
const offers = (r: Row) => (r.kind === "choices" ? r.choices : [{ ...r, name: "" }]).filter((x) => x.price !== null);
const shown = () => rows.filter((r) => (r.place === "members" || r.place === "both") && offers(r).length > 0);
export const sampleCatalog = () => ({
  products: shown().map((r) => ({
    id: r.id, name: r.name, text: r.text, picture: null, only: r.place === "members",
    offers: offers(r).map((x) => ({ id: x.id, name: x.name, price: x.sale ?? x.price, was: x.sale === null ? null : x.price, most: most(x) })),
  })),
});
/** The sample shop has no website to pay on. */
export function sampleCheckout(items: CartItem[]): { url: null } {
  const have = new Map(shown().flatMap(offers).map((x) => [x.id, most(x)]));
  const gone = items.filter((i) => (have.get(i.id) ?? 0) < i.qty).map((i) => i.id);
  if (gone.length) throw no("not_available", { items: gone });
  return { url: null };
}

// ── drawings in place of product photos ──────────────────────────────────────

const SHAPES: [RegExp, string][] = [
  [/hoodie/i, "<path d='M70 62l-34 20 12 86h20v-60 78h64v-78 60h20l12-86-34-20q-10 18-30 18t-30-18z' fill='#222'/><path d='M74 60q26-34 52 0-8 26-26 26t-26-26z' fill='#444'/>"],
  [/shirt/i, "<path d='M72 48l-40 22 14 34 20-8v90h68V96l20 8 14-34-40-22q-28 24-56 0z' fill='#222'/>"],
  [/coin/i, "<circle cx='100' cy='110' r='58' fill='#b08d3c'/><circle cx='100' cy='110' r='46' fill='none' stroke='#fff' stroke-width='4'/>"],
  [/cap/i, "<path d='M46 124q0-62 54-62t54 62z' fill='#DB0000'/><path d='M44 124h112q30 4 34 20-60-12-146-4z' fill='#222'/>"],
  [/mug|bottle/i, "<rect x='56' y='62' width='76' height='100' rx='8' fill='#222'/><path d='M132 84q34 0 34 28t-34 28' fill='none' stroke='#222' stroke-width='12'/>"],
  [/ornament/i, "<circle cx='100' cy='120' r='50' fill='#DB0000'/><rect x='90' y='56' width='20' height='16' fill='#b08d3c'/>"],
  [/bandana/i, "<path d='M34 72h132l-66 90z' fill='#DB0000'/>"],
];
export const drawn = <T extends { name: string; picture: string | null }>(rows: T[]): T[] => rows.map((p) => {
  const shape = SHAPES.find(([re]) => re.test(p.name))?.[1];
  return shape ? { ...p, picture: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 220'><rect width='200' height='220' fill='#eee'/>${shape}</svg>`)}` } : p;
});
