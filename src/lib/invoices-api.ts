// The calls of Finances, Instructor invoices (worker/invoices.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { Invoice, InvoiceDesk, InvoiceSave, Outcome, RateSave, ClassRate } from "./invoices";
import { saveOnce } from "./save-once";

const BASE = "/api/finance/invoices";
const post = (path: string, body: unknown, key?: string) =>
  staffSend<InvoiceDesk>(path, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
const at = (i: Pick<Invoice, "id">, step: string) => `${BASE}/${encodeURIComponent(i.id)}/${step}`;
const rate = (r: ClassRate, step: string) => `${BASE}/rates/${encodeURIComponent(r.id)}/${step}`;

export const invoicesApi = {
  list: () => staffSend<InvoiceDesk>(BASE),
  save: (s: InvoiceSave) => saveOnce(`invoice:${s.id ?? "new"}`, s, (key) => post(BASE, s, key)),
  check: (i: Invoice, outcome: Outcome, name: string, note: string | null) => post(at(i, "check"), { seen: i.changedOn, outcome, name, note }),
  reopen: (i: Invoice, name: string, note: string) => post(at(i, "reopen"), { seen: i.changedOn, name, note }),
  /** null: it wasn't paid after all. */
  paid: (i: Invoice, day: string | null) => post(at(i, "paid"), { seen: i.changedOn, day }),
  remove: (i: Invoice) => post(at(i, "remove"), { seen: i.changedOn }),
  addRate: (r: RateSave) => saveOnce("class-rate", r, (key) => post(`${BASE}/rates`, r, key)),
  endRate: (r: ClassRate, ends: string | null) => post(rate(r, "end"), { seen: r.changedOn, ends }),
  removeRate: (r: ClassRate) => post(rate(r, "remove"), { seen: r.changedOn }),
};

export function invoiceErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Instructor invoices are for whoever holds the Spending role. A super admin can give you that role on Staff access.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Refresh the page and look before you save again." : errorText(e);
    case "exists": return "That instructor's invoice with that number is already on the list. Open that one instead.";
    case "changed": return "This changed after you opened it. Refresh the page, look at what's there now, then try again.";
    case "no_change": return "Nothing is different from what is saved now.";
    case "not_now": return "Someone got to this first. Refresh the page.";
    case "not_right": return "Something on this invoice still doesn't agree. Refresh the page to see what, then put it on hold or send it back.";
    case "note_needed": return "Say why in the note.";
    case "yours": return "You filed or changed the record of a class on this invoice, so someone else has to say that it agrees.";
    case "was_checked": return "Someone already checked this one, so it stays on the list. Send it back to the instructor instead.";
    case "say_why": return "Say why you are changing it.";
    case "adjust_why": return "An adjustment needs an amount and what it is for. Leave both empty when there is none.";
    case "long_number": return "Take the long number out. Never type a bank account, a card or a tax number here.";
    case "rate_overlap": return "This instructor already has a rate for some of those days. Give the old one a last day first.";
    case "no_name": return "Type a first and last name.";
    case "bad_date": return "Check the dates. None of them can be in the future, and an invoice can't be paid before the date on it.";
    case "bad_amount": return "Type each amount in dollars and cents, such as 1234.56.";
    case "not_found": return "This isn't on the list any more. Refresh the page.";
    default: return errorText(e);
  }
}
