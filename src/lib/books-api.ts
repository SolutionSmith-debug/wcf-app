// The Spending page's calls (worker/quickbooks.ts).
import { ApiError, SIGNED_OUT_EVENT, send, timeErrorText } from "./api";
import type { BooksAnswer } from "./books";

async function ask<T>(path: string, method: "GET" | "POST" = "GET"): Promise<T> {
  try {
    return await send<T>(path, { method });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const booksApi = {
  read: () => ask<BooksAnswer>("/api/finance/books"),
  /** The address of Intuit's page where the company is chosen. */
  connect: () => ask<{ url: string }>("/api/finance/books/connect", "POST"),
  disconnect: () => ask<{ ok: true }>("/api/finance/books/disconnect", "POST"),
};
export const booksErrorText = (e: unknown): string =>
  e instanceof ApiError && e.code === "not_set_up" ? "QuickBooks isn't set up for this app yet." : timeErrorText(e);
