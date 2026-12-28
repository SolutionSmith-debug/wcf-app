import "../styles/classes.css";
import { ClassScores, IntakeAnswers, SCORES_HINT } from "../components/ClassScores";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { Section } from "../components/Section";
import { weekText, type ClassContact, type ClassPersonPage as Summary, type RiskFollowUp } from "../lib/class-people";
import { peopleApi, peopleErrorText } from "../lib/class-people-api";
import { statusWords } from "../lib/followups";
import { fullDay, monthDay } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

const lesson = (e: { n: number; title: string | null; on: string | null }) => [`Week ${e.n}${e.title ? `: ${e.title}` : ""}`, e.on && monthDay(e.on)].filter(Boolean).join(" · ");
const KIND = { Note: "Their own note", Thought: "What they think", Answer: "Answer to an exercise" } as const;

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
      {d.followUps && d.followUps.length > 0 && <Risk rows={d.followUps} />}
      {d.contact && <Reach c={d.contact} name={d.name} />}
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

/** Where a high-risk follow-up stands. Working it, and its notices, stay with the safety lead and deputy. */
function Risk({ rows }: { rows: RiskFollowUp[] }) {
  return (
    <Section id="cp-risk" title="High-risk follow-ups" count={rows.length} hint="The safety lead and deputy work these. If someone is in danger now, call 911, or 988 and press 1.">
      <ul className="rows cp-words">
        {rows.map((r) => (
          <li key={r.id}>
            <p>{r.open ? <span className="tag-overdue">Open</span> : <span className="tag">Finished</span>} {statusWords(r.status, r.open)}</p>
            <span className="muted small">{[r.openedOn && `Opened ${fullDay(r.openedOn)}`, r.with && `With ${r.with}`, r.updatedOn && `Last update ${fullDay(r.updatedOn)}`].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** What they asked us not to do comes first, and takes away the button for it. */
function Reach({ c, name }: { c: ClassContact; name: string }) {
  const no = c.stop ? "Marked do not contact in Salesforce." : [c.noCalls && "They asked not to be called.", c.noEmail && "They asked not to get email from WCF."].filter(Boolean).join(" ");
  return (
    <Section id="cp-contact" title="Phone and email">
      {no && <p className="notice-plain">{no}</p>}
      {!c.phone && !c.email ? <p className="empty">No phone or email on file.</p> : (
        <p className="cp-acts">
          {c.phone && (c.stop || c.noCalls ? <span>{c.phone}</span> : <a className="link-btn" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}><span className="sr-only">Call {name}, </span>{c.phone}</a>)}
          {c.email && (c.stop || c.noEmail ? <span>{c.email}</span> : <a className="link-btn" href={`mailto:${c.email}`}><span className="sr-only">Write to {name}, </span>{c.email}</a>)}
        </p>
      )}
    </Section>
  );
}

/** Loaded only when asked for, and every look is logged. Not printed. */
function Intake({ d }: { d: Summary }) {
  return (
    <section className="panel scores-panel" aria-labelledby="cp-intake">
      <div className="panel-head"><h2 id="cp-intake">Intake and check-ins</h2></div>
      <p>{d.intakeOn ? `Intake finished ${fullDay(d.intakeOn)}.` : "No intake on file."}</p>
      {d.scores ? <p className="hint">{SCORES_HINT}</p> : <p className="hint">Scores show to class facilitators and the person WCF approved to view scores.</p>}
      <div className="cp-shows">
        {d.scores && <ClassScores id={d.id} name={d.name} all label="Show all check-in scores" />}
        {d.answers && d.intakeOn && <IntakeAnswers id={d.id} name={d.name} />}
      </div>
    </section>
  );
}
