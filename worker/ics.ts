// Calendar files (iCalendar, RFC 5545), for the member's class dates (member-data.ts) and WCF events (member-events.ts).
// Times are Eastern. Everything typed by a person goes through icsText.

export const VTIMEZONE = [
  "BEGIN:VTIMEZONE", "TZID:America/New_York",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0400", "TZNAME:EDT", "DTSTART:19700308T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500", "TZNAME:EST", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

/** iCalendar text: backslash, semicolon and comma escaped, no line breaks. */
export const icsText = (s: string): string => s.replace(/[\\;,]/g, (x) => `\\${x}`).replace(/[\r\n]+/g, " ");
/** 2027-01-16 as 20270116. */
export const icsDay = (ymd: string): string => ymd.replace(/-/g, "");
/** Minutes after midnight as 130000. */
export const icsClock = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}${String(minutes % 60).padStart(2, "0")}00`;
export const icsStamp = (at: number): string => new Date(at).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

const bytes = new TextEncoder();
/** Lines longer than 75 bytes are folded, as the format asks, and never in the middle of a character. */
function fold(line: string): string {
  let out = "", n = 0;
  for (const ch of line) {
    const size = bytes.encode(ch).length;
    if (n + size > 74) { out += "\r\n "; n = 1; }
    out += ch;
    n += size;
  }
  return out;
}

/** The whole file around its events' lines. */
export const icsFile = (events: string[]): string =>
  [...["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Warriors Choice Foundation//WCF app//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...VTIMEZONE], ...events, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
