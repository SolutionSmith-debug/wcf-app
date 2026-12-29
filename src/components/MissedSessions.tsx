import { useEffect, useId, useState } from "react";
import { MAX_MISSES, missWords, weekList, type MissRule, type MissedBoard, type MissedPerson } from "../lib/class-plan";
import { classApi, classErrorText } from "../lib/class-plan-api";
import { personHref } from "../lib/class-people";
import { onLink } from "../lib/router";
import { Said } from "./Said";
import { PersonLink, Section } from "./Section";

type Run = (work: () => Promise<MissedBoard>, done: string) => Promise<boolean>;

/**
 * Missed sessions in the classes running now, on Next class and the Class dashboard. Too many flags someone for staff to
 * review, and a person then moves them or keeps them: nothing happens by itself (Seth, Dec 29 2026: "this should get flagged
 * and moving them should be a manual step"). people: names open the person page, which a class facilitator doesn't have.
 * Every name shows, never shortened.
 */
export function MissedSessions({ first, people = false, onMoved }: { first: MissedBoard; people?: boolean; onMoved?: () => Promise<void> }) {
  const [d, setD] = useState(first);
  const [sure, setSure] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(first), [first]);
  const run: Run = async (work, done) => {
    setBusy(true);
    setSaid(null);
    setProblem(null);
    try {
      setD(await work());
      setSaid(done);
      return true;
    } catch (e) {
      setProblem(classErrorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const move = async (m: MissedPerson) => {
    const ok = await run(() => classApi.roll(m.enrollment), `${m.name} is waiting for the next class.`);
    setSure(null);
    if (ok) await onMoved?.();
  };
  const flagged = d.missed.filter((m) => m.flagged), rest = d.missed.filter((m) => !m.flagged);
  const row = (m: MissedPerson) => (
    <li key={m.enrollment} className="nc-row">
      {people ? <PersonLink id={m.personId} name={m.name} /> : <a className="link-btn plink" href={personHref(m.enrollment)} onClick={onLink}>{m.name}</a>}
      <span className="row-meta">{[m.cohort, m.weeks.length > 0 && `missed ${weekList(m.weeks)}`, m.week1 && "Week 1 make-up not finished", m.open.length > 0 && `make-up open for ${weekList(m.open)}`].filter(Boolean).join(" · ")}</span>
      {m.flagged ? <span className="tag-overdue">Needs a review</span> : m.keep && <span className="tag">Staying in this class</span>}
      {sure === m.enrollment ? (
        <div className="nc-form" role="group" aria-label={`Move ${m.name}`}>
          <p>Move {m.name} to the next class? They leave this one now, their Zoom link stops working, and they get an email that their place moves to the next class.</p>
          <p className="form-actions">
            <button type="button" className="btn-red" disabled={busy} onClick={() => void move(m)}>Move them</button>
            <button type="button" className="btn-line" onClick={() => setSure(null)}>Cancel</button>
          </p>
        </div>
      ) : (
        <span className="nc-acts">
          {m.canMove && m.weeks.length > 0 && (m.flagged || !m.keep) && <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(m.enrollment)}>Move to the next class<span className="sr-only">: {m.name}</span></button>}
          {m.flagged || !m.keep
            ? <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => classApi.keep(m.enrollment, true), `${m.name} stays in this class.`)}>Keep in this class<span className="sr-only">: {m.name}</span></button>
            : <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => classApi.keep(m.enrollment, false), `${m.name} is no longer marked as staying.`)}>Undo keep<span className="sr-only">: {m.name}</span></button>}
        </span>
      )}
    </li>
  );
  return (
    <Section id="nc-missed" title="Missed sessions in classes now" count={d.missed.length}
      hint="Counted from Zoom attendance. Not counted: a night Zoom sent nothing for, a night they joined part of, or a make-up that is done or still open.">
      <p className="notice-plain">
        Someone who misses {missWords(d.rule)}, or misses Week 1 and doesn&rsquo;t finish the make-up, is flagged for review. Nobody is moved until someone here moves them. If you keep them, missing another session flags them again.
      </p>
      <Said text={said} />
      {problem && <p className="error" role="alert">{problem}</p>}
      {people && d.canSetRule && <RuleForm key={`${d.rule.misses}${d.rule.inARow}`} r={d.rule} busy={busy} run={run} />}
      {d.missed.length === 0 ? <p className="empty">Nobody in a class now has missed a session.</p> : <ul className="rows">{[...flagged, ...rest].map(row)}</ul>}
    </Section>
  );
}

/** Super admins only. Salesforce refuses anyone else. */
function RuleForm({ r, busy, run }: { r: MissRule; busy: boolean; run: Run }) {
  const id = useId();
  const [v, setV] = useState(r);
  const same = v.misses === r.misses && v.inARow === r.inARow;
  return (
    <form className="nc-rule" aria-label="When someone is flagged" onSubmit={(e) => { e.preventDefault(); void run(() => classApi.rule(v), `Saved. Missing ${missWords(v)} now flags someone for review.`); }}>
      <div className="field">
        <label htmlFor={`${id}-n`}>Flag after missing</label>
        <select id={`${id}-n`} value={v.misses} onChange={(e) => setV({ ...v, misses: Number(e.target.value) })}>
          {Array.from({ length: MAX_MISSES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? "session" : "sessions"}</option>)}
        </select>
      </div>
      <label className="check"><input type="checkbox" checked={v.inARow} onChange={(e) => setV({ ...v, inARow: e.target.checked })} /><span>Only when in a row</span></label>
      <button type="submit" className="btn-line" disabled={busy || same}>Save the rule</button>
    </form>
  );
}
