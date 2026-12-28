import "../styles/classes.css";
import { useState } from "react";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { Section } from "../components/Section";
import { weekText, type ClassPersonPage as Summary } from "../lib/class-people";
import { peopleApi, peopleErrorText } from "../lib/class-people-api";
import { fullDay, monthDay } from "../lib/format";
import { onLink } from "../lib/router";
import { SCORE_MEASURES, type ScoresData } from "../lib/types";
import { useData } from "../lib/useData";

const lesson = (e: { n: number; title: string | null; on: string | null }) => [`Week ${e.n}${e.title ? `: ${e.title}` : ""}`, e.on && monthDay(e.on)].filter(Boolean).join(" · ");
const KIND = { Note: "Their own note", Thought: "What they think", Answer: "Answer to an exercise" } as const;

/** Salesforce keeps some categories as one word ("MeetsPTSDCriteria"). */
const spaced = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2");

/** One person in a class, for whoever runs it (Seth and A.J., Dec 28 2026). id is their place in the class. Read only: notes and answers are written on their own pages. */
export function ClassPersonPage({ id }: { id: string }) {
  const { data: d, err, retry } = useData(() => peopleApi.person(id), id, { text: peopleErrorText });
  if (!d) return <><div className="page-head"><h1>One person in the class</h1></div>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const open = d.questions.filter((q) => !q.answered), closed = d.questions.filter((q) => q.answered);
  return (
    <>
      <div className="page-head">
        <h1>{d.name}</h1>
        <p className="fresh">{[d.cohort.name, d.team && `Team ${d.team}`, d.buddies.length > 0 && `Buddy: ${d.buddies.join(" and ")}`].filter(Boolean).join(" · ")}</p>
      </div>
      <Intake d={d} />
      <Section id="cp-asked" title="Questions they asked" count={d.questions.length}>
        {d.questions.length === 0 ? <p className="empty">No questions yet.</p> : (
          <FirstRows rows={[...open, ...closed]} what="questions">{(shown) => (
            <ul className="rows cp-words">
              {shown.map((q) => (
                <li key={q.id}>
                  <span className="muted small">{lesson(q)}{!q.answered && <span className="tag">To answer</span>}</span>
                  <p>{q.text}</p>
                  <LinkCaution text={q.text} staff />
                  {q.answered && <p className="cp-answer"><strong>{q.answer ? "WCF's answer: " : "Answered in person."}</strong>{q.answer}</p>}
                </li>
              ))}
            </ul>
          )}</FirstRows>
        )}
        {open.length > 0 && <p><a className="btn-line" href="/workbook?side=class" onClick={onLink}>Answer in Workbook questions</a></p>}
      </Section>
      <Section id="cp-wrote" title="What they wrote in the workbook" count={d.written.length}>
        {d.written.length === 0 ? <p className="empty">Nothing written yet.</p> : (
          <FirstRows rows={d.written} what="entries">{(shown) => (
            <ul className="rows cp-words">
              {shown.map((e) => (
                <li key={e.id}>
                  <span className="muted small">{KIND[e.kind]}{e.topic && ` (${e.topic})`} · {lesson(e)}</span>
                  {e.asked && <p className="hint">{e.asked}</p>}
                  <p>{e.text}</p>
                  <LinkCaution text={e.text} staff />
                </li>
              ))}
            </ul>
          )}</FirstRows>
        )}
        {d.more && <p className="hint">Only the newest 300 questions and entries are on this page.</p>}
      </Section>
      <Section id="cp-notes" title="Class notes" count={d.notes.length} hint="Written by staff. The person doesn't see them in the app.">
        {d.notes.length === 0 ? <p className="empty">No notes yet.</p> : (
          <FirstRows rows={d.notes} what="notes">{(shown) => (
            <ul className="rows cp-words">
              {shown.map((n) => (
                <li key={n.id}>
                  <span className="muted small">{[n.on && fullDay(n.on), n.by, n.from && `from ${n.from}`].filter(Boolean).join(" · ")}</span>
                  {n.tookPart && <p><strong>{n.tookPart}</strong></p>}
                  {n.text && <p>{n.text}</p>}
                </li>
              ))}
            </ul>
          )}</FirstRows>
        )}
        <p><a className="btn-line" href={`/resiliency/notes?cohort=${encodeURIComponent(d.cohort.id)}`} onClick={onLink}>Add a class note</a></p>
      </Section>
      <Section id="cp-nights" title="Class nights" available={d.weeks !== null} closed="Attendance isn't available for this person.">
        <dl className="cp-weeks">{d.weeks?.map((w) => <div key={w.week}><dt>Week {w.week}</dt><dd>{weekText(w)}</dd></div>)}</dl>
      </Section>
    </>
  );
}

/** Loaded only when asked for, and every look is logged. Totals and Salesforce's own category, never an answer. Not printed. */
function Intake({ d }: { d: Summary }) {
  const [scores, setScores] = useState<ScoresData | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const show = () => {
    setBusy(true);
    setErr(null);
    peopleApi.intake(d.id).then(setScores).catch((e: unknown) => setErr(peopleErrorText(e))).finally(() => setBusy(false));
  };
  const row = scores?.rows[0];
  return (
    <section className="panel scores-panel" aria-labelledby="cp-intake">
      <div className="panel-head"><h2 id="cp-intake">Intake</h2></div>
      <p>{d.intakeOn ? `Finished ${fullDay(d.intakeOn)}.` : "No intake on file."}</p>
      {d.intakeOn && d.scores && <p className="hint">Totals only, no answers, from before the class. They don&rsquo;t say how someone is today. Keep them inside WCF. Each time you open them, it&rsquo;s written to the app&rsquo;s activity log.</p>}
      {d.intakeOn && !d.scores && <p className="hint">Intake scores show to class facilitators and the person WCF approved to view scores.</p>}
      {d.intakeOn && d.scores && !scores && <button type="button" className="btn-line" disabled={busy} onClick={show}>{busy ? "Loading…" : "Show intake scores"}</button>}
      {err && <p className="error" role="alert">{err}</p>}
      {scores && !row && <p className="empty">No intake scores on file.</p>}
      {row && (
        <div className="table-scroll" role="region" aria-label="Intake scores table" tabIndex={0}>
          <table className="scores">
            <caption className="sr-only">Intake scores for {d.name}</caption>
            <thead><tr><th scope="col">Measure</th><th scope="col">Score</th></tr></thead>
            <tbody>
              {SCORE_MEASURES.filter(([key]) => row.measures[key]).map(([key, label, instrument]) => {
                const v = row.measures[key]!;
                return <tr key={key}><th scope="row">{label}<span className="muted small">{instrument}</span></th><td>{v.value ?? "–"}{v.category && <span className="muted small">{spaced(v.category)}</span>}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
      {scores && <button type="button" className="btn-line" onClick={() => setScores(null)}>Hide scores</button>}
    </section>
  );
}
