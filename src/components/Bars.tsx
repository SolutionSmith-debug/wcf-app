import { useId } from "react";

/**
 * One series of bars (a value per month), drawn in HTML so the labels stay readable on a phone. Hover a bar for its
 * value; the same numbers are in the table under "Show as a table", so nothing depends on seeing the chart.
 */
export function Bars(props: {
  rows: { key: string; label: string; short: string; value: number }[];
  /** What one bar is, e.g. "Given". */
  measure: string;
  format: (n: number) => string;
  /** One sentence for screen readers: the chart's point. */
  summary: string;
  /** Extra table columns (e.g. gifts and donors), shown only in the table. */
  extra?: { head: string; cell: (key: string) => string }[];
}) {
  const id = useId();
  const max = Math.max(0, ...props.rows.map((r) => r.value));
  const top = props.rows.reduce<(typeof props.rows)[number] | null>((a, r) => (!a || r.value > a.value ? r : a), null);
  return (
    <figure className="bars">
      <div className="bars-plot" role="img" aria-label={props.summary} aria-describedby={`${id}-cap`}>
        {props.rows.map((r) => (
          <div key={r.key} className="bar-col" title={`${r.label}: ${props.format(r.value)}`}>
            <div className={top && r.key === top.key && r.value > 0 ? "bar peak" : "bar"} style={{ height: max > 0 ? `${Math.max(r.value > 0 ? 2 : 0, (r.value / max) * 100)}%` : 0 }} />
          </div>
        ))}
      </div>
      <div className="bars-axis" aria-hidden="true">
        {props.rows.map((r) => <span key={r.key}>{r.short}</span>)}
      </div>
      <figcaption id={`${id}-cap`} className="hint">
        {top && top.value > 0 ? <>Highest: {top.label}, {props.format(top.value)}.</> : "Nothing yet in this period."}
      </figcaption>
      <details className="bars-table">
        <summary>Show as a table</summary>
        <table className="dtable">
          <thead>
            <tr><th scope="col">Month</th><th scope="col">{props.measure}</th>{props.extra?.map((x) => <th key={x.head} scope="col">{x.head}</th>)}</tr>
          </thead>
          <tbody>
            {[...props.rows].reverse().map((r) => (
              <tr key={r.key}>
                <th scope="row" data-label="Month">{r.label}</th>
                <td data-label={props.measure}>{props.format(r.value)}</td>
                {props.extra?.map((x) => <td key={x.head} data-label={x.head}>{x.cell(r.key)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
