// A donor's giving history for one calendar year, as a PDF made here in the Worker: what they can hand their tax
// preparer. The amounts are WCF_Giving's (Salesforce): money received, less anything given back, and only what WCF is
// sure is a gift. Whole gifts, part gifts (a dinner ticket, say) and donated goods are kept apart, because the tax rules
// treat them differently: a part gift shows what the donor got in return, and goods are described but never priced.

import { FLORIDA, GIVING_EMAIL, NO_GOODS, TAX, exact, givingYear, type GivingHistory } from "../src/lib/giving";
import { LOCKUP_JPEG } from "./certificate-images";
import { longDate } from "./certificate-pdf";
import { H, M, Pages, W, WIDTH, wrapText } from "./pdf-pages";

const INK = "#1A1A1A", DARK = "#0D0D0D", GREY = "#555555";
/** Who the letter is from, at the top right of a first page. */
export const FIRST_PAGE_ADDRESS = ["Warriors Choice Foundation, Inc.", "110 Front Street, Suite 300", "Jupiter, FL 33477"];
interface Column { head: string; /** Left edge, or the right edge for a figure. */ x: number; figure?: boolean; width: number }

/** A table that carries its headings onto each new page. A cell that is too long wraps. */
export function table(p: Pages, cols: Column[], rows: string[][], total?: string[]) {
  const size = 10, lead = size * 1.38;
  const heads = () => {
    p.y -= lead;
    for (const c of cols) (c.figure ? p.right(c.head, "F2", 9, GREY, c.x, p.y) : p.text(c.head, "F2", 9, GREY, c.x, p.y));
    p.rule();
  };
  const row = (cells: string[], font: "F1" | "F2") => {
    const lines = cells.map((s, k) => (cols[k].figure ? [s] : wrapText(s, font, size, cols[k].width)));
    const tall = Math.max(...lines.map((l) => l.length));
    const page = p.pages.length;
    p.ensure(tall * lead + 6);
    if (p.pages.length !== page) heads();
    lines.forEach((l, k) => l.forEach((s, i) => {
      const y = p.y - lead * (i + 1);
      if (cols[k].figure) p.right(s, font, size, font === "F2" ? DARK : INK, cols[k].x, y); else p.text(s, font, size, font === "F2" ? DARK : INK, cols[k].x, y);
    }));
    p.y -= tall * lead + 3;
  };
  p.ensure(4 * lead);
  heads();
  for (const r of rows) row(r, "F1");
  if (total) { p.rule(); row(total, "F2"); }
}

/** A paragraph that stays on one page. */
export function note(p: Pages, s: string, size = 10.5, color = INK, after = 6) {
  p.ensure(wrapText(s, "F1", size, WIDTH).length * size * 1.38);
  p.para(s, "F1", size, color, 0, after);
}

const RIGHT = W - M;
const what = (g: { kind: string; refunded: number }) => g.kind + (g.refunded > 0 ? ` (after ${exact(g.refunded)} was returned)` : "");

/** For a year with something in it. made: the day it is made, YYYY-MM-DD Eastern; a year that isn't over says so. */
export function givingPdf(h: GivingHistory, year: number, made = h.today): Uint8Array {
  const y = givingYear(h.gifts, year);
  const running = year === Number(made.slice(0, 4));
  const title = `Giving history, ${year}`;
  const p = new Pages();
  p.redBar();
  p.picture(LOCKUP_JPEG, M, H - 94, 62);
  [...FIRST_PAGE_ADDRESS, "Federal tax-exemption number 81-4094917"]
    .forEach((s, k) => p.right(s, k ? "F1" : "F2", 9, k ? GREY : DARK, RIGHT, H - 44 - k * 13));
  p.y = H - 134;
  p.text(title, "F2", 22, DARK, M, p.y);
  p.y -= 12;
  p.rule("#333333");
  p.y -= 6;

  // Who gave on the left, the days it covers on the right.
  const top = p.y;
  p.y -= 13;
  p.text("Donor", "F2", 9, GREY, M, p.y);
  p.right("Gifts received", "F2", 9, GREY, RIGHT, p.y);
  let left = p.y;
  for (const s of wrapText(h.name || "Donor", "F2", 11, WIDTH / 2)) p.text(s, "F2", 11, DARK, M, (left -= 15));
  for (const line of h.address) for (const s of wrapText(line, "F1", 10.5, WIDTH / 2)) p.text(s, "F1", 10.5, INK, M, (left -= 14));
  p.right(`January 1 to ${running ? longDate(made) : `December 31, ${year}`}`, "F1", 10.5, INK, RIGHT, p.y - 15);
  p.right(`Made on ${longDate(made)}`, "F1", 9, GREY, RIGHT, p.y - 29);
  p.y = Math.min(left, top - 46) - 8;

  if (running) p.para(`This year isn't over yet. Gifts received after ${longDate(made)} aren't here, so get a new copy in January for your taxes.`, "F3", 10, GREY);

  if (y.full.length) {
    p.heading("Gifts", 13, 10, false);
    table(p, [{ head: "Date received", x: M, width: 130 }, { head: "Kind", x: M + 140, width: 250 }, { head: "Amount", x: RIGHT, figure: true, width: 90 }],
      y.full.map((g) => [longDate(g.on), what(g), exact(g.amount)]), ["Total", "", exact(y.fullTotal)]);
    p.y -= 4;
    note(p, NO_GOODS);
  }
  if (y.part.length) {
    p.heading("Gifts where you received something in return", 13, 10, false);
    table(p, [
      { head: "Date received", x: M, width: 110 }, { head: "Kind", x: M + 118, width: 130 }, { head: "You paid", x: M + 320, figure: true, width: 70 },
      { head: "Value you received", x: M + 420, figure: true, width: 90 }, { head: "Gift", x: RIGHT, figure: true, width: 70 },
    ], y.part.map((g) => [longDate(g.on), what(g), exact(g.amount), exact(Math.min(g.value, g.amount)), exact(g.amount - Math.min(g.value, g.amount))]),
    ["Total", "", exact(y.partPaid), exact(y.partValue), exact(y.partPaid - y.partValue)]);
    p.y -= 4;
    note(p, "The value you received is Warriors Choice Foundation's good-faith estimate of the goods or services provided in return.");
  }
  if (y.goods.length) {
    p.heading("Goods you donated", 13, 10, false);
    table(p, [{ head: "Date received", x: M, width: 130 }, { head: "What you donated", x: M + 140, width: WIDTH - 140 }],
      y.goods.map((g) => [longDate(g.on), g.description ?? "Donated goods (ask us for the description)"]));
    p.y -= 4;
    note(p, "We describe donated goods but don't put a value on them. No goods or services were provided in return.");
  }
  if (y.full.length && y.part.length) {
    p.ensure(30);
    p.y -= 18;
    p.text(`Total given in ${year}`, "F2", 12, DARK, M, p.y);
    p.right(exact(y.total), "F2", 12, DARK, RIGHT, p.y);
    p.y -= 8;
  }

  p.y -= 8;
  p.ensure(90);
  p.rule();
  note(p, TAX, 10, INK, 8);
  note(p, `Event tickets, registrations, fees and shop orders are not gifts and are not listed. Something missing or wrong? Email ${GIVING_EMAIL}.`, 10, INK, 8);
  note(p, FLORIDA, 7.5, GREY, 0);
  return p.finish({ title: `${title}: ${h.name}`, head: [title, h.name], foot: "Warriors Choice Foundation, Inc.  \u00B7  warriorschoice.org" });
}
