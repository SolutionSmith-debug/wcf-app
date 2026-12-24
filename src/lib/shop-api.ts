// The staff side of the shop: what the products page asks for, and how it words what went wrong.

import { ApiError, errorText, staffSend } from "./api";
import type { ShopChanges, ShopProduct, ShopProductsData } from "./shop";

const post = (path: string, body: Record<string, unknown>) => staffSend<{ product: ShopProduct }>(`/api/shop/products${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.product);

export const getProducts = () => staffSend<ShopProductsData>("/api/shop/products");
export const addProduct = (changes: ShopChanges) => post("", { changes });
export const saveProduct = (p: ShopProduct, changes: ShopChanges) => post(`/${p.id}`, { version: p.version, changes });
export const savePicture = (p: ShopProduct, photo: string) => post(`/${p.id}/picture`, { version: p.version, photo });

export function shopError(e: unknown): string {
  if (e instanceof ApiError) switch (e.code) {
    case "shop_only": return "Products are only for staff with the Shop products role. A super admin can add it on the Staff access page.";
    case "shop_unavailable": return "The website didn't answer, so this may not have saved. Refresh the page and check before you try again.";
    case "product_not_found": return "That product isn't on the website any more. Refresh the page.";
    case "changed": return "This product changed after you opened it, or one was just sold. Nothing was saved. Cancel, open it again and make your change.";
    case "changes_off": return "Changing products from the app is switched off on the website.";
    case "styled": return "This description has formatting that can only be changed in WooCommerce.";
    case "needs_price": return "Give it a price before you show it anywhere.";
    case "bad_name": return "Give it a name of up to 120 characters.";
    case "bad_text": return "The description can be up to 1,000 characters.";
    case "bad_price": return "A price has to be from $0.50 to $5,000.";
    case "bad_sale": return "A sale price has to be lower than the regular price, and at least $0.50.";
    case "bad_qty": return "The number in stock has to be a whole number, 0 or more.";
    case "bad_weight": return "The weight has to be more than 0 and up to 1,120 ounces.";
    case "bad_category": return "Pick a category.";
    case "bad_ship_class": return "Pick a package size. Shipping prices depend on it.";
    case "bad_file": case "bad_size": return "That picture can't be used. Try a JPG or PNG photo.";
    case "too_big": return "That picture is too big. Try a smaller one.";
  }
  return errorText(e);
}
