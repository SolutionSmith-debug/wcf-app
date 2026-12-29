// The map on State registrations (Seth, Dec 28 2026: "a map with color codes for the standing and then a number counting down until it
// expires"). What each color stands for is decided here, so the map, its key and the tests agree. No browser globals here.

import { daysUntil, viewOf, type Registration } from "./registrations";

/** In the order of the key: what needs someone first. "empty" is a state that isn't on the list. */
export const MAP_KEY = [
  { key: "late", label: "Late, or fix now" },
  { key: "soon", label: "Due in 60 days" },
  { key: "check", label: "Waiting on the state, or check with it" },
  { key: "none", label: "Not registered, or still to decide" },
  { key: "good", label: "In good standing" },
  { key: "off", label: "Not needed" },
  { key: "empty", label: "Not on the list" },
] as const;
export type MapColor = (typeof MAP_KEY)[number]["key"];

/** Dates count first: a place in good standing whose date has passed isn't green. */
export function mapColor(r: Registration | undefined, today: string): MapColor {
  if (!r) return "empty";
  if (r.standing === "off") return "off";
  if (r.standing === "fix" || (r.remind === "due" && r.due !== null && r.due < today)) return "late";
  if (r.remind === "due") return "soon";
  if (r.standing === "waiting" || r.standing === "confirm") return "check";
  return viewOf(r) === "good" ? "good" : "none";
}

/** Days until the date (below 0 once it has passed), or null when nothing counts down: no date, not needed, or filed and waiting. */
export function countdown(r: Registration | undefined, today: string): number | null {
  if (!r?.due || r.standing === "off" || (r.standing === "waiting" && r.remind !== "due")) return null;
  return daysUntil(r.due, today);
}
/** What fits on a state: "184", or "181 late". */
export const countWords = (n: number): string => (n < 0 ? `${-n} late` : String(n));

/** Where each state sits when the map is drawn as squares, on a phone or a narrow window: [row, column], from the top left. */
export const TILES: Record<string, [number, number]> = {
  AK: [1, 1], ME: [1, 11], VT: [2, 10], NH: [2, 11],
  WA: [3, 1], ID: [3, 2], MT: [3, 3], ND: [3, 4], MN: [3, 5], IL: [3, 6], WI: [3, 7], MI: [3, 8], NY: [3, 9], RI: [3, 10], MA: [3, 11],
  OR: [4, 1], NV: [4, 2], WY: [4, 3], SD: [4, 4], IA: [4, 5], IN: [4, 6], OH: [4, 7], PA: [4, 8], NJ: [4, 9], CT: [4, 10],
  CA: [5, 1], UT: [5, 2], CO: [5, 3], NE: [5, 4], MO: [5, 5], KY: [5, 6], WV: [5, 7], VA: [5, 8], MD: [5, 9], DE: [5, 10],
  AZ: [6, 2], NM: [6, 3], KS: [6, 4], AR: [6, 5], TN: [6, 6], NC: [6, 7], SC: [6, 8], DC: [6, 9],
  OK: [7, 4], LA: [7, 5], MS: [7, 6], AL: [7, 7], GA: [7, 8],
  HI: [8, 1], TX: [8, 4], FL: [8, 9],
};
