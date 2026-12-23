import "../../styles/charts.css";
import type { ReactNode } from "react";

/** 1 to 5: shades of ink, darker is more. mid: the gray for "still open". stripes and open: left out or empty. peak: the one thing to notice, in red. */
export type Tone = 1 | 2 | 3 | 4 | 5 | "ink" | "mid" | "stripes" | "open" | "peak";
export interface StackRow {
  key: string;
  name: ReactNode;
  /** What a full-width bar stands for. The same for every row, or each row's own total for bars that fill the width. */
  of: number;
  parts: { key: string; n: number; tone: Tone; label: string }[];
  figure: ReactNode;
  /** Under the bar: the parts in words, so nothing is said by the bar alone. */
  note?: ReactNode;
}

/** Bars made of parts, one row each: what a whole is made of, or how much is left of it from row to row. */
export function StackBars({ rows, legend }: { rows: StackRow[]; legend?: { tone: Tone; label: string }[] }) {
  return (
    <>
      {legend && <ul className="stack-key" aria-hidden="true">{legend.map((k) => <li key={k.label}><i className={`t-${k.tone}`} />{k.label}</li>)}</ul>}
      <ul className="stacks">
        {rows.map((r) => (
          <li key={r.key}>
            <span className="stack-name">{r.name}</span>
            <span className="stack-track" aria-hidden="true">
              {r.parts.filter((p) => p.n > 0).map((p) => <i key={p.key} className={`t-${p.tone}`} style={{ width: `${(p.n / r.of) * 100}%` }} title={`${p.label}: ${p.n}`} />)}
            </span>
            <span className="stack-val">{r.figure}</span>
            {r.note && <span className="stack-note">{r.note}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
