import { useState } from "react";
import { shortDate } from "../lib/format";
import { RANGE_SOURCE, published, type Whose } from "../lib/lab-ranges";
import { SIDE_WORDS, dotAt, earlier, outside, rangeText, sideOf, type Dated, type LabLine } from "../lib/labs";
import { Filter } from "./Filter";
import { FirstRows } from "./FirstRows";
import "../styles/labs.css";

/**
 * One lab paper's lines: the result, the range printed on that paper, and where the result sits against it. Where the paper prints no
 * range, a published one shows with its source and nothing is compared. papers: this dog's or person's other papers, for "last time".
 * It never says what a result means.
 */
export function LabLines({ lines, date, papers, whose, caption }: { lines: LabLine[]; date: string | null; papers: Dated[]; whose: Whose; caption: string }) {
  const [only, setOnly] = useState(false);
  const out = outside(lines), ranged = lines.filter((l) => sideOf(l)).length;
  const typical = lines.some((l) => l.low === null && l.high === null && published(whose, l));
  const src = RANGE_SOURCE[whose];
  return (
    <div>
      {ranged > 0 && <p><strong>{out.length === 0 ? `All ${ranged} results with a range are inside it.` : `${out.length} of ${ranged} results ${out.length === 1 ? "is" : "are"} outside the paper’s range.`}</strong></p>}
      {out.length > 0 && out.length < lines.length && lines.length > 8 && (
        <Filter label="Show">
          <button type="button" className="chip" aria-pressed={!only} onClick={() => setOnly(false)}>All {lines.length}</button>
          <button type="button" className="chip" aria-pressed={only} onClick={() => setOnly(true)}>Outside the range</button>
        </Filter>
      )}
      <FirstRows key={String(only)} rows={only ? out : lines} what="tests">
        {(shown) => (
          <table className="dtable lab-table">
            <caption className="sr-only">{caption}</caption>
            <thead><tr><th scope="col">Test</th><th scope="col">Result</th><th scope="col">Range on the paper</th></tr></thead>
            <tbody>
              {shown.map((l, i) => {
                const was = earlier(papers, date, l);
                return (
                  <tr key={`${l.test}-${i}`}>
                    <td data-label="Test">{l.test}</td>
                    <td data-label="Result" className="lab-result">
                      {l.result ? <><strong>{l.result}</strong>{l.unit && ` ${l.unit}`}</> : "Not filled in"}
                      {was && <span className="lab-was">{was.result} on {shortDate(was.date)}</span>}
                    </td>
                    <td data-label="Range on the paper"><Range l={l} whose={whose} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </FirstRows>
      {typical && <p className="hint">&ldquo;Typical&rdquo; is from the <a href={src.url} target="_blank" rel="noopener noreferrer">{src.name}<span className="sr-only"> (opens in a new tab)</span></a>, for {whose === "dog" ? "adult dogs" : "adults"}. Labs differ, so it isn&rsquo;t compared with the result.</p>}
    </div>
  );
}

function Range({ l, whose }: { l: LabLine; whose: Whose }) {
  const range = rangeText(l.low, l.high, l.unit), side = sideOf(l), at = dotAt(l);
  if (!range) {
    const typical = published(whose, l);
    return <>{l.result && /\d/.test(l.result) ? "None printed" : "None"}{typical && <span className="typical">Typical: {typical}</span>}</>;
  }
  return (
    <span className="lab-range">
      <span>{range}</span>
      {at !== null && <span className="lab-bar" aria-hidden="true"><i style={{ left: `${at}%` }} /></span>}
      {side && <span className={side === "in" ? "lab-side" : "lab-side out"}>{SIDE_WORDS[side]}</span>}
    </span>
  );
}
