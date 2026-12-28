import { useId, useState } from "react";
import { KNOWN_TESTS, type Whose } from "../lib/lab-ranges";
import { LINES_MAX, LINE_TEXT_MAX, RANGE_MAX, UNIT_MAX, lineProblem, plainNumber, type LabLine } from "../lib/labs";
import { FirstRows } from "../components/FirstRows";
import "../styles/labs.css";

/** One line as it is typed. */
export interface Typed { key: number; test: string; result: string; unit: string; low: string; high: string }
let next = 1;
export const blankRow = (): Typed => ({ key: next++, test: "", result: "", unit: "", low: "", high: "" });
export const typed = (lines: LabLine[]): Typed[] =>
  (lines.length ? lines.map((l) => ({ key: next++, test: l.test, result: l.result ?? "", unit: l.unit ?? "", low: l.low === null ? "" : String(l.low), high: l.high === null ? "" : String(l.high) })) : [blankRow()]);

/** The lines to save, or what to fix first. Rows left empty are left out. */
export function checkedLines(rows: Typed[]): { lines: LabLine[] } | { problem: string } {
  const lines: LabLine[] = [];
  for (const r of rows) {
    const test = r.test.trim(), result = r.result.trim(), low = r.low.trim(), high = r.high.trim();
    if (!test && !result && !low && !high) continue;
    if (!test) return { problem: "A row has a result or a range but no name. Type what was tested, or remove the row." };
    const edge = (s: string) => (s ? plainNumber(s) : null), lo = edge(low), hi = edge(high);
    if ((low && lo === null) || (high && hi === null) || Math.abs(lo ?? 0) > RANGE_MAX || Math.abs(hi ?? 0) > RANGE_MAX) return { problem: `Check the range for ${test}: use numbers only.` };
    lines.push({ test, result: result || null, unit: r.unit.trim() || null, low: lo, high: hi });
  }
  const problem = lineProblem(lines);
  return problem ? { problem } : { lines };
}

/** The rows of a lab paper: the test, the result, its unit, and the range printed on the paper. */
export function LabRows({ rows, whose, extra = [], onChange }: { rows: Typed[]; whose: Whose; extra?: string[]; onChange: (rows: Typed[]) => void }) {
  const id = useId();
  const set = (key: number, v: Partial<Typed>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...v } : r)));
  const field = (r: Typed, n: number, k: Exclude<keyof Typed, "key">, label: string, max: number, more: { list?: string; inputMode?: "decimal"; className?: string } = {}) => (
    <div className={more.className ? `field ${more.className}` : "field"}>
      <label htmlFor={`${id}-${k}-${r.key}`}>{label}<span className="sr-only">, test {n}</span></label>
      <input id={`${id}-${k}-${r.key}`} type="text" autoComplete="off" maxLength={max} list={more.list} inputMode={more.inputMode} value={r[k]} onChange={(e) => set(r.key, { [k]: e.target.value })} />
    </div>
  );
  return (
    <div>
      <datalist id={`${id}-tests`}>{[...extra, ...KNOWN_TESTS[whose]].map((t) => <option key={t} value={t} />)}</datalist>
      <FirstRows rows={rows} what="tests">
        {(shown) => (
          <ol className="lab-rows">
            {shown.map((r, i) => (
              <li key={r.key}>
                {field(r, i + 1, "test", "Test", LINE_TEXT_MAX, { list: `${id}-tests`, className: "wide" })}
                {field(r, i + 1, "result", "Result", LINE_TEXT_MAX)}
                {field(r, i + 1, "unit", "Unit", UNIT_MAX)}
                {field(r, i + 1, "low", "Range from", 14, { inputMode: "decimal" })}
                {field(r, i + 1, "high", "Range to", 14, { inputMode: "decimal" })}
                <button type="button" className="link-btn" onClick={() => onChange(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [blankRow()])}>Remove<span className="sr-only"> test {i + 1}</span></button>
              </li>
            ))}
          </ol>
        )}
      </FirstRows>
      {rows.length < LINES_MAX && <p className="row-actions"><button type="button" className="link-btn" onClick={() => onChange([...rows, blankRow()])}>Add a test</button></p>}
    </div>
  );
}

/**
 * "Read the paper": picks out the lines on this device and hands them over to be checked. Nothing is sent anywhere to be read. If it
 * can't, the rows stay as they are and can be typed.
 */
export function useLabReader(onRead: (r: { date: string | null; lines: LabLine[] }) => void) {
  const [status, setStatus] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const read = async (get: () => Promise<Blob>) => {
    setSaid(null);
    setStatus("Opening the paper…");
    try {
      const file = await get();
      const { readLab } = await import("./lab-reader");
      const r = await readLab(file, setStatus);
      const notClear = r.unclear.length ? ` These weren't clear in the picture, so type them in yourself: ${r.unclear.slice(0, 12).join(", ")}${r.unclear.length > 12 ? `, and ${r.unclear.length - 12} more` : ""}.` : "";
      const small = r.small ? " This picture is small, so decimal points may be missing. A closer, sharper photo reads better." : "";
      if (r.lines.length) {
        onRead(r);
        setSaid({ ok: true, text: `Found ${r.lines.length} test${r.lines.length === 1 ? "" : "s"}. Check each one against the paper before you save: reading it can miss or mix up a number.${notClear}${small}` });
      } else setSaid({ ok: false, text: `We couldn't find any results on that paper. Type them in below.${notClear}${small}` });
    } catch {
      setSaid({ ok: false, text: "We couldn't read that paper. Type the results in below." });
    } finally {
      setStatus(null);
    }
  };
  return { read, reading: status !== null, note: <div aria-live="polite">{status ? <p className="notice-plain">{status}</p> : said && <p className={said.ok ? "notice-ok" : "notice-plain"}>{said.text}</p>}</div> };
}
