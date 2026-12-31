import { useState } from "react";
import { OpForm } from "../OpForm";
import { YEAR_LINES, keepFigures, programShare, readFigures, yearKey, type GrantAnswer, type YearFigures } from "../../lib/grant-answers";
import { grantApi, grantErrorText } from "../../lib/grant-answers-api";
import type { GrantsData, OutcomesData } from "../../lib/development";
import { count, devApi, money, useDev } from "../../lib/development-api";
import { fullDay, shortDate } from "../../lib/format";
import { NoteLine, SourceLine } from "./AnswerRow";
import { CopyButton } from "./CopyButton";
import { yearFields } from "./fields";

/** One number of a table: press it to copy it, as plain digits. */
const Num = ({ n, what, show }: { n: number | null | undefined; what: string; show: (n: number) => string }) =>
  n === null || n === undefined ? <span className="muted">Not known</span> : <CopyButton look="number" text={String(n)} what={`: ${what}`}>{show(n)}</CopyButton>;

export function YearFiguresTable({ years, byYear, onSaved }: { years: number[]; byYear: (y: number) => GrantAnswer | undefined; onSaved: (a: GrantAnswer) => void }) {
  const [edit, setEdit] = useState<number | null>(null);
  const figures = years.map((y) => ({ y, a: byYear(y), f: readFigures(byYear(y)?.answer ?? null) }));
  const known = figures.filter((x): x is typeof x & { f: YearFigures } => x.f !== null);
  return (
    <div className="ga-years">
      <h3>Money by year</h3>
      <p className="hint">Press a number to copy it. It copies as plain digits, without the dollar sign.</p>
      {known.length > 0 && (
        <table className="dtable ga-table">
          <caption className="sr-only">Money by year</caption>
          <thead><tr><th scope="col">Line</th>{known.map((x) => <th key={x.y} scope="col">{x.y}</th>)}</tr></thead>
          <tbody>
            {YEAR_LINES.map((l) => (
              <tr key={l.key}><th scope="row">{l.label}</th>{known.map((x) => <td key={x.y} data-label={x.y}><Num n={x.f[l.key]} what={`${l.label}, ${x.y}`} show={l.key === "employees" ? count : money} /></td>)}</tr>
            ))}
            <tr><th scope="row">Share of spending on programs</th>{known.map((x) => <td key={x.y} data-label={x.y}><Num n={programShare(x.f)} what={`Share of spending on programs, ${x.y}`} show={(n) => `${n}%`} /></td>)}</tr>
          </tbody>
        </table>
      )}
      <ul className="ga-list">
        {figures.map(({ y, a, f }) => (
          <li key={y} className="ga-row">
            <div className="ga-q"><h4>{y}</h4></div>
            <div className="ga-copy" />
            <div className="ga-a">
              {f && a ? <SourceLine a={a} /> : <p className="ga-none">No figures yet</p>}
              {a?.check && f && <p><span className="tag tag-miss">Check first</span></p>}
              {a && <NoteLine a={a} />}
            </div>
            <div className="ga-do"><button type="button" className="link-btn" aria-expanded={edit === y} onClick={() => setEdit(edit === y ? null : y)}>{f ? "Change" : "Add them"}<span className="sr-only">: figures for {y}</span></button></div>
            {edit === y && (
              <div className="ep-edit ga-edit">
                <OpForm<{ answer: GrantAnswer }> fields={yearFields} initial={{ source: `Tax return for ${y}`, ...a, ...f }} submit="Save" red text={grantErrorText} onDone={(d) => { onSaved(d.answer); setEdit(null); }}
                  run={(b) => {
                    const { source, asOf, check, note, ...lines } = b as unknown as YearFigures & Pick<GrantAnswer, "source" | "asOf" | "check" | "note">, some = Object.values(lines).some((n) => n !== null);
                    return grantApi.save({ key: yearKey(y), part: "money", question: `Figures for ${y}`, answer: some ? keepFigures(lines) : null, short: null, source, asOf, check, note, seen: a?.id ?? null });
                  }} />
                <button type="button" className="link-btn" onClick={() => setEdit(null)}>Cancel</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const COUNTED: { label: string; of: (o: OutcomesData) => number; now?: true }[] = [
  { label: "People served in a program", of: (o) => o.people.served },
  { label: "States they live in", of: (o) => o.people.states },
  { label: "Resiliency classes started", of: (o) => o.resiliency.classesStarted },
  { label: "People in those classes", of: (o) => o.resiliency.enrolled },
  { label: "People who finished the class", of: (o) => o.resiliency.finished },
  { label: "Service dog applications", of: (o) => o.serviceDog.applications },
  { label: "Dogs placed with a handler", of: (o) => o.serviceDog.placements },
  { label: "Event and volunteer sign-ups", of: (o) => o.community.signups },
];

/** The funder report's own counts for this year and last, one press each. The same numbers as on that page, never typed. */
export function CountedToday({ today }: { today: string }) {
  const { data: ytd, err } = useDev<OutcomesData>(() => devApi.outcomes("ytd"), "ga-ytd"), { data: last, err: err2 } = useDev<OutcomesData>(() => devApi.outcomes("last-year"), "ga-last");
  const year = Number(today.slice(0, 4));
  if (err || err2) return <p className="error" role="alert">The counts from Salesforce couldn&rsquo;t be read. {err ?? err2}</p>;
  if (!ytd || !last) return <p className="empty">Counting…</p>;
  const cols = [{ y: `${year} so far`, o: ytd }, { y: String(year - 1), o: last }];
  return (
    <div className="ga-years">
      <h3>Counted from Salesforce today</h3>
      <p className="hint">The Funder report&rsquo;s own counts, {fullDay(today)}. Everyone in a program is counted once, not veterans alone. Only what is recorded in Salesforce counts.</p>
      <table className="dtable ga-table">
        <caption className="sr-only">Counted from Salesforce today</caption>
        <thead><tr><th scope="col">Count</th>{cols.map((c) => <th key={c.y} scope="col">{c.y}</th>)}</tr></thead>
        <tbody>
          {COUNTED.map((l) => <tr key={l.label}><th scope="row">{l.label}</th>{cols.map((c) => <td key={c.y} data-label={c.y}><Num n={l.of(c.o)} what={`${l.label}, ${c.y}`} show={count} /></td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** For "other funders and amounts": the grants won in the last 12 months, as the pipeline has them. */
export function GrantsWon() {
  const { data: g } = useDev<GrantsData>(devApi.grants, "ga-won");
  if (!g?.available || g.awarded.length === 0) return null;
  const lines = g.awarded.map((r) => `${r.name}, ${money(r.amount)}, ${shortDate(r.awardedOn)}`);
  return (
    <div className="ga-won">
      <h3>Grants won in the last 12 months</h3>
      <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      <p><CopyButton text={lines.join("\n")} what=": grants won">Copy this list</CopyButton></p>
    </div>
  );
}
