import { BOOKING_MAX, WEEK, type Hours } from "../../lib/booking";

/** A week's hours, a row for each stretch. The page checks them when they are saved (hoursProblem). */
export function HoursRows({ legend, hint, hours, busy, onChange }: { legend: string; hint?: string; hours: Hours[]; busy: boolean; onChange: (h: Hours[]) => void }) {
  const row = (n: number, part: Partial<Hours>) => onChange(hours.map((h, i) => (i === n ? { ...h, ...part } : h)));
  const add = () => {
    const last = hours[hours.length - 1];
    onChange([...hours, last ? { ...last, day: (last.day % 7) + 1 } : { day: 1, from: "09:00", to: "17:00" }]);
  };
  return (
    <fieldset className="hours">
      <legend>{legend} <span className="opt">(Eastern time)</span></legend>
      {hint && <p className="hint">{hint}</p>}
      {hours.map((h, n) => (
        <div key={n} className="hours-row">
          <label><span className="sr-only">Row {n + 1}: </span>Day<select value={h.day} disabled={busy} onChange={(e) => row(n, { day: Number(e.target.value) })}>{WEEK.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></label>
          <label><span className="sr-only">Row {n + 1}: </span>From<input type="time" value={h.from} disabled={busy} onChange={(e) => row(n, { from: e.target.value })} /></label>
          <label><span className="sr-only">Row {n + 1}: </span>To<input type="time" value={h.to} disabled={busy} onChange={(e) => row(n, { to: e.target.value })} /></label>
          <button type="button" className="link-btn hours-off" disabled={busy} onClick={() => onChange(hours.filter((_, i) => i !== n))}>Take off<span className="sr-only"> row {n + 1}</span></button>
        </div>
      ))}
      <p className="row-actions">
        {hours.length === 0 && <button type="button" className="btn-line" disabled={busy} onClick={() => onChange([1, 2, 3, 4, 5].map((day) => ({ day, from: "09:00", to: "17:00" })))}>Start with Monday to Friday, 9 to 5</button>}
        {hours.length < BOOKING_MAX.windows && <button type="button" className="btn-line" disabled={busy} onClick={add}>{hours.length ? "Add hours" : "Add one day"}</button>}
      </p>
    </fieldset>
  );
}
