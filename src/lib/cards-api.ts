// The calls of Finances, Card statements (worker/cards.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { CardBooks, CardList, StatementSave } from "./cards";
import { saveOnce } from "./save-once";

const BASE = "/api/finance/cards";
const post = (path: string, body: unknown, key?: string) =>
  staffSend<CardList>(path, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
const at = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

export const cardsApi = {
  list: () => staffSend<CardList>(BASE),
  books: () => staffSend<CardBooks>(`${BASE}/books`),
  save: (s: StatementSave) => saveOnce(`card:${s.id ?? "new"}`, s, (key) => post(BASE, s, key)),
  /** Both null: it wasn't paid after all. */
  paid: (id: string, seen: string, on: string | null, amount: number | null) => post(`${at(id)}/paid`, { on, amount, seen }),
  remove: (id: string, seen: string) => post(`${at(id)}/remove`, { seen }),
};

export function cardsErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Card statements are for whoever holds the Spending role. A super admin can give you that role on Staff access.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Refresh the page and look before you save again." : errorText(e);
    case "card_exists": return "This card already has a statement that closed on that day. Change that one if a figure is wrong.";
    case "card_changed": return "This statement changed after you opened it. Refresh the page, look at what's there now, then make your change again.";
    case "bad_date": return "Check the date. It can't be in the future, and a payment can't come before the statement closed.";
    case "bad_due": return "Check the payment due date. It comes after the closing date, and within about two months of it.";
    case "no_due": return "Give the payment due date. Without it nobody is reminded to pay.";
    case "bad_amount": return "Type each amount in dollars and cents, such as 1234.56, without a minus. Only a balance can be below zero.";
    case "bad_request": return "Check the card's name and its last four digits. Never type the whole card number here.";
    case "not_found": return "This statement isn't on the list any more.";
    default: return errorText(e);
  }
}
