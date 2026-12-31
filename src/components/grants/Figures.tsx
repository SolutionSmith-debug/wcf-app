import { useState } from "react";
import { OpForm } from "../OpForm";
import { YEAR_LINES, isConfirmed, keepFigures, programShare, readFigures, yearKey, type GrantAnswer, type YearFigures } from "../../lib/grant-answers";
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
      <p className="hint">Press a number to copy it. It copies as plain digits, without the dollar sign. A new tax return shows up here once the public can read it.</p>
      {known.length > 0 && (
        <table className="dtable ga-table">
          <caption className="sr-only">Money by year</caption>
          <thead><tr><th scope="col">Line</th>{known.map((x) => <th key={x.year} scope="col">{x.year}</th>)}</tr></thead>
          <tbody>
            {YEAR_LINES.map((l) => (
              <tr key={l.key}><th scope="row">{l.label}</th>{known.map((x) => <td key={x.year} data-label={x.year}><Num n={x.f[l.key]} what={`${l.label}, ${x.year}`} show={l.key === "employees" ? count : money} /></td>)}</tr>
            ))}
            <tr><th scope="row">Share of spending on programs</th>{known.map((x) => <td key={x.year} data-label={x.year}><Num n={programShare(x.f)} what={`Share of spending on programs, ${x.year}`} show={(n) => `${n}%`} /></td>)}</tr>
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

type Counted = NonNullable<GrantFacts["people"]>["counts"]["all"];
const COUNTED: { label: string; of: (o: Counted) => number | null }[] = [
  { label: "People served in a program", of: (o) => o.people.served },
  { label: "Veterans among them", of: (o) => o.veterans },
  { label: "States they live in", of: (o) => o.people.states },
  { label: "Resiliency classes started", of: (o) => o.resiliency.classesStarted },
  { label: "People in those classes", of: (o) => o.resiliency.enrolled },
  { label: "People who finished the class", of: (o) => o.resiliency.finished },
  { label: "Service dog applications", of: (o) => o.serviceDog.applications },
  { label: "Dogs placed with a handler", of: (o) => o.serviceDog.placements },
  { label: "Event and volunteer sign-ups", of: (o) => o.community.signups },
];

/** The Funder report's own counts for this year, last year and all time, one press each. The same numbers as on that page, never typed. */
export function CountedNow({ facts }: { facts: GrantFacts }) {
  if (!facts.people) return null;
  const { counts } = facts.people, year = Number(facts.today.slice(0, 4)), names = { ytd: `${year} so far`, "last-year": String(year - 1), all: "All time" };
  const cols = FACT_PERIODS.map((k) => ({ y: names[k], o: counts[k] }));
  return (
    <div className="ga-years">
      <h3>Counted from Salesforce</h3>
      <p><span className="tag">Updates by itself</span> <span className="row-meta">{etTime(facts.asOf)}</span></p>
      <p className="hint">The same counts as on the Funder report. They hold only what is recorded in Salesforce. A veteran is someone with a military branch on their record.</p>
      <table className="dtable ga-table">
        <caption className="sr-only">Counted from Salesforce</caption>
        <thead><tr><th scope="col">Count</th>{cols.map((c) => <th key={c.y} scope="col">{c.y}</th>)}</tr></thead>
        <tbody>
          {COUNTED.map((l) => <tr key={l.label}><th scope="row">{l.label}</th>{cols.map((c) => <td key={c.y} data-label={c.y}><Num n={l.of(c.o)} what={`${l.label}, ${c.y}`} show={count} /></td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
