import { FeelKey, FeelTag, StageTag, nightFacts } from "../components/ClassRecordParts";
import { Filter } from "../components/Filter";
import { LoadError } from "../components/LoadError";
import { PageTabs } from "../components/PageTabs";
import { Section } from "../components/Section";
import { nightName, recordHref, recordsHref, taughtWeeks, totalMinutes, wayLabel, type Night, type RecordsBoard, type SummaryNight } from "../lib/class-records";
import { recordErrorText, recordsApi } from "../lib/class-records-api";
import { fullDay, shortDate } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { useData } from "../lib/useData";

/**
 * Class records (Seth and A.J., Dec 29 2026: "an after class for each session"): a line for every night of a class and where its
 * record stands, and at the end of the class all of it on one page to print.
 */
export function ClassRecordsPage({ cohort, view }: { cohort: string | null; view: "list" | "summary" }) {
  const { data: d, err, retry } = useData(() => recordsApi.board(cohort), cohort ?? "", { text: recordErrorText });
  const c = d?.cohort ?? null;
  return (
    <>
      <div className="page-head">
        <h1>Class records</h1>
        <p className="fresh">What happened at each class. Whoever taught it files the record, and two other people check it.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && d.classes.length > 1 && (
        <Filter label="Class" wrap className="no-print">
          {d.classes.map((k) => <button key={k.id} type="button" className="chip" aria-pressed={c?.id === k.id} onClick={() => navigate(recordsHref(k.id, view === "summary" ? "summary" : undefined))}>{k.name}</button>)}
        </Filter>
      )}
      {d && !c && <div className="panel"><p className="empty">No class is planned or running right now.</p></div>}
      {d && c && (
        <>
          <PageTabs label="Class records" className="no-print" tabs={[
            { href: recordsHref(c.id), label: "Each class", on: view === "list" },
            { href: recordsHref(c.id, "summary"), label: "Summary", on: view === "summary" },
          ]} />
          {view === "list" ? <Nights d={d} id={c.id} name={c.name} /> : <Summary key={c.id} id={c.id} />}
        </>
      )}
    </>
  );
}

const NEXT: Partial<Record<Night["stage"], string>> = { due: "File the record", late: "File the record", old: "File a record", makeup: "File the record", back: "Fix the record" };

function Nights({ d, id, name }: { d: RecordsBoard; id: string; name: string }) {
  return (
    <Section id="cr-nights" title={name} hint="Every class has its own ID. It goes on an invoice for that class.">
      <Totals nights={d.nights} />
      <ul className="rows cr-list">
        {d.nights.map((n) => (
          <li key={`${n.week}-${n.again}`} className={n.feel ? `cr-row cr-${n.feel}` : "cr-row"}>
            <span className="cr-main">
              <strong>{nightName(n)}</strong>
              <span className="row-meta">{nightFacts(n)}</span>
            </span>
            <FeelTag feel={n.feel} />
            <StageTag stage={n.stage} />
            {n.stage !== "later" && <a className="go" href={recordHref(id, n)} onClick={onLink}>{NEXT[n.stage] ?? "Open"}<span className="sr-only">{NEXT[n.stage] ? " for" : ""} {nightName(n)}</span></a>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

const Totals = ({ nights }: { nights: Night[] }) => {
  const minutes = totalMinutes(nights), recorded = nights.filter((n) => n.id);
  return (
    <dl className="facts dates">
      <div><dt>Weeks held in full</dt><dd>{taughtWeeks(nights)} of 7</dd></div>
      <div><dt>Teaching time</dt><dd>{minutes ? `${minutes.toLocaleString("en-US")} minutes` : "None yet"}</dd></div>
      <div><dt>Records checked and reviewed</dt><dd>{recorded.filter((n) => n.stage === "done").length} of {recorded.length}</dd></div>
    </dl>
  );
};

/** The whole class on one page, week by week, with its colors. Printed, or saved as a PDF from the print window. */
function Summary({ id }: { id: string }) {
  const { data: d, err, retry } = useData(() => recordsApi.summary(id), id, { text: recordErrorText });
  if (err) return <LoadError err={err} retry={retry} />;
  if (!d) return <p className="empty">Loading…</p>;
  const shown = d.nights.filter((n) => n.stage !== "makeup"), open = shown.filter((n) => n.stage !== "done").length;
  return (
    <>
      <p className="no-print"><button type="button" className="btn-red" onClick={() => window.print()}>Print or save as PDF</button></p>
      <section className="panel cr-print" aria-labelledby="cr-sum">
        <header><h2 id="cr-sum">{d.cohort.name}</h2><p>Warriors Choice Foundation · {fullDay(d.today)}</p></header>
        <Totals nights={d.nights} />
        {open > 0 && <p className="hint">{open === 1 ? "One class isn’t" : `${open} classes aren’t`} checked and reviewed yet, so this can still change.</p>}
        <FeelKey />
        <ol className="cr-weeks">{shown.map((n) => <Week key={`${n.week}-${n.again}`} n={n} />)}</ol>
      </section>
    </>
  );
}

function Week({ n }: { n: SummaryNight }) {
  const facts = [n.sessionId, n.heldOn ? shortDate(n.heldOn) : n.date && `Planned ${shortDate(n.date)}`, wayLabel(n.way), n.minutes && `${n.minutes} minutes`, n.present !== null && n.expected !== null && `${n.present} of ${n.expected} there`, n.taught && `Taught by ${n.taught}`];
  return (
    <li className={n.feel ? `cr-row cr-${n.feel}` : "cr-row"}>
      <h3>{nightName(n)} <FeelTag feel={n.feel} /> <StageTag stage={n.stage} /></h3>
      <p className="row-meta">{facts.filter(Boolean).join(" · ")}</p>
      {n.happened === "cancelled" && <p><strong>Cancelled.</strong></p>}
      {n.happened === "part" && <p><strong>Cut short.</strong></p>}
      {n.covered && <p className="cr-words"><strong>Covered:</strong> {n.covered}</p>}
      {n.went && <p className="cr-words"><strong>How it went:</strong> {n.went}</p>}
      {n.off && <p className="cr-words"><strong>Out of the ordinary:</strong> {n.off}</p>}
    </li>
  );
}
