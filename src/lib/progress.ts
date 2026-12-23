// Participant progress: how check-in scores change after people start, as group averages only (Seth, Dec 23 2026).
// Shared by the Worker (worker/progress.ts) and the page. Salesforce (WCF_AppProgress) works out every number and
// leaves out any group under MIN_GROUP people, so no small group's figures ever leave it; the Worker checks again.

/** No figure is ever given for fewer people than this. The same line as the website's results page. */
export const MIN_GROUP = 5;

export type AreaKey = "pcl5" | "who5" | "cdrisc" | "ders" | "cope" | "mspss" | "gad2" | "gad7";
export interface Area {
  key: AreaKey;
  /** WCF's plain name (the one participants read), then the questionnaire's own. */
  label: string;
  instrument: string;
  /** What it is about, in a few words. */
  about: string;
  /** The lowest and highest possible score. */
  min: number;
  max: number;
  higherIsBetter: boolean;
  /** Decimals shown. Averages are rounded in Salesforce: whole points on long scales, tenths on short ones. */
  digits: 0 | 1;
}
/** In the order shown everywhere in the app (SCORE_MEASURES). Keep in step with WCF_AppProgress.AREAS. */
export const AREAS: readonly Area[] = [
  { key: "pcl5", label: "PTSD symptoms", instrument: "PCL-5", about: "How much trauma-related stress gets in the way of daily life", min: 0, max: 80, higherIsBetter: false, digits: 0 },
  { key: "who5", label: "Well-being", instrument: "WHO-5", about: "Mood, energy, rest and interest in everyday life", min: 0, max: 100, higherIsBetter: true, digits: 0 },
  { key: "cdrisc", label: "Resilience", instrument: "CD-RISC-10", about: "Adapting and bouncing back under pressure", min: 0, max: 40, higherIsBetter: true, digits: 0 },
  { key: "ders", label: "Emotional regulation", instrument: "DERS-18", about: "Difficulty managing strong emotions", min: 18, max: 90, higherIsBetter: false, digits: 0 },
  { key: "cope", label: "Coping balance", instrument: "Brief COPE", about: "Helpful ways of coping, less the unhelpful ones", min: -3, max: 3, higherIsBetter: true, digits: 1 },
  { key: "mspss", label: "Recognized support", instrument: "MSPSS", about: "Feeling supported by family, friends and others", min: 1, max: 7, higherIsBetter: true, digits: 1 },
  { key: "gad2", label: "Socialization apprehension", instrument: "GAD-2", about: "The first two questions of Social regulation", min: 0, max: 6, higherIsBetter: false, digits: 1 },
  { key: "gad7", label: "Social regulation", instrument: "GAD-7", about: "Worry and tension over the last two weeks", min: 0, max: 21, higherIsBetter: false, digits: 0 },
];
export const area = (k: AreaKey): Area => AREAS.find((a) => a.key === k)!;

/**
 * Check-in points after the start, in order. wave: the Assessment Wave in Salesforce. latest: each person's most recent
 * one. short and tiny: for a chart's axis on a computer and on a phone.
 */
export const POINTS = [
  { key: "latest", wave: null, label: "Latest check-in", short: "Latest", tiny: "Latest" },
  { key: "end", wave: "Course Completion", label: "End of course", short: "Course end", tiny: "End" },
  { key: "d30", wave: "30-Day", label: "30 days after", short: "30 days", tiny: "30d" },
  { key: "d60", wave: "60-Day", label: "60 days after", short: "60 days", tiny: "60d" },
  { key: "m3", wave: "3-Month", label: "3 months after", short: "3 mo", tiny: "3mo" },
  { key: "m6", wave: "6-Month", label: "6 months after", short: "6 mo", tiny: "6mo" },
  { key: "m12", wave: "12-Month", label: "12 months after", short: "12 mo", tiny: "12mo" },
  { key: "m18", wave: "18-Month", label: "18 months after", short: "18 mo", tiny: "18mo" },
  { key: "m24", wave: "24-Month", label: "24 months after", short: "24 mo", tiny: "24mo" },
] as const;
export type PointKey = (typeof POINTS)[number]["key"];
export type Point = (typeof POINTS)[number];
/** The points along a time line: everything but "latest". */
export const TIMELINE = POINTS.filter((p) => p.key !== "latest");
export const point = (k: PointKey): Point => POINTS.find((p) => p.key === k)!;

/** all: everyone. A cohort: its Salesforce Id. dog / nodog: with a placed service dog, and the Resiliency Program only. */
export interface Group {
  id: string;
  kind: "all" | "cohort" | "dog" | "nodog";
  name: string;
  /** Cohorts only. */
  starts: string | null;
  finished: boolean;
  /** People with a start check-in, and those who also have a later one; null when there are 1 to 4. */
  started: number | null;
  later: number | null;
}
/**
 * One group, one area, one check-in point. start and now are averages over the same n people. few: some people have
 * done it but the figures are left out, because the group is too small or would give away one that is.
 */
export type Cell =
  | { group: string; area: AreaKey; point: PointKey; few: true }
  | { group: string; area: AreaKey; point: PointKey; few: false; n: number; start: number; now: number; better: number };
/** Check-ins sent and done at one point (counts of check-ins, no scores). */
export interface Turnout { group: string; point: Exclude<PointKey, "latest">; sent: number; done: number }
export interface ProgressData {
  asOf: string;
  minGroup: number;
  /** A sandbox: made-up test people are counted, so the figures mean nothing. */
  testPeople: boolean;
  groups: Group[];
  cells: Cell[];
  turnout: Turnout[];
  /** A sandbox only: made-up figures, so the page can be seen full. Never sent where real people are counted. */
  sample?: ProgressData;
}
export type Shown = Extract<Cell, { few: false }>;

// ── reading the numbers ──────────────────────────────────────────────────────

/** Where a score sits between the worst possible (0) and the best possible (1). */
export function toward(a: Area, v: number): number {
  const f = (v - a.min) / (a.max - a.min);
  return Math.min(1, Math.max(0, a.higherIsBetter ? f : 1 - f));
}
/** Points gained since the start: above 0 is better, whichever way the questionnaire counts. Rounded like the averages. */
export function gain(a: Area, c: Shown): number {
  const d = (a.higherIsBetter ? c.now - c.start : c.start - c.now), p = 10 ** a.digits;
  return Math.round(d * p) / p || 0;
}
/** The gain as a share of the whole scale, so areas with different scales can sit side by side. */
export const gainShare = (a: Area, c: Shown): number => gain(a, c) / (a.max - a.min);

export const score = (a: Area, v: number): string => v.toFixed(a.digits).replace("-", "\u2212");
/** "20 points better", "0.4 points worse", "no change". */
export function gainText(a: Area, g: number): string {
  if (g === 0) return "no change";
  const n = Math.abs(g).toFixed(a.digits);
  return `${n} ${n === "1" ? "point" : "points"} ${g > 0 ? "better" : "worse"}`;
}
export const people = (n: number): string => `${n} ${n === 1 ? "person" : "people"}`;

/** Looks cells up by group, area and point. */
export function lookup(d: ProgressData): (group: string, area: AreaKey, point: PointKey) => Cell | null {
  const m = new Map(d.cells.map((c) => [`${c.group}|${c.area}|${c.point}`, c]));
  return (g, a, p) => m.get(`${g}|${a}|${p}`) ?? null;
}
export const shown = (c: Cell | null | undefined): c is Shown => !!c && !c.few;
