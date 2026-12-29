import "../styles/registrations.css";
import { useState } from "react";
import { Adder } from "../components/events/PlanParts";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { LoadError } from "../components/LoadError";
import { OpForm } from "../components/OpForm";
import { PageTabs } from "../components/PageTabs";
import { REG_FIELDS, REG_NEW, DueCell, StandingTag } from "../components/RegistrationParts";
import { RegMap } from "../components/RegMap";
import { Section } from "../components/Section";
import { shortDate, timeOfDay } from "../lib/format";
import {
  REG_VIEWS, byNeed, isLate, placeName, regHref, reviewLabel, viewOf, type RegKind, type RegView, type Registration, type RegistrationSave,
} from "../lib/registrations";
import { regApi, regErrorText } from "../lib/registrations-api";
import { navigate, onLink } from "../lib/router";
import { useData } from "../lib/useData";

const WORDS: Record<RegKind, { title: string; hint: string }> = {
  charity: { title: "Charity registrations", hint: "Most states want a charity to register before it asks people there for gifts." },
  corporate: { title: "Corporate filings", hint: "Reports that keep the corporation itself in good standing. They are separate from charity registration." },
};

/** Every place where WCF is registered, or files a corporate report (Seth, Dec 28 2026). Super admins only. */
export function RegistrationsPage({ kind }: { kind: RegKind }) {
  const { data: d, err, reload, retry } = useData(regApi.list, "registrations", { keep: true, text: regErrorText });
  const of = (k: RegKind) => d?.registrations.filter((r) => r.kind === k) ?? [];
  const tab = (k: RegKind, href: string) => ({ href, label: `${WORDS[k].title}${d ? ` (${of(k).length})` : ""}`, on: kind === k });
  return (
    <>
      <div className="page-head">
        <h1>State registrations</h1>
        <p className="fresh">
          What WCF filed, and what is due next. This page only keeps the record: people sign, pay and file. {d && <>Updated {timeOfDay(new Date().toISOString())}. </>}
          <button type="button" className="link-btn" onClick={reload}>Refresh</button>
        </p>
      </div>
      <PageTabs label="State registrations" tabs={[tab("charity", "/state-registrations"), tab("corporate", "/state-registrations?tab=corporate")]} />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && <Places key={kind} kind={kind} rows={of(kind)} today={d.today} />}
    </>
  );
}

function Places({ kind, rows, today }: { kind: RegKind; rows: Registration[]; today: string }) {
  const [view, setView] = useState<RegView>("all");
  const [text, setText] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const t = text.trim().toLowerCase();
  const inView = (v: RegView) => rows.filter((r) => v === "all" || viewOf(r) === v);
  const shown = inView(view).filter((r) => !t || r.place.toLowerCase() === t || placeName(r.place).toLowerCase().split(" ").some((w) => w.startsWith(t)) || placeName(r.place).toLowerCase().startsWith(t)).sort(byNeed);
  // What needs someone is never folded away.
  const now = shown.filter((r) => viewOf(r) === "now"), rest = shown.filter((r) => viewOf(r) !== "now");
  const late = rows.filter((r) => isLate(r, today)).length;
  return (
    <>
      {kind === "charity" && rows.length > 0 && (
        <Section id="map" title="The map" hint="The number is the days left until a state's date. Press a state to open it.">
          <RegMap rows={rows} today={today} onAdd={setAdding} />
        </Section>
      )}
      <Section id="places" title={WORDS[kind].title} count={shown.length} hint={WORDS[kind].hint}>
        {late > 0 && <p className="reg-late">{late} {late === 1 ? "date has" : "dates have"} passed. {late === 1 ? "It stays" : "They stay"} at the top until someone settles {late === 1 ? "it" : "them"}.</p>}
        <Filter label="Show" wrap>
          {REG_VIEWS.filter((v) => v.key === "all" || inView(v.key).length > 0).map((v) => (
            <button key={v.key} type="button" className="chip" aria-pressed={v.key === view} onClick={() => setView(v.key)}>{v.label} ({inView(v.key).length})</button>
          ))}
        </Filter>
        <div className="field reg-find">
          <label htmlFor="reg-find">Find a place</label>
          <input id="reg-find" type="search" autoComplete="off" maxLength={40} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        {shown.length === 0 ? <p className="empty">{rows.length ? "No place matches that." : "Nothing is on this list yet."}</p> : (
          <>
            {now.length > 0 && <><h3>Needs someone ({now.length})</h3><Table rows={now} today={today} caption="Places that need someone" /></>}
            {rest.length > 0 && (
              <>
                {now.length > 0 && <h3>The rest ({rest.length})</h3>}
                <FirstRows key={`${view}-${t}`} rows={rest} what="places">{(some) => <Table rows={some} today={today} caption="The other places" />}</FirstRows>
              </>
            )}
          </>
        )}
      </Section>
      <Section id="add" title="Add a place" fold="For a state that isn't on this list yet.">
        <Adder label="Add a place">
          {() => (
            <OpForm key={adding} fields={[...REG_NEW, ...REG_FIELDS]} initial={{ place: adding ?? "", standing: "none" }} submit="Add it" red text={regErrorText}
              run={(b) => regApi.save({ ...(b as unknown as RegistrationSave), id: null, kind, seen: null })} onDone={(x) => navigate(regHref(x.registration.id))} />
          )}
        </Adder>
      </Section>
    </>
  );
}

function Table({ rows, today, caption }: { rows: Registration[]; today: string; caption: string }) {
  return (
    <table className="dtable reg-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr><th scope="col">Place</th><th scope="col">Standing</th><th scope="col">Due</th><th scope="col">Next step</th><th scope="col">Fee and how</th><th scope="col">Who signs</th><th scope="col">CPA review</th><th scope="col">Last filed</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td data-label="Place"><a className="go" href={regHref(r.id)} onClick={onLink}>{placeName(r.place)}</a></td>
            <td data-label="Standing"><StandingTag s={r.standing} /></td>
            <td data-label="Due"><DueCell r={r} today={today} /></td>
            <td data-label="Next step">{r.next ?? (r.remind === "answer" ? "Ask if the state accepted it" : <None />)}</td>
            <td data-label="Fee and how">{[r.fee, r.how].filter(Boolean).join(". ") || <None />}</td>
            <td data-label="Who signs">{r.signers ?? <None />}</td>
            <td data-label="CPA review">{reviewLabel(r.review)}</td>
            <td data-label="Last filed">{r.filedOn ? <>{shortDate(r.filedOn)}{r.confirmation && <span className="reg-sub">{r.confirmation}</span>}</> : <None />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const None = () => <span className="muted">None noted</span>;
