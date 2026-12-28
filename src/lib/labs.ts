// Lines of a lab result, for a dog or a person: what was tested, the result, and the range printed on that paper. Shared by the
// Worker and the pages. No browser or Worker globals here.
//
// The range is the paper's own, because labs differ (Merck Veterinary Manual: "Values provided by the reference laboratory should
// be always used"). Where a paper prints none, src/lib/lab-ranges.ts has a published one, shown as that and never compared with
// the result. The app says where a number sits against the paper's range. It never says what that means.

export const LINES_MAX = 120;
export const LINE_TEXT_MAX = 80;
export const UNIT_MAX = 30;
/** The biggest number a range can hold (WCF_Labs has the same). */
export const RANGE_MAX = 9_999_999_999;

export interface LabLine {
  test: string;
  /** As printed: "13.2", "<0.2" or "Negative". */
  result: string | null;
  unit: string | null;
  /** The range printed on the paper. One side can be missing. */
  low: number | null;
  high: number | null;
}
export const noLine: LabLine = { test: "", result: null, unit: null, low: null, high: null };

/** "1,250.5" is 1250.5. "<0.2", "Negative" and "3 of 4" are no plain number. */
export function plainNumber(x: string | null): number | null {
  const s = (x ?? "").trim();
  return /^-?(\d{1,3}(,\d{3})+|\d{1,10})(\.\d{1,6})?$/.test(s) ? Number(s.replace(/,/g, "")) : null;
}

export type Side = "in" | "below" | "above";
/** Where a result sits against the range on its own paper. null: no plain number, or no range on the paper to say so. */
export function sideOf(l: Pick<LabLine, "result" | "low" | "high">): Side | null {
  const n = plainNumber(l.result);
  if (n === null || (l.low === null && l.high === null)) return null;
  if (l.low !== null && n < l.low) return "below";
  return l.high !== null && n > l.high ? "above" : "in";
}
export const SIDE_WORDS: Record<Side, string> = { in: "In the paper's range", below: "Below the paper's range", above: "Above the paper's range" };

/** "3.5 to 5.0 g/dL", "Up to 200 mg/dL", "40 or more". */
export function rangeText(low: number | null, high: number | null, unit: string | null): string | null {
  if (low === null && high === null) return null;
  return `${low === null ? `Up to ${high}` : high === null ? `${low} or more` : `${low} to ${high}`}${unit ? (unit === "%" ? "%" : ` ${unit}`) : ""}`;
}

/** Where the dot goes on the little bar, 0 to 100. The range is its middle half, and a result far outside stays at the end. */
export function dotAt(l: LabLine): number | null {
  const n = plainNumber(l.result);
  if (n === null || l.low === null || l.high === null || l.high <= l.low) return null;
  return Math.round(Math.min(98, Math.max(2, 25 + ((n - l.low) / (l.high - l.low)) * 50)));
}

/** One name for a test however it is written: capitals, commas and spaces don't count. */
export const testKey = (test: string): string => test.toLowerCase().replace(/µ|μ/g, "u").replace(/[^a-z0-9%+]+/g, "");
const unitKey = (u: string | null): string => (u ?? "").toLowerCase().replace(/µ|μ/g, "u").replace(/\s+/g, "");

/** The lines whose result is outside the range on their own paper. */
export const outside = (lines: LabLine[]): LabLine[] => lines.filter((l) => { const s = sideOf(l); return s === "below" || s === "above"; });

export interface Dated { date: string | null; lines: LabLine[] }
/** The same test on the latest paper before this one, if it was measured in the same unit. */
export function earlier(papers: Dated[], date: string | null, line: LabLine): { date: string; result: string } | null {
  if (!date) return null;
  const key = testKey(line.test);
  let best: { date: string; result: string } | null = null;
  for (const p of papers) {
    if (!p.date || p.date >= date || (best && p.date <= best.date)) continue;
    const l = p.lines.find((x) => testKey(x.test) === key && x.result !== null && unitKey(x.unit) === unitKey(line.unit));
    if (l) best = { date: p.date, result: l.result! };
  }
  return best;
}

/** What is wrong with a list about to be saved, or null. */
export function lineProblem(lines: LabLine[]): string | null {
  if (!lines.length) return "Add at least one test.";
  if (lines.length > LINES_MAX) return `A paper can hold ${LINES_MAX} tests here. Save the rest as another one.`;
  const bad = lines.find((l) => l.low !== null && l.high !== null && l.low > l.high);
  return bad ? `Check the range for ${bad.test}: the low number is bigger than the high one.` : null;
}

// ── a person's own results ───────────────────────────────────────────────────

/** Who reads them (Seth, Dec 28 2026: a named role sees all of it). Shown before anything is added, and the privacy notice says the same. */
export const LAB_READ_BY = "WCF staff with the Blood work role can see everything you save here. Classmates and other members can't.";

export const REPORTS_MAX = 60;
export const LAB_NAME_MAX = 80;
/** How far back a blood test can be dated. */
export const LAB_BACK_YEARS = 20;

export interface LabReport { ref: string; date: string; lab: string | null; lines: LabLine[] }
export interface MemberLabs { reports: LabReport[] }

/** The staff list: numbers only. The results themselves load one person at a time, and each look is logged. */
export interface LabPerson { id: string; name: string; reports: number; lastOn: string | null; tests: number; outside: number }
export interface LabPeople { people: LabPerson[] }
export interface PersonLabs { id: string; name: string; reports: { id: string; date: string; lab: string | null; lines: LabLine[] }[] }
