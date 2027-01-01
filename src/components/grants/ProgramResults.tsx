import "../../styles/grants.css";
import "../../styles/progress.css";
import { etTime, fullDay } from "../../lib/format";
import { RESULTS_PDF, grantApi, grantErrorText } from "../../lib/grant-answers-api";
import {
  RESULTS_FILE, RESULTS_PAGE, allResults, average, changeWords, gained, gapWords, isMeasured, methodWords, resultArea, rowWords, scaleWords, shortWords, toBest, toolsWords, whoWords, type Measured, type ProgramResultsPage,
} from "../../lib/grant-results";
import { useData } from "../../lib/useData";
import { AsTable, Slab } from "../charts/parts";
import { LoadError } from "../LoadError";
import { TrackLine } from "../progress/Tracks";
import { Section } from "../Section";
import { CopyButton } from "./CopyButton";

const OnWebsite = () => <a className="go" href={RESULTS_PAGE} target="_blank" rel="noopener noreferrer">See them on the website<span className="sr-only"> (opens in a new tab)</span></a>;

/** What changed for people in the Resiliency Program, to copy or attach (Seth, Dec 31 2026: "those are real measured results"). Group figures only, the website's own. */
export function ProgramResults() {
  const { data, err, retry, reload } = useData(grantApi.results, "grant-results", { text: grantErrorText });
  if (!data) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  if (!data.results) return <LoadError err={"The check-in results couldn\u2019t be read just now."} retry={reload} />;
  if (!isMeasured(data.results)) return <p className="notice-plain">Not enough people have answered twice yet. Results show here once 5 people have answered at intake and again at a later check-in.</p>;
  return <Results d={data} r={data.results} />;
}

function Results({ d, r }: { d: ProgramResultsPage; r: Measured }) {
  const m = methodWords(r), better = r.areas.filter((a) => gained(a) > 0).length, day = fullDay(d.today);
  return (
    <>
      {d.practice && <p className="notice-plain"><b>This is the test site.</b> The people behind these numbers are made up. Use the live app for a real grant.</p>}
      <Slab label="Resiliency Program results" figure={r.people.toLocaleString("en-US")} text="people answered the same questionnaires at intake and again later"
        facts={[
          { figure: `${better} of ${r.areas.length}`, text: `${r.areas.length === 1 ? "area" : "areas"} better on average` },
          ...(r.weeks ? [{ figure: gapWords(r.weeks).replace(/^a/, "A"), text: "or more between the two, for half of them" }] : []),
          ...(r.started ? [{ figure: r.started.toLocaleString("en-US"), text: "people answered at intake" }] : []),
        ]} />
      <section className="panel" aria-label="Use these results">
        <p className="ga-how">The same numbers as on WCF&rsquo;s public results page, worked out again from Salesforce each time this page opens. They are for groups only, never for fewer than 5 people.</p>
        <p><span className="tag">Updates by itself</span> <span className="row-meta">{etTime(d.asOf)}</span></p>
        <div className="row-actions gres-do">
          <a className="btn-red" href={RESULTS_PDF} download={RESULTS_FILE}>Download the one-page PDF</a>
          <CopyButton look="big" text={allResults(r, day)} what=": every result and how it is measured">Copy all of it</CopyButton>
          <CopyButton look="big" text={shortWords(r)} what=": every result in two sentences">Copy a short version</CopyButton>
          <OnWebsite />
        </div>
      </section>
      <Section id="gres-change" title="Before and after" hint={whoWords(r)}>
        <div className="gres">
          <p className="gres-key" aria-hidden="true"><span><i className="from" />At intake</span><span><i className="to" />Latest check-in</span><span>Further right is better</span></p>
          <ul>
            {r.areas.map((a) => {
              const { label, about, tool } = resultArea(a.key);
              return (
                <li key={a.key}>
                  <div className="gres-name"><h3>{label}</h3><p className="row-meta">{about}. {tool}, {scaleWords(a.key)}.</p></div>
                  <span className="tk-line" aria-hidden="true"><TrackLine from={toBest(a.key, a.start)} to={toBest(a.key, a.latest)} worse={gained(a) < 0} /></span>
                  <p className="gres-said"><b>{a.improved}% improved</b><span><span className="sr-only">Average </span>{average(a.key, a.start)}<span aria-hidden="true"> {"\u2192"} </span><span className="sr-only"> to </span>{average(a.key, a.latest)}, {changeWords(a).toLowerCase()}</span><span>{a.n.toLocaleString("en-US")} people</span></p>
                  <p className="gres-copy"><CopyButton text={rowWords(a)} what={`: ${label}`} /></p>
                </li>
              );
            })}
          </ul>
        </div>
        <AsTable caption="Resiliency Program results" head={["Area", "Questionnaire", "At intake", "Latest", "Change", "Improved", "People"]}
          rows={r.areas.map((a) => ({ key: a.key, cells: [resultArea(a.key).label, resultArea(a.key).tool, average(a.key, a.start), average(a.key, a.latest), changeWords(a), `${a.improved}%`, a.n.toLocaleString("en-US")] }))} />
      </Section>
      <Section id="gres-how" title="How it is measured" hint="Funders ask about this. It is on the PDF and in &ldquo;Copy all of it&rdquo; too.">
        <p className="ga-text">{m.how}</p>
        <p className="ga-text">{toolsWords(r)}</p>
        <h3 className="sub-h">What the numbers don&rsquo;t show</h3>
        <p className="ga-text">{m.limits}</p>
        <p className="ga-all"><CopyButton look="big" text={`${m.how} ${toolsWords(r)}\n\n${m.limits}`} what=": how it is measured">Copy this part</CopyButton></p>
      </Section>
    </>
  );
}
