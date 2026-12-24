import "../styles/lesson.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Lesson, LessonBlock, LessonLine, LessonStep } from "../lib/training-types";

/** Text with **bold** in it. */
function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/s).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>;
}
const Paras = ({ text }: { text: string }) => <>{text.split(/\n+/).map((p, i) => <p key={i}><Rich text={p} /></p>)}</>;

/** A passage that isn't shown, or needs care, always says so in words. */
function Marked({ kind, label, children }: { kind: "held" | "care"; label: string; children: ReactNode }) {
  return <div className={`ls-mark ls-${kind}`}><p className="ls-tag">{label}</p>{children}</div>;
}

/** under: a larger heading came before it, so a small one can sit a level below. */
function Block({ b, under }: { b: LessonBlock; under: boolean }) {
  switch (b.kind) {
    case "h": return b.small && under ? <h5>{b.text}</h5> : <h4 className={b.small ? "ls-small" : undefined}>{b.text}</h4>;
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

function Line({ l }: { l: LessonLine }) {
  return (
    <li className={[l.bold ? "ls-bold" : "", l.indent ? "ls-in" : ""].join(" ").trim() || undefined}>
      {l.held && <span className="ls-slide-tag">Held for correction: </span>}
      {l.text}
      {l.note && <span className="ls-slide-note">{l.held ? "Follow this instead: " : "Note: "}{l.note}</span>}
    </li>
  );
}

const nameOf = (s: LessonStep, i: number) => `${i + 1}. ${s.title}`;

function startAt(steps: number): number {
  const q = Number(new URLSearchParams(location.search).get("part"));
  return Number.isInteger(q) && q >= 1 && q <= steps ? q - 1 : 0;
}

/**
 * A module's slides one at a time, each with its notes under it. The part being read is in the address, so a reload keeps the place.
 * after: what shows under the last part, with the button that opens the quiz.
 */
export function LessonView({ lesson, n, onQuiz, after }: { lesson: Lesson; n: number; onQuiz?: () => void; after: ReactNode }) {
  const { steps } = lesson;
  const [at, setAt] = useState(() => startAt(steps.length));
  const moved = useRef(false);
  const head = useRef<HTMLHeadingElement>(null);
  const pick = useId();
  const s = steps[at];
  const firstHeading = s.notes.findIndex((b) => b.kind === "h" && !b.small);
  const go = (i: number) => {
    moved.current = true;
    history.replaceState(null, "", `/member/training/${n}?part=${i + 1}`);
    setAt(i);
  };
  useEffect(() => {
    if (!moved.current) return;
    head.current?.focus({ preventScroll: true });
    head.current?.scrollIntoView({ block: "start" });
  }, [at]);
  return (
    <>
      <section className="panel lesson" aria-labelledby="lesson-h">
        <div className="panel-head">
          <h2 id="lesson-h" tabIndex={-1}>Lesson</h2>
          <span className="progress">Part {at + 1} of {steps.length}</span>
        </div>
        <div className="ls-pick">
          <label htmlFor={pick}>Go to a part</label>
          <select id={pick} value={at} onChange={(e) => go(Number(e.target.value))}>
            {steps.map((x, i) => <option key={i} value={i}>{nameOf(x, i)}</option>)}
          </select>
        </div>
        <div className={s.slide === null ? "ls-part" : "ls-slide"}>
          {s.kicker && <p className="ls-kicker">{s.kicker}</p>}
          <h3 ref={head} tabIndex={-1}>{s.title}</h3>
          {s.lines.length > 0 && <ul>{s.lines.map((l, i) => <Line key={i} l={l} />)}</ul>}
        </div>
        {s.notes.length > 0 && (
          <div className="ls-notes">
            {s.slide !== null && <p className="ls-notes-head">Notes for this slide</p>}
            {s.notes.map((b, i) => <Block key={i} b={b} under={firstHeading >= 0 && i > firstHeading} />)}
          </div>
        )}
        <div className="ls-nav">
          <button type="button" className="btn-line" disabled={at === 0} onClick={() => go(at - 1)}>Back</button>
          {at < steps.length - 1
            ? <button type="button" className="btn-red" onClick={() => go(at + 1)}>Next</button>
            : onQuiz && <button type="button" className="btn-red" onClick={onQuiz}>Go to the quiz</button>}
        </div>
      </section>
      {at === steps.length - 1 && after}
    </>
  );
}
