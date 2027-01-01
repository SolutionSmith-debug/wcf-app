import "../styles/classes.css";
import { ClassRecordsDue } from "../components/ClassRecordParts";
import { ClassScores, SCORES_HINT } from "../components/ClassScores";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { MissedSessions } from "../components/MissedSessions";
import { LoadError } from "../components/LoadError";
import { Section } from "../components/Section";
import { addedText, nightsText, peopleHref, personHref, waitingText, type ClassPerson } from "../lib/class-people";
import { peopleApi, peopleErrorText } from "../lib/class-people-api";
import { calendarError, schedulesApi } from "../lib/calendar-api";
import { classApi, classErrorText } from "../lib/class-plan-api";
import { addDays, shortDate, todayEt } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { toAnswer } from "../lib/schedule";
import { chatApi, chatErrorText } from "../lib/team-chat-api";
import { useData } from "../lib/useData";

/**
 * The class dashboard (Seth and A.J., Dec 28 2026): whoever runs a class sees a line on each person in it and opens a
 * summary of one. It is the Home page of someone on the Class facilitator track, who does none of the work before a class.
 */
export function ClassPeoplePage({ cohort, home = false }: { cohort: string | null; home?: boolean }) {
  const { data: d, err, retry } = useData(() => peopleApi.board(cohort), cohort ?? "", { text: peopleErrorText });
  const c = d?.cohort ?? null;
  return (
    <>
      <div className="page-head">
        <h1>Class dashboard</h1>
        <p className="fresh">Everyone in the class: who came, what they asked or wrote, and their intake.</p>
      </div>
      {home && <AskedOfYou />}
      {home && <MeetingsToAnswer />}
      <ToReview />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && d.classes.length > 1 && (
        <Filter label="Class">
          {d.classes.map((k) => <button key={k.id} type="button" className="chip" aria-pressed={c?.id === k.id} onClick={() => navigate(peopleHref(k.id))}>{k.name}</button>)}
        </Filter>
      )}
      {d && !c && <div className="panel"><p className="empty">No class is planned or running right now.</p></div>}
      {d && c && <ClassRecordsDue key={c.id} cohort={c.id} />}
      {d && c && (
        <Section id="cp-people" title={c.name} count={d.people.length}>
          <p className="cp-acts">
            <a className="btn-red" href={`/resiliency/run?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>Run this class</a>
            <a className="btn-line" href={`/resiliency/notes?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>Class notes</a>
            <a className="btn-line" href="/workbook?side=class" onClick={onLink}>Answer workbook questions</a>
          </p>
          {!d.attendance && <p className="hint">Your Salesforce access doesn&rsquo;t include who came to class.</p>}
          {d.scores && d.people.some((p) => p.intakeOn) && <p className="hint">Press a name for that person&rsquo;s page, or Intake summary for the scores from their intake. {SCORES_HINT}</p>}
          {d.people.length === 0 ? <p className="empty">Nobody is in this class yet.</p>
            : <FirstRows rows={d.people} what="people" first={40}>{(shown) => <ul className="rows cp-list">{shown.map((p) => <Line key={p.id} p={p} scores={d.scores} />)}</ul>}</FirstRows>}
        </Section>
      )}
    </>
  );
}

/** Missed sessions in every class running now, not only the one shown (Seth, Dec 29 2026: flagged for review by "the resiliency facilitator" too). */
function ToReview() {
  const { data: d, err, retry } = useData(() => classApi.missed(), "missed", { text: classErrorText });
  if (err) return <LoadError err={err} retry={retry} />;
  return d && d.missed.length > 0 ? <MissedSessions first={d} /> : null;
}

/** Their Home has no list of everything waiting, so what a colleague asked of them in Team chat is said here: how many, never the words. */
function AskedOfYou() {
  const { data: d, err } = useData(() => chatApi.list("me", 1), "asked", { text: chatErrorText });
  if (err) return <p className="hint">Can&rsquo;t check right now whether anyone asked something of you in Team chat.</p>;
  if (!d || d.waiting === 0) return null;
  return (
    <Section id="cp-asked" title="Asked of you" count={d.waiting}>
      <p>{d.waiting === 1 ? "Something is" : `${d.waiting} things are`} waiting for you in Team chat.</p>
      <p><a className="go" href="/team-chat?show=me" onClick={onLink}>Open Team chat</a></p>
    </Section>
  );
}

/** The same for meetings a colleague asked them to, in the next three months. */
function MeetingsToAnswer() {
  const today = todayEt(), { data: d, err } = useData(() => schedulesApi.all(today, addDays(today, 92)), "meetings", { text: calendarError }), wait = d ? toAnswer(d) : [];
  if (err) return <p className="hint">Can&rsquo;t check right now whether anyone asked you to a meeting.</p>;
  if (!wait.length) return null;
  return (
    <Section id="cp-meetings" title="Meetings to answer" count={wait.length}>
      <p>{wait.length === 1 ? "Say if you can come to the one" : "Say if you can come to the ones"} you were asked to.</p>
      <p><a className="go" href="/calendar?tab=meetings" onClick={onLink}>Open Meetings</a></p>
    </Section>
  );
}

function Line({ p, scores }: { p: ClassPerson; scores: boolean }) {
  if (p.own) return <li className="nc-row"><span>{p.name} <span className="muted small">(you)</span></span><span className="row-meta">Your own record isn&rsquo;t shown here.</span></li>;
  return (
    <li className="nc-row">
      <a className="link-btn plink" href={personHref(p.id)} onClick={onLink}>{p.name}</a>
      <span className="row-meta">
        {[p.team && `Team ${p.team}`, p.buddies.length > 0 && `Buddy: ${p.buddies.join(" and ")}`, nightsText(p)].filter(Boolean).join(" · ")}
        <span className="cp-second">{addedText(p)} · {p.intakeOn ? `Intake ${shortDate(p.intakeOn)}` : "No intake on file"}</span>
      </span>
      {p.highRisk && <span className="tag-overdue">High-risk follow-up open</span>}
      {p.waiting > 0 && <span className="tag">{waitingText(p.waiting)}</span>}
      {scores && p.intakeOn && <ClassScores id={p.id} name={p.name} label="Intake summary" />}
    </li>
  );
}
