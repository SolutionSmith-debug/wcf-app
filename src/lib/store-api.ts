// What Store orders asks for past the list: moving an order along, and its shipping label.

import { markFor } from "./page-mark";
import { ApiError, errorText, staffSend } from "./api";
import type { Box, Carrier, LabelLook, LabelPrices, StoreMove, StoreOrder } from "./store";

const at = (id: number, step: string) => `/api/store/orders/${id}/${step}`;
const post = <T,>(path: string, body?: unknown) => staffSend<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const moveOrder = (id: number, to: StoreMove, tracking?: { carrier: Carrier; number: string }) => post<{ order: StoreOrder }>(at(id, "status"), { to, ...tracking });
export const lookLabel = (id: number) => post<LabelLook>(at(id, "label"));
export const labelPrices = (id: number, box: Box) => post<LabelPrices>(at(id, "label/prices"), box);
export const buyLabel = (id: number, ref: string) => post<LabelLook>(at(id, "label/buy"), { ref });
export const voidLabel = (id: number) => post<{ voided: true; reopened: boolean }>(at(id, "label/void"));

/** Saves the label's PDF, to print. */
export async function saveLabel(id: number, number: string): Promise<void> {
  const res = await fetch(at(id, "label/print"), { method: "POST", credentials: "same-origin", headers: { "X-WCF-App": "1", ...markFor("/api/store") } });
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(res.status, typeof b.error === "string" ? b.error : `http_${res.status}`, b);
  }
  const url = URL.createObjectURL(await res.blob()), a = document.createElement("a");
  a.href = url;
  a.download = `WCF-label-${number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** ShipStation's own reason, when it gave one. */
const why = (e: ApiError) => (typeof e.body?.said === "string" && e.body.said ? ` It said: “${e.body.said}”` : "");

export function storeError(e: unknown): string {
  if (e instanceof ApiError) switch (e.code) {
    case "store_changes_off": return "Moving orders along from the app is switched off on the website. An administrator switches it on in WooCommerce, under WCF App Link.";
    case "order_moved": return "This order isn't at that step any more. Refresh the page to see where it is.";
    case "labels_off": return "Labels aren't set up here yet. Make this one in ShipStation.";
    case "not_in_shipstation": return "ShipStation doesn't have this order yet. New orders can take a few hours. To hurry it, press Import Orders in ShipStation.";
    case "split_order": return "This order is in ShipStation more than once, so its labels are made there.";
    case "not_ready_to_ship": return "Only a paid order that is printed and not on hold can get a label. Refresh the page.";
    case "has_label": return "This order already has a label, or ShipStation has moved it along. Close this and open Shipping label again.";
    case "no_label": return "ShipStation has no label for this order.";
    case "no_prices": return "No carrier gave a price for this box. Check the weight and size.";
    case "price_old": return "These prices are too old. Press See prices again. Nothing was bought.";
    case "label_busy": return "A label for this order was just bought, or is being bought now. Close this, wait a minute, then open Shipping label again.";
    case "label_unknown": return "ShipStation didn't say whether this label was bought. Don't buy another. Wait a minute, then open Shipping label again, or look in ShipStation.";
    case "label_no_funds": return "There isn't enough postage left in ShipStation. Nothing was bought. Add funds there, then try again.";
    case "label_address": return "The carrier won't take this address. Nothing was bought. Fix the address in ShipStation, then try again." + why(e);
    case "label_refused": return "ShipStation said no. Nothing was bought. Check this order in ShipStation." + why(e);
    case "label_key": return "ShipStation didn't accept the app's key. Tell whoever looks after the app. Until then, make labels in ShipStation.";
    case "void_refused": return "The carrier wouldn't void this label. It may have been used, or be too old.";
    case "shipstation_unavailable": return "ShipStation didn't answer. Wait a minute and try again.";
  }
  return errorText(e);
}
