// Stripe payments put into QuickBooks: what the page gets (worker/books-page.ts). Never an amount or a name.

/** What kept the last run from finishing: the QuickBooks connection, QuickBooks, Stripe, or the app's own settings. */
export type Trouble = "lapsed" | "quickbooks" | "stripe" | "setup";
export interface LastRun {
  /** When it ran, as an ISO time. */
  at: string;
  /** How many days it put in. */
  added: number;
  /** The day it stopped at, and why. Nothing from that day on is in QuickBooks yet. */
  stopped: { day: string; why: string } | null;
  trouble: Trouble | null;
  /** Whether the Stripe account in QuickBooks held what Stripe holds. Null = it wasn't compared. */
  agrees: boolean | null;
}
export interface LeftOver { day: string; payment: string; why: string }
/** real: the entries go to WCF's real books, over the Spending page's connection. false: to a practice company. */
export type StripeBooks =
  | { state: "off" }
  | { state: "connect"; lapsed: boolean; real: boolean }
  | {
    state: "on"; company: string; real: boolean; last: LastRun | null;
    /** The newest day that is in QuickBooks. */
    through: string | null;
    /** Payments the app couldn't place, oldest first, and where to look at one in Stripe. */
    unsorted: LeftOver[]; stripe: string;
  };
