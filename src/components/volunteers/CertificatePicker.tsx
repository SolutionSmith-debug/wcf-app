import { useId, useState } from "react";
import { addDays } from "../../lib/format";
import { hoursIn, periodDays, sayHours, totalHours, yearsOf, type ApprovedHours } from "../../lib/volunteer-hours";

/** Which approved hours go on the certificate, how many that is, and the download. href: a plain download. onGet: fetched by the page instead. */
export function CertificatePicker({ approved, today, href, onGet, busy = false }: { approved: ApprovedHours[]; today: string; href?: (period: string) => string; onGet?: (period: string) => void; busy?: boolean }) {
  const id = useId();
  const years = yearsOf(approved);
  const [pick, setPick] = useState(years[0] ?? "all");
  const [from, setFrom] = useState(addDays(today, -90)), [to, setTo] = useState(today);
  const chosen = pick === "dates" ? `${from}_${to}` : pick === "all" || years.includes(pick) ? pick : years[0] ?? "all";
  const rows = hoursIn(approved, chosen), right = periodDays(chosen) !== null;
  return (
    <div className="cert-pick">
      <div className="field">
        <label htmlFor={`${id}-p`}>Hours to include</label>
        <select id={`${id}-p`} value={pick === "dates" ? pick : chosen} onChange={(e) => setPick(e.target.value)}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
          <option value="all">All approved hours</option>
          <option value="dates">Pick dates</option>
        </select>
      </div>
      {pick === "dates" && (
        <div className="cert-dates">
          <div className="field"><label htmlFor={`${id}-f`}>From</label><input id={`${id}-f`} type="date" max={to || today} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label htmlFor={`${id}-t`}>To</label><input id={`${id}-t`} type="date" min={from} max={today} value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      )}
      <p role="status">{!right ? "Pick a first day and a last day after it." : rows.length === 0 ? "No approved hours in those dates." : <><strong>{sayHours(totalHours(rows))}</strong> on this certificate.</>}</p>
      {rows.length > 0 && (href
        ? <p><a className="btn-line" href={href(chosen)} download="WCF-Service-Hours.pdf">Download certificate<span className="sr-only"> (PDF)</span></a></p>
        : <p><button type="button" className="btn-line" disabled={busy} onClick={() => onGet?.(chosen)}>{busy ? "Getting it…" : "Download certificate"}<span className="sr-only"> (PDF)</span></button></p>)}
    </div>
  );
}
