// What the donor map says about one state and one county, worked out from the same two answers the whole map uses
// (by state, by county). Nothing here is finer than those: a county under COUNTY_MIN stays "fewer than 5".
import { STATES, type GeoMonths, type GeoRow, type GeoShow, type GeographyData } from "./development";

/** The picture's own size, and the part of it on show: [left, top, width, height]. */
export type Frame = [number, number, number, number];
export const WHOLE: Frame = [0, 0, 975, 610];
/** Never closer than this many units across, or a small state would be a few straight lines. */
const CLOSEST = 24;

/** The part of the map that shows this box (left, top, right, bottom) with some room around it, in the map's own proportions. */
export function frameOn([x0, y0, x1, y1]: [number, number, number, number]): Frame {
  const ratio = WHOLE[2] / WHOLE[3];
  const w = Math.max((x1 - x0) * 1.12, (y1 - y0) * 1.12 * ratio, CLOSEST);
  const h = w / ratio;
  return [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h];
}

/** States and D.C. are on the map; territories and military mail are in the table only. */
export const onMap = (code: string | null): code is string => code !== null && Object.hasOwn(STATES, code) && STATES[code].fips !== "" && Number(STATES[code].fips) <= 56;

export interface MapPlace { show: GeoShow; level: "state" | "county"; months: GeoMonths; state: string | null; county: string | null }
export function mapHref(p: MapPlace): string {
  const q = new URLSearchParams({ show: p.show, level: p.level, months: String(p.months) });
  if (p.state) q.set("state", p.state);
  if (p.state && p.county) q.set("county", p.county);
  return `/donor-geography?${q}`;
}

export interface StateView {
  /** This state's line in the table by state; null = nobody there. */
  row: GeoRow | null;
  /** Its counties with at least one, most first. */
  counties: GeoRow[];
  /** In the state's number but in no county's: a county under 5, or no ZIP code that places them. One number for both, so it never says how many a small county has. */
  rest: number;
  hidden: boolean;
}
export function stateView(states: GeographyData, counties: GeographyData, code: string): StateView {
  const row = states.rows.find((r) => r.code === code) ?? null;
  const own = counties.rows.filter((r) => r.code.startsWith(STATES[code].fips));
  const shown = own.reduce((s, r) => s + (r.count ?? 0), 0);
  return { row, counties: own, rest: Math.max(0, (row?.count ?? 0) - shown), hidden: own.some((r) => r.count === null) };
}

/** Everyone with a state in their address: what every share on these pages is a share of, unless it names a state. */
export const withState = (d: GeographyData): number => Math.max(0, d.total - d.abroad - d.unknown);

/** "43%", "under 1%", or null when there is nothing to compare with. */
export function share(part: number, whole: number): string | null {
  if (whole <= 0) return null;
  const pct = Math.min(100, (part / whole) * 100);
  return pct > 0 && pct < 1 ? "under 1%" : `${Math.round(pct)}%`;
}

/** Where a county stands among the ones listed: equal counts share a place. */
export const placeOf = (rows: GeoRow[], n: number): number => 1 + rows.filter((r) => (r.count ?? 0) > n).length;
