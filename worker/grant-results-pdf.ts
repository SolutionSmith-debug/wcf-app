// The Resiliency Program's measured results on one page, to attach to a grant form (Seth, Dec 31 2026). Made when someone asks, from Salesforce at
// that moment, and kept nowhere. Group figures only: the same ones as on the page and on the public website (src/lib/grant-results.ts). What got
// worse has the same place as what got better, and what the numbers don't show is always on it. It has to stay one page: a test counts.

import { CONTACT_EMAIL } from "../src/legal/links";
import { average, changeWords, methodWords, resultArea, scaleWords, toolsWords, whoWords, RESULTS_PAGE, type Measured } from "../src/lib/grant-results";
import { longDate } from "./certificate-pdf";
import { firstPage } from "./dog-record-pdf";
import { note } from "./giving-pdf";
import { M, W, type Pages } from "./pdf-pages";

const DARK = "#0D0D0D", GREY = "#555555", RED = "#DB0000", RIGHT = W - M;
/** Right edges of the figures, and the bar for the share who improved. */
const AT = { intake: M + 262, latest: M + 312, change: M + 394, bar: M + 408, barWide: 62 } as const;

/** practice: a Salesforce sandbox, where everyone is made up. The page says so, so it can't be taken for the real one. */
export function resultsPdf(r: Measured, today: string, practice: boolean): Uint8Array {
  const title = "Resiliency Program results", p = firstPage(title), m = methodWords(r);
  if (practice) note(p, "TEST COPY. The people behind these numbers are made up. Don\u2019t send this to anyone.", 9.5, DARK, 2);
  note(p, "The WCF Resiliency Program is seven weekly live sessions on Zoom: education and peer support for combat veterans and first responders.", 10.5);
  note(p, whoWords(r), 10.5, undefined, 2);
  rows(p, r);
  p.heading("How it is measured", 12, 8, false);
  note(p, m.how, 9.5, undefined, 4);
  note(p, toolsWords(r), 8.5, GREY, 2);
  p.heading("What the numbers don\u2019t show", 12, 8, false);
  note(p, m.limits, 9.5, undefined, 8);
  note(p, `Worked out from Warriors Choice Foundation\u2019s records on ${longDate(today)}. The same results are on ${RESULTS_PAGE.replace(/^https:\/\/|\/$/g, "")}. Questions: ${CONTACT_EMAIL}. Federal tax-exemption number 81-4094917.`, 8.5, GREY, 0);
  return p.finish({ title, head: [title, longDate(today)], foot: "Warriors Choice Foundation, Inc.  \u00B7  warriorschoice.org" });
}

/** A row for each area: its name and scale, both averages, the change in words and a bar for the share who improved. */
function rows(p: Pages, r: Measured) {
  const head = (s: string, x: number) => p.right(s, "F2", 9, GREY, x, p.y);
  p.y -= 16;
  p.text("Average score", "F2", 9, GREY, M, p.y);
  head("At intake", AT.intake);
  head("Latest", AT.latest);
  head("Change", AT.change);
  p.text("Improved", "F2", 9, GREY, AT.bar, p.y);
  p.rule();
  for (const x of r.areas) {
    const y = p.y - 11;
    p.text(resultArea(x.key).label, "F2", 10.5, DARK, M, y);
    p.text(`${resultArea(x.key).tool}, ${scaleWords(x.key)}${x.n === r.people ? "" : `, ${x.n} people`}`, "F1", 8, GREY, M, y - 11);
    p.right(average(x.key, x.start), "F1", 10.5, DARK, AT.intake, y);
    p.right(average(x.key, x.latest), "F2", 10.5, DARK, AT.latest, y);
    p.right(changeWords(x).replace(" points", "").replace(" point", ""), "F1", 9.5, DARK, AT.change, y);
    p.box("#E3E3E3", AT.bar, y - 1, AT.barWide, 9);
    p.box(RED, AT.bar, y - 1, (AT.barWide * x.improved) / 100, 9);
    p.right(`${x.improved}%`, "F2", 10.5, DARK, RIGHT, y);
    p.y -= 27;
  }
  p.y -= 2;
}
