import { useState } from "react";
import { api, errorText } from "../lib/api";
import { onLink } from "../lib/router";
import type { SinceData } from "../lib/tools-types";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";
import { PersonLink } from "./Section";

function when(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * "Since you were last here": what changed in Salesforce since this person's last visit to the app (their last
 * activity before this sign-in, or when they last pressed "Mark as seen"). One line on Home until it is opened: counts and a few names, each a link to the page with the details.
 */
export function SinceLastVisit() {
  const { data, err, reload, retry } = useData<SinceData>(() => api.since(), "since");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seenErr, setSeenErr] = useState<string | null>(null);

  const seen = async () => {
    setBusy(true);
    setSeenErr(null);
    try {
      await api.sinceSeen();
      reload();
    } catch (e) {
      setSeenErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const items = data ? data.items.filter((i) => i.count > 0) : [];
  const total = items.reduce((n, i) => n + i.count, 0);
  return (
    <section className="since" aria-labelledby="lastvisit-h">
      <h2 id="lastvisit-h" className="sr-only">Since you were last here</h2>
      {err && <LoadError err={err} retry={retry} />}
      {data && (
        <p className="since-line">
          <span>{items.length === 0 ? "Nothing new since you were last here." : <>New since you were last here: <strong>{total} thing{total === 1 ? "" : "s"}</strong></>}</span>
          {items.length > 0 && <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide them" : "See them"}</button>}
        </p>
      )}
      {data && open && items.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <p className="hint">
              {data.first ? "The last 24 hours (no earlier visit on record)." : data.capped ? "The last 30 days (your last visit was longer ago)." : `Since ${when(data.since)}.`}
            </p>
            <button type="button" className="link-btn see-all" onClick={() => void seen()} disabled={busy}>Mark as seen</button>
          </div>
          <ul className="since-list">
            {items.map((i) => (
              <li key={i.key}>
                <a href={i.href} onClick={onLink} className="since-link"><span className="since-count">{i.count}</span> <span className="since-label">{i.label}</span></a>
                {i.rows.length > 0 && (
                  <ul className="since-rows">
                    {i.rows.map((r, k) => (
                      <li key={k}><PersonLink id={r.personId} name={r.name} />{r.note && <span className="row-meta"> · {r.note}</span>}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {data.hidden.length > 0 && <p className="hint">Some counts are left out because your Salesforce access doesn&rsquo;t include them.</p>}
        </div>
      )}
      {seenErr && <p className="error" role="alert">{seenErr}</p>}
    </section>
  );
}
