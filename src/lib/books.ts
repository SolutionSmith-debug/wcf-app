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
 * accepts the connection. down: it didn't answer. adds: the same connection puts Stripe payments into these books.
 */
export type BooksAnswer = { adds?: true } & ({ state: "off" | "ready" } | { state: "lapsed" | "down"; company: string } | { state: "ok"; books: Books });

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

/**
 * The chart's "Everything else" column, month by month: whatever a month holds outside the accounts that have a column of
 * their own, so a month's columns add up to its total. That takes in an account that comes to nothing over the period
 * (spent one month, moved or paid back in another), which is in no list. null when no month has anything there.
 */
export function restByMonth(rows: BooksRow[], months: string[], own: string[]): Map<string, number> | null {
  const others = rows.filter((r) => months.includes(r.month) && !own.includes(r.name) && r.amount !== 0);
  return others.length ? new Map(months.map((m) => [m, inMonth(others, m)])) : null;
}

/** Months of a period from the first with anything in the books, so a company that started late has no empty run-up. */
export function bookMonths(d: Pick<Books, "spent" | "income" | "today">, period: string): string[] {
  const all = periodMonths(d.today, period), used = new Set([...d.spent, ...d.income].filter((r) => r.amount !== 0).map((r) => r.month));
  const first = all.findIndex((m) => used.has(m));
  return first < 0 ? [] : all.slice(first);
}

/** Under this much of a usual month, a month at the end isn't counted as finished. */
const ENOUGH = 0.6;
/** What the last six of these months usually had: the middle amount, so one big event doesn't set it. */
function usual(spent: Books["spent"], months: string[]): number {
  const six = months.slice(-6).map((m) => inMonth(spent, m)).sort((a, b) => a - b), mid = six.length / 2;
  return (six[Math.floor(mid)] + six[Math.ceil(mid) - 1]) / 2;
}

/**
 * The last month that looks finished in the books. The current month never does. Books are often entered weeks behind, so
 * two more things rule a month out. If this month has far less in it than its days so far should, or is too new to tell
 * (its first ten days), then entering stopped somewhere in the month before, however big that month already looks. And a
 * month at the end with under 60% of what the six before it usually had isn't finished either.
 */
export function finishedThrough(d: Pick<Books, "spent" | "income" | "today">): string | null {
  const [year, month, day] = d.today.split("-").map(Number), thisMonth = d.today.slice(0, 7);
  const months = bookMonths(d, String(year - 1)).concat(bookMonths(d, String(year))).filter((m) => m < thisMonth);
  const soFar = day / new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (months.length > 3 && (day <= 10 || inMonth(d.spent, thisMonth) < usual(d.spent, months) * ENOUGH * soFar)) months.pop();
  while (months.length > 3 && inMonth(d.spent, months[months.length - 1]) < usual(d.spent, months.slice(0, -1)) * ENOUGH) months.pop();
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

/**
 * Why this year isn't set against last. "early": last year is in the books, and no month of this year looks finished yet
 * (all of January, and February until the books catch up). "none": the books have nothing for last year's same months.
 */
export function notCompared(d: Pick<Books, "spent" | "income" | "today">): "early" | "none" | null {
  if (againstLastYear(d)) return null;
  const through = finishedThrough(d), year = d.today.slice(0, 4);
  return d.spent.some((r) => r.month < year && r.amount !== 0) && (!through || through < year) ? "early" : "none";
}
