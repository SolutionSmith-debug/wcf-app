import { useId, useState } from "react";
import { api, errorText } from "../lib/api";
import { shortDate } from "../lib/format";
import { type ScoreRow, type ScoresData } from "../lib/types";
import { AREAS, gainText, score } from "../lib/progress";
import { ScoresTable } from "./ScoresTable";
import { LineChart, domainFor } from "./charts/LineChart";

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
      {data && data.rows.length > 1 && <ScoreLines rows={data.rows} />}
      {data && data.rows.length > 0 && <ScoresTable rows={data.rows} name={data.person.name} />}
      {data && <button type="button" className="btn-line" onClick={() => setData(null)}>Hide scores</button>}
    </section>
  );
}

/**
 * One small line per measure, oldest check-in first and better always up, for measures with two or more scores. The
 * same totals as the table below it, for the same one person; "better" says only which way a total moved.
 */
function ScoreLines({ rows }: { rows: ScoreRow[] }) {
  const old = [...rows].reverse();
  return (
    <ul className="score-lines">
      {AREAS.map((a) => {
        const marks = old.flatMap((r) => { const v = r.measures[a.key]?.value; return typeof v === "number" ? [{ r, v }] : []; });
        if (marks.length < 2) return null;
        const values = marks.map((m) => m.v), first = values[0], last = values[values.length - 1], p = 10 ** Math.max(a.digits, 0);
        const move = gainText(a, Math.round((a.higherIsBetter ? last - first : first - last) * p) / p || 0);
        return (
          <li key={a.key}>
            <h3>{a.label}</h3>
            <p><b>{move}</b> <span className="muted">{score(a, first)} {"\u2192"} {score(a, last)}</span></p>
            <LineChart size="small" openFirst flip={!a.higherIsBetter} domain={domainFor(values, { limits: [a.min, a.max], least: 1 / p })} format={(v) => score(a, v).replace(/\.0$/, "")}
              places={marks.map(({ r }) => ({ key: r.ref, long: `${r.wave || "Assessment"}${r.on ? `, ${shortDate(r.on)}` : ""}`, short: r.wave }))}
              series={[{ key: "s", name: a.label, look: "main", values }]} tip={(i) => <span className="tip-main">{score(a, values[i])}</span>}
              summary={`${a.label}: ${marks.map(({ r, v }) => `${score(a, v)} at ${r.wave || "a check-in"}`).join(", ")}. ${a.higherIsBetter ? "Higher" : "Lower"} is better.`} />
          </li>
        );
      })}
    </ul>
  );
}
