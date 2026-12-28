import type { ReactNode } from "react";
import { markerRows, type DogDna, type FamilyDna } from "../lib/dog-dna";
import { shortDate } from "../lib/format";
import { FirstRows } from "./FirstRows";
import "../styles/labs.css";

/**
 * What a dog's DNA report says: its breeds, health markers and inbreeding figure. family: the parents' reports beside it, on the staff
 * page only. The lab's words stand as printed, and nothing here says what a marker means.
 */
export function DnaReport({ d, family, name }: { d: DogDna; family?: FamilyDna; name?: string }) {
  const rows = markerRows(d.markers, family?.sire ?? null, family?.dam ?? null);
  return (
    <>
      <p className="sent-meta">{[d.lab, d.testedOn && shortDate(d.testedOn), d.staff?.reportNumber && `Report ${d.staff.reportNumber}`].filter(Boolean).join(" · ") || "No lab or date given."}</p>
      {d.breeds.length > 0 && (
        <>
          <h3>Breeds</h3>
          <ul className="breeds">
            {d.breeds.map((b, i) => <li key={`${b.name}-${i}`}><span>{b.name}</span><strong>{b.percent}%</strong><span className="breed-bar" aria-hidden="true"><i style={{ width: `${b.percent}%` }} /></span></li>)}
          </ul>
        </>
      )}
      {d.inbreeding !== null && <p><strong>Inbreeding on the report: {d.inbreeding}%</strong></p>}
      {rows.length > 0 && <Markers rows={rows} sire={!!family?.sire} dam={!!family?.dam} name={name} />}
      <p className="hint">These are the lab&rsquo;s words. Ask a vet what a marker means for this dog.</p>
    </>
  );
}

function Markers({ rows, sire, dam, name }: { rows: ReturnType<typeof markerRows>; sire: boolean; dam: boolean; name?: string }) {
  const cell = (label: string, x: string | null): ReactNode => <td data-label={label}>{x === null ? "Not on the report" : x === "Clear" || x === "No result" ? x : <strong>{x}</strong>}</td>;
  return (
    <>
      <h3>Health markers</h3>
      <FirstRows rows={rows} what="markers">
        {(shown) => (
          <table className="dtable">
            <caption className="sr-only">Health markers{sire || dam ? ", with the parents' own reports" : ""}</caption>
            <thead><tr><th scope="col">Marker</th><th scope="col">{name ?? "Result"}</th>{sire && <th scope="col">Father</th>}{dam && <th scope="col">Mother</th>}</tr></thead>
            <tbody>{shown.map((r) => <tr key={r.name}><td data-label="Marker">{r.name}</td>{cell(name ?? "Result", r.own)}{sire && cell("Father", r.sire)}{dam && cell("Mother", r.dam)}</tr>)}</tbody>
          </table>
        )}
      </FirstRows>
    </>
  );
}
