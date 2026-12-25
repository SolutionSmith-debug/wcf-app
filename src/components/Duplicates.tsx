import "../styles/merge.css";
import { useId } from "react";
import { api } from "../lib/api";
import { fullDay, shortDate } from "../lib/format";
import { STATE_LABEL, WHY_LABEL } from "../lib/merge";
import { mergeText } from "../lib/refusals";
import { onLink } from "../lib/router";
import { standingWords } from "../lib/standing";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";

/**
 * Other records that may be the same person, on the person page: what matches, and a link to see the two side by side.
 * Records from the October 2026 import that only share the name are counted, not listed (many people share a name).
 */
export function Duplicates({ personId }: { personId: string }) {
  const { data: d, err, retry } = useData(() => api.mergePerson(personId), personId, { text: mergeText });
  const id = useId();
  // Salesforce's search takes a second or two. The panel comes only when there is something to settle, or the check failed.
  if (!err && (!d || (d.matches.length === 0 && d.merges.length === 0 && d.more === 0))) return null;
  const open = new Set(["waiting", "approved", "board"]);
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Possible duplicates{d && d.matches.length > 0 && <span className="head-count"> ({d.matches.length + d.more})</span>}</h2></div>
      {err && <LoadError err={err} retry={retry} />}
      {d && d.merges.length > 0 && (
        <ul className="rows dup-rows">
          {d.merges.map((m) => (
            <li key={m.id}>
              <span className="work-name">{open.has(m.state) ? "Merge asked for" : m.state === "merged" ? "Merged" : "Merge undone"}: {m.otherName}</span>
              <span className="row-meta">{shortDate(m.on)}{m.state === "merged" ? " · everything from that record is here now" : ""}</span>
              <span className={`status${m.state === "approved" ? " is-open" : ""}`}>{STATE_LABEL[m.state]}</span>
              <a className="btn-line rec" href={`/merge/${m.id}`} onClick={onLink}>Open<span className="sr-only"> the merge with {m.otherName}</span></a>
            </li>
          ))}
        </ul>
      )}
      {d && d.matches.length > 0 && (
        <ul className="rows dup-rows">
          {d.matches.map((m) => (
            <li key={m.id}>
              <span className="work-name">{m.name}</span>
              <span className="row-meta">{[m.email, m.phone, m.city, m.status && standingWords(m.status)].filter(Boolean).join(" · ") || "No contact details"}</span>
              <span className="row-meta">Added {fullDay(m.added)}{m.imported ? ", October 2026 import" : m.source ? `, ${m.source}` : ""}</span>
              <span className="tags">{m.why.map((w) => <span key={w} className="tag">{WHY_LABEL[w]}</span>)}</span>
              <a className="btn-line rec" href={`/merge/${personId}/${m.id}`} onClick={onLink}>Compare<span className="sr-only"> with {m.name}</span></a>
            </li>
          ))}
        </ul>
      )}
      {d && d.more > 0 && <p className="hint">{d.more} more not listed. Settle these first.</p>}
      {d && d.lookalikes > 0 && <p className="hint">{d.lookalikes === 1 ? "1 record" : `${d.lookalikes} records`} from the October 2026 import {d.lookalikes === 1 ? "shares" : "share"} the name and nothing else, so {d.lookalikes === 1 ? "it isn’t" : "they aren’t"} listed here.</p>}
    </section>
  );
}
