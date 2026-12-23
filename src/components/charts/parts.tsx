import "../../styles/charts.css";
import type { ReactNode } from "react";

/** The page's headline: one big figure and what it means, with up to three more beside it. One per page, at the top. */
export function Slab(props: { figure: ReactNode; text: ReactNode; label: string; facts?: { figure: ReactNode; text: ReactNode }[] }) {
  return (
    <section className="slab" aria-label={props.label}>
      <p className="slab-main"><b>{props.figure}</b> <span>{props.text}</span></p>
      {!!props.facts?.length && <ul>{props.facts.map((f, i) => <li key={i}><b>{f.figure}</b> <span>{f.text}</span></li>)}</ul>}
    </section>
  );
}

/** One dot per person, the first `on` of them filled. Over 150 it becomes a bar. Say the same in words beside it. */
export function Dots({ total, on }: { total: number; on: number }) {
  if (total > 150) return <span className="meter-bar" aria-hidden="true"><i style={{ width: `${(on / total) * 100}%` }} /></span>;
  return <span className="dots" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < on ? "on" : undefined} />)}</span>;
}

/** A list of bars against the whole: share is 0 to 1. peak: the one to notice, in red. */
export function Meters({ rows }: { rows: { key: string; name: ReactNode; share: number; figure: ReactNode; note?: ReactNode; peak?: boolean }[] }) {
  return (
    <ul className="meter-list">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="meter-name">{r.name}</span>
          <span className="meter-bar" aria-hidden="true"><i className={r.peak ? "peak" : undefined} style={{ width: `${Math.min(1, Math.max(0, r.share)) * 100}%` }} /></span>
          <span className="meter-val"><b>{r.figure}</b>{r.note && <> <span className="muted">{r.note}</span></>}</span>
        </li>
      ))}
    </ul>
  );
}

/** Two groups side by side, row by row: ink for the first, gray for the second. value sets the length, text is read out. */
export function PairBars(props: { names: [string, string]; rows: { key: string; name: string; bars: [{ value: number; text: string } | null, { value: number; text: string } | null] }[] }) {
  const max = Math.max(1e-9, ...props.rows.flatMap((r) => r.bars.map((b) => Math.abs(b?.value ?? 0))));
  return (
    <>
      <p className="pair-key" aria-hidden="true"><span><i />{props.names[0]}</span><span><i className="b" />{props.names[1]}</span></p>
      <ul className="pair">
        {props.rows.map((r) => (
          <li key={r.key}>
            <span className="pair-name">{r.name}</span>
            <span className="pair-bars">
              {r.bars.map((b, i) => b && (
                <span key={i} className="pair-row">
                  <span className="pair-track" aria-hidden="true"><i className={[i ? "b" : "", b.value < 0 ? "down" : ""].join(" ").trim() || undefined} style={{ width: `${(Math.abs(b.value) / max) * 100}%` }} /></span>
                  <span className="pair-val"><span className="sr-only">{props.names[i]}: </span>{b.text}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The same figures as a table, closed until asked for. Every chart has one. The first cell of a row is its heading. */
export function AsTable(props: { caption: string; head: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <details className="bars-table">
      <summary>Show as a table</summary>
      <table className="dtable">
        <caption className="sr-only">{props.caption}</caption>
        <thead><tr>{props.head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {props.rows.map((r) => (
            <tr key={r.key}>
              {r.cells.map((c, i) => (i === 0 ? <th key={i} scope="row" data-label={props.head[0]}>{c}</th> : <td key={i} data-label={props.head[i]}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
