import "../styles/lesson.css";
import type { ReactNode } from "react";
import type { LessonBlock } from "../lib/training-types";

/** Text with **bold** in it. */
function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/s).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>;
}
const Paras = ({ text }: { text: string }) => <>{text.split(/\n+/).map((p, i) => <p key={i}><Rich text={p} /></p>)}</>;

/** A passage that isn't shown, or needs care, always says so in words. */
function Marked({ kind, label, children }: { kind: "held" | "care"; label: string; children: ReactNode }) {
  return <div className={`ls-mark ls-${kind}`}><p className="ls-tag">{label}</p>{children}</div>;
}

/** under: a larger heading came before it, so a small one can sit a level below. top: the level of a larger one. */
function Block({ b, under, top }: { b: LessonBlock; under: boolean; top: 3 | 4 }) {
  switch (b.kind) {
    case "h": {
      const H = `h${b.small && under ? top + 1 : top}` as "h3" | "h4" | "h5";
      return <H className={b.small ? "ls-small" : undefined}>{b.text}</H>;
    }
    case "p": return <Paras text={b.text} />;
    case "call": return <div className="ls-call"><Paras text={b.text} /></div>;
    case "care": return <Marked kind="care" label="Correction pending"><Paras text={b.text} /></Marked>;
    case "held": return (
      <Marked kind="held" label="Held for correction">
        <p><strong>{b.title}</strong></p>
        {b.text && <Paras text={b.text} />}
        {b.instead && <p><strong>Follow this instead:</strong> <Rich text={b.instead} /></p>}
      </Marked>
    );
    case "ul": return <ul>{b.items.map((x, i) => <li key={i}><Rich text={x} /></li>)}</ul>;
    case "ol": return <ol>{b.items.map((x, i) => <li key={i}><Rich text={x} /></li>)}</ol>;
    case "link": return (
      <p className="ls-link">
        {b.url ? <a href={b.url} target="_blank" rel="noopener noreferrer">{b.text}<span className="sr-only">, opens in a new tab</span></a> : <strong>{b.text}</strong>}
        {b.about && <span>{b.about}</span>}
      </p>
    );
    // On a phone each row stacks, with its headings written beside the cells, so nothing scrolls sideways.
    case "table": return (
      <table className="ls-table" role="table">
        <thead role="rowgroup"><tr role="row">{b.head.map((h, i) => <th key={i} role="columnheader" scope="col">{h}</th>)}</tr></thead>
        <tbody role="rowgroup">
          {b.rows.map((r, i) => (
            <tr key={i} role="row">{r.map((c, k) => <td key={k} role="cell" data-head={b.head[k]}><Rich text={c} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    );
  }
}

/** WCF's own text in the lesson format (worker/training-lesson.ts): under a slide, or a part of the nutrition handbook. top: the level its headings start at. */
export function LessonNotes({ notes, top = 4 }: { notes: LessonBlock[]; top?: 3 | 4 }) {
  const first = notes.findIndex((b) => b.kind === "h" && !b.small);
  return <>{notes.map((b, i) => <Block key={i} b={b} top={top} under={first >= 0 && i > first} />)}</>;
}
