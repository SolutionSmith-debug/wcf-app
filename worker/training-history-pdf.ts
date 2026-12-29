// A dog and handler's training history for the days they pick, as a PDF made here in the Worker (Seth and A.J., Dec 28 2026):
// a record a court, a police department or a lawyer may ask for. So it says who wrote each part, when it was written, where
// the weather comes from, and what is left out. It never says it will be accepted anywhere.

import { note, table } from "./giving-pdf";
import { longDate } from "./certificate-pdf";
import { dogAndHandler, firstPage, plural, trainingOnRecord, type DogRecord } from "./dog-record-pdf";
import { M, W, type Pages } from "./pdf-pages";
import { CONTACT_EMAIL } from "../src/legal/links";
import { REMOVE_DAYS, minutesText, type HistoryAsk } from "../src/lib/practice";
import { clock, measuredText, placeText, weatherText } from "../src/lib/training-weather";

const GREY = "#555555", RIGHT = W - M;
/** The day something was logged, in Eastern time. */
const loggedOn = (at: string) => longDate(new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
/** "America/New_York" as "Eastern Time". */
const zoneName = (zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" }).formatToParts(0).find((x) => x.type === "timeZoneName")?.value ?? zone;

function session(p: Pages, s: DogRecord["sessions"][number], n: number): void {
  p.ensure(130); // a usual one stays on one page
  const w = s.where;
  p.heading(`${n}. ${longDate(s.day)}, ${minutesText(s.minutes)}`, 11, 8, false);
  p.y -= 4;
  if (w) p.field("Started", `${clock(w.time)}${w.zone ? `, ${zoneName(w.zone)}` : ""}`);
  p.field("Worked on", s.skills.join(", "));
  p.field("Where", w ? placeText(w) : "Not recorded");
  p.field("Weather", w?.weather ? `${weatherText(w.weather)}. ${measuredText(w.weather, w.zone)}.` : "Not recorded");
  p.field("Handler's note", s.note);
  if (s.loggedAt) p.field("Logged on", loggedOn(s.loggedAt));
}

/** made: the day it is made, YYYY-MM-DD Eastern. */
export function trainingHistoryPdf(r: DogRecord, ask: HistoryAsk, made: string): Uint8Array {
  const title = `Training history: ${r.dogName}`, p = firstPage(title), days = `${longDate(ask.from)} to ${longDate(ask.to)}`;
  note(p, `Training logged from ${days}. Made on ${longDate(made)} from Warriors Choice Foundation's records. To check it, email ${CONTACT_EMAIL}.`);
  dogAndHandler(p, r);

  // Oldest first: it reads as a history.
  const all = [...r.sessions].reverse().sort((a, b) => a.day.localeCompare(b.day)), minutes = all.reduce((n, s) => n + s.minutes, 0);
  p.heading("Training logged in these days", 13);
  if (all.length) {
    p.field("Sessions", all.length.toLocaleString("en-US"));
    p.field("Time in all", minutesText(minutes));
    p.field("Days trained", new Set(all.map((s) => s.day)).size.toLocaleString("en-US"));
    p.field("First and last", `${longDate(all[0].day)} and ${longDate(all[all.length - 1].day)}`);
    p.field("With a place", `${all.filter((s) => s.where).length} of ${all.length}`);
    p.field("With weather", `${all.filter((s) => s.where?.weather).length} of ${all.length}`);
    if (r.more) note(p, `There are more sessions in these days than one document holds. This one has the newest ${all.length.toLocaleString("en-US")}. Make another for the earlier days.`);
    const of = new Map<string, { n: number; last: string }>();
    for (const s of all) for (const k of s.skills) of.set(k, { n: (of.get(k)?.n ?? 0) + 1, last: s.day });
    p.y -= 6;
    table(p, [{ head: "Worked on", x: M, width: 220 }, { head: "Last on", x: M + 240, width: 130 }, { head: "Sessions", x: RIGHT, width: 80, figure: true }],
      [...of].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).map(([k, v]) => [k, longDate(v.last), String(v.n)]));
  } else note(p, "No training was logged in these days.");

  p.ensure(110);
  note(p, "The next four parts are everything on record, whatever the day.", 9.5, GREY);
  trainingOnRecord(p, r);

  p.ensure(200);
  p.heading("Each session", 13);
  if (all.length) {
    note(p, `${plural(all.length, "session")}, oldest first, as the handler logged them.`, 9.5, GREY);
    all.forEach((s, k) => session(p, s, k + 1));
  } else note(p, "None in these days.");

  p.ensure(130);
  p.heading("How this record is kept", 13);
  note(p, `The handler logs each session: the day, the time, what they worked on and any note. A session can be logged up to 30 days after it happened, and "Logged on" shows the day it was. The handler can't change a session once it is saved. They can take one back for ${REMOVE_DAYS} days after logging it, and one taken back isn't in this document.`);
  note(p, "The handler gives the place and the start time. The weather is a reading by the National Weather Service station named beside it, looked up when the session was logged. The handler can't type or change it. Conditions where they trained may have been different. A session without a place or weather says \"Not recorded\".");
  p.heading("What this doesn't include", 13);
  note(p, `${ask.notes ? "" : "The handler chose to leave their own notes out of this copy. "}Only evaluations with a plain pass are listed. Evaluations with any other result, incident reports, staff notes and vet visits aren't in this document. Ask WCF for those. Training that was never logged isn't here either.`);

  p.ensure(120);
  p.heading("Signature", 13);
  note(p, "The sessions listed here are the ones I logged, and they are true to the best of my knowledge.");
  p.y -= 26;
  p.rule("#1A1A1A");
  p.y -= 6;
  p.text(`${r.handler}, handler`, "F1", 9, GREY, M, p.y);
  p.text("Date", "F1", 9, GREY, M + 380, p.y);
  return p.finish({ title, head: [title, days], foot: "Warriors Choice Foundation, Inc." });
}
