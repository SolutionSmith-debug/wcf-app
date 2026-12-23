// The sums behind the shared charts: axis steps and shades. No screen parts, so tests can use them.

export interface Domain { min: number; max: number; ticks: number[] }

/** Round axis steps around the values, kept inside limits. zero: start the axis at 0 (amounts of money, counts). least: the smallest step. */
export function domainFor(values: number[], opts: { zero?: boolean; limits?: [number, number]; least?: number } = {}): Domain {
  const [low, high] = opts.limits ?? [-Infinity, Infinity];
  if (!values.length) return { min: Number.isFinite(low) ? low : 0, max: Number.isFinite(high) ? high : 1, ticks: [] };
  const top = Math.max(...values), bottom = opts.zero ? Math.min(0, ...values) : Math.min(...values);
  const room = Math.max((top - bottom) * 0.16, Number.isFinite(high - low) ? (high - low) * 0.03 : 0, Math.abs(top) * 1e-3) || 1;
  const lo = opts.zero ? bottom : bottom - room, hi = top + (opts.zero ? 0 : room);
  const unit = 10 ** Math.floor(Math.log10((hi - lo || 1) / 3));
  const step = Math.max(opts.least ?? 0, [1, 2, 5, 10].map((m) => m * unit).find((s) => (hi - lo) / s <= 4.2) ?? unit * 10);
  // From zero the axis ends on a round step; otherwise it hugs the values and the round steps fall inside it.
  const min = opts.zero ? Math.floor(lo / step + 1e-9) * step : Math.max(low, lo), max = opts.zero ? Math.ceil(hi / step - 1e-9) * step : Math.min(high, hi);
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + step * 1e-6; t += step) ticks.push(Number(t.toPrecision(10)));
  return { min, max, ticks };
}

/** 0 = nothing gained or none; 1 to 5 = darker is more. */
export type Level = 0 | 1 | 2 | 3 | 4 | 5;
/** The shade for a value: 0 at or below nothing, then one step darker at each of the four cut-offs. */
export const levelFor = (v: number, cuts: readonly [number, number, number, number]): Level => (v <= 0 ? 0 : (1 + cuts.filter((c) => v >= c).length) as Level);
