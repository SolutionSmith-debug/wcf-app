import "../styles/reading.css";
import { Fragment } from "react";
import type { ReadBlock, ReadPart } from "../lib/plain-text";

/** The words of one thing to read, part by part. */
export function ReadWords({ parts }: { parts: ReadPart[] }) {
  return parts.map((p, i) => <div key={i} className="read-part">{p.title && <h4>{p.title}</h4>}<ReadBlocks blocks={p.blocks} /></div>);
}

/** One of WCF's longer texts, block by block (src/lib/plain-text.ts). A figure is still a list to a screen reader, and a wide table never pushes the page sideways. */
export function ReadBlocks({ blocks }: { blocks: ReadBlock[] }) {
  return blocks.map((b, i) => <Fragment key={i}>{blockOf(b)}</Fragment>);
}
function blockOf(b: ReadBlock) {
  if ("p" in b) return <p>{b.p}</p>;
  if ("steps" in b) return <ol className="read-steps">{b.steps.map((t, k) => <li key={k}>{t}</li>)}</ol>;
  if ("figure" in b) {
    return (
      <div className={`read-fig read-${b.figure}`}>
        <ol>{b.list.map((t, k) => <li key={k}>{t}</li>)}</ol>
        {b.figure === "loop" && <p className="read-round">and round again</p>}
      </div>
    );
  }
  if ("list" in b) return <ul className="plain-list">{b.list.map((t, k) => <li key={k}>{t}</li>)}</ul>;
  return (
    <table className="read-table">
      <thead><tr>{b.head.map((h, k) => (h ? <th key={k} scope="col">{h}</th> : <td key={k} />))}</tr></thead>
      <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, m) => (m === 0 ? <th key={m} scope="row">{c}</th> : <td key={m}>{c}</td>))}</tr>)}</tbody>
    </table>
  );
}
