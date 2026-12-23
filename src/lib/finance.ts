// Finances, "Money received": data shared by the Worker (worker/finance.ts) and the page. Totals only: never a donor's
// name, a record Id or one person's payment. Types and arithmetic only (the Worker has no DOM).

/** Where money came from, in the order the page shows it. "unsorted" is money nobody has said is a gift or not. */
export const SOURCES = ["gifts", "grants", "events", "shop", "fees", "unsorted"] as const;
export type Source = (typeof SOURCES)[number];

/** Why a record marked won brought in nothing, or money that was given back. */
export const LEFT_OUT = ["refunded", "disputed", "unconfirmed", "not_paid", "no_amount", "goods"] as const;
export type LeftOut = (typeof LEFT_OUT)[number];

interface Row<K extends string> { month: string; name: K; amount: number; count: number }
export type SourceRow = Row<Source>;
export interface Received {
  asOf: string; today: string;
  /** The first day read: January 1 of last year. */
  from: string;
  truncated: boolean;
  rows: SourceRow[];
  campaigns: Row<string>[];
  notCounted: Row<LeftOut>[];
  /** Last year up to this same day, by source. */
  lastYearToDate: Partial<Record<Source, number>>;
  /** ok: the website shop's sales are in the figures. off: not connected. down: it didn't answer. short: more orders than were read. */
  shop: "ok" | "off" | "down" | "short";
  /** Holds the Development role too, so may open the page that sorts payments. */
  canSort: boolean;
}

/** "12m" or a year, "2026". */
export type Period = string;
export const isPeriod = (x: string | null | undefined): x is Period => !!x && /^(12m|20\d{2})$/.test(x);
const cents = (n: number) => Math.round(n * 100) / 100;
export const sum = (ns: number[]): number => cents(ns.reduce((a, b) => a + b, 0));

/** The months of a period, oldest first, up to the current one. */
export function periodMonths(today: string, period: Period): string[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const key = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
  const now = y * 12 + m - 1;
  const first = period === "12m" ? now - 11 : Number(period) * 12;
  const last = period === "12m" ? now : Math.min(now, first + 11);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => key(first + i));
}

/** A row's amount added up over some months, by name, largest first. */
export function totals<K extends string>(rows: Row<K>[], months: string[]): { name: K; amount: number; count: number }[] {
  const out = new Map<K, { name: K; amount: number; count: number }>();
  for (const r of rows) {
    if (!months.includes(r.month)) continue;
    const t = out.get(r.name) ?? { name: r.name, amount: 0, count: 0 };
    t.amount = cents(t.amount + r.amount);
    t.count += r.count;
    out.set(r.name, t);
  }
  return [...out.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

/** The running total at the end of each month of a year; null for months still to come. */
export function running(rows: { month: string; amount: number }[], today: string, year: number): (number | null)[] {
  let t = 0;
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    if (month > today.slice(0, 7)) return null;
    t = cents(t + rows.reduce((a, r) => (r.month === month ? a + r.amount : a), 0));
    return t;
  });
}
