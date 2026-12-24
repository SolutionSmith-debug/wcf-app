// The Ads and website results page's call (worker/marketing.ts).
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { MarketingData, Span } from "./marketing";

export async function readMarketing(period: Span): Promise<MarketingData> {
  try {
    return await send<MarketingData>(`/api/marketing?period=${period}`, { method: "GET" });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const marketingErrorText = (e: unknown): string =>
  e instanceof ApiError && e.code === "forbidden" ? "This page is for super admins and community relations." : errorText(e);
