// The service-hours certificate, as a PDF made here in the Worker: a volunteer's approved hours in a period, for them or
// their employer (A.J., Dec 23 2026: "thank you for completing 15 hours of service time"). The thanks and the total are
// at the top, and each entry under it: the day, what was done, where, and the hours. Approved hours only, never a waiting
// one, and never a Private event (Salesforce leaves those out). It says how to check it with WCF. Whoever signed for the
// hours is at the end, by the name they typed (Seth, Dec 24 2026). Hours nobody has signed for never read as signed.

import { CONTACT_EMAIL } from "../src/legal/links";
import { sayHours, totalHours, type SignedHours } from "../src/lib/volunteer-hours";
import { LOCKUP_JPEG } from "./certificate-images";
import { longDate, textWidth } from "./certificate-pdf";
import { note, table } from "./giving-pdf";
import { H, M, Pages, W, WIDTH } from "./pdf-pages";

const DARK = "#0D0D0D", GREY = "#555555", RIGHT = W - M;

/** from, to: the days asked for (null = every hour). partial: older hours exist than are listed. */
export interface HoursCertificate { name: string; rows: SignedHours[]; from: string | null; to: string | null; made: string; partial: boolean }

export function hoursPdf(t: HoursCertificate): Uint8Array {
  const total = sayHours(totalHours(t.rows)), title = "Certificate of Volunteer Service";
  const days = t.rows.flatMap((r) => r.day ?? []).sort(), first = days[0], last = days[days.length - 1];
  const p = new Pages();
  const middle = (s: string, font: "F1" | "F2" | "F3", size: number, color: string) => p.text(s, font, size, color, (W - textWidth(s, font, size)) / 2, p.y);

  p.redBar();
  const lockup = 92;
  p.picture(LOCKUP_JPEG, (W - lockup * 573 / 360) / 2, H - 34 - lockup, lockup);
  p.y = H - 168;
  middle(title, "F2", 26, DARK);
  p.y -= 34;
  middle("This certificate is proudly presented to", "F1", 11, GREY);
  p.y -= 34;
  const size = Math.min(28, (28 * WIDTH) / Math.max(1, textWidth(t.name, "F2", 28)));
  middle(t.name, "F2", size, DARK);
  p.y -= 14;
  p.ops.push(`0.859 0 0 rg ${(W - 260) / 2} ${p.y} 260 2.25 re f`);
  p.y -= 26;
  middle(`for completing ${total} of volunteer service`, "F2", 14, DARK);
  p.y -= 18;
  middle("with Warriors Choice Foundation", "F1", 12, DARK);
  if (first && last) {
    p.y -= 18;
    middle(first === last ? `on ${longDate(first)}` : `between ${longDate(first)} and ${longDate(last)}`, "F1", 12, DARK);
  }
  p.y -= 28;
  middle("Thank you for giving your time to our veterans, first responders and their families.", "F3", 11, "#333333");
  p.y -= 18;

  p.heading("Hours of service", 13, 10, false);
  table(p, [
    { head: "Date", x: M, width: 104 }, { head: "What", x: M + 112, width: 216 }, { head: "Where", x: M + 338, width: 108 }, { head: "Hours", x: RIGHT, figure: true, width: 50 },
  ], t.rows.map((r) => [
    r.day ? longDate(r.day) : "Day not recorded", r.kind ? [r.kind, r.details].filter(Boolean).join(": ") : r.event ?? "Volunteer event", r.kind ? (r.place === "My workplace" ? "Volunteer\u2019s workplace" : r.place ?? "") : "WCF event",
    r.hours.toLocaleString("en-US", { maximumFractionDigits: 2 }),
  ]), ["Total", "", "", totalHours(t.rows).toLocaleString("en-US", { maximumFractionDigits: 2 })]);

  signatures(p, t.rows);
  p.y -= 6;
  if (t.from && t.to) note(p, `This certificate covers ${longDate(t.from)} to ${longDate(t.to)}.`, 10);
  if (t.partial) note(p, "Older hours are on record too. Ask WCF for a full list.", 10);
  note(p, `Warriors Choice Foundation approved these hours. To check this certificate, email ${CONTACT_EMAIL}.`, 10);
  note(p, `Issued ${longDate(t.made)} by Warriors Choice Foundation, Inc., 110 Front Street, Suite 300, Jupiter, FL 33477. Federal tax-exemption number 81-4094917.`, 9, GREY, 0);
  return p.finish({ title: `${title}: ${t.name}`, head: [title, t.name], foot: "Warriors Choice Foundation, Inc.  \u00B7  warriorschoice.org" });
}

/** A line for each person who signed, two across, with the hours it covers when it isn't all of them. */
function signatures(p: Pages, rows: SignedHours[]) {
  const by = new Map<string, SignedHours[]>();
  for (const r of rows) if (r.signedBy) by.set(r.signedBy, [...(by.get(r.signedBy) ?? []), r]);
  const all = [...by], width = 226, tall = 92;
  for (let k = 0; k < all.length; k += 2) {
    p.ensure(tall);
    const y = p.y - 44;
    all.slice(k, k + 2).forEach(([name, mine], i) => {
      const x = i === 0 ? M : RIGHT - width, on = mine.flatMap((r) => r.signedOn ?? []).sort().pop();
      p.signature(name, x, y, width);
      p.ops.push(`0.75 w 0.05 0.05 0.05 RG ${x} ${y - 7} m ${x + width} ${y - 7} l S`);
      p.text(name, "F2", Math.min(10, (10 * width) / textWidth(name, "F2", 10)), DARK, x, y - 20);
      p.text(`For Warriors Choice Foundation${on ? `, ${longDate(on)}` : ""}`, "F1", 9, GREY, x, y - 32);
      if (mine.length < rows.length) p.text(`Signed for ${sayHours(totalHours(mine))} of the ${totalHours(rows).toLocaleString("en-US", { maximumFractionDigits: 2 })}`, "F1", 9, GREY, x, y - 44);
    });
    p.y -= tall;
  }
}
