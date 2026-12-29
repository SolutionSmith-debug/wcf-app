// Instructor invoices (Seth and A.J., Dec 29 2026): an invoice from whoever taught a class, typed in from the invoice and held against
// the records of those classes (class-records.ts) and the rate WCF approved. Shared by the Worker (worker/invoices.ts) and the page
// (Finances, Instructor invoices). Salesforce (WCF_AppInvoices) finds what doesn't agree and refuses what may not be settled. Nothing
// here approves a rate or a payment, and none of it is added to spending. No browser or Worker globals here.

import { isStage, nightName, type Stage } from "./class-records";
import { sum } from "./finance";
import { money, shortDate } from "./format";

/** Keep in step with WCF_AppInvoices. */
export const INV_MAX = { vendor: 80, number: 40, words: 255, name: 80, lines: 20, units: 99, money: 999_999.99 } as const;

/** What can be wrong with one line. */
export const LINE_FLAGS = ["none", "cancelled", "open", "date", "short", "twice", "no_rate", "rate", "units", "sum"] as const;
export type LineFlag = (typeof LINE_FLAGS)[number];
/** What can be wrong with the whole invoice. */
export const WHOLE_FLAGS = ["total", "adjusted"] as const;
export type WholeFlag = (typeof WHOLE_FLAGS)[number];
/** Only worth a look: a note settles these. Everything else has to be put right first. */
const LOOKS: readonly string[] = ["short", "units", "adjusted"];
export const isStop = (f: LineFlag | WholeFlag): boolean => !LOOKS.includes(f);

