import "../../styles/charts.css";
import type { ReactNode } from "react";

/** 0 = nothing gained or none; 1 to 5 = darker is more. */
export type Level = 0 | 1 | 2 | 3 | 4 | 5;
/** The shade for a value: 0 at or below nothing, then one step darker at each of the four cut-offs. */
export const levelFor = (v: number, cuts: readonly [number, number, number, number]): Level => (v <= 0 ? 0 : (1 + cuts.filter((c) => v >= c).length) as Level);

export interface HeatCell {
  /** A shade; "down" = went the wrong way (striped); "off" = a figure left out; "none" = nothing there. */
  level: Level | "down" | "off" | "none";
  /** What the square says. */
  text: string;
  /** A small second figure, and what it is for screen readers, e.g. "people". */
  small?: string;
  smallLabel?: string;
  /** Everything about the square in words, shown when pointed at. */
  title?: string;
}
export interface HeatHead { key: string; name: string; note?: ReactNode; picked?: boolean; onPick?: () => void }

/** A table whose squares are shaded by how much: rows by columns, read by eye, by keyboard or by screen reader. */
export function HeatGrid(props: {
  caption: string;
  /** What the rows are, over the first column. */
  head: string;
  cols: HeatHead[];
  rows: (HeatHead & { cells: HeatCell[] })[];
  /** The two ends of the key, e.g. ["Smaller gain", "Bigger gain"]. */
  ends: [string, string];
  /** What a striped square means, when there can be one. */
  downText?: string;
  /** More to say beside the key. */
  children?: ReactNode;
}) {
  const label = (h: HeatHead) => (h.onPick ? <button type="button" aria-pressed={h.picked ?? false} onClick={h.onPick}>{h.name}</button> : <span className="hg-label">{h.name}</span>);
  return (
    <div className="hg">
      <div className="hg-scroll" role="region" aria-label={props.caption} tabIndex={0}>
        <table>
          <caption className="sr-only">{props.caption}</caption>
          <thead><tr><th scope="col">{props.head}</th>{props.cols.map((c) => <th key={c.key} scope="col">{label(c)}</th>)}</tr></thead>
          <tbody>
            {props.rows.map((r) => (
              <tr key={r.key} data-picked={r.picked || undefined}>
                <th scope="row">{label(r)}{r.note && <span className="hg-note">{r.note}</span>}</th>
                {r.cells.map((c, i) => (
                  <td key={props.cols[i].key} className={`l-${c.level}`} data-picked={(r.picked && props.cols[i].picked) || undefined} title={c.title}>
                    <span className="hg-text">{c.text}</span>
                    {c.small && <span className="hg-small">{c.small}{c.smallLabel && <span className="sr-only"> {c.smallLabel}</span>}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hg-key">
        <span className="hg-ramp">{props.ends[0]} <span aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={`l-${n}`} />)}</span> {props.ends[1]}</span>
        {props.downText && <span className="hg-ramp"><i className="l-down" aria-hidden="true" /> {props.downText}</span>}
        {props.children}
      </p>
    </div>
  );
}
