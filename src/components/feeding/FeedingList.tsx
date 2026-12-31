import { useState } from "react";
import { api } from "../../lib/api";
import { NEED_WORDS, byNeed, needs, type FeedingRow } from "../../lib/feeding";
import { shortDate, todayEt } from "../../lib/format";
import { onLink } from "../../lib/router";
import { useData } from "../../lib/useData";
import { Filter } from "../Filter";
import { LoadError } from "../LoadError";
import { PersonLink, Section } from "../Section";

/** Where each dog's feeding plan stands, what needs a look first. A dog's button opens its plan. */
export function FeedingList() {
  const { data, err, retry } = useData(api.dogFeedings, "dog-feedings");
  const [all, setAll] = useState(false);
  if (err) return <LoadError err={err} retry={retry} />;
  if (!data) return <p className="empty">Loading…</p>;
  const today = todayEt(), rows = byNeed(data.rows, today).map((r) => ({ r, need: needs(r, today) })), look = rows.filter((x) => x.need.length), shown = all ? rows : look;
  return (
    <Section id="feeding" title={all ? "Feeding plans" : "Feeding plans that need a look"} count={shown.length} hint="Every dog with a handler, and every dog in WCF’s care that has a plan. Nothing logged isn’t a sign that something is wrong: it’s a reason to say hello.">
      <Filter label="Show">
        <button type="button" className="chip" aria-pressed={!all} onClick={() => setAll(false)}>Needs a look ({look.length})</button>
        <button type="button" className="chip" aria-pressed={all} onClick={() => setAll(true)}>All ({rows.length})</button>
      </Filter>
      {shown.length === 0 ? <p className="empty">{rows.length ? "Nothing needs a look." : "No dog has a handler or a feeding plan yet."}</p> : (
        <table className="dtable">
          <caption className="sr-only">Feeding plans</caption>
          <thead><tr><th scope="col">Dog</th><th scope="col">Handler</th><th scope="col">Where it stands</th><th scope="col">Plan since</th><th scope="col">Last logged</th><th scope="col">Last weighed</th></tr></thead>
          <tbody>
            {shown.map(({ r, need }) => (
              <tr key={`${r.dogId}-${r.handlerId}`}>
                <td data-label="Dog"><a className="go feed-dog" href={`/service-dog/dogs/${r.dogId}/feeding?tab=plan`} onClick={onLink}>{r.dog}</a></td>
                <td data-label="Handler">{r.handler ? <PersonLink id={r.handlerId} name={r.handler} /> : "WCF’s care"}</td>
                <td data-label="Where it stands"><Stands r={r} need={need} /></td>
                <td data-label="Plan since">{r.startsOn ? shortDate(r.startsOn) : "None"}</td>
                <td data-label="Last logged">{r.loggedOn ? shortDate(r.loggedOn) : r.startsOn ? "Not in 90 days" : "None"}</td>
                <td data-label="Last weighed">{r.weighedOn ? shortDate(r.weighedOn) : r.startsOn ? "Not in 90 days" : "None"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
function Stands({ r, need }: { r: FeedingRow; need: ReturnType<typeof needs> }) {
  if (!need.length) return <>{r.state === "Reviewed" ? "Looked at by WCF" : "Nobody at WCF has looked at it"}</>;
  return <><strong>{NEED_WORDS[need[0]]}</strong>{need[0] === "asked" && r.askedOn && <> on {shortDate(r.askedOn)}</>}{need.length > 1 && <span className="feed-sub">{need.slice(1).map((n) => NEED_WORDS[n]).join(", ")}</span>}{r.own && <span className="feed-sub">Your own dog: someone else looks at it</span>}</>;
}
