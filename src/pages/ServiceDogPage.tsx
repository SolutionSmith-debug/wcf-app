import { api } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { navigate } from "../lib/router";
import { useData } from "../lib/useData";
import type { DogApp } from "../lib/types";
import { PersonLink, Section } from "../components/Section";

/** Service Dog: applications by stage and how long each has waited. */
export function ServiceDogPage({ stage }: { stage: string | null }) {
  const { data: d, err } = useData(() => api.k9(), "k9");
  const head = (
    <div className="page-head">
      <h1>Service Dog</h1>
      <p className="fresh">Applications by stage, longest waiting first.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<p className="error" role="alert">{err}</p></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;
  if (!d.available) return <>{head}<p className="empty">Your Salesforce access doesn&rsquo;t include service dog applications.</p></>;

  const openStages = d.stages.filter((s) => !s.closed);
  const shown = (stage ? d.open.filter((a) => a.stage === stage) : d.open)
    .slice()
    .sort((a, b) => (b.daysWaiting ?? -1) - (a.daysWaiting ?? -1));

  return (
    <>
      {head}
      <section className="panel" aria-labelledby="stages">
        <div className="panel-head"><h2 id="stages">Applications by stage</h2><span className="progress">{d.total} in all</span></div>
        <ul className="stage-bar">
          {d.stages.map((s) => (
            <li key={s.stage} className={s.closed ? "closed" : ""}><span className="stage-count">{s.count}</span><span className="stage-name">{s.stage}</span></li>
          ))}
        </ul>
      </section>

      <div className="chips" role="group" aria-label="Filter by stage">
        <button type="button" className="chip" aria-pressed={!stage} onClick={() => navigate("/service-dog")}>All open</button>
        {openStages.map((s) => (
          <button key={s.stage} type="button" className="chip" aria-pressed={stage === s.stage} onClick={() => navigate(`/service-dog?stage=${encodeURIComponent(s.stage)}`)}>
            {s.stage} ({s.count})
          </button>
        ))}
      </div>

      <Section id="open" title={stage ? stage : "Open applications"} count={shown.length}>
        {shown.length === 0 ? <p className="empty">None at this stage.</p> : (
          <table className="dtable">
            <thead><tr><th scope="col">Applicant</th><th scope="col">Stage</th><th scope="col">Submitted</th><th scope="col">Waiting</th><th scope="col">Fee</th><th scope="col">Outreach</th></tr></thead>
            <tbody>{shown.map((a) => <AppRow key={a.id} a={a} outreach={d.outreachAvailable} />)}</tbody>
          </table>
        )}
      </Section>
    </>
  );
}

function AppRow({ a, outreach }: { a: DogApp; outreach: boolean }) {
  const fee = a.feeWaived ? "Waived" : a.feePaid ? "Paid" : "Not yet";
  return (
    <tr>
      <td data-label="Applicant"><PersonLink id={a.personId} name={a.name} /> <span className="muted small">{a.ref}</span></td>
      <td data-label="Stage">{a.stage}</td>
      <td data-label="Submitted">{a.submittedOn ? shortDate(a.submittedOn) : "Not yet"}</td>
      <td data-label="Waiting">{a.daysWaiting === null ? "–" : `${a.daysWaiting} day${a.daysWaiting === 1 ? "" : "s"}`}</td>
      <td data-label="Fee">{fee}</td>
      <td data-label="Outreach">{!outreach ? "–" : a.outreachStatus ? `${a.outreachStatus}${a.owner ? ` · ${a.owner}` : ""}` : "None yet"}</td>
    </tr>
  );
}
