import { useId, useState } from "react";
import { api, errorText } from "../lib/api";
import { shortDate } from "../lib/format";
import { SCORE_MEASURES, type ScoresData } from "../lib/types";

/**
 * Assessment scores for the one person WCF has approved to view them (A.J.'s review, Dec 21 2026). Shown only when
 * Salesforce says this user holds that permission, loaded only when asked for, and every load is logged. Totals and
 * Salesforce's own category only: never the answers. No download, and the panel is left out when the page is printed.
 */
export function ScoresPanel({ personId }: { personId: string }) {
  const [data, setData] = useState<ScoresData | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();

  const show = () => {
    setBusy(true);
    setErr(null);
    api.scores(personId).then(setData).catch((e) => setErr(errorText(e))).finally(() => setBusy(false));
  };

  return (
    <section className="panel scores-panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Assessment scores</h2></div>
      <p className="hint">
        Only you can see these in the app. Scores only, no answers. Keep them inside WCF: there is no download, and they
        don&rsquo;t print. Each time you open them it is written to the app&rsquo;s activity log.
      </p>
      {!data && (
        <button type="button" className="btn-line" onClick={show} disabled={busy}>{busy ? "Loading…" : "Show scores"}</button>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {data && data.rows.length === 0 && <p className="empty">No assessments on file.</p>}
      {data && data.rows.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Assessment scores table" tabIndex={0}>
          <table className="scores">
            <caption className="sr-only">Assessment scores for {data.person.name}, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                {data.rows.map((r) => (
                  <th key={r.ref} scope="col">{r.wave || "Assessment"}<span className="muted small">{r.on ? shortDate(r.on) : r.ref}</span></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SCORE_MEASURES.filter(([key]) => data.rows.some((r) => r.measures[key])).map(([key, label, instrument]) => (
                <tr key={key}>
                  <th scope="row">{label}<span className="muted small">{instrument}</span></th>
                  {data.rows.map((r) => {
                    const v = r.measures[key];
                    return (
                      <td key={r.ref}>
                        {v?.value ?? "–"}
                        {v?.category && <span className="muted small">{v.category}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <button type="button" className="btn-line" onClick={() => setData(null)}>Hide scores</button>}
    </section>
  );
}
