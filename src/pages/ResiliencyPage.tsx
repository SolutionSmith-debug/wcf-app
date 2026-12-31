import { api } from "../lib/api";
import { ago, shortDate, timeOfDay } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import type { Cohort, RiskRow } from "../lib/types";
import { Binders } from "../components/AfterCourse";
import { Attendance } from "../components/Attendance";
import { FirstRows } from "../components/FirstRows";
import { PersonLink, Section } from "../components/Section";
import { FormTimeLink } from "./FormTimePage";
import { Filter } from "../components/Filter";

/** Resiliency: every cohort with seats, open high-risk follow-ups, attendance and make-ups, and outstanding check-ins. No scores. */
export function ResiliencyPage({ cohort }: { cohort: string | null }) {
  const { data: d, err, retry } = useData(() => api.resiliency(), "resiliency");

  const head = (
    <div className="page-head">
      <h1>Resiliency</h1>
      <p className="fresh">Cohorts, {d && !d.riskAvailable ? "" : "open high-risk follow-ups, "}attendance, check-ins and certificate binders.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;
  if (!d.available) return <>{head}<p className="empty">Your Salesforce access doesn&rsquo;t include Resiliency cohorts.</p></>;

  const current = d.cohorts.filter((c) => !c.finished).reverse(); // soonest first
  const finished = d.cohorts.filter((c) => c.finished).slice(0, 6);
  const picked = d.cohorts.find((c) => c.id === cohort) ?? current[0] ?? finished[0] ?? null;

  return (
    <>
      {head}
      {d.rosters && (
        <p className="row-actions">
          <a className="btn-line" href="/resiliency/next" onClick={onLink}>Plan the next class</a>
          <a className="btn-line" href="/resiliency/setup" onClick={onLink}>Set up a class</a>
          <FormTimeLink />
        </p>
      )}
      <Filter label="Class">
        {[...current, ...finished].map((c) => (
          <button key={c.id} type="button" className="chip" aria-pressed={picked?.id === c.id} onClick={() => navigate(`/resiliency?cohort=${c.id}`)}>
            {c.name}{c.finished ? " (finished)" : ""}
          </button>
        ))}
      </Filter>

      {picked ? <CohortDetail c={picked} d={{ rosters: d.rosters, zoom: d.zoomTests, checkins: d.checkins, risk: d.riskAvailable, ratings: d.ratingsAvailable }} /> : <p className="empty">No cohorts yet.</p>}

      {d.riskAvailable && (
        <Section id="norisk" title="High-risk follow-ups for people not in a cohort" count={d.riskNoCohort.length}>
          <RiskList rows={d.riskNoCohort} />
        </Section>
      )}

      <Binders />

      <Section id="all" title="All cohorts" count={d.cohorts.length}>
        <table className="dtable">
          <thead><tr><th scope="col">Cohort</th><th scope="col">Status</th><th scope="col">Dates</th><th scope="col">Seats</th>{d.riskAvailable && <th scope="col">Open high-risk</th>}<th scope="col">Lapsed check-ins</th></tr></thead>
          <tbody>
            {d.cohorts.map((c) => (
              <tr key={c.id}>
                <td data-label="Cohort"><a className="go" href={`/resiliency?cohort=${c.id}`} onClick={(e) => { e.preventDefault(); navigate(`/resiliency?cohort=${c.id}`); }}>{c.name}</a></td>
                <td data-label="Status">{c.status}</td>
                <td data-label="Dates">{dates(c)}</td>
                <td data-label="Seats">{seats(c)}</td>
                {d.riskAvailable && <td data-label="Open high-risk">{c.risk.length}</td>}
                <td data-label="Lapsed check-ins">{c.lapsed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

function dates(c: Cohort): string {
  return [shortDate(c.start), shortDate(c.end)].filter(Boolean).join(" to ") || "Not set";
}
function seats(c: Cohort): string {
  return c.capacity ? `${c.enrolled} of ${c.capacity}` : `${c.enrolled}`;
}

function CohortDetail({ c, d }: { c: Cohort; d: { rosters: boolean; zoom: boolean; checkins: boolean; risk: boolean; ratings: boolean } }) {
  const lateCheckins = c.checkins.filter((k) => k.overdue).length;
  // The member's "Test your Zoom" step: worth seeing until the class is over; before it starts, who hasn't is worth a nudge.
  const zoom = d.zoom && !c.finished;
  const planned = c.status === "Planned";
  const tested = c.people.filter((p) => p.zoomTestedOn).length;
  return (
    <>
      <section className="panel cohort-card" aria-labelledby="cohort-name">
        <div className="panel-head">
          <h2 id="cohort-name">{c.name}</h2>
          <span className="progress">{c.status}{c.type ? ` · ${c.type}` : ""}</span>
        </div>
        <dl className="facts">
          <div><dt>Dates</dt><dd>{dates(c)}</dd></div>
          <div><dt>Seats filled</dt><dd>{seats(c)}</dd></div>
          {/* Someone who can't see flags gets no number: a 0 would read as "nobody". */}
          {d.risk && <div><dt>Open high-risk</dt><dd>{c.risk.length}</dd></div>}
          {d.risk && <div><dt>High-risk closed</dt><dd>{c.closedRisk}</dd></div>}
          <div><dt>Check-ins outstanding</dt><dd>{c.checkins.length}{lateCheckins > 0 && ` (${lateCheckins} late)`}</dd></div>
        </dl>
        {d.rosters && !c.finished && <p className="form-actions"><a className="btn-red" href={`/resiliency/run?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>Run this class</a><span className="hint-inline">Zoom, battle buddies, the slides for each week, and what&rsquo;s left after class.</span></p>}
      </section>

      {d.rosters && (
        <section className="panel" aria-labelledby="teams-h">
          <div className="panel-head"><h2 id="teams-h">Teams</h2></div>
          <p className="hint">Team Alpha, Bravo and Charlie, and each team&rsquo;s Google Chat space.{c.finished ? "" : " Drag people between teams, then save."}</p>
          <a className="btn-line" href={`/resiliency/teams?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>{c.finished ? "See the teams" : "Build teams"}</a>
        </section>
      )}

      {d.rosters && (
        <section className="panel" aria-labelledby="cnotes-h">
          <div className="panel-head"><h2 id="cnotes-h">Class notes</h2></div>
          <p className="hint">How each person did, written by whoever runs the class. For staff with the Class planning role.</p>
          <a className="btn-line" href={`/resiliency/notes?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>{planned ? "See class notes" : "Write class notes"}</a>
        </section>
      )}

      {d.rosters && (
        <section className="panel" aria-labelledby="wchecks-h">
          <div className="panel-head"><h2 id="wchecks-h">Weekly checks</h2></div>
          <p className="hint">The short quiz after each session: who has done which, and their scores. For staff with the Weekly checks role.</p>
          <a className="btn-line" href={`/weekly-checks?tab=scores&cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>See weekly check scores</a>
        </section>
      )}

      <Section id="risk" title="Open high-risk follow-ups" count={c.risk.length} available={d.risk} closed="These go to WCF&rsquo;s safety staff. You won&rsquo;t see them here.">
        <RiskList rows={c.risk} />
      </Section>

      <Attendance cohortId={c.id} />

      <Section id="checkins" title="Check-ins not done yet" count={c.checkins.length} available={d.checkins} hint="Invited, reminded or lapsed. Late ones first.">
        {c.checkins.length === 0 ? <p className="empty">Every check-in is done.</p> : (
          <FirstRows rows={[...c.checkins].sort((a, b) => Number(b.overdue) - Number(a.overdue))} what="check-ins">
            {(shown) => (
              <ul className="rows">
                {shown.map((k, i) => (
                  <li key={k.personId + k.wave + i}>
                    <PersonLink id={k.personId || null} name={k.name} />
                    <span className="row-meta">{k.wave} check-in · {k.status}{k.due && <> · due {shortDate(k.due)}</>}</span>
                    {k.overdue && <span className="tag-overdue">Late</span>}
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
      </Section>

      <Section id="ratings" title="Session ratings" available={d.ratings}
        hint="Members' one-tap ratings in the app, 1 Poor to 5 Excellent. They carry no names, so no one here can see who gave which.">
        {c.ratings.length === 0 ? <p className="empty">No ratings yet.</p> : (
          <table className="dtable">
            <thead><tr><th scope="col">Week</th><th scope="col">Average</th><th scope="col">Ratings</th></tr></thead>
            <tbody>
              {c.ratings.map((r) => (
                <tr key={r.week}>
                  <td data-label="Week">Week {r.week}</td>
                  <td data-label="Average">{r.average.toFixed(1)} of 5</td>
                  <td data-label="Ratings">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="roster" title="Roster" count={c.people.length} available={d.rosters}>
        {c.people.length === 0 ? <p className="empty">No one enrolled yet.</p> : (
          <>
            {zoom && planned && <p className="hint">{tested} of {c.people.length} have said Zoom&rsquo;s test meeting worked for them (members&rsquo; &ldquo;Test your Zoom&rdquo; step).</p>}
            <ul className="rows cols">
              {c.people.map((p) => (
                <li key={p.personId}>
                  <PersonLink id={p.personId || null} name={p.name} />
                  <span className="row-meta">{p.status}{zoom && p.zoomTestedOn ? ` · Zoom tested ${shortDate(p.zoomTestedOn)}` : zoom && planned ? " · Zoom not tested yet" : ""}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}

function RiskList({ rows }: { rows: RiskRow[] }) {
  if (rows.length === 0) return <p className="empty">None open.</p>;
  return (
    <ul className="rows">
      {rows.map((r) => (
        <li key={r.outreachId}>
          <PersonLink id={r.personId} name={r.name} />
          <span className="row-meta">{r.status} · opened {ago(r.openedOn)} · {r.owner ? `Owner: ${r.owner}` : "Unassigned"}</span>
        </li>
      ))}
    </ul>
  );
}
