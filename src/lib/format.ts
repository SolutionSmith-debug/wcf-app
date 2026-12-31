const DAY = 86_400_000;
/** The calendar day a moment falls on for the reader, as a count of days (so a change of clocks never makes a day shorter). */
const dayOf = (ms: number): number => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };

/** "today", "yesterday", "4 days ago", then the date. Calendar days, not 24 hours: 3 PM yesterday is "yesterday" at 9 AM, never "today". */
export function ago(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = dayOf(Date.now()) - dayOf(t);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d} days ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function shortDate(ymdOrIso: string | null): string {
  if (!ymdOrIso) return "";
  const t = Date.parse(ymdOrIso.length === 10 ? ymdOrIso + "T12:00:00" : ymdOrIso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** "Dec 14", for a row in a list of nearby dates. A calendar day, so read in UTC. */
export function monthDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}

/** Today as YYYY-MM-DD in Eastern time (WCF's working day; Salesforce uses the same). */
export function todayEt(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** "Monday, January 5" (with the year when it isn't this year). Dates are calendar days, so read them in UTC. */
export function longDay(ymd: string | null, withYear = false): string {
  if (!ymd) return "";
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  const year = withYear || ymd.slice(0, 4) !== todayEt().slice(0, 4);
  return d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", ...(year ? { year: "numeric" } : {}) });
}

/** YYYY-MM-DD plus n days. */
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Mon, Dec 22" (with the year when it isn't this year). */
export function dueDate(ymd: string | null): string {
  if (!ymd) return "";
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = ymd.slice(0, 4) === todayEt().slice(0, 4);
  return d.toLocaleDateString(undefined, { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export function timeOfDay(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export const TRACK_LABEL: Record<string, string> = {
  resiliency: "Resiliency",
  k9: "Service dog",
  community: "Community",
};

const ET_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** A moment as Eastern wall time, "YYYY-MM-DDTHH:mm" (what a datetime-local input holds). */
export function etInput(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const p = Object.fromEntries(ET_PARTS.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Eastern wall time "YYYY-MM-DDTHH:mm" as a UTC ISO moment, across daylight saving changes. */
export function fromEtInput(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const want = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = want + 5 * 3_600_000;
  for (let k = 0; k < 3; k++) {
    const seen = etInput(new Date(t).toISOString());
    const sm = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(seen);
    if (!sm) return null;
    const diff = want - Date.UTC(+sm[1], +sm[2] - 1, +sm[3], +sm[4], +sm[5]);
    if (diff === 0) break;
    t += diff;
  }
  return new Date(t).toISOString();
}

/** "Mon, Jan 11, 2027, 9:00 AM ET": board times are stored in UTC and always shown in Eastern time. */
/** The time alone, Eastern, for something whose day is said beside it. */
export function etClock(iso: string | null | undefined): string {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? "" : `${new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET`;
}

export function etTime(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return `${new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;
}

/** An amount as typed: "45", "$1,250.00". NaN when it isn't one: "12,50" is a slip, never 1,250. */
export function typedAmount(s: string): number {
  const t = s.replace(/\s/g, "").replace(/^\$/, "");
  return /^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/.test(t) && /\d/.test(t) ? Number(t.replace(/,/g, "")) : NaN;
}

/** Dollars, with cents only when there are any. */
export function money(n: number | null): string {
  if (n === null) return "";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
}

/**
 * Page titles end with the brand's red period, which the stylesheet adds. A title that already ends in punctuation
 * (a first name such as "A.J.", a question) skips it, so it never reads as two.
 */
export function titleClass(text: string | null | undefined): string | undefined {
  return text && /[.!?:;,…]$/.test(text.trim()) ? "no-dot" : undefined;
}

/** "December 23, 2026": a calendar day, with its year always. */
export function fullDay(ymd: string | null): string {
  const d = ymd ? new Date(`${ymd}T12:00:00Z`) : null;
  return !d || Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}
/** "December 1, 2026", or "December 1, 2026 to December 31, 2026" for something that runs longer than a day. */
export const fullDays = (start: string, end: string | null): string => (end && end !== start ? `${fullDay(start)} to ${fullDay(end)}` : fullDay(start));

/** The button that says yes: solid ink with a cross when it deletes or takes something away, the plain frame when it doesn't. */
export const yesClass = (label: string): string => (/^(yes, )?(delete|remove|take)\b/i.test(label) ? "btn-stop" : "btn-line");
