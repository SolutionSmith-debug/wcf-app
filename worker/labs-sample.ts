// Invented lab papers and DNA reports for sample data, on localhost only (DEV_MOCK=1). Every number is made up. None of it comes from
// anyone's paper or any dog's report, and the marker names are not real tests.

import { REPORTS_MAX, outside, type LabLine } from "../src/lib/labs";

const line = (test: string, result: string | null, unit: string | null = null, low: number | null = null, high: number | null = null): LabLine => ({ test, result, unit, low, high });

export const SAMPLE_DOG_LINES: LabLine[] = [
  line("Hematocrit", "48", "%", 37, 55), line("White blood cell count", "15.2", "K/µL", 5.5, 14), line("Platelets", "300", "K/µL", 175, 500),
  line("Glucose", "90", "mg/dL", 75, 125), line("Creatinine", "1.0", "mg/dL"), line("ALT", "40", "U/L", 10, 100),
  line("Heartworm", "Negative"), line("Lyme disease", "Negative"), line("Giardia", null),
];
export const SAMPLE_DOG_LINES_BEFORE: LabLine[] = [line("Hematocrit", "45", "%", 37, 55), line("White blood cell count", "10.0", "K/µL", 5.5, 14), line("Heartworm", "Negative")];

export const SAMPLE_DNA = {
  testedOn: "2026-03-10", lab: "Sample Dog DNA Lab", inbreeding: 5,
  breeds: [{ name: "Belgian Malinois", percent: 90 }, { name: "German Shepherd Dog", percent: 10 }],
  markers: [{ name: "Sample marker A", result: "Carrier" }, { name: "Sample marker B", result: "Clear" }, { name: "Sample marker C", result: "Clear" }],
};

export const SAMPLE_PERSON_LINES: LabLine[] = [
  line("Hemoglobin", "15.0", "g/dL", 13, 17), line("White blood cell count", "6.0", "K/µL", 4, 11), line("Glucose", "104", "mg/dL", 65, 99),
  line("Sodium", "140", "mmol/L", 135, 146), line("Potassium", "4.2", "mmol/L"), line("LDL cholesterol", "120", "mg/dL", null, 100), line("Vitamin D", "25", "ng/mL", 30, 100),
];
export const SAMPLE_PERSON_LINES_BEFORE: LabLine[] = [line("Hemoglobin", "14.6", "g/dL", 13, 17), line("Glucose", "96", "mg/dL", 65, 99), line("Vitamin D", "22", "ng/mL", 30, 100)];

// ── people's blood work ──────────────────────────────────────────────────────

export class LabStop extends Error {
  constructor(readonly status: 404 | 409, readonly code: string) {
    super(code);
  }
}
interface SamplePaper { id: string; member: string; date: string; lab: string | null; lines: LabLine[] }
const JORDAN = "003SAMPLE0000001", NAMES: Record<string, string> = { [JORDAN]: "Jordan Reyes", "003SAMPLE0000003": "Marcus Bell", "003SAMPLE0000004": "Alicia Moreno" };
let nextPaper = 10;
const paperId = (n: number) => `a0LSAMPLE0000${String(n).padStart(2, "0")}`;
let papers: SamplePaper[] = [
  { id: paperId(1), member: JORDAN, date: "2026-11-12", lab: "Sample Lab", lines: SAMPLE_PERSON_LINES },
  { id: paperId(2), member: JORDAN, date: "2026-05-06", lab: "Sample Lab", lines: SAMPLE_PERSON_LINES_BEFORE },
  { id: paperId(3), member: "003SAMPLE0000003", date: "2026-10-20", lab: null, lines: SAMPLE_PERSON_LINES_BEFORE },
  { id: paperId(4), member: "003SAMPLE0000004", date: "2026-12-01", lab: "Another Sample Lab", lines: SAMPLE_PERSON_LINES.slice(0, 2) },
];
const theirs = (member: string) => papers.filter((p) => p.member === member).sort((a, b) => b.date.localeCompare(a.date)).map(({ id, date, lab, lines }) => ({ id, date, lab, lines }));

export function sampleMemberLabs(path: string, contactId: string, body: Record<string, unknown>): Record<string, unknown> {
  if (path === "/save") {
    if (theirs(contactId).length >= REPORTS_MAX) throw new LabStop(409, "full");
    papers.push({ id: paperId(nextPaper++), member: contactId, date: String(body.date), lab: body.lab as string | null, lines: body.lines as LabLine[] });
  }
  if (path === "/remove") {
    if (!papers.some((p) => p.id === body.report && p.member === contactId)) throw new LabStop(404, "not_found");
    papers = papers.filter((p) => p.id !== body.report);
  }
  return { contactId, reports: theirs(contactId) };
}
export const samplePeopleLabs = () => ({
  people: Object.entries(NAMES).flatMap(([id, name]) => {
    const all = theirs(id), lines = all.flatMap((p) => p.lines);
    return all.length ? [{ id, name, reports: all.length, lastOn: all[0].date, tests: lines.length, outside: outside(lines).length }] : [];
  }),
});
export const samplePersonLabs = (id: string) => (NAMES[id] ? { id, name: NAMES[id], reports: theirs(id) } : null);
