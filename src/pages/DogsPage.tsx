import { useState } from "react";
import { api } from "../lib/api";
import { heatNow, nextHeat, type DogRow } from "../lib/dog-health";
import { todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { FirstRows } from "../components/FirstRows";
import { HeatKey, HeatMonths, HeatStrip, heatWords } from "../components/HeatForm";
import { PageTabs } from "../components/PageTabs";
import { PersonLink, Section } from "../components/Section";

/** Every dog in Salesforce, and when each female was or may be in heat. A dog's name opens its own page. */
export function DogsPage({ tab }: { tab: "list" | "heat" }) {
  const { data: d, err, retry } = useData(api.dogs, "dogs");
  return (
    <>
      <div className="page-head">
        <h1>Dogs</h1>
        <p className="fresh">Every dog on record, with its handler, heats, papers and family.</p>
      </div>
      <PageTabs label="Dogs" tabs={[
        { href: "/service-dog/dogs", label: "All dogs", on: tab === "list" },
        { href: "/service-dog/dogs?tab=heat", label: "Heat calendar", on: tab === "heat" },
      ]} />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (tab === "heat" ? <Heats dogs={d.dogs} /> : <All dogs={d.dogs} />)}
    </>
  );
}

const DogLink = ({ d }: { d: { id: string; name: string } }) => <a className="go" href={`/service-dog/dogs/${d.id}`} onClick={onLink}>{d.name}</a>;

function All({ dogs }: { dogs: DogRow[] }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const statuses = [...new Set(dogs.flatMap((d) => d.status ?? []))].sort();
  const t = text.trim().toLowerCase();
  const rows = dogs.filter((d) => (!status || d.status === status) && (!t || [d.name, d.handlerName, d.litter].some((x) => x?.toLowerCase().split(/\s+/).some((w) => w.startsWith(t)) || x?.toLowerCase().startsWith(t))));
  return (
    <Section id="dogs" title="All dogs" count={rows.length}>
      <div className="search-row">
        <div className="field">
          <label htmlFor="dog-find">Find a dog, handler or litter</label>
          <input id="dog-find" type="search" autoComplete="off" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="dog-status">Status</label>
          <select id="dog-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            {statuses.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      {rows.length === 0 ? <p className="empty">{dogs.length ? "No dog matches that." : "No dogs on record yet."}</p> : (
        <FirstRows key={`${t}-${status}`} rows={rows} what="dogs">
          {(shown) => (
            <table className="dtable">
              <caption className="sr-only">Dogs</caption>
              <thead><tr><th scope="col">Dog</th><th scope="col">Sex</th><th scope="col">Status</th><th scope="col">Handler</th><th scope="col">Litter</th></tr></thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id}>
                    <td data-label="Dog"><strong><DogLink d={d} /></strong></td>
                    <td data-label="Sex">{d.sex ?? "Not recorded"}</td>
                    <td data-label="Status">{d.status ?? "Not recorded"}</td>
                    <td data-label="Handler">{d.handlerName ? <PersonLink id={d.handlerId} name={d.handlerName} /> : "None"}</td>
                    <td data-label="Litter">{d.litter ?? "Not recorded"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </FirstRows>
      )}
    </Section>
  );
}

/** In heat first, then expected about now, then past the estimate with nothing marked, then by the date expected. */
const ORDER = { in: 0, soon: 1, past: 2, later: 3, none: 4 };

function Heats({ dogs }: { dogs: DogRow[] }) {
  const today = todayEt();
  const females = dogs.filter((d) => d.sex !== "Male");
  const rows = females.filter((d) => d.heats.length).map((d) => {
    const days = d.heats.map((h) => h.on);
    return { d, days, state: heatNow(days, today).state, next: nextHeat(days)?.span.day ?? "" };
  }).sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.next.localeCompare(b.next));
  const none = females.filter((d) => !d.heats.length);
  return (
    <>
      <Section id="heat" title="Heat calendar" count={rows.length} hint="From the first signs handlers and staff mark. Expected dates are estimates, not a vet's advice. Open a dog to see how its date was worked out.">
        {rows.length === 0 ? <p className="empty">No heat is marked yet.</p> : (
          <>
            <div className="heat-months-row"><span /><HeatMonths /></div>
            <ul className="heat-rows">
              {rows.map(({ d, days, state }) => (
                <li key={d.id}>
                  <div>
                    <p><strong><DogLink d={d} /></strong>{state === "in" && <> <span className="tag">In heat</span></>}{d.heats.some((h) => !h.seen) && <> <span className="tag">New</span></>}</p>
                    <p className="sent-meta">{heatWords(days, today)}</p>
                  </div>
                  <HeatStrip days={days} />
                </li>
              ))}
            </ul>
            <HeatKey />
          </>
        )}
      </Section>
      {none.length > 0 && (
        <Section id="none" title="No heat marked" count={none.length} fold="Female dogs, and any with no sex recorded.">
          <FirstRows rows={none} what="dogs">
            {(shown) => <ul className="sent">{shown.map((d) => <li key={d.id}><DogLink d={d} />{d.status && <span className="sent-meta"> · {d.status}</span>}</li>)}</ul>}
          </FirstRows>
        </Section>
      )}
    </>
  );
}
