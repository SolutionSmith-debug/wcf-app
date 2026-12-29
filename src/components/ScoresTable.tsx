import { shortDate } from "../lib/format";
import { SCORE_MEASURES, type ScoreRow } from "../lib/types";

/** Salesforce keeps some categories as one word ("MeetsPTSDCriteria"). */
const spaced = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2");
/** What staff call a check-in: Salesforce's name, but "Intake" for its "Baseline". */
const waveName = (wave: string) => (wave === "Baseline" ? "Intake" : wave || "Assessment");

/** One person's totals, a column for each check-in, newest first. Never an answer. */
export function ScoresTable({ rows, name }: { rows: ScoreRow[]; name: string }) {
  return (
    <div className="table-scroll" role="region" aria-label={`Scores for ${name}`} tabIndex={0}>
      <table className="scores">
        <caption className="sr-only">Scores for {name}, newest first</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            {rows.map((r) => <th key={r.ref} scope="col">{waveName(r.wave)}<span className="muted small">{r.on ? shortDate(r.on) : r.ref}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {SCORE_MEASURES.filter(([key]) => rows.some((r) => r.measures[key])).map(([key, label, instrument]) => (
            <tr key={key}>
              <th scope="row">{label}<span className="muted small">{instrument}</span></th>
              {rows.map((r) => {
                const v = r.measures[key];
                return <td key={r.ref}>{v?.value ?? "–"}{v?.category && <span className="muted small">{spaced(v.category)}</span>}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
