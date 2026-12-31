import "../styles/workbook.css";
import { useEffect, useState } from "react";
import { JumpTo } from "../components/Section";
import { ReadWords } from "../components/ReadBlocks";
import { onLink } from "../lib/router";
import { BOOK_ALL, lessonHref, readingHref, readingId, type BookEntry, type BookFront, type Reading } from "../lib/workbook";
import { useAtHash } from "../lib/useAtHash";
import { memberApi } from "./api";
import { fullDate, useMemberRead } from "./parts";
import { CarriedForward } from "./WeekParts";

// The class workbook as something to come back to (Seth, Dec 29 2026: "It should serve as a reference guide for resiliency program
// completers who can go back and review"): what there is to read in a week, the front page, and all of it to print or save.

type End = (why: string) => void;

/** Which of these things to read are open, by key. A link to one of them (#r-…) opens it. */
export function useOpened(keys: string[]): { open: readonly string[]; turn: (key: string, on: boolean) => void; all: (on: boolean) => void } {
  const named = () => keys.filter((k) => location.hash === `#${readingId(k)}`);
  const [open, setOpen] = useState<readonly string[]>(named);
  // The address can change to another one while the page is open.
  useEffect(() => {
    const on = () => setOpen((was) => [...new Set([...was, ...named()])]);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  });
  return { open, turn: (key, on) => setOpen((was) => (was.includes(key) === on ? was : on ? [...was, key] : was.filter((k) => k !== key))), all: (on) => setOpen(on ? keys : []) };
}

