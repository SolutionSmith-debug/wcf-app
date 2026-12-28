// Lab lines and DNA reports coming into the Worker, from a page or from Salesforce: checked and re-shaped the same way for dogs
// (dog-health.ts, dogs.ts) and for people (labs.ts, labs-staff.ts). No routes here.

import { BREEDS_MAX, DNA_TEXT_MAX, MARKERS_MAX, MARKER_RESULTS, PARENT_ANSWERS, REPORT_NUMBER_MAX, dnaProblem, type DnaBreed, type DnaInput, type DnaMarker, type DogDna } from "../src/lib/dog-dna";
import { isDay } from "../src/lib/handler";
import { LINES_MAX, LINE_TEXT_MAX, RANGE_MAX, UNIT_MAX, lineProblem, type LabLine } from "../src/lib/labs";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)).slice(0, max) : []);
/** One line of text: control characters and runs of spaces become one space. */
export const oneLine = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null : null);
const four = (n: number) => Math.round(n * 10_000) / 10_000;
const edge = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= RANGE_MAX ? four(x) : null);

export const linesIn = (x: unknown): LabLine[] => list(x, LINES_MAX).flatMap((t) => {
  const test = oneLine(t.test, LINE_TEXT_MAX);
  return test ? [{ test, result: oneLine(t.result, LINE_TEXT_MAX), unit: oneLine(t.unit, UNIT_MAX), low: edge(t.low), high: edge(t.high) }] : [];
});

const text = (x: unknown, max: number) => x === null || (typeof x === "string" && x.length <= max);
/** What a page sent, or null to refuse it: every line whole, nothing extra, nothing too long. min: how few are fine. */
export function linesFrom(x: unknown, min = 0): LabLine[] | null {
  if (!Array.isArray(x) || x.length > LINES_MAX || x.length < min) return null;
  const ok = (t: unknown) => {
    const { test, result, unit, low, high, ...more } = obj(t);
    return !Object.keys(more).length && typeof test === "string" && test.length <= LINE_TEXT_MAX && oneLine(test, LINE_TEXT_MAX) !== null
      && text(result, LINE_TEXT_MAX) && text(unit, UNIT_MAX) && (low === null || edge(low) !== null) && (high === null || edge(high) !== null);
  };
  if (!x.every(ok)) return null;
  const lines = linesIn(x);
  return lines.length && lineProblem(lines) ? null : lines;
}

// ── DNA ──────────────────────────────────────────────────────────────────────

const percent = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100 ? Math.round(x * 100) / 100 : null);
const breedsIn = (x: unknown): DnaBreed[] => list(x, BREEDS_MAX).flatMap((b) => {
  const name = oneLine(b.name, DNA_TEXT_MAX), p = percent(b.percent);
  return name && p !== null ? [{ name, percent: p }] : [];
});
export const markersIn = (x: unknown): DnaMarker[] => list(x, MARKERS_MAX).flatMap((m) => {
  const name = oneLine(m.name, DNA_TEXT_MAX), result = MARKER_RESULTS.find((r) => r === m.result);
  return name && result ? [{ name, result }] : [];
});
const answer = (x: unknown) => PARENT_ANSWERS.find((a) => a === x) ?? "Not tested";

/** One dog's report from Salesforce. forStaff: with its number and what it says about the parents on record. */
export function dnaIn(x: unknown, forStaff: boolean): DogDna | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const o = obj(x);
  return {
    testedOn: isDay(o.testedOn) ? o.testedOn : null, lab: oneLine(o.lab, DNA_TEXT_MAX), breeds: breedsIn(o.breeds), markers: markersIn(o.markers), inbreeding: percent(o.inbreeding),
    staff: forStaff ? { reportNumber: oneLine(o.reportNumber, REPORT_NUMBER_MAX), father: answer(o.father), mother: answer(o.mother) } : null,
  };
}

/** What staff typed from a report, or null to refuse it. */
export function dnaFrom(b: Record<string, unknown> | null, today: string): DnaInput | null {
  const keys = ["testedOn", "lab", "reportNumber", "breeds", "markers", "inbreeding", "father", "mother"];
  if (!b || Object.keys(b).some((k) => !keys.includes(k))) return null;
  if (b.testedOn !== null && (!isDay(b.testedOn) || b.testedOn > today)) return null;
  if (!text(b.lab, DNA_TEXT_MAX) || !text(b.reportNumber, REPORT_NUMBER_MAX) || (b.inbreeding !== null && percent(b.inbreeding) === null)) return null;
  const father = PARENT_ANSWERS.find((a) => a === b.father), mother = PARENT_ANSWERS.find((a) => a === b.mother);
  const breeds = breedsIn(b.breeds), markers = markersIn(b.markers);
  // The lists are kept as lines of text with a bar between a name and its value, so a name can't hold one.
  if ([...breeds, ...markers].some((r) => r.name.includes("|"))) return null;
  if (!father || !mother || !Array.isArray(b.breeds) || !Array.isArray(b.markers) || breeds.length !== b.breeds.length || markers.length !== b.markers.length || dnaProblem({ breeds, markers })) return null;
  return { testedOn: b.testedOn as string | null, lab: oneLine(b.lab, DNA_TEXT_MAX), reportNumber: oneLine(b.reportNumber, REPORT_NUMBER_MAX), breeds, markers, inbreeding: percent(b.inbreeding), father, mother };
}
