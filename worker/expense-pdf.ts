// A dog handler's own service dog expenses for a year or a quarter, as a PDF for their taxes (Seth and A.J., Dec 24 2026).
//
// There is no IRS form for these costs. They are medical expenses, which go as one figure on Schedule A (Form 1040), line 1, so
// what a tax preparer needs is the totals and the list behind them: who was paid, what for, how much and when.
// Checked Dec 24 2026: IRS Publication 502 (2025), the draft 2026 Schedule A instructions, IRS Information Letter 2010-0129
// and 26 CFR 1.213-1(h). Look again each January. It never says a cost can be deducted: that is for the tax preparer.

import { QUARTERS, RECEIPT_CATEGORIES, type Expense, type ExpensePeriod } from "../src/lib/handler";
import { exact } from "../src/lib/giving";
import { CONTACT_EMAIL } from "../src/legal/links";
import { LOCKUP_JPEG } from "./certificate-images";
import { longDate } from "./certificate-pdf";
import { note, table } from "./giving-pdf";
import { H, M, Pages, W, WIDTH, wrapText } from "./pdf-pages";

const INK = "#1A1A1A", DARK = "#0D0D0D", GREY = "#555555", RIGHT = W - M;
const sum = (xs: Expense[]) => xs.reduce((n, x) => n + Math.round(x.amount * 100), 0) / 100;

const FOR_PREPARER = [
  "Where it goes. The cost of buying, training and maintaining a service animal can be a medical expense (IRS Publication 502, \u201CGuide Dog or Other Service Animal\u201D), and names food, grooming and veterinary care. Medical expenses go on Schedule A (Form 1040), line 1, for people who itemize. Only the part above 7.5% of adjusted gross income counts. Publication 502 doesn\u2019t name boarding or gear, so ask about those and anything under Other.",
  "Who it covers. Publication 502 describes animals that help someone with a visual, hearing or other physical disability. For a mental health condition, IRS Information Letter 2010-0129 says the costs may qualify if the animal is mainly for medical care of that condition and the person wouldn\u2019t have paid them without it.",
  "What to take off. Leave out anything paid by someone else, or paid back to you. An expense counts in the year it was paid, and a credit card charge in the year it was charged. The dates here are the ones entered from the receipts.",
  "What to keep. The IRS can ask for the name and address of each business paid, what was bought, the amount and the date. This list doesn\u2019t have addresses, so keep the receipts with your tax records. Don\u2019t mail them with your return.",
];

/** For a period with at least one receipt in it. made: the day it is made, YYYY-MM-DD Eastern; a period that isn't over says so. */
export function expensePdf(t: { name: string; items: Expense[]; period: ExpensePeriod; made: string }): Uint8Array {
  const { items, period } = t, running = period.to >= t.made, name = t.name || "Dog handler";
  const title = `Service dog expenses, ${period.quarter ? `${QUARTERS[period.quarter - 1]} ` : ""}${period.year}`;
  const dogs = [...new Set(items.flatMap((x) => x.dog ?? []))];
  const p = new Pages();
  p.redBar();
  p.picture(LOCKUP_JPEG, M, H - 94, 62);
  p.right("Made with the Warriors Choice Foundation app", "F1", 9, GREY, RIGHT, H - 44);
  p.right(`Made on ${longDate(t.made)}`, "F1", 9, GREY, RIGHT, H - 57);
  p.y = H - 134;
  p.text(title, "F2", 20, DARK, M, p.y);
  p.y -= 12;
  p.rule("#333333");
  p.y -= 4;
  p.field("Handler", name);
  p.field(dogs.length > 1 ? "Service dogs" : "Service dog", dogs.join(", "));
  p.field("Dates covered", `${longDate(period.from)} to ${longDate(period.to)}`);
  p.field("Receipts", String(items.length));
  p.field("Total", exact(sum(items)));
  if (running) note(p, `These dates aren\u2019t over yet. Receipts added after ${longDate(t.made)} aren\u2019t here, so make a new report when they are.`, 10, INK, 0);

  const cut = (head: string, parts: [string, Expense[]][]) => {
    const rows = parts.filter(([, xs]) => xs.length);
    p.ensure(80 + rows.length * 17);
    p.heading(head, 13, 10, false);
    table(p, [{ head: "", x: M, width: 250 }, { head: "Receipts", x: M + 340, figure: true, width: 70 }, { head: "Amount", x: RIGHT, figure: true, width: 100 }],
      rows.map(([s, xs]) => [s, String(xs.length), exact(sum(xs))]), ["Total", String(items.length), exact(sum(items))]);
  };
  cut("By what it was for", RECEIPT_CATEGORIES.map((k) => [k, items.filter((x) => x.category === k)]));
  if (!period.quarter) cut("By quarter", QUARTERS.map((q, k) => [q, items.filter((x) => Math.ceil(Number(x.date.slice(5, 7)) / 3) === k + 1)]));

  p.heading("Every receipt", 13, 10, false);
  table(p, [
    { head: "Date", x: M, width: 98 }, { head: "Paid to", x: M + 106, width: 130 }, { head: "What it was for", x: M + 246, width: 178 }, { head: "Amount", x: RIGHT, figure: true, width: 70 },
  ], items.map((x) => [
    longDate(x.date), x.vendor ?? "Not entered",
    `${x.category}${dogs.length > 1 && x.dog ? ` (${x.dog})` : ""}${x.note ? `: ${x.note.replace(/\s+/g, " ")}` : ""}`, exact(x.amount),
  ]), ["Total", "", "", exact(sum(items))]);
  p.y -= 4;
  const blank = items.filter((x) => !x.vendor).length;
  if (blank) note(p, `${blank === 1 ? "1 receipt doesn\u2019t" : `${blank} receipts don\u2019t`} say here who was paid. Look on the receipt itself.`, 10);

  p.heading("For your tax preparer", 13, 10, false);
  for (const s of FOR_PREPARER) note(p, s, 10);
  if (period.quarter) note(p, "The deduction is claimed once a year. A quarterly report is for keeping track, so use the report for the whole year with your return.", 10);
  const last = `${name} entered these amounts from their own receipts. Warriors Choice Foundation keeps a copy of each receipt but hasn\u2019t checked the amounts against them. It can\u2019t give tax advice or say what can be deducted. Questions about this report: ${CONTACT_EMAIL}.`;
  p.ensure(wrapText(last, "F1", 9, WIDTH).length * 12.5 + 14);
  p.rule();
  note(p, last, 9, GREY, 0);
  return p.finish({ title: `${title}: ${name}`, head: [title, name], foot: "Warriors Choice Foundation, Inc.  \u00B7  warriorschoice.org" });
}
