import { timeOfMoment } from "../../lib/booking";
import { longDay } from "../../lib/format";
import { fewOf } from "../../lib/schedule";

/** A few times that work, by day. The one that is in the form already is marked. */
export function TimeChips({ label, times, picked, busy, onPick }: { label: string; times: string[]; picked: string; busy: boolean; onPick: (at: string) => void }) {
  return (
    <div className="time-days" role="group" aria-label={label}>
      {fewOf(times).map((d) => (
        <div key={d.day} className="time-day">
          <span className="time-name" aria-hidden="true">{longDay(d.day)}</span>
          <div className="quick">{d.times.map((t) => <button key={t} type="button" className="chip" aria-pressed={t === picked} disabled={busy} onClick={() => onPick(t)}><span className="sr-only">{longDay(d.day)}, </span>{timeOfMoment(t)}</button>)}</div>
        </div>
      ))}
    </div>
  );
}
