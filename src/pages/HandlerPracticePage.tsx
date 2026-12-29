import { api } from "../lib/api";
import { shortDate } from "../lib/format";
import { PROFICIENT, QUIET_DAYS, minutesText, type StaffPracticeRow } from "../lib/practice";
import { PRACTICE_SPANS, navigate, type PracticeSpan } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { PersonLink, Section } from "../components/Section";
import { DogPhoto, staffDogPhoto } from "../components/DogPhoto";
import { Filter } from "../components/Filter";

/**
 * Service Dog: what handlers log in the member app's Training log, so trainers see real numbers between visits.
 * One row per handler and dog (placement Pending or Active), quiet ones first.
 */
export function HandlerPracticePage({ weeks }: { weeks: PracticeSpan }) {
  const { data: d, err, retry } = useData(() => api.handlerPractice(weeks), `practice-${weeks}`);
  const quiet = d?.rows.filter((r) => r.quiet).length ?? 0;
  return (
    <>
      <div className="page-head">
        <h1>Handler training logs</h1>
        <p className="fresh">Minutes, skills and how each command is going, as handlers log them in the member app. Weeks start on Monday.</p>
      </div>
      <Filter label="Period">
        {PRACTICE_SPANS.map((w) => (
          <button key={w} type="button" className="chip" aria-pressed={weeks === w} onClick={() => navigate(w === 8 ? "/service-dog/practice" : `/service-dog/practice?weeks=${w}`)}>
            {w} weeks
          </button>
        ))}
      </Filter>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <Section id="handlers" title="Handlers" count={d.rows.length}
          hint={`Everyone matched with a dog (placement Pending or Active). ${quiet ? `${quiet} with nothing logged in ${QUIET_DAYS} days or more, shown first.` : ""}`}>
          {d.rows.length === 0 ? <p className="empty">No one is matched with a dog right now.</p> : (
            <ul className="sent">
              {d.rows.map((r) => <Row key={`${r.handlerId}-${r.dogName}`} r={r} weeks={weeks} />)}
            </ul>
          )}
        </Section>
      )}
    </>
  );
}

function Row({ r, weeks }: { r: StaffPracticeRow; weeks: number }) {
  const total = r.weeks.reduce((n, w) => n + w.minutes, 0);
  const [now, last] = r.weeks;
  const most = Math.max(60, ...r.weeks.map((w) => w.minutes));
  return (
    <li>
      <p className="sent-head">
        <strong><PersonLink id={r.handlerId} name={r.handlerName} /></strong>
        {r.quiet && <span className="tag">Nothing logged in {QUIET_DAYS}+ days</span>}
      </p>
      <DogPhoto url={staffDogPhoto(r.dogRef)} name={r.dogName} has={r.dogPhoto} staff />
      <p className="sent-meta">
        This week {minutesText(now?.minutes ?? 0)} · last week {minutesText(last?.minutes ?? 0)} · about {minutesText(Math.round(total / weeks))} a week over {weeks} weeks
        {" · "}{r.lastOn ? <>last logged {shortDate(r.lastOn)}</> : "never logged"}
      </p>
      {r.topSkills.length > 0 && <p className="sent-meta">Most worked on: {r.topSkills.join(", ")}</p>}
      {r.levels.length > 0 && (
        <p className="sent-meta">
          Handler says, when asked: {r.levels.map((l) => (l.percent === PROFICIENT ? `${l.skill} 100% (proficient)` : `${l.skill} ${l.percent}%`)).join(", ")}
        </p>
      )}
      {(total > 0 || r.recent.length > 0) && (
        <details className="more">
          <summary>Week by week and latest sessions<span className="sr-only"> for {r.handlerName} and {r.dogName}</span></summary>
          <table className="dtable weeks">
            <caption className="sr-only">{r.handlerName} and {r.dogName}: minutes each week</caption>
            <thead><tr><th scope="col">Week of</th><th scope="col">Minutes</th><th scope="col">Sessions</th></tr></thead>
            <tbody>
              {r.weeks.map((w) => (
                <tr key={w.start}>
                  <td data-label="Week of">{shortDate(w.start)}</td>
                  <td data-label="Minutes"><span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.minutes / most) * 100)}%` }} /></span>{minutesText(w.minutes)}</td>
                  <td data-label="Sessions">{w.sessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.recent.length > 0 && (
            <ul className="practice-recent">
              {r.recent.map((s, i) => (
                <li key={`${s.date}-${i}`}>
                  <strong>{shortDate(s.date)}, {minutesText(s.minutes)}</strong>: {s.skills.join(", ")}
                  {s.note && <p className="sent-note">{s.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </li>
  );
}
