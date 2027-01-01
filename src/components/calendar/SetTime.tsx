import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { BOOKING_TRACK_LABEL, goodText, partOf, timeOfMoment, type BookingSet, type StaffBooking } from "../../lib/booking";
import { calendarError, momentIn, schedulesApi } from "../../lib/calendar-api";
import { addDays, etInput, todayEt } from "../../lib/format";
import { clashes, freeTimes, mayTakeCalls, type Schedules } from "../../lib/schedule";
import { useData } from "../../lib/useData";
import { LoadError } from "../LoadError";
import { TimeChips } from "./TimeChips";

/**
 * Giving a booking its day, its time and whoever takes it (Seth, Dec 31 2026: "back office personnel can select if/when they're going to
 * meet, and at that point the member will then see who they're booked with by the first name"). The times offered fit what the member
 * picked and the hours that person takes calls; any other day and time can be typed.
 */
export function SetTime(p: { b: StaffBooking; who: string; busy: boolean; bad: string | null; onSet: (v: BookingSet) => void; onCancel: () => void }) {
  const [from] = useState(todayEt), r = useData(() => schedulesApi.all(from, addDays(from, 30)), `set-${from}`, { text: calendarError });
  if (!r.data) return r.err ? <LoadError err={r.err} retry={r.retry} /> : <p className="empty">Looking at everyone&rsquo;s hours…</p>;
  return <Form {...p} d={r.data} />;
}

function Form({ b, who, d, busy, bad, onSet, onCancel }: { b: StaffBooking; who: string; d: Schedules; busy: boolean; bad: string | null; onSet: (v: BookingSet) => void; onCancel: () => void }) {
  const id = useId(), may = d.people.filter((p) => mayTakeCalls(p, b.track)), linkOf = (x: string) => may.find((p) => p.id === x)?.link ?? "";
  const [host, setHost] = useState(() => (b.host && may.some((p) => p.id === b.host) ? b.host : may.some((p) => p.id === d.me) ? d.me : ""));
  const [at, setAt] = useState(b.startsAt ? etInput(b.startsAt) : ""), [link, setLink] = useState(b.link ?? linkOf(host)), [wrong, setWrong] = useState<string | null>(null);
  const first = may.find((p) => p.id === host), moment = momentIn(at), good = b.good;
  const free = useMemo(() => (host ? freeTimes(d, { who: [host], minutes: b.minutes, call: { good, track: b.track } }) : []), [d, host, b.minutes, b.track, good]);
  useEffect(() => { document.getElementById(`${id}-w`)?.focus(); }, [id]);
  const pickHost = (x: string) => { setWrong(null); if (!link || link === linkOf(host)) setLink(linkOf(x)); setHost(x); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const no = !host ? "Pick who takes it." : !moment ? "Pick a time, or fill in the day and time." : Date.parse(moment) <= Date.now() ? "That day and time is over already." : b.how === "zoom" && !link.trim() ? "Paste the Zoom link they join with." : b.startsAt === moment && b.host === host && (b.how === "phone" || link.trim() === (b.link ?? "")) ? "That’s how it is now." : null;
    setWrong(no);
    if (!no) onSet({ rev: b.rev, startsAt: moment, host, link: b.how === "zoom" ? link.trim() : "" });
  };
  // Their own booking, on a day it is being moved from, isn't something else.
  const part = moment ? partOf(moment) : null, off = moment && good.length > 0 && !(part && good.includes(part)), cross = moment && host && moment !== b.startsAt ? clashes(d, [host], moment, b.minutes).length > 0 : false;
  return (
    <form className="stack set-time" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={`${id}-w`}>Who takes it</label>
        <select id={`${id}-w`} value={host} disabled={busy} onChange={(e) => pickHost(e.target.value)}>
          <option value="">Pick someone</option>
          {may.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === d.me ? " (you)" : ""}{p.takes.includes(b.track) ? "" : `, no hours for ${BOOKING_TRACK_LABEL[b.track]} calls`}</option>)}
        </select>
      </div>
      {host && (
        <div>
          <p className="book-label">Times that work for both</p>
          {free.length > 0 ? <TimeChips label="Times that work for both" times={free} picked={moment} busy={busy} onPick={(t) => { setWrong(null); setAt(etInput(t)); }} />
            : <p className="hint">In the next three weeks, {first?.id === d.me ? "you have" : `${first?.name} has`} nothing free that fits what {who} picked ({goodText(good).replace(/\.$/, "")}). Set another day and time here, or pick someone else.</p>}
        </div>
      )}
      <div className="field">
        <label htmlFor={`${id}-d`}>Day and time <span className="opt">(Eastern time)</span></label>
        <input id={`${id}-d`} type="datetime-local" value={at} disabled={busy} onChange={(e) => { setWrong(null); setAt(e.target.value); }} />
        {off && <p className="hint after" role="status">This isn&rsquo;t one of the times {who} picked. Call them first, so it works for them.</p>}
        {cross && <p className="hint after" role="status">{first?.id === d.me ? "You have" : `${first?.name} has`} something else at {timeOfMoment(moment)} that day.</p>}
      </div>
      {b.how === "zoom" && (
        <div className="field">
          <label htmlFor={`${id}-z`}>Zoom link they join with</label>
          <p className="hint" id={`${id}-zh`}>One that joins, with the waiting room on. Add yours under My hours to have it filled in here.</p>
          <input id={`${id}-z`} type="url" maxLength={255} value={link} disabled={busy} aria-describedby={`${id}-zh`} onChange={(e) => setLink(e.target.value)} />
        </div>
      )}
      <p className="hint">{who} sees the day, the time and {first ? `“${first.name.split(" ")[0]}”` : "a first name"}, never a last name.</p>
      {(wrong ?? bad) && <p className="error" role="alert">{wrong ?? bad}</p>}
      <p className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : b.startsAt ? "Save the change" : "Set this time"}</button><button type="button" className="btn-line" disabled={busy} onClick={onCancel}>{b.startsAt ? "Leave it" : "Not now"}</button></p>
    </form>
  );
}
