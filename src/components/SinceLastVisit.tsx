import { useState } from "react";
import { api, errorText } from "../lib/api";
import { onLink } from "../lib/router";
import type { SinceData } from "../lib/tools-types";
import { useData } from "../lib/useData";
import { PersonLink } from "./Section";

function when(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * "Since you were last here": what changed in Salesforce since this person's last visit to the app (their last
 * activity before this sign-in, or when they last pressed "Mark as seen"). Counts and a few names; each links to the page with the details.
 */
export function SinceLastVisit() {
  const { data, err, reload } = useData<SinceData>(() => api.since(), "since");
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
  return (
    <section className="panel since" aria-labelledby="lastvisit-h">
      <div className="panel-head">
        <h2 id="lastvisit-h">Since you were last here</h2>
        {data && items.length > 0 && (
          <button type="button" className="link-btn see-all" onClick={() => void seen()} disabled={busy}>Mark as seen</button>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!data && !err && <p className="empty">Loading…</p>}
      {data && (
        <>
          <p className="hint">
            {data.first ? "The last 24 hours (no earlier visit on record)." : data.capped ? "The last 30 days (your last visit was longer ago)." : `Since ${when(data.since)}.`}
          </p>
          {items.length === 0 ? <p className="empty">Nothing new since then.</p> : (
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
          )}
          {data.hidden.length > 0 && <p className="hint">Some counts are left out because your Salesforce access doesn&rsquo;t include them.</p>}
        </>
      )}
      {seenErr && <p className="error" role="alert">{seenErr}</p>}
    </section>
  );
}
