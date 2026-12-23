import { money, monthLabel } from "../lib/development-api";
import { running } from "../lib/finance";
import { Section } from "./Section";
import { LineChart, domainFor } from "./charts/LineChart";
import { AsTable } from "./charts/parts";

/** The running total this year, with last year behind it once there is one. Always the calendar year, whatever the page is showing. */
export function YearSoFar(props: {
  id: string; rows: { month: string; amount: number }[]; today: string;
  /** "+12% against the same day last year", for screen readers. */
  vs: string | null;
  /** What is added up: "money received", "spending". */
  what: string;
  /** Where the figures come from, for the note when last year has none. */
  from: string;
}) {
  const { rows, today, vs } = props;
  const thisYear = Number(today.slice(0, 4)), hasLastYear = rows.some((r) => r.month < `${thisYear}`);
  const main = running(rows, today, thisYear), back = running(rows, today, thisYear - 1);
  const places = Array.from({ length: 12 }, (_, i) => { const l = monthLabel(`${thisYear}-${String(i + 1).padStart(2, "0")}`, true).split(" ")[0]; return { key: String(i), long: l, short: l.slice(0, 3), tiny: l.slice(0, 1) }; });
  const last = main.filter((v) => v !== null).length - 1;
  const say = (v: number | null) => (v === null ? "Still to come" : money(v));
  return (
    <Section id={props.id} title="The year so far" hint={hasLastYear ? `The total at the end of each month, added up from January. ${thisYear} is the line with dots.` : `The total at the end of each month, added up from January. ${props.from} has nothing for ${thisYear - 1}, so there is no line to compare with yet.`}>
      {hasLastYear && (
        <ul className="line-key" aria-hidden="true"><li><i />{thisYear}</li><li><i className="behind" />{thisYear - 1}</li></ul>
      )}
      <LineChart places={places} format={money} domain={domainFor([...main, ...(hasLastYear ? back : [])].filter((v): v is number => v !== null), { zero: true })}
        series={[{ key: "now", name: String(thisYear), look: "main", values: main }, ...(hasLastYear ? [{ key: "back", name: String(thisYear - 1), look: "back" as const, values: back }] : [])]}
        summary={`Running total of ${props.what} in ${thisYear}: ${money(main[last] ?? 0)} by ${places[last].long}${hasLastYear && vs ? `, ${vs}` : ""}.`}
        tip={(i) => (
          <>
            <span className="tip-main">{main[i] === null ? "Still to come" : money(main[i])}</span>
            {hasLastYear && <span>{thisYear - 1}: {say(back[i])}</span>}
          </>
        )} />
      <AsTable caption={`Running total of ${props.what} by month`} head={["By the end of", String(thisYear), ...(hasLastYear ? [String(thisYear - 1)] : [])]}
        rows={places.map((p, i) => ({ key: p.key, cells: [p.long, say(main[i]), ...(hasLastYear ? [say(back[i])] : [])] }))} />
    </Section>
  );
}
