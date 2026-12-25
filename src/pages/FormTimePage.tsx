import "../styles/charts.css";
import { AsTable, Meters } from "../components/charts/parts";
import { PersonLink, Section } from "../components/Section";
import { howLong, type FormTime } from "../lib/class-plan";
import { classApi, classErrorText } from "../lib/class-plan-api";
import { DOG_FORM } from "../lib/form-time";
import { shortDate, timeOfDay } from "../lib/format";
import { AREAS } from "../lib/progress";
import { onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";

/**
 * Time spent on forms (A.J., Dec 23 2026: "Are we finding people just blowing through?"): the usual time on each check-in
 * and on the service dog application, part by part, and who went through one very fast. Seconds only, never an answer.
 */
export function FormTimePage() {
  const { data: d, err, retry } = useData(classApi.times, "form-time", { text: classErrorText });
  return (
    <>
      <div className="page-head">
        <h1>Time on forms</h1>
        <p className="fresh">How long people take on check-ins and applications, counted only while the page is open and in use.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d?.forms.length === 0 && <p className="empty">Nobody has handed in a form since the app started counting.</p>}
      {d?.forms.map((f, i) => <Form key={f.form} f={f} n={i} />)}
      {d && <p className="hint">A fast form isn&rsquo;t proof that someone rushed: some people read quickly, or thought about their answers beforehand. Forms filled in on WCF&rsquo;s website aren&rsquo;t counted.</p>}
    </>
  );
}

const partName = (k: string): string => ({ consent: "Consent", about: "About you", review: "Handing it in" })[k] ?? AREAS.find((a) => a.key === k)?.label
  // The application's own parts, by the short name Salesforce gives them.
  ?? k.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

function Form({ f, n }: { f: FormTime; n: number }) {
  const title = f.form === DOG_FORM ? f.form : `${f.form} check-in`;
  if (f.usual === null) return <Section id={`ft-${n}`} title={title}><p className="empty">Fewer than 5 people have handed this in here, so nothing is worked out yet.</p></Section>;
  const most = Math.max(1, ...f.parts.map((p) => p.usual));
  return (
    <Section id={`ft-${n}`} title={title} hint={`From ${f.people} people. Half took longer than the usual time, half took less.`}>
      <p>The usual time is <strong>{howLong(f.usual)}</strong>.</p>
      {f.parts.length > 0 && (
        <>
          <Meters rows={f.parts.map((p) => ({ key: p.key, name: partName(p.key), share: p.usual / most, figure: howLong(p.usual) }))} />
          <AsTable caption={`${title}, usual time on each part`} head={["Part", "Usual time"]} rows={f.parts.map((p) => ({ key: p.key, cells: [partName(p.key), howLong(p.usual)] }))} />
        </>
      )}
      <h3>Much faster than usual</h3>
      {f.quick.length === 0 ? <p className="empty">Nobody took less than a third of the usual time.</p> : (
        <>
          <p className="hint">These people took less than a third of the usual time. Worth a call before relying on their answers.</p>
          <ul className="rows">
            {f.quick.map((q, i) => <li key={q.personId + i}><PersonLink id={q.personId} name={q.name} /><span className="row-meta">{[howLong(q.seconds), q.on && `handed in ${shortDate(q.on)}`].filter(Boolean).join(" · ")}</span></li>)}
          </ul>
        </>
      )}
    </Section>
  );
}
/** The link to this page, where it is useful. */
export const FormTimeLink = () => <a className="btn-line" href="/resiliency/time" onClick={onLink}>See time spent on forms</a>;
