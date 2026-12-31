// The executive roadmap's timeline (Seth, Dec 30 2026: "It should display as a timeline."): where each line stands across the months.
// Only the arithmetic is here, so it can be tested; RoadTimeline.tsx draws it. Every month is as wide as the next, whatever its days.
// Nothing here makes up a day: a line without one isn't drawn, and the page says how many there are.

import { byCode, type RoadItem, type RoadKind } from "./roadmap";

export const QUARTERS = ["Q1", "Q2", "Q3", "Q4"] as const;
export type Quarter = (typeof QUARTERS)[number];

/** A day, or a stretch of them, both ends counted. from null: only its last day is known. */
export interface Bar { r: RoadItem; from: string | null; to: string }

const p2 = (n: number): string => String(n).padStart(2, "0");
const lastDay = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const quarterStart = (y: string, q: string): string | null => { const n = (QUARTERS as readonly string[]).indexOf(q); return n < 0 ? null : `${y}-${p2(n * 3 + 1)}-01`; };

/**
 * A milestone runs from the start of its quarter to its target date, because the roadmap names no first day. A post runs from the day its
 * draft is due. The rest are a day. null: no day to put it on.
 */
export function barOf(r: RoadItem): Bar | null {
  const to = r.values.due;
  if (!to) return null;
  const from = r.kind === "milestone" ? quarterStart(to.slice(0, 4), r.values.quarter ?? "") : r.kind === "post" ? r.values.draft ?? null : null;
  return { r, from: from && from < to ? from : null, to };
}

/** The year most of the milestones are due in. Without any, this one. */
export function roadYear(items: RoadItem[], today: string): number {
  const n = new Map<string, number>();
  for (const x of items) if (x.kind === "milestone" && !x.off && x.values.due) n.set(x.values.due.slice(0, 4), (n.get(x.values.due.slice(0, 4)) ?? 0) + 1);
  return Number([...n].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? today.slice(0, 4));
}

/** The months in view, as "2027-01". */
export type Months = string[];
const monthsFrom = (first: string, last: string): Months => {
  const out: Months = [];
  for (let y = Number(first.slice(0, 4)), m = Number(first.slice(5, 7)); `${y}-${p2(m)}` <= last && out.length < 36; m === 12 ? (y++, m = 1) : m++) out.push(`${y}-${p2(m)}`);
  return out;
};
/** The whole year, and the months around it that a line or today falls in, up to three on each side. */
export function yearMonths(bars: Bar[], year: number, today: string): Months {
  const lo = `${year - 1}-10`, hi = `${year + 1}-03`, near = [...bars.map((b) => b.to), today].map((d) => d.slice(0, 7)).filter((m) => m >= lo && m <= hi);
  return monthsFrom([`${year}-01`, ...near].sort()[0], [`${year}-12`, ...near].sort().at(-1)!);
}
export const quarterMonths = (year: number, q: Quarter): Months => { const n = QUARTERS.indexOf(q) * 3; return monthsFrom(`${year}-${p2(n + 1)}`, `${year}-${p2(n + 3)}`); };

/** How far across a day is, from 0 to 1: where it starts, or where it ends. Outside the months in view it stops at the edge. */
export function across(day: string, months: Months, end = false): number {
  const i = months.indexOf(day.slice(0, 7)), y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)), d = Number(day.slice(8, 10));
  if (i < 0) return day < months[0] ? 0 : 1;
  return (i + (end ? d : d - 1) / lastDay(y, m)) / months.length;
}
export const inView = (day: string, months: Months): boolean => months.includes(day.slice(0, 7));
/** Any of it falls in these months. */
export const crosses = (b: Bar, months: Months): boolean => b.to.slice(0, 7) >= months[0] && (b.from ?? b.to).slice(0, 7) <= months.at(-1)!;

export interface Lane { key: string; title: string; bars: Bar[]; /** In this lane, but with no day. */ undated: RoadItem[] }
const soonest = (a: Bar, b: Bar): number => a.to.localeCompare(b.to) || byCode(a.r, b.r);
const lane = (key: string, title: string, rows: RoadItem[]): Lane => {
  const bars = rows.map(barOf);
  return { key, title, bars: bars.filter((b): b is Bar => b !== null).sort(soonest), undated: rows.filter((_, i) => bars[i] === null).sort(byCode) };
};
/** The workstreams in the order their first milestone comes, then whatever else was asked for. */
export function lanesOf(items: RoadItem[], also: { kind: RoadKind; title: string }[]): Lane[] {
  const on = items.filter((x) => !x.off), miles = on.filter((x) => x.kind === "milestone").sort(byCode), names = [...new Set(miles.map((x) => x.values.lane ?? ""))];
  const first = (l: Lane): string => l.bars[0]?.to ?? "9999";
  return [
    ...names.map((n) => lane(`lane:${n}`, n || "No workstream", miles.filter((x) => (x.values.lane ?? "") === n))).sort((a, b) => first(a).localeCompare(first(b)) || a.title.localeCompare(b.title)),
    ...also.map((a) => lane(a.kind, a.title, on.filter((x) => x.kind === a.kind))),
  ].filter((l) => l.bars.length > 0 || l.undated.length > 0);
}
