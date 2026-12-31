import { useState } from "react";
import { api } from "../lib/api";
import { heatNow, nextHeat, type DogRow } from "../lib/dog-health";
import { shortDate, todayEt } from "../lib/format";
import { outside } from "../lib/labs";
import { onLink, type DogsTab } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { DogFood } from "../components/DogFood";
import { DogHandbook } from "../components/DogHandbook";
import { FeedingList } from "../components/feeding/FeedingList";
import { FoodLibrary } from "../components/feeding/FoodLibrary";
import { FamilyTrees } from "../components/FamilyTrees";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { HeatKey, HeatMonths, HeatStrip, heatWords } from "../components/HeatForm";
import { PageTabs } from "../components/PageTabs";
import { PersonLink, Section } from "../components/Section";

/** Every dog in Salesforce, and when each female was or may be in heat. A dog's name opens its own page. */
export function DogsPage({ tab }: { tab: DogsTab }) {
  return (
    <>
      <div className="page-head">
        <h1>Dogs</h1>
        <p className="fresh">Every dog on record, with its handler, heats, papers and family.</p>
      </div>
      <PageTabs label="Dogs" tabs={[
        { href: "/service-dog/dogs", label: "All dogs", on: tab === "list" },
        { href: "/service-dog/dogs?tab=family", label: "Family tree", on: tab === "family" },
        { href: "/service-dog/dogs?tab=heat", label: "Heat calendar", on: tab === "heat" },
        { href: "/service-dog/dogs?tab=labs", label: "Lab results", on: tab === "labs" },
        { href: "/service-dog/dogs?tab=feeding", label: "Feeding plans", on: tab === "feeding" },
        { href: "/service-dog/dogs?tab=foods", label: "Food library", on: tab === "foods" },
        { href: "/service-dog/dogs?tab=handbook", label: "Nutrition handbook", on: tab === "handbook" },
        { href: "/service-dog/dogs?tab=food", label: "Food guide", on: tab === "food" },
      ]} />
      {tab === "labs" ? <Labs /> : tab === "feeding" ? <FeedingList /> : tab === "foods" ? <FoodLibrary /> : tab === "handbook" || tab === "food" ? <Feeding guide={tab === "food"} /> : <DogLists tab={tab} />}
    </>
  );
}

/** WCF's nutrition handbook, or the food guide. The guide leaves its ages out where the handbook has them. */
function Feeding({ guide }: { guide: boolean }) {
  const { data, err, retry } = useData(api.dogHandbook, "dog-handbook");
  if (guide) return data || err ? <DogFood lookUp={api.dogFood} staff ages={!data?.book} /> : <p className="empty">Loading…</p>;
  if (err) return <LoadError err={err} retry={retry} />;
  return data ? <DogHandbook data={data} from="/api/dogs/handbook" /> : <p className="empty">Loading…</p>;
}

function DogLists({ tab }: { tab: "list" | "family" | "heat" }) {
  const { data: d, err, retry } = useData(api.dogs, "dogs");
  if (err) return <LoadError err={err} retry={retry} />;
  if (!d) return <p className="empty">Loading…</p>;
  if (tab === "family") return <FamilyTrees dogs={d.dogs} />;
  return tab === "heat" ? <Heats dogs={d.dogs} /> : <All dogs={d.dogs} />;
}

/** The latest papers of every dog. The numbers say how many results sit outside the paper's own range; a dog's page has the lines. */
function Labs() {
  const { data, err, retry } = useData(api.dogLabs, "dog-labs");
  const [only, setOnly] = useState(false);
  if (err) return <LoadError err={err} retry={retry} />;
  if (!data) return <p className="empty">Loading…</p>;
  const all = data.rows.map((r) => ({ ...r, out: outside(r.lines) })), rows = only ? all.filter((r) => r.out.length) : all;
  return (
    <Section id="labs" title="Lab results" count={rows.length} hint="Every lab paper with its results filled in, newest first. Outside means outside the range printed on that paper. It isn't a diagnosis.">
      {all.length > 0 && (
        <Filter label="Show">
          <button type="button" className="chip" aria-pressed={!only} onClick={() => setOnly(false)}>All papers</button>
          <button type="button" className="chip" aria-pressed={only} onClick={() => setOnly(true)}>With results outside the range</button>
        </Filter>
      )}
      {rows.length === 0 ? <p className="empty">{all.length ? "None are outside the range on their paper." : "No lab results are filled in yet."}</p> : (
        <FirstRows key={String(only)} rows={rows} what="papers">
          {(shown) => (
            <table className="dtable">
              <caption className="sr-only">Lab papers</caption>
              <thead><tr><th scope="col">Dog</th><th scope="col">Date</th><th scope="col">Tests</th><th scope="col">Outside the range</th><th scope="col">Sent by</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Dog"><a className="go" href={`/service-dog/dogs/${r.dogId}#labs`} onClick={onLink}>{r.dogName}</a></td>
                    <td data-label="Date">{r.date ? shortDate(r.date) : "No date"}</td>
                    <td data-label="Tests">{r.lines.length}</td>
                    <td data-label="Outside the range">{r.out.length ? <strong>{r.out.length}: {r.out.slice(0, 3).map((l) => l.test).join(", ")}{r.out.length > 3 && ` and ${r.out.length - 3} more`}</strong> : "None"}</td>
                    <td data-label="Sent by">{r.handlerName ?? "Not recorded"}</td>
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
