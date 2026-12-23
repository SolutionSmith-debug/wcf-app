// The Stripe to QuickBooks page's calls (worker/books-page.ts).
import { ApiError, SIGNED_OUT_EVENT, send, timeErrorText } from "./api";
import type { LeftOver, StripeBooks } from "./stripe-books";

async function ask<T>(path: string, body?: unknown, method: "GET" | "POST" = "POST"): Promise<T> {
  try {
    return await send<T>(`/api/finance/stripe${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const stripeBooksApi = {
  read: () => ask<StripeBooks>("", undefined, "GET"),
  /** The address of Intuit's page where the practice company is chosen. */
  connect: () => ask<{ url: string }>("/connect"),
  disconnect: () => ask<StripeBooks>("/disconnect"),
  run: () => ask<StripeBooks>("/run"),
  done: (x: Pick<LeftOver, "day" | "payment">) => ask<StripeBooks>("/done", { day: x.day, payment: x.payment }),
};
export const stripeBooksErrorText = (e: unknown): string => {
  if (e instanceof ApiError && e.code === "busy") return "It is already running. Try again in a few minutes.";
  if (e instanceof ApiError && e.code === "not_found") return "That payment was already taken off the list.";
  return timeErrorText(e);
};
