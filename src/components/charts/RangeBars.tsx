import "../../styles/charts.css";
import type { ReactNode } from "react";
import { domainFor } from "./scale";

/** Where the middle half of a group falls (low to high) and the middle one, row by row on one scale from zero. */
export function RangeBars(props: {
  rows: { key: string; name: ReactNode; range: { low: number; middle: number; high: number } | null; figure: ReactNode; note?: ReactNode }[];
  /** An axis step in words, e.g. (n) => `${n} days`. */
  tick: (n: number) => string;
}) {
  const { max, ticks } = domainFor(props.rows.flatMap((r) => (r.range ? [r.range.high] : [])), { zero: true, least: 1 });
  const x = (v: number) => `${(v / max) * 100}%`;
  return (
    <div className="ranges">
      <ul>
        {props.rows.map((r) => (
          <li key={r.key}>
            <span className="range-name">{r.name}</span>
            <span className="range-track" aria-hidden="true">
              {r.range && ticks.map((t) => <s key={t} style={{ left: x(t) }} />)}
              {r.range && <><i style={{ left: x(r.range.low), width: x(r.range.high - r.range.low) }} /><b style={{ left: x(r.range.middle) }} /></>}
            </span>
            <span className="range-val"><b>{r.figure}</b>{r.note && <span className="muted">{r.note}</span>}</span>
          </li>
        ))}
      </ul>
      <p className="range-axis" aria-hidden="true"><span>{ticks.map((t) => <i key={t} style={{ left: x(t) }}>{props.tick(t)}</i>)}</span></p>
    </div>
  );
}
