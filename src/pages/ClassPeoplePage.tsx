import "../styles/classes.css";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { LoadError } from "../components/LoadError";
import { Section } from "../components/Section";
import { addedText, nightsText, peopleHref, personHref, waitingText, type ClassPerson } from "../lib/class-people";
import { peopleApi, peopleErrorText } from "../lib/class-people-api";
import { shortDate } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { useData } from "../lib/useData";

/**
 * The class dashboard (Seth and A.J., Dec 28 2026): whoever runs a class sees a line on each person in it and opens a
 * summary of one. It is the Home page of someone on the Class facilitator track, who does none of the work before a class.
 */
export function ClassPeoplePage({ cohort }: { cohort: string | null }) {
  const { data: d, err, retry } = useData(() => peopleApi.board(cohort), cohort ?? "", { text: peopleErrorText });
  const c = d?.cohort ?? null;
  return (
    <>
      <div className="page-head">
        <h1>Class dashboard</h1>
        <p className="fresh">Everyone in the class: who came, what they asked or wrote, and their intake.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && d.classes.length > 1 && (
        <Filter label="Class">
          {d.classes.map((k) => <button key={k.id} type="button" className="chip" aria-pressed={c?.id === k.id} onClick={() => navigate(peopleHref(k.id))}>{k.name}</button>)}
        </Filter>
      )}
      {d && !c && <div className="panel"><p className="empty">No class is planned or running right now.</p></div>}
      {d && c && (
        <Section id="cp-people" title={c.name} count={d.people.length}>
          <p className="cp-acts">
            <a className="btn-red" href={`/resiliency/run?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>Run this class</a>
            <a className="btn-line" href={`/resiliency/notes?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>Class notes</a>
            <a className="btn-line" href="/workbook?side=class" onClick={onLink}>Answer workbook questions</a>
          </p>
          {!d.attendance && <p className="hint">Your Salesforce access doesn&rsquo;t include who came to class.</p>}
          {d.people.length === 0 ? <p className="empty">Nobody is in this class yet.</p>
            : <FirstRows rows={d.people} what="people" first={40}>{(shown) => <ul className="rows cp-list">{shown.map((p) => <Line key={p.id} p={p} />)}</ul>}</FirstRows>}
        </Section>
      )}
    </>
  );
}

function Line({ p }: { p: ClassPerson }) {
  if (p.own) return <li className="nc-row"><span>{p.name} <span className="muted small">(you)</span></span><span className="row-meta">Your own record isn&rsquo;t shown here.</span></li>;
  return (
    <li className="nc-row">
      <a className="link-btn plink" href={personHref(p.id)} onClick={onLink}>{p.name}</a>
      <span className="row-meta">
        {[p.team && `Team ${p.team}`, p.buddies.length > 0 && `Buddy: ${p.buddies.join(" and ")}`, nightsText(p)].filter(Boolean).join(" · ")}
        <span className="cp-second">{addedText(p)} · {p.intakeOn ? `Intake ${shortDate(p.intakeOn)}` : "No intake on file"}</span>
      </span>
      {p.waiting > 0 && <span className="tag">{waitingText(p.waiting)}</span>}
    </li>
  );
}
