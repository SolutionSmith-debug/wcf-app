// Card statements: the totals of WCF's monthly credit card statements (Seth, Dec 29 2026). Shared by the Worker (worker/cards.ts)
// and the page (Finances, Card statements). Salesforce (WCF_AppCards) decides who sees them and when a card needs someone. Each
// charge on a card is already in QuickBooks, so nothing here is added to spending. No browser or Worker globals here.

import { sum } from "./finance";

export const CARD_NAME_MAX = 60;
/** The most a figure can be, and how long after closing a payment can be due. Keep in step with WCF_AppCards. */
export const MOST = 9_999_999.99, DUE_WITHIN = 70;

/** The figures on a statement, in the order they are printed. null: not noted. Only the two balances can be below zero. */
export const FIGURES = ["previous", "credits", "charges", "fees", "interest", "balance", "minimum"] as const;
export type Figure = (typeof FIGURES)[number];
export const FIGURE_LABEL: Record<Figure, string> = {
  previous: "Previous balance", credits: "Payments and credits", charges: "New charges", fees: "Fees", interest: "Interest charged", balance: "New balance", minimum: "Minimum payment due",
};

export interface Statement extends Record<Exclude<Figure, "balance">, number | null> {
  id: string;
  /** What staff call the card, and its last four digits. */
  card: string; end: string;
  closing: string; balance: number; due: string | null;
  paidOn: string | null; paid: number | null;
  /** The card is closed: no more statements are expected. */
  last: boolean;
  /** Salesforce's own word on why it needs someone now: to pay it, or to add the next one. */
  remind: "pay" | "add" | null;
  changedOn: string; changedBy: string | null;
}
export interface CardList { today: string; statements: Statement[] }
/** What the form sends. id null: a new statement. seen: the version on the screen when it was opened. */
export type StatementSave = Pick<Statement, Figure | "card" | "end" | "closing" | "due" | "last"> & { id: string | null; seen: string | null };

/** How far the figures are from adding up to the new balance, or null when one of them isn't there to check with. */
export function offBy(s: Pick<Statement, "previous" | "credits" | "charges" | "fees" | "interest"> & { balance: number | null }): number | null {
  const { previous, credits, charges, fees, interest, balance } = s;
  if (previous === null || credits === null || charges === null || fees === null || interest === null || balance === null) return null;
  return sum([previous, -credits, charges, fees, interest, -balance]);
}
/** What is left of a statement after the payment recorded for it. */
export const leftOf = (s: Statement): number => Math.max(0, sum([s.balance, -(s.paid ?? 0)]));

export interface Card { end: string; name: string; newest: Statement }
/** Each card by its newest statement, whose name it goes by. The list comes newest first. */
export function cardsOf(statements: Statement[]): Card[] {
  const by = new Map<string, Card>();
  for (const s of statements) if (!by.has(s.end)) by.set(s.end, { end: s.end, name: s.card, newest: s });
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name) || a.end.localeCompare(b.end));
}
export const cardLabel = (name: string, end: string): string => `${name}, ending ${end}`;

/** Fees and interest by the month a statement closed in, every card together. */
export function costByMonth(statements: Statement[], months: string[]): { month: string; interest: number; fees: number }[] {
  return months.map((month) => {
    const rows = statements.filter((s) => s.closing.startsWith(month));
    return { month, interest: sum(rows.map((s) => s.interest ?? 0)), fees: sum(rows.map((s) => s.fees ?? 0)) };
  });
}

// ── set against QuickBooks ───────────────────────────────────────────────────

/** How many of each card's newest statements are looked up in QuickBooks. */
export const COMPARED = 3;
export const toCompare = (statements: Statement[]): Statement[] => cardsOf(statements).flatMap((c) => statements.filter((s) => s.end === c.end).slice(0, COMPARED));
/** What QuickBooks says was owed on the closing date. null: it has no card account whose name holds those four digits. */
export interface BooksDay { id: string; books: number | null }
/** off: no QuickBooks keys, or nobody has connected it. lapsed and down: as on the Spending tab. */
export type CardBooks = { state: "off" | "lapsed" | "down" } | { state: "ok"; days: BooksDay[] };

/** The account for a card is the one with its last four digits in its name. Two such accounts are as good as none: never a guess. */
export function booksBalance(accounts: { name: string; balance: number }[], end: string): number | null {
  const found = accounts.filter((a) => new RegExp(`(^|\\D)\\d?${end}(\\D|$)`).test(a.name));
  return found.length === 1 ? found[0].balance : null;
}
