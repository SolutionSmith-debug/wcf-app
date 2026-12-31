import { useId } from "react";
import { CLASS_TYPES, SETUP_NAME_MAX, TYPE_LABEL, clash, clockWords, holiday, isDay, nameOk, seatsOk, skipWeek, tidyName, timesProblem, weeklyFrom, type ClassTimes, type ClassType, type SetupProblem, type SetupRow } from "../../lib/class-setup";
import { SETUP_PROBLEM } from "../../lib/class-setup-api";
import { dueDate, longDay } from "../../lib/format";

/** What is typed, before it is checked. minutes and seats are what the boxes hold. */
export interface TimesTyped { dates: string[]; time: string; minutes: string }
export interface AboutTyped { name: string; type: ClassType | null; seats: string }
export const timesOf = (t: TimesTyped): ClassTimes => ({ dates: t.dates, time: t.time, minutes: Number(t.minutes) });

const LENGTHS = [60, 75, 90, 105, 120];
const lengthWords = (n: number): string => { const h = Math.floor(n / 60), m = n % 60; return [h && `${h} ${h === 1 ? "hour" : "hours"}`, m && `${m} minutes`].filter(Boolean).join(" "); };

/** Why the dates, the time or the length can't be saved yet. */
export const timesWrong = (t: TimesTyped, today: string, was?: (string | null)[], anyDay?: boolean): SetupProblem | null => (t.minutes ? timesProblem(timesOf(t), today, was, anyDay) : "bad_length");
export const aboutWrong = (a: AboutTyped): string | null =>
  !nameOk(tidyName(a.name)) ? SETUP_PROBLEM.bad_name : !a.type ? "Pick who the class is for." : !/^\d{1,2}$/.test(a.seats.trim()) || !seatsOk(Number(a.seats)) ? SETUP_PROBLEM.bad_seats : null;

/**
 * The seven dates, the time and the length. Picking the first date fills in the other six, a week apart. A holiday is only
 * named: WCF often meets on one all the same, so nothing moves unless staff press "No class this week".
 */
export function TimesFields({ v, set, today, was = [], others, me }: {
  v: TimesTyped; set: (v: TimesTyped) => void; today: string;
  /** The dates saved now. One that has gone by stays as it is, and so do the time and length then. */
  was?: (string | null)[]; others: SetupRow[]; me: string | null;
}) {
  const id = useId(), begun = !!was[0] && was[0] < today, minutes = Number(v.minutes);
  const at = (i: number, d: string) => set({ ...v, dates: i === 0 && isDay(d) ? weeklyFrom(d) : v.dates.map((x, n) => (n === i ? d : x)) });
  const same = clash(timesOf(v), others, me), lengths = [...new Set([...LENGTHS, ...(minutes ? [minutes] : [])])].sort((a, b) => a - b);
  return (
    <>
      <div className="cs-pair">
        <div className="field">
          <label htmlFor={`${id}-t`}>Starts at (Eastern time)</label>
          <input id={`${id}-t`} type="time" step={300} min="06:00" max="22:55" value={v.time} disabled={begun} onChange={(e) => set({ ...v, time: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-l`}>How long each class lasts</label>
          <select id={`${id}-l`} value={v.minutes} disabled={begun} onChange={(e) => set({ ...v, minutes: e.target.value })}>
            {!v.minutes && <option value="">Pick a length</option>}
            {lengths.map((n) => <option key={n} value={n}>{lengthWords(n)}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="field cs-dates">
        <legend>The seven classes</legend>
        <p className="hint">Pick the first date and the other six fill in, a week apart. Change any of them after that.{begun && " Classes that already took place stay as they are."}</p>
        <ol className="cs-weeks">
          {v.dates.map((d, i) => {
            const past = !!was[i] && was[i]! < today, off = isDay(d) ? holiday(d) : null;
            return (
              <li key={i}>
                <label htmlFor={`${id}-${i}`}>Week {i + 1}</label>
                <input id={`${id}-${i}`} type="date" value={d} min={past ? undefined : today} disabled={past} aria-describedby={`${id}-${i}h`} onChange={(e) => at(i, e.target.value)} />
                <span className="cs-day" id={`${id}-${i}h`}>{isDay(d) ? <>{dueDate(d)}{off && <span className="tag">{off}</span>}</> : ""}</span>
                {!past && isDay(d) && <button type="button" className="link-btn" onClick={() => set({ ...v, dates: skipWeek(v.dates, i) })}>No class this week<span className="sr-only">: {longDay(d)}</span></button>}
              </li>
            );
          })}
        </ol>
      </fieldset>
      {same && <p className="notice-plain" role="status">{same.name} also meets at that time on {longDay(same.date)}. Every class runs on WCF&rsquo;s one Zoom host, so make sure both can go on before you save.</p>}
    </>
  );
}

/** Its name, who it's for and how many seats. */
export function AboutFields({ v, set }: { v: AboutTyped; set: (v: AboutTyped) => void }) {
  const id = useId();
  return (
    <>
      <div className="cs-pair">
        <div className="field">
          <label htmlFor={`${id}-n`}>Class name</label>
          <input id={`${id}-n`} value={v.name} maxLength={SETUP_NAME_MAX} autoComplete="off" aria-describedby={`${id}-nh`} onChange={(e) => set({ ...v, name: e.target.value })} />
          <span className="hint" id={`${id}-nh`}>People in the class see this name in their emails and on Zoom.</span>
        </div>
        <div className="field">
          <label htmlFor={`${id}-s`}>Seats</label>
          <input id={`${id}-s`} className="cs-seats" inputMode="numeric" value={v.seats} maxLength={2} autoComplete="off" onChange={(e) => set({ ...v, seats: e.target.value })} />
        </div>
      </div>
      <fieldset className="field">
        <legend>Who it&rsquo;s for</legend>
        <div className="radios">
          {CLASS_TYPES.map((t) => <label key={t}><input type="radio" name={`${id}-type`} checked={v.type === t} onChange={() => set({ ...v, type: t })} />{TYPE_LABEL[t]}</label>)}
        </div>
      </fieldset>
    </>
  );
}

export const timeWords = (time: string | null, minutes: number | null): string => (time && minutes ? `${clockWords(time)} Eastern, ${lengthWords(minutes)}` : "Not set");