/** agrees: every line was held against its class record and the approved rate. It never means "pay this". */
export const OUTCOMES = ["agrees", "hold", "returned"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const isOutcome = (x: unknown): x is Outcome => (OUTCOMES as readonly unknown[]).includes(x);

/** One class night an invoice can bill for. date: as planned. sessionId, happened, heldOn, taught: null until there is a record. */
export interface BillableNight { week: number; again: number; date: string | null; stage: Stage; sessionId: string | null; happened: string | null; heldOn: string | null; taught: string | null }
export interface InvoiceClass { id: string; name: string; nights: BillableNight[] }
export interface LineInput { week: number; again: number; day: string; units: number; rate: number; amount: number }
export interface InvoiceLine extends LineInput {
  sessionId: string | null; heldOn: string | null; stage: Stage | null; taught: string | null;
  /** The rate on file for that day, and the number of the invoice that already bills for this class. */
  approved: number | null; also: string | null; flags: LineFlag[];
}
export const STEPS = ["added", "changed", "agrees", "hold", "returned", "reopened", "paid", "unpaid"] as const;
export type StepKind = (typeof STEPS)[number];
export interface InvoiceStep { on: string; by: string | null; step: StepKind; name: string | null; note: string | null; changes: { what: string; was: string | null; now: string | null }[] }
export interface Invoice {
  id: string; vendor: string; number: string; issued: string; cohortId: string; cohort: string; total: number; adjustment: number; adjustWhy: string | null;
  outcome: Outcome | null; checkedOn: string | null; checkedBy: string | null; checkedNote: string | null; paidOn: string | null;
  flags: WholeFlag[]; lines: InvoiceLine[]; history: InvoiceStep[];
  /** This person filed, or last changed, the record of a class on it, so someone else settles it. */
  mine: boolean; changedOn: string;
}
/** What WCF agreed to pay one instructor for one class, recorded here after it was approved somewhere else. */
export interface ClassRate { id: string; vendor: string; rate: number; starts: string; ends: string | null; source: string; addedBy: string | null; addedOn: string | null; changedOn: string }
/** Oldest first, as they were typed in. signer: who is signed in, when people have a name and PIN of their own under this login. */
export interface InvoiceDesk { signer: string | null; today: string; invoices: Invoice[]; rates: ClassRate[]; classes: InvoiceClass[] }

export interface InvoiceSave {
  id: string | null; vendor: string; number: string; issued: string; cohort: string; total: number; adjustment: number; adjustWhy: string | null; lines: LineInput[];
  /** Why it is changed, and the version on the screen when it was opened. Both null for a new one. */
  why: string | null; seen: string | null;
}
export interface RateSave { vendor: string; rate: number; starts: string; ends: string | null; source: string }

/** Where an invoice stands. again: it agreed, and then a class record or a rate was corrected. */
export type Standing = "check" | "hold" | "again" | "pay" | "paid" | "returned";
export function standing(i: Pick<Invoice, "outcome" | "paidOn" | "flags" | "lines">): Standing {
  if (i.outcome === null) return "check";
  if (i.outcome !== "agrees") return i.outcome;
  return i.paidOn ? "paid" : flagsOf(i).some(isStop) ? "again" : "pay";
}
export const isOpen = (i: Invoice): boolean => !["paid", "returned"].includes(standing(i));
export const STANDING_LABEL: Record<Standing, string> = { check: "To check", hold: "On hold", again: "Look again", pay: "Agrees, not paid yet", paid: "Paid", returned: "Sent back" };
/** For Home and Everything waiting, in Salesforce's words. */
export const INVOICE_WAITS = ["check", "hold", "again", "pay"] as const;
export type InvoiceWait = (typeof INVOICE_WAITS)[number];

export const flagsOf = (i: Pick<Invoice, "flags" | "lines">): (LineFlag | WholeFlag)[] => [...i.flags, ...i.lines.flatMap((l) => l.flags)];
export const linesTotal = (i: { lines: { amount: number }[]; adjustment: number }): number => sum([...i.lines.map((l) => l.amount), i.adjustment]);
const times = (l: Pick<LineInput, "units" | "rate">): number => sum([l.units * l.rate]);

/** What is wrong with a line, in words. */
export function lineText(l: InvoiceLine, f: LineFlag, own: string): string {
  switch (f) {
    case "none": return "Nobody has filed a record of this class.";
    case "cancelled": return "The class record says it was cancelled.";
    case "open": return l.stage === "back" ? "The class record was sent back for a fix." : "The class record isn’t fully checked yet.";
    case "date": return `The class record says it was held on ${shortDate(l.heldOn)}.`;
    case "short": return "The class was cut short.";
    case "twice": return l.also === own ? "This invoice already bills for this class." : `Invoice ${l.also} already bills for this class.`;
    case "no_rate": return "There is no approved rate on file for that day.";
    case "rate": return `The approved rate is ${money(l.approved)}.`;
    case "units": return "It isn’t one unit for one class.";
    case "sum": return `Units times the rate is ${money(times(l))}.`;
  }
}
export const wholeText = (i: Invoice, f: WholeFlag): string =>
  (f === "total" ? `The lines${i.adjustment ? " and the adjustment" : ""} add up to ${money(linesTotal(i))}, and the invoice says ${money(i.total)}.`
    : `${money(Math.abs(i.adjustment))} was ${i.adjustment < 0 ? "taken off" : "added"}: ${i.adjustWhy ?? "no reason given"}.`);

/** A class night on the form's list. One that hasn't come yet can't be billed. */
export const billable = (c: InvoiceClass | undefined): BillableNight[] => (c?.nights ?? []).filter((n) => n.stage !== "later");
export const nightLabel = (n: Pick<BillableNight, "week" | "again" | "date" | "heldOn">): string => { const d = n.heldOn ?? n.date; return `${nightName(n)}${d ? `, ${shortDate(d)}` : ""}`; };
export const invoiceHref = (id: string): string => `/finance/invoices#${invoiceAnchor(id)}`;
export const invoiceAnchor = (id: string): string => `inv-${id}`;

const CHANGED: Record<string, string> = { vendor: "Instructor", number: "Invoice number", issued: "Date on the invoice", cohort: "Class", total: "Total", adjustment: "Adjustment", adjustment_why: "What the adjustment is for", line: "Line" };
export const changedLabel = (what: string): string => CHANGED[what] ?? "Something";

/** An amount with cents and no more, inside the limits. */
export const isMoney = (x: unknown, below = false): x is number =>
  typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= INV_MAX.money && Number(x.toFixed(2)) === x && (below || x >= 0);
/** Words that hold what looks like an account, a card or a tax number: nine digits or more in a row, dashes and spaces allowed. */
export const hasLongNumber = (s: string): boolean => /\d([\s-]?\d){8,}/.test(s);
export const isNight = (week: unknown, again: unknown): boolean => Number.isInteger(week) && (week as number) >= 1 && (week as number) <= 7 && Number.isInteger(again) && (again as number) >= 0 && (again as number) <= 3;
export { isStage };
