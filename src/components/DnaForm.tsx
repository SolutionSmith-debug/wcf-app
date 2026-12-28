import { useId, useState, type FormEvent } from "react";
import {
  BREEDS_MAX, DNA_TEXT_MAX, MARKERS_MAX, MARKER_RESULTS, PARENT_ANSWERS, REPORT_NUMBER_MAX, dnaProblem,
  type DnaInput, type DogDna, type MarkerResult, type ParentAnswer,
} from "../lib/dog-dna";
import { todayEt } from "../lib/format";
import { plainNumber } from "../lib/labs";
import "../styles/labs.css";

const pct = (s: string): number | null => { const n = plainNumber(s.replace("%", "")); return n !== null && n >= 0 && n <= 100 ? n : null; };

/** Staff type in what a DNA report says. The whole report is saved each time. */
export function DnaForm({ was, dog, father, mother, busy, onSave, onCancel }: { was: DogDna | null; dog: string; father: string | null; mother: string | null; busy: boolean; onSave: (v: DnaInput) => void; onCancel: () => void }) {
  const id = useId();
  const [v, setV] = useState({
    testedOn: was?.testedOn ?? "", lab: was?.lab ?? "", reportNumber: was?.staff?.reportNumber ?? "", inbreeding: was?.inbreeding == null ? "" : String(was.inbreeding),
    father: was?.staff?.father ?? ("Not tested" as ParentAnswer), mother: was?.staff?.mother ?? ("Not tested" as ParentAnswer),
  });
  const [breeds, setBreeds] = useState(() => (was?.breeds.length ? was.breeds.map((b) => ({ name: b.name, percent: String(b.percent) })) : [{ name: "", percent: "" }]));
  const [markers, setMarkers] = useState<{ name: string; result: MarkerResult | "" }[]>(() => (was?.markers.length ? was.markers : [{ name: "", result: "" }]));
  const [problem, setProblem] = useState<string | null>(null);
  const put = (x: Partial<typeof v>) => setV({ ...v, ...x });

  const save = (e: FormEvent) => {
    e.preventDefault();
    const b = breeds.filter((x) => x.name.trim() || x.percent.trim()).map((x) => ({ name: x.name.trim(), percent: pct(x.percent.trim()) }));
    const m = markers.filter((x) => x.name.trim() || x.result).map((x) => ({ name: x.name.trim(), result: x.result }));
    const inbreeding = v.inbreeding.trim() ? pct(v.inbreeding.trim()) : null;
    const bad = b.some((x) => !x.name || x.percent === null) ? "Each breed needs a name and a percent from 0 to 100."
      : m.some((x) => !x.name || !x.result) ? "Each health marker needs a name and a result."
      : [...b, ...m].some((x) => x.name.includes("|")) ? "A name can't have the | sign in it."
      : v.inbreeding.trim() && inbreeding === null ? "Inbreeding is a percent from 0 to 100."
      : null;
    const input: DnaInput = {
      testedOn: v.testedOn || null, lab: v.lab.trim() || null, reportNumber: v.reportNumber.trim() || null, inbreeding, father: v.father, mother: v.mother,
      breeds: b as DnaInput["breeds"], markers: m as DnaInput["markers"],
    };
    const wrong = bad ?? dnaProblem(input);
    setProblem(wrong);
    if (!wrong) onSave(input);
  };
  const parent = (k: "father" | "mother", label: string, name: string | null) => (
    <div className="field">
      <label htmlFor={`${id}-${k}`}>{label}{name ? `, ${name} on record` : ", not on record"}</label>
      <select id={`${id}-${k}`} value={v[k]} onChange={(e) => put({ [k]: e.target.value as ParentAnswer })}>{PARENT_ANSWERS.map((a) => <option key={a}>{a}</option>)}</select>
    </div>
  );
  return (
    <form className="stack" aria-label={`DNA report for ${dog}`} onSubmit={save}>
      <div className="field"><label htmlFor={`${id}-on`}>Date on the report</label><input id={`${id}-on`} type="date" max={todayEt()} value={v.testedOn} onChange={(e) => put({ testedOn: e.target.value })} /></div>
      <div className="field"><label htmlFor={`${id}-lab`}>Lab</label><input id={`${id}-lab`} type="text" maxLength={DNA_TEXT_MAX} autoComplete="off" value={v.lab} onChange={(e) => put({ lab: e.target.value })} /></div>
      <div className="field"><label htmlFor={`${id}-no`}>Report number</label><input id={`${id}-no`} type="text" maxLength={REPORT_NUMBER_MAX} autoComplete="off" value={v.reportNumber} onChange={(e) => put({ reportNumber: e.target.value })} /></div>
      <fieldset className="signs">
        <legend>Breeds</legend>
        <ul className="dna-rows">
          {breeds.map((b, i) => (
            <li key={i}>
              <div className="field"><label htmlFor={`${id}-b${i}`}>Breed<span className="sr-only"> {i + 1}</span></label><input id={`${id}-b${i}`} type="text" maxLength={DNA_TEXT_MAX} autoComplete="off" value={b.name} onChange={(e) => setBreeds(breeds.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)))} /></div>
              <div className="field"><label htmlFor={`${id}-p${i}`}>Percent<span className="sr-only">, breed {i + 1}</span></label><input id={`${id}-p${i}`} type="text" inputMode="decimal" maxLength={6} autoComplete="off" value={b.percent} onChange={(e) => setBreeds(breeds.map((x, n) => (n === i ? { ...x, percent: e.target.value } : x)))} /></div>
              <button type="button" className="link-btn" onClick={() => setBreeds(breeds.length > 1 ? breeds.filter((_, n) => n !== i) : [{ name: "", percent: "" }])}>Remove<span className="sr-only"> breed {i + 1}</span></button>
            </li>
          ))}
        </ul>
        {breeds.length < BREEDS_MAX && <button type="button" className="link-btn" onClick={() => setBreeds([...breeds, { name: "", percent: "" }])}>Add a breed</button>}
      </fieldset>
      <fieldset className="signs">
        <legend>Health markers</legend>
        <ul className="dna-rows">
          {markers.map((m, i) => (
            <li key={i}>
              <div className="field"><label htmlFor={`${id}-m${i}`}>Marker<span className="sr-only"> {i + 1}</span></label><input id={`${id}-m${i}`} type="text" maxLength={DNA_TEXT_MAX} autoComplete="off" value={m.name} onChange={(e) => setMarkers(markers.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)))} /></div>
              <div className="field"><label htmlFor={`${id}-r${i}`}>Result<span className="sr-only">, marker {i + 1}</span></label>
                <select id={`${id}-r${i}`} value={m.result} onChange={(e) => setMarkers(markers.map((x, n) => (n === i ? { ...x, result: e.target.value as MarkerResult | "" } : x)))}><option value="">Pick one</option>{MARKER_RESULTS.map((r) => <option key={r}>{r}</option>)}</select></div>
              <button type="button" className="link-btn" onClick={() => setMarkers(markers.length > 1 ? markers.filter((_, n) => n !== i) : [{ name: "", result: "" }])}>Remove<span className="sr-only"> marker {i + 1}</span></button>
            </li>
          ))}
        </ul>
        {markers.length < MARKERS_MAX && <button type="button" className="link-btn" onClick={() => setMarkers([...markers, { name: "", result: "" }])}>Add a marker</button>}
      </fieldset>
      <div className="field"><label htmlFor={`${id}-coi`}>Inbreeding (percent, if the report gives it)</label><input id={`${id}-coi`} type="text" inputMode="decimal" maxLength={6} autoComplete="off" value={v.inbreeding} onChange={(e) => put({ inbreeding: e.target.value })} /></div>
      {parent("father", "Does it confirm the father", father)}
      {parent("mother", "Does it confirm the mother", mother)}
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save the report"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
