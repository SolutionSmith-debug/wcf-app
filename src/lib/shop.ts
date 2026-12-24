// The shop: products on WCF's website, and the shop only signed-in app members can open (Seth, Dec 23 2026: "a store that
// only our app users can access", with "the regular website and this website shop controls" in the app).
// One WooCommerce holds every product. Where one shows is its place. Prices are whole cents everywhere in here.

export const PLACES = ["website", "both", "members", "hidden"] as const;
export type Place = (typeof PLACES)[number];
export const PLACE: Record<Place, { name: string; what: string }> = {
  website: { name: "Website", what: "Anyone can buy it on the website. It isn't in the members' shop." },
  both: { name: "Website and members' shop", what: "Anyone can buy it on the website, and it shows in the members' shop too." },
  members: { name: "Members' shop only", what: "Only people signed in to the app can see it and buy it. It isn't on the website." },
  hidden: { name: "Hidden", what: "Nobody can see it or buy it, on the website or in the app." },
};

/** Same limits as website/app-shop.php. */
export const SHOP_MAX = { name: 120, text: 1000, cents: 500_000, minCents: 50, qty: 100_000, ounces: 1120, each: 10, lines: 30 } as const;

// ── staff ────────────────────────────────────────────────────────────────────

export interface ShopNamed { id: number; name: string }
/** Price and stock of a product, or of one of its choices. qty null = the shop isn't counting, so inStock says it. */
export interface ShopOffer { price: number | null; sale: number | null; inStock: boolean; qty: number | null }
export interface ShopChoice extends ShopOffer { id: number; name: string }
export interface ShopProduct extends ShopOffer {
  id: number; version: string; kind: "one" | "choices"; place: Place; name: string; text: string;
  /** The description has links, lists or other formatting that a plain text box would lose, so it is changed in WooCommerce. */
  styled: boolean;
  ounces: number | null; shipClass: number | null; categories: number[]; picture: string | null; choices: ShopChoice[]; url: string | null;
}
export interface ShopProductsData {
  configured: boolean; available: boolean; asOf: string;
  /** Switched on by an administrator on the website: staff may change products / members may shop. */
  canChange: boolean; membersOpen: boolean;
  truncated: boolean; categories: ShopNamed[]; shipClasses: ShopNamed[]; products: ShopProduct[];
}
export interface OfferChanges { price?: number; sale?: number | null; inStock?: boolean; qty?: number | null }
export interface ShopChanges extends OfferChanges {
  name?: string; text?: string; place?: Place; ounces?: number; shipClass?: number; category?: number; choices?: (OfferChanges & { id: number })[];
}

/** "24.99", "$1,200" or "15" as cents; null when it isn't an amount. */
export function toCents(s: string): number | null {
  const t = s.trim().replace(/^\$\s*/, "");
  if (!/^(\d{1,3}(,\d{3})+|\d{1,7})(\.\d{1,2})?$/.test(t)) return null;
  const [whole, part = ""] = t.replace(/,/g, "").split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}
export const fromCents = (c: number | null): string => (c === null ? "" : (c / 100).toFixed(2));
export const price = (c: number): string => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** What it sells for now. */
export const nowPrice = (o: ShopOffer): number | null => o.sale ?? o.price;
export const canBuy = (o: ShopOffer): boolean => (o.qty === null ? o.inStock : o.qty > 0) && nowPrice(o) !== null;
export const offersOf = (p: ShopProduct): ShopOffer[] => (p.kind === "choices" ? p.choices : [p]);

/** "$15.00", "$15.00 to $20.00", or "No price". */
export function priceRange(cents: number[]): string {
  if (cents.length === 0) return "No price";
  const low = Math.min(...cents), high = Math.max(...cents);
  return low === high ? price(low) : `${price(low)} to ${price(high)}`;
}

// ── members ──────────────────────────────────────────────────────────────────

/** One thing that can go in the cart. most: how many at once, 0 = out of stock. */
export interface MemberOffer { id: number; name: string; price: number; was: number | null; most: number }
export interface MemberProduct { id: number; name: string; text: string; picture: string | null; only: boolean; offers: MemberOffer[] }
export interface MemberShop { open: boolean; products: MemberProduct[] }
export interface CartItem { id: number; qty: number }
