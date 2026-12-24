import { onLink } from "../lib/router";

/** The two shop pages staff have: the website shop's orders, and its products with the members' shop. */
export function ShopTabs({ tab }: { tab: "orders" | "products" }) {
  return (
    <nav className="vtabs" aria-label="Shop">
      <a href="/store" onClick={onLink} aria-current={tab === "orders" ? "page" : undefined}>Orders</a>
      <a href="/store/products" onClick={onLink} aria-current={tab === "products" ? "page" : undefined}>Products</a>
    </nav>
  );
}
