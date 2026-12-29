import "../styles/registrations.css";
import { useState } from "react";
import { Adder } from "../components/events/PlanParts";
import { LoadError } from "../components/LoadError";
import { OpForm, type Field } from "../components/OpForm";
import { DueCell, REG_FIELDS, StandingTag, StateLinks } from "../components/RegistrationParts";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { shortDate, todayEt } from "../lib/format";
import { LINKS_READ, charityLinks, corporateLinks } from "../lib/reg-links";
import { REG_MAX as MAX, placeName, regHref, reviewLabel, type Filing, type FilingSave, type RegistrationDetail, type RegistrationSave } from "../lib/registrations";
import { regApi, regErrorText } from "../lib/registrations-api";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

const FILED: Field[] = [
  { name: "on", label: "Day it was filed", kind: "date", required: true },
  { name: "confirmation", label: "Confirmation or receipt", kind: "text", max: MAX.confirmation, hint: "The number the state gave, or how it was mailed." },
  { name: "standing", label: "Where it stands", kind: "select", options: [{ value: "waiting", label: "Filed, no answer yet" }, { value: "good", label: "Accepted: in good standing" }], required: true },
  { name: "due", label: "Next due date", kind: "date", hint: "Needed once it's accepted. While you wait, leave it empty to keep the date there now." },
  { name: "next", label: "Next step", kind: "text", max: MAX.next, hint: "This replaces the next step there now." },
];

/** One place: where it stands, what people filed, and the forms to keep it right. */
export function RegistrationPage({ id }: { id: string }) {
  const { data, err, retry } = useData(() => regApi.one(id), id, { text: regErrorText });
  // Only to link this place's other record. If it can't be read, the page is whole without it.
  const { data: all } = useData(regApi.list, "registrations", { text: regErrorText });
  const [now, setNow] = useState<RegistrationDetail | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const d = now ?? data;
  if (!d) return <><h1>State registration</h1>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const r = d.registration, corporate = r.kind === "corporate";
  const other = all?.registrations.find((x) => x.place === r.place && x.kind !== r.kind);
  const charity = charityLinks(r.place), corp = corporateLinks(r.place);
  const saved = (x: RegistrationDetail, words: string) => { setNow(x); setSaid(words); };
  const facts: [string, string | null][] = [
    ["Registration number", r.number], ["Fee", r.fee], ["How it is filed", r.how], ["Who signs", r.signers], ["CPA review or audit", reviewLabel(r.review)],
    ["Last filed", r.filedOn && shortDate(r.filedOn)], ["Confirmation or receipt", r.confirmation],
  ];
  return (
    <>
      <div className="page-head">
        <h1>{placeName(r.place)}</h1>
        <p className="fresh">{corporate ? "Corporate filing" : "Charity registration"}. Last changed {shortDate(r.changedOn)}{r.changedBy && ` by ${r.changedBy}`}.</p>
      </div>
      <Said text={said} />
      <Section id="stands" title="Where it stands">
        <p className="reg-top"><StandingTag s={r.standing} /> {r.due && "Due"} <DueCell r={r} today={d.today} /></p>
        <p className="reg-next"><strong>Next step:</strong> {r.next ?? (r.remind === "answer" ? "Ask if the state accepted it" : "None noted")}</p>
        <dl className="facts dates reg-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? "Not noted"}</dd></div>)}</dl>
        {r.notes && <><h3>Notes</h3><p className="reg-notes">{r.notes}</p></>}
        <Adder label="Change these">
          {(close) => (
            <OpForm key={r.changedOn} fields={REG_FIELDS} initial={r} submit="Save" red text={regErrorText}
              run={(b) => regApi.save({ ...(b as unknown as RegistrationSave), id: r.id, kind: r.kind, place: r.place, seen: r.changedOn })} onDone={(x) => { close(); saved(x, "Saved."); }} />
          )}
        </Adder>
      </Section>
      <Section id="links" title="Links for this state" hint={`The state's own pages, as they were on ${shortDate(LINKS_READ)}. They open in a new tab, and WCF's sign-ins are never kept here.`}>
        {(corporate ? [["Corporate report", corp], ["Charity registration", charity]] as const : [["Charity registration", charity], ["Corporate report", corp]] as const).map(([title, links]) =>
          links.length > 0 && <div key={title} className="reg-linkset"><h3>{title}</h3><StateLinks links={links} place={placeName(r.place)} /></div>)}
        {other && <div className="reg-linkset"><h3>On this list</h3><p><a className="go" href={regHref(other.id)} onClick={onLink}>{placeName(r.place)}: {corporate ? "charity registration" : "corporate filing"}</a></p></div>}
      </Section>
      <Section id="filings" title="What was filed" count={d.filings.length} hint="Record a filing after someone has signed, paid and sent it. Nothing goes to the state from here.">
        {d.filings.length === 0 ? <p className="empty">Nothing recorded yet.</p> : (
          <ul className="reg-filings">{d.filings.map((f) => <OneFiling key={f.id} f={f} id={r.id} onGone={(x) => saved(x, "That filing is off the record. Check that the standing and due date are still right.")} />)}</ul>
        )}
        <Adder label="Record a filing">
          {(close) => (
            <OpForm fields={FILED} initial={{ on: todayEt(), standing: "waiting" }} submit="Record it" red text={regErrorText}
              run={(b) => regApi.filed(r.id, b as unknown as FilingSave)} onDone={(x) => { close(); saved(x, "Recorded."); }} />
          )}
        </Adder>
      </Section>
    </>
  );
}

function OneFiling({ f, id, onGone }: { f: Filing; id: string; onGone: (x: RegistrationDetail) => void }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const drop = () => {
    setBusy(true);
    setErr(null);
    regApi.unfile(id, f.id).then(onGone).catch((e: unknown) => { setErr(regErrorText(e)); setBusy(false); });
  };
  return (
    <li>
      <p><strong>Filed {shortDate(f.on)}</strong>{f.confirmation && `, ${f.confirmation}`}</p>
      <p className="reg-sub">{[f.dueWas && `For the date ${shortDate(f.dueWas)}`, f.by && `recorded by ${f.by}`].filter(Boolean).join(", ")}</p>
      {!sure ? <button type="button" className="link-btn" onClick={() => setSure(true)}>Recorded by mistake<span className="sr-only">: the filing of {shortDate(f.on)}</span></button> : (
        <div className="reg-sure" role="group" aria-label="Take this filing off the record">
          <p>Take this filing off the record? Its receipt number goes with it.</p>
          <button type="button" className="btn-stop" disabled={busy} onClick={drop}>Take it off</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </li>
  );
}
