// "Ads and website results": data shared by the Worker (worker/marketing.ts) and the page. Totals only: never a person who
// saw an ad, clicked one or visited the website. Types and arithmetic only.

export const SPANS = [{ key: "30d", label: "Last 30 days", said: "in the last 30 days" }, { key: "90d", label: "Last 90 days", said: "in the last 90 days" }, { key: "12m", label: "Last 12 months", said: "in the last 12 months" }] as const;
export type Span = (typeof SPANS)[number]["key"];
export const spanOf = (x: unknown): Span => SPANS.find((s) => s.key === x)?.key ?? "30d";

/** What Google gives a nonprofit in search ads each month, in US dollars. It is ad credit, never money WCF spent. */
export const GRANT_MONTHLY = 10_000;
/** An Ad Grant account has to keep at least this share of clicks to views each month. */
export const GRANT_CLICK_RATE = 0.05;

/** spend: dollars. views: times an ad was shown. results: what Google was told to count; null where nothing counts them. */
export interface AdFigures { spend: number; views: number; clicks: number; results: number | null }
export interface AdMonth extends AdFigures { month: string }
export interface AdCampaign extends AdFigures { name: string }
export interface Ads { total: AdFigures; months: AdMonth[]; campaigns: AdCampaign[] }
export interface Site { total: { visits: number; visitors: number }; months: { month: string; visits: number; visitors: number }[]; channels: { name: string; visits: number }[] }

/** off: no settings for it yet. refused: it no longer lets the app in. down: it didn't answer. */
export type Block<T> = { state: "off" | "refused" | "down" } | ({ state: "ok" } & T);
export const SOURCES = ["meta", "google", "grant", "site"] as const;
export type SourceKey = (typeof SOURCES)[number];
export interface MarketingData {
  asOf: string; today: string; period: Span;
  /** The last 12 months, oldest first, whatever the period. */
  months: string[];
  meta: Block<Ads>; google: Block<Ads>; grant: Block<Ads>; site: Block<Site>;
}

const cents = (n: number) => Math.round(n * 100) / 100;
export const adsIn = (b: Block<Ads>, month: string): AdFigures => (b.state === "ok" ? b.months.find((m) => m.month === month) : undefined) ?? { spend: 0, views: 0, clicks: 0, results: null };
/** Money WCF paid for ads. The Ad Grant is never in it. Null when neither paid source could be read. */
export function paid(d: Pick<MarketingData, "meta" | "google">): { spend: number; clicks: number } | null {
  const on = [d.meta, d.google].flatMap((b) => (b.state === "ok" ? [b.total] : []));
  return on.length ? { spend: cents(on.reduce((s, t) => s + t.spend, 0)), clicks: on.reduce((s, t) => s + t.clicks, 0) } : null;
}
export const each = (cost: number, n: number): number | null => (n > 0 ? cents(cost / n) : null);
/** Clicks as a share of views, 0 to 1. */
export const clickRate = (f: Pick<AdFigures, "views" | "clicks">): number | null => (f.views > 0 ? f.clicks / f.views : null);