/** Things to read, each folded under its title. */
export function ReadPanel({ id, title, items }: { id: string; title: string; items: Reading[] }) {
  const { open, turn, all } = useOpened(items.map((r) => r.key));
  if (items.length === 0) return null;
  const every = open.length === items.length;
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head">
        <h2 id={id}>{title}</h2>
        {items.length > 1 && <button type="button" className="link-btn" onClick={() => all(!every)}>{every ? "Close all" : "Open all"}<span className="sr-only"> of {title}</span></button>}
      </div>
      <div className="read-items">
        {items.map((r) => (
          <details key={r.key} className="read-item" open={open.includes(r.key)} onToggle={(e) => turn(r.key, e.currentTarget.open)}>
            <summary><span className="read-head"><h3 id={readingId(r.key)}>{r.title}</h3>{r.when && <span className="read-when">For when {r.when}</span>}</span></summary>
            <div className="read-body"><ReadWords parts={r.parts} /></div>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Off, not theirs yet, or it can't be read. */
function Missing({ r }: { r: { problem: "off" | "down" | null; none: boolean; retry: () => void } }) {
  if (r.none) return <NoClass />;
  if (r.problem === "off") return <p className="notice-plain">Your workbook will open here soon.</p>;
  if (r.problem === "down") return <p className="error" role="alert">We can&rsquo;t show your workbook right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>;
  return <p className="empty">Loading…</p>;
}
/** For someone in no class yet, whichever page of the workbook they opened. */
export const NoClass = () => (
  <>
    <p className="notice-plain">Your workbook opens once you&rsquo;re in a class. It stays yours after you finish.</p>
    <p><a className="go" href="/member/class" onClick={onLink}>See what the course covers</a></p>
  </>
);

/** The workbook's front page: /member/class/workbook. */
export function BookFrontPage({ onEnd }: { onEnd: End }) {
  const r = useMemberRead(memberApi.workbookFront, onEnd);
  useAtHash(r.data !== null);
  return (
    <>
      <h1>Your workbook</h1>
      {!r.data ? <Missing r={r} /> : !r.data.book ? <NoClass /> : <Front b={r.data.book} />}
    </>
  );
}
function Front({ b }: { b: BookFront }) {
  // What is for the whole program first: who to call stands at the top.
  const tools = [...b.whole, ...b.items].filter((r) => r.when);
  const weekly = (n: number) => b.items.filter((r) => r.week === n).length;
  return (
    <>
      <p>Each week of the Resiliency class: its lessons, the guided reflections, and your notes. It stays here for you after you finish.</p>
      <p><a className="go" href={BOOK_ALL} onClick={onLink}>Print or save all of it</a></p>
      {tools.length > 0 && (
        <section className="panel" aria-labelledby="find-h">
          <div className="panel-head"><h2 id="find-h">Find what fits right now</h2></div>
          <p>You don&rsquo;t need all of it at once. Pick the line that sounds like today.</p>
          <ul className="book-find">
            {tools.map((r) => (
              <li key={`${r.week}-${r.key}`}>
                <span>When {r.when}</span>
                {r.week === null ? <JumpTo className="go" id={readingId(r.key)}>{r.title}</JumpTo> : <a className="go" href={readingHref(r)} onClick={onLink}>{r.title}</a>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="panel" aria-labelledby="weeks-h">
        <div className="panel-head"><h2 id="weeks-h">Week by week</h2></div>
        <ul className="book-find">
          {b.weeks.map((w) => (
            <li key={w.n}>
              <span>
                <strong>{w.title ?? `Week ${w.n}`}</strong>
                <span className="book-find-sub">{[weekly(w.n) > 0 && `${weekly(w.n)} ${weekly(w.n) === 1 ? "lesson" : "lessons"}`, w.written > 0 && "you wrote here", w.news > 0 && "WCF answered your question"].filter(Boolean).join(", ")}</span>
              </span>
              <a className="go" href={lessonHref("class", w.n)} onClick={onLink}>Open Week {w.n}</a>
            </li>
          ))}
        </ul>
      </section>
      <ReadPanel id="whole-h" title="For the whole program" items={b.whole} />
      <CarriedForward rows={b.carried.filter((c) => c.text)} count={false} />
    </>
  );
}

/** All of it on one page: /member/class/workbook/all. Their own words are on it unless they leave them out, since a printer can be shared. */
export function WholeBookPage({ onEnd }: { onEnd: End }) {
  const r = useMemberRead(memberApi.workbookAll, onEnd), [mine, setMine] = useState(true);
  const d = r.data;
  const whole = d?.reading.filter((x) => x.week === null) ?? [];
  return (
    <>
      <h1>Your whole workbook</h1>
      {!d ? <Missing r={r} /> : (
        <>
          <div className="no-print">
            <p>Every week on one page. To keep a copy, press the button and choose a printer or &ldquo;Save as PDF.&rdquo;</p>
            {d.entries.length > 0 && (
              <div className="quick" role="group" aria-label="What to put on it">
                <button type="button" className="chip" aria-pressed={mine} onClick={() => setMine(true)}>With what I wrote</button>
                <button type="button" className="chip" aria-pressed={!mine} onClick={() => setMine(false)}>Without what I wrote</button>
              </div>
            )}
            <p className="after"><button type="button" className="btn-red" onClick={() => window.print()}>Print or save as PDF</button></p>
            {mine && d.missing > 0 && <p className="notice-plain">{d.missing} of your older {d.missing === 1 ? "entries isn’t" : "entries aren’t"} on this page. Open that week to read {d.missing === 1 ? "it" : "them"}.</p>}
          </div>
          {d.weeks.map((w) => <WholeWeek key={w.n} name={`Week ${w.n}${w.title ? `: ${w.title}` : ""}`} id={`w-${w.n}`} reading={d.reading.filter((x) => x.week === w.n)} wrote={mine ? d.entries.filter((e) => e.n === w.n) : []} />)}
          {whole.length > 0 && <WholeWeek name="For the whole program" id="w-all" reading={whole} wrote={[]} />}
        </>
      )}
    </>
  );
}
/** One week on the page to print: each lesson with what they wrote under it, then their other answers and notes. A week with nothing in it is left out. */
function WholeWeek({ name, id, reading, wrote }: { name: string; id: string; reading: Reading[]; wrote: BookEntry[] }) {
  if (reading.length + wrote.length === 0) return null;
  const under = (r: Reading) => wrote.filter((e) => e.under === r.key), rest = wrote.filter((e) => !reading.some((r) => r.key === e.under));
  return (
    <section className="panel book-print" aria-labelledby={id}>
      <div className="panel-head"><h2 id={id}>{name}</h2></div>
      {reading.map((r, i) => (
        <div key={r.key} className="book-print-item">
          {r.week !== null && <p className="book-lesson-n">Lesson {i + 1} of {reading.length}</p>}
          <h3>{r.title}</h3>
          {r.when && <p className="read-when">For when {r.when}</p>}
          <ReadWords parts={r.parts} />
          {under(r).length > 0 && <><h4 className="book-print-wrote">What you wrote here</h4><Wrote rows={under(r)} /></>}
        </div>
      ))}
      {rest.length > 0 && (
        <div className="book-print-item">
          <h3>{reading.length > 0 ? "Your guided reflections and notes" : "What you wrote"}</h3>
          <Wrote rows={rest} />
        </div>
      )}
    </section>
  );
}
function Wrote({ rows }: { rows: BookEntry[] }) {
  return (
    <ul className="book-list">
      {rows.map((e, i) => (
        <li key={i} className="book-entry">
          <p className="book-meta"><strong>{e.asked ?? (e.topic ?? e.kind).replace("'", "’")}</strong><span>{fullDate(e.on)}</span></p>
          <p className="book-text">{e.text}</p>
          {e.answered && <div className="book-answer"><p className="book-meta"><strong>WCF&rsquo;s answer</strong></p><p className="book-text">{e.answer ?? "WCF answered this one in person or in class."}</p></div>}
        </li>
      ))}
    </ul>
  );
}
