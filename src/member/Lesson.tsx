import "../styles/lesson.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { startSlide } from "../lib/slides-seen";
import type { Lesson, LessonBlock, LessonLine } from "../lib/training-types";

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

/**
 * A lesson's slides (a module's, or a command's on the Practice log), one at a time and in order: the slide, Back and Next, then its written part. Only slides already seen can be
 * picked from the list. The slide is in the address, so a reload keeps the place.
 * href: the page they are on. open: how many they may open. onSeen: they moved on to one more. under: what shows under each slide. after: what shows under the last one.
 */
export function LessonView({ lesson, href, open, onSeen, onQuiz, under, after }: {
  lesson: Lesson; href: string; open: number; onSeen?: (count: number) => void; onQuiz?: () => void; under?: (slide: { n: number; title: string }) => ReactNode; after?: ReactNode;
}) {
  const { steps } = lesson;
  const [at, setAt] = useState(() => startSlide(steps.length, open, Number(new URLSearchParams(location.search).get("part"))));
  const moved = useRef(false);
  const head = useRef<HTMLHeadingElement>(null);
  const pick = useId();
  const s = steps[at];
  const last = at === steps.length - 1;
  const firstHeading = s.notes.findIndex((b) => b.kind === "h" && !b.small);
  const go = (i: number) => {
    moved.current = true;
    history.replaceState(history.state, "", `${href}?part=${i + 1}`);
    setAt(i);
  };
  // Seen once it is on the screen, so a lesson of one slide opens its quiz too.
  useEffect(() => { if (at + 1 >= open) onSeen?.(at + 1); }, [at, open, onSeen]);
  useEffect(() => {
    if (!moved.current) return;
    head.current?.focus({ preventScroll: true });
    head.current?.scrollIntoView({ block: "start" });
  }, [at]);
  const next = last
    ? onQuiz && <button type="button" className="btn-red" onClick={onQuiz}>Go to the quiz</button>
    : <button type="button" className="btn-red" onClick={() => go(at + 1)}>Next</button>;
  return (
    <>
      <section className="panel lesson" aria-labelledby="lesson-h">
        <div className="panel-head">
          <h2 id="lesson-h" tabIndex={-1}>Slides</h2>
          <span className="progress">{at + 1} of {steps.length}</span>
        </div>
        <div className="ls-bar" aria-hidden="true"><span style={{ width: `${((at + 1) / steps.length) * 100}%` }} /></div>
        <div className="ls-slide">
          {s.kicker && <p className="ls-kicker">{s.kicker}</p>}
          <h3 ref={head} tabIndex={-1}>{s.title}</h3>
          {s.lines.length > 0 && <ul>{s.lines.map((l, i) => <Line key={i} l={l} />)}</ul>}
        </div>
        <div className="ls-nav">
          <button type="button" className="btn-back quiet" disabled={at === 0} onClick={() => go(at - 1)}>Back</button>
          {next}
        </div>
        {s.notes.length > 0 && (
          <div className="ls-notes">
            <p className="ls-notes-head">More on this slide</p>
            {s.notes.map((b, i) => <Block key={i} b={b} under={firstHeading >= 0 && i > firstHeading} />)}
          </div>
        )}
        {/* A long written part ends far from the buttons under the slide. */}
        {s.notes.length > 3 && next && <div className="ls-nav ls-nav-end">{next}</div>}
        {open > 1 && (
          <div className="ls-pick">
            <label htmlFor={pick}>{open < steps.length ? "Slides you’ve seen" : "All slides"}</label>
            <select id={pick} value={at} onChange={(e) => go(Number(e.target.value))}>
              {steps.slice(0, open).map((x, i) => <option key={i} value={i}>{i + 1}. {x.title}</option>)}
            </select>
          </div>
        )}
      </section>
      {under?.({ n: at + 1, title: s.title })}
      {last && after}
    </>
  );
}
