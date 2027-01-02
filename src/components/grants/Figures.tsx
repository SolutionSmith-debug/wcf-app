import { useState } from "react";
import { OpForm } from "../OpForm";
import { YEAR_LINES, isConfirmed, keepFigures, readFigures, yearKey, type GrantAnswer, type YearFigures } from "../../lib/grant-answers";
import { grantApi, grantErrorText } from "../../lib/grant-answers-api";
import { FACT_PERIODS, type GrantFacts } from "../../lib/grant-live";
import { count, money } from "../../lib/development-api";
import { etTime } from "../../lib/format";
import { ItsRight, LiveLine, NoteLine, OffLines, SourceLine } from "./AnswerRow";
import { CopyButton } from "./CopyButton";
import { yearFields } from "./fields";

/** One number of a table: press it to copy it, as plain digits. */
const Num = ({ n, what, show }: { n: number | null | undefined; what: string; show: (n: number) => string }) =>
  n === null || n === undefined ? <span className="muted">Not known</span> : <CopyButton look="number" text={String(n)} what={`: ${what}`}>{show(n)}</CopyButton>;

/** A year of money: a is what someone typed. fromPublic: nobody typed it, so all of it is from the public copy of the return. */
export interface YearShown { year: number; a: GrantAnswer | undefined; f: YearFigures | null; fromPublic: boolean; off: string[] }

export function YearFiguresTable({ years, today, onSaved }: { years: YearShown[]; today: string; onSaved: (a: GrantAnswer) => void }) {
  const [edit, setEdit] = useState<number | null>(null);
  const known = years.filter((x): x is YearShown & { f: YearFigures } => x.f !== null);
  return (
    <div className="ga-years">
      <h3>Money by year</h3>
      <p className="hint">Press a number to copy it. It copies as plain digits, without the dollar sign. When ProPublica lists the figures of a new tax return, its revenue shows up here. The other lines are typed.</p>
      {known.length > 0 && (
        <table className="dtable ga-table">
          <caption className="sr-only">Money by year</caption>
          <thead><tr><th scope="col">Line</th>{known.map((x) => <th key={x.year} scope="col">{x.year}</th>)}</tr></thead>
          <tbody>
            {YEAR_LINES.map((l) => (
              <tr key={l.key}><th scope="row">{l.label}</th>{known.map((x) => <td key={x.year} data-label={x.year}><Num n={x.f[l.key]} what={`${l.label}, ${x.year}`} show={l.key === "employees" ? count : money} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
      <ul className="ga-list">
        {years.map(({ year: y, a, f, fromPublic, off }) => {
          const typed = readFigures(a?.answer ?? null);
          return (
            <li key={y} className="ga-row">
              <div className="ga-q"><h4>{y}</h4></div>
              <div className="ga-copy" />
              <div className="ga-a">
                {!f && <p className="ga-none">No figures yet</p>}
                {fromPublic && <LiveLine live={{ source: "The public copy of the tax return, from ProPublica", day: today, note: null }} />}
                {typed && a && <SourceLine a={a} today={today} />}
                {typed && a?.check && <p><span className="tag tag-miss">Check first</span></p>}
                <OffLines off={off} />
                {a && <NoteLine a={a} />}
              </div>
              <div className="ga-do">
                {typed && a && edit !== y && !isConfirmed(a, today) && <ItsRight key={a.id} a={a} what={`Figures for ${y}`} onSaved={onSaved} />}
                <button type="button" className="link-btn" aria-expanded={edit === y} onClick={() => setEdit(edit === y ? null : y)}>{f ? "Change" : "Add them"}<span className="sr-only">: figures for {y}</span></button>
              </div>
              {edit === y && (
                <div className="ep-edit ga-edit">
                  <OpForm<{ answer: GrantAnswer }> fields={yearFields} initial={{ source: `Tax return for ${y}`, ...a, ...f }} submit="Save" red text={grantErrorText} onDone={(d) => { onSaved(d.answer); setEdit(null); }}
                    run={(b) => {
                      const { source, asOf, check, note, ...lines } = b as unknown as YearFigures & Pick<GrantAnswer, "source" | "asOf" | "check" | "note">, some = Object.values(lines).some((n) => n !== null);
                      return grantApi.save({ key: yearKey(y), part: "money", question: `Figures for ${y}`, answer: some ? keepFigures(lines) : null, short: null, source, asOf, check, note, confirmed: some && !check, seen: a?.id ?? null });
                    }} />
                  <button type="button" className="link-btn" onClick={() => setEdit(null)}>Cancel</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Counted = NonNullable<GrantFacts["counts"]>["all"];
/** least: what is said when the number itself can't be. */
const COUNTED: { label: string; of: (o: Counted) => number | null; least?: (o: Counted) => number | null }[] = [
  { label: "People served in a program", of: (o) => o.people.served },
  { label: "Veterans among them", of: (o) => o.veterans, least: (o) => o.veteransAtLeast },
  { label: "People who finished a Resiliency class", of: (o) => o.resiliency.finished },
  { label: "Dogs placed with a handler", of: (o) => o.serviceDog.placements },
];

/** The Funder report's own counts for this year, last year and all time, one press each. The same numbers as on that page, never typed. */
export function CountedNow({ facts }: { facts: GrantFacts }) {
  const { counts } = facts;
  if (!counts) return null;
  const year = Number(facts.today.slice(0, 4)), names = { ytd: `${year} so far`, "last-year": String(year - 1), all: "All time" };
  const cols = FACT_PERIODS.map((k) => ({ y: names[k], o: counts[k] }));
  return (
    <div className="ga-years">
      <h3>Counted from Salesforce</h3>
      <p><span className="tag">Updates by itself</span> <span className="row-meta">{etTime(facts.asOf)}</span></p>
      <p className="hint">The same counts as on the Funder report. They hold only what is recorded in Salesforce. A veteran is someone with a military branch on their record.</p>
      {cols.some((c) => c.o.veteransAtLeast !== null) && <p className="hint">Where it says &ldquo;At least&rdquo;, fewer than 5 of the people served have no military branch on their record. The exact number could point to someone, so it isn&rsquo;t said.</p>}
      {cols.some((c) => c.o.veterans === null && c.o.veteransAtLeast === null) && <p className="hint">Where it says &ldquo;Not known&rdquo;, the veterans or everyone else are fewer than 5, and a number that small could point to someone.</p>}
      <table className="dtable ga-table">
        <caption className="sr-only">Counted from Salesforce</caption>
        <thead><tr><th scope="col">Count</th>{cols.map((c) => <th key={c.y} scope="col">{c.y}</th>)}</tr></thead>
        <tbody>
          {COUNTED.map((l) => <tr key={l.label}><th scope="row">{l.label}</th>{cols.map((c) => {
            const what = `${l.label}, ${c.y}`, least = l.least?.(c.o) ?? null, words = least === null ? "" : `At least ${count(least)}`;
            return <td key={c.y} data-label={c.y}>{words ? <CopyButton look="number" text={words} what={`: ${what}`}>{words}</CopyButton> : <Num n={l.of(c.o)} what={what} show={count} />}</td>;
          })}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
