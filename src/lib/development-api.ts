// The Development and Donor Geography pages' calls (worker/development.ts).
import { useEffect, useState } from "react";
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type {
  DevelopmentOverview, GeoLevel, GeoMonths, GeoShow, GeographyData, GrantsData, OutcomesData, OutcomesPeriod, ShopData, SignupsData,
} from "./development";
import type { Received } from "./finance";

async function get<T>(path: string): Promise<T> {
  try {
    return await send<T>(path);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

/** Money received, for the Finances page (worker/finance.ts). */
export const receivedApi = () => get<Received>("/api/finance/received");

export const devApi = {
  overview: () => get<DevelopmentOverview>("/api/development/overview"),
  signups: () => get<SignupsData>("/api/development/signups"),
  shop: () => get<ShopData>("/api/development/shop"),
  grants: () => get<GrantsData>("/api/development/grants"),
  outcomes: (period: OutcomesPeriod) => get<OutcomesData>(`/api/development/outcomes?period=${period}`),
  geography: (show: GeoShow, level: GeoLevel, months: GeoMonths) =>
    get<GeographyData>(`/api/development/geography?show=${show}&level=${level}&months=${months}`),
};

/** A refusal here means the person doesn't hold the WCF Development permission set: say so plainly. */
export function devErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === "development_only")
    return "This page is for development staff. A Salesforce admin can give you the WCF Development permission set.";
  if (e instanceof ApiError && e.code === "finance_only")
    return "This page is for development staff and super admins for spending. A super admin can give you the Development or Spending role under Staff access.";
  return errorText(e);
}

/** Load once per key, with errors in the Development page's words. */
export function useDev<T>(load: () => Promise<T>, key: string): { data: T | null; err: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setErr(null);
    load().then((d) => live && setData(d)).catch((e) => live && setErr(devErrorText(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  return { data, err, reload: () => setN((x) => x + 1) };
}

const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Whole dollars for totals; cents only when there are some. */
export const money = (n: number): string => (Number.isInteger(n) || Math.abs(n) >= 1000 ? usd0.format(n) : usd2.format(n));
export const count = (n: number): string => n.toLocaleString("en-US");
export const monthLabel = (ym: string, long = false): string =>
  new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: long ? "long" : "short", year: "numeric" });
/** "+12%" / "-4%" against a base; null when there is no base. */
export function change(now: number, before: number): string | null {
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}
export const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
