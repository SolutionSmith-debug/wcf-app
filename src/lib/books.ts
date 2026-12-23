// Finances, "Spending": data shared by the Worker (worker/quickbooks.ts) and the page. What WCF's QuickBooks books say was
// spent, by month and by account. Totals only: never a bill, a payee or one payment. Types and arithmetic only.

import { periodMonths, sum } from "./finance";

export interface BooksRow { month: string; name: string; amount: number }
export interface Books {
  company: string;
  asOf: string; today: string;
  /** The first day read: January 1 of last year. */
  from: string;
  /** How the company keeps its books, from the report itself. */
  basis: "cash" | "accrual" | null;
  /** Spending by month and account; an account includes the ones under it. Money back can make one negative. */
  spent: BooksRow[];
  /** What the books say came in, by month. */
  income: { month: string; amount: number }[];
  /** false: income less spending isn't what QuickBooks itself says is left, so something wasn't read. */
  addsUp: boolean;
}
/**
 * off: the app has no QuickBooks keys. ready: it has, and nobody has connected the company. lapsed: QuickBooks no longer
 * accepts the connection. down: it didn't answer.
 */
export type BooksAnswer = { state: "off" | "ready" } | { state: "lapsed" | "down"; company: string } | { state: "ok"; books: Books };

/** Accounts that mean "nobody has said what this was yet". */
export const isUnsorted = (name: string): boolean => /^(uncategorized (expense|asset)|ask my accountant)$/i.test(name);

export interface Account { name: string; amount: number; unsorted: boolean }
/** Spending by account over some months, biggest first, money nobody has sorted last. */
export function accounts(rows: BooksRow[], months: string[]): Account[] {
  const by = new Map<string, number[]>();
  for (const r of rows) if (months.includes(r.month)) by.set(r.name, [...(by.get(r.name) ?? []), r.amount]);
  return [...by].map(([name, amounts]) => ({ name, amount: sum(amounts), unsorted: isUnsorted(name) })).filter((a) => a.amount !== 0)
    .sort((a, b) => Number(a.unsorted) - Number(b.unsorted) || b.amount - a.amount || a.name.localeCompare(b.name));
}

export const inMonth = (rows: { month: string; amount: number }[], month: string): number => sum(rows.filter((r) => r.month === month).map((r) => r.amount));

/** Months of a period from the first with anything in the books, so a company that started late has no empty run-up. */
export function bookMonths(d: Pick<Books, "spent" | "income" | "today">, period: string): string[] {
  const all = periodMonths(d.today, period), used = new Set([...d.spent, ...d.income].filter((r) => r.amount !== 0).map((r) => r.month));
  const first = all.findIndex((m) => used.has(m));
  return first < 0 ? [] : all.slice(first);
}

/**
 * The last month that looks finished in the books. The current month never does. Books are often entered weeks behind, so
 * a month at the end with under 60% of what the six before it usually had isn't counted as finished either.
 */
export function finishedThrough(d: Pick<Books, "spent" | "income" | "today">): string | null {
  const months = bookMonths(d, String(Number(d.today.slice(0, 4)) - 1)).concat(bookMonths(d, d.today.slice(0, 4))).filter((m) => m < d.today.slice(0, 7));
  while (months.length > 3) {
    const before = months.slice(-7, -1).map((m) => inMonth(d.spent, m)).sort((a, b) => a - b), mid = before.length / 2;
    const usual = (before[Math.floor(mid)] + before[Math.ceil(mid) - 1]) / 2;
    if (inMonth(d.spent, months[months.length - 1]) >= usual * 0.6) break;
    months.pop();
  }
  return months.at(-1) ?? null;
}

/** This year against last, over the months that look finished only. null when there is nothing to compare. */
export function againstLastYear(d: Pick<Books, "spent" | "income" | "today">): { through: string; now: number; before: number } | null {
  const through = finishedThrough(d), year = d.today.slice(0, 4), last = String(Number(year) - 1);
  if (!through || through < year) return null;
  const upTo = (y: string) => sum(d.spent.filter((r) => r.month >= y && r.month <= `${y}${through.slice(4)}`).map((r) => r.amount));
  const before = upTo(last);
  return before > 0 ? { through, now: upTo(year), before } : null;
}
