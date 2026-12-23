import "../styles/donor-pages.css";
import { money } from "../lib/format";
import { PART_MEANS, PART_NAME, percentOf, restOf, totalOf, type FundPart, type FundReport } from "../lib/donor-pages";

const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

/**
 * Where the money goes, for one period: what WCF spent, how it splits, and what each part paid for. Donors read it at
 * /member/impact; staff see the same thing before they publish it. The bar repeats what the list says, so it is hidden
 * from screen readers.
 */
export function FundUse({ r, level = 2 }: { r: FundReport; level?: 2 | 3 }) {
  const total = totalOf(r);
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="fund">
      <p className="fund-total"><b>{money(total)}</b> <span>is what WCF spent in {r.period}</span></p>
      <div className="fund-bar" aria-hidden="true">
        {r.parts.filter((p) => p.amount > 0).map((p) => <i key={p.part} className={`is-${p.part.toLowerCase()}`} style={{ flexGrow: p.amount / total }} />)}
      </div>
      <ul className="fund-parts">
        {r.parts.map((p) => (
          <li key={p.part}>
            <div className="fund-head">
              <H className="fund-name"><i className={`fund-key is-${p.part.toLowerCase()}`} aria-hidden="true" />{PART_NAME[p.part]}</H>
              <p className="fund-share"><b>{percentOf(p.amount, total)}</b> <span>{money(p.amount)}</span></p>
            </div>
            <p className="fund-text">{p.text ?? PART_MEANS[p.part]}</p>
            {p.lines.length > 0 && <Lines p={p} />}
          </li>
        ))}
      </ul>
      <p className="hint">
        {r.starts && r.ends && <>These figures cover {day(r.starts)} to {day(r.ends)}. </>}Percentages are rounded, so they may not add up to exactly 100.
      </p>
      <p className="hint">From: {r.link ? <a href={r.link} target="_blank" rel="noopener noreferrer">{r.source}<span className="sr-only"> (opens in a new tab)</span></a> : r.source}</p>
    </div>
  );
}

function Lines({ p }: { p: FundPart }) {
  const rest = restOf(p);
  const rows = rest > 0 ? [...p.lines, { label: "Everything else", amount: rest }] : p.lines;
  return (
    <table className="fund-lines">
      <caption className="sr-only">What {PART_NAME[p.part].toLowerCase()} paid for</caption>
      <thead className="sr-only"><tr><th scope="col">What it paid for</th><th scope="col">Amount</th></tr></thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.label}>
            <th scope="row">{l.label}<span className="fund-line-bar" aria-hidden="true"><i style={{ width: `${(l.amount / p.amount) * 100}%` }} /></span></th>
            <td>{money(l.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
