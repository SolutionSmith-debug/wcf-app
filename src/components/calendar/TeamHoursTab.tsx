import { useState } from "react";
import { BOOKING_TRACK_LABEL, WEEK, clockText, dayOfMoment, joined, weekdayOf, type Hours } from "../../lib/booking";
import { addDays, monthDay } from "../../lib/format";
import { awayText, spanText, wholeDays, type Away, type StaffPerson } from "../../lib/schedule";
import { FirstRows } from "../FirstRows";
import { LoadError } from "../LoadError";
import { Section } from "../Section";
import { useSchedules } from "./useSchedules";

/** Everyone's working week, with who is away: for people in the Team Room only. */
export function TeamHoursTab() {
  const { d, err, retry } = useSchedules(), [on, setOn] = useState(0);
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const monday = addDays(d.today, 1 - weekdayOf(d.today) + 7 * on), days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const there = d.people.filter((p) => p.work.length > 0), rest = d.people.filter((p) => p.work.length === 0), away = d.away.filter((a) => Date.parse(a.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <>
      <Section id="team" title={on === 0 ? "This week" : `Week of ${monthDay(monday)}`} hint="Only people in the Team Room see this. Members never do.">
        <p className="row-actions team-weeks">
          {on > 0 && <button type="button" className="link-btn" onClick={() => setOn(on - 1)}>Earlier<span className="sr-only">: a week back</span></button>}
          {on > 1 && <button type="button" className="link-btn" onClick={() => setOn(0)}>This week</button>}
          {on < 50 && <button type="button" className="link-btn" onClick={() => setOn(on + 1)}>Later<span className="sr-only">: a week on</span></button>}
        </p>
        {there.length === 0 ? <p className="empty">Nobody has filled in their hours yet. Yours go under My hours.</p> : (
          <FirstRows rows={there} what="people">{(rows) => (
            <table className="dtable team-hours">
              <thead><tr><th scope="col">Name</th>{days.map((x, i) => <th key={x} scope="col">{WEEK[i].slice(0, 3)}<span className="team-day"> {monthDay(x)}</span></th>)}</tr></thead>
              <tbody>{rows.map((p) => <tr key={p.id}><td className="team-who"><strong>{p.name}</strong>{p.takes.length > 0 && <span className="hint">Takes calls: {joined(p.takes.map((t) => BOOKING_TRACK_LABEL[t]))}</span>}</td>{days.map((x, i) => <Cell key={x} p={p} day={x} label={`${WEEK[i]}, ${monthDay(x)}`} away={d.away} />)}</tr>)}</tbody>
            </table>
          )}</FirstRows>
        )}
        {there.length > 0 && rest.length > 0 && <p className="hint after">Not filled in yet: {joined(rest.map((p) => p.name))}.</p>}
      </Section>
      <Section id="off" title="Away" count={away.length}>
        {away.length === 0 ? <p className="empty">Nobody has time away on the calendar.</p> : (
          <FirstRows rows={away} what="of them">{(rows) => <ul className="booked staff">{rows.map((a) => <li key={a.id}><p><strong>{a.name}</strong>: {awayText(a)}{a.note ? `. ${a.note}` : ""}</p></li>)}</ul>}</FirstRows>
        )}
      </Section>
    </>
  );
}

const span = (h: Hours): string => `${clockText(h.from)} to ${clockText(h.to)}`;
function Cell({ p, day, label, away }: { p: StaffPerson; day: string; label: string; away: Away[] }) {
  const hours = p.work.filter((h) => h.day === weekdayOf(day)).sort((a, b) => a.from.localeCompare(b.from));
  const off = away.filter((a) => a.who === p.id && dayOfMoment(a.startsAt) <= day && dayOfMoment(new Date(Date.parse(a.endsAt) - 1).toISOString()) >= day), all = off.some((a) => wholeDays(a) || dayOfMoment(a.startsAt) < day && dayOfMoment(a.endsAt) > day);
  return (
    <td data-label={label} className={hours.length || off.length ? undefined : "is-off"}>
      {all ? <strong>Away</strong> : hours.length ? hours.map(span).join(", ") : <span className="muted">Off</span>}
      {!all && off.map((a) => <span key={a.id} className="team-off">Away {dayOfMoment(a.startsAt) === dayOfMoment(a.endsAt) ? spanText(a.startsAt, a.endsAt) : "part of the day"}</span>)}
    </td>
  );
}
