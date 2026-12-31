import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BOOKING_MAX, eventProblem, type GoogleEvent, type GoogleEventForm } from "../../lib/booking";
import { calendarError, googleApi, momentIn } from "../../lib/calendar-api";
import { etInput } from "../../lib/format";

/** Adding something to WCF's Google calendar, or changing it. Everyone the calendar is shared with sees what is typed here. */
export function EventForm({ event, start, onDone, onCancel }: { event?: GoogleEvent; start: string; onDone: (e: GoogleEvent, said: string) => void; onCancel: () => void }) {
  const id = useId(), head = useRef<HTMLHeadingElement>(null);
  const [title, setTitle] = useState(event?.title ?? ""), [allDay, setAllDay] = useState(event ? event.startsAt === null : false);
  const [day, setDay] = useState(event?.day ?? start), [lastDay, setLastDay] = useState(event?.lastDay ?? event?.day ?? start);
  const [from, setFrom] = useState(event?.startsAt ? etInput(event.startsAt) : `${start}T10:00`), [to, setTo] = useState(event?.endsAt ? etInput(event.endsAt) : `${start}T11:00`);
  const [place, setPlace] = useState(event?.place ?? ""), [notes, setNotes] = useState(event?.notes ?? "");
  const [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  useEffect(() => head.current?.focus(), []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f: GoogleEventForm = { title: title.trim(), allDay, day: allDay ? day : "", lastDay: allDay ? lastDay : "", startsAt: allDay ? "" : momentIn(from), endsAt: allDay ? "" : momentIn(to), place: place.trim(), notes: notes.trim() };
    const wrong = eventProblem(f);
    if (wrong) return setBad(wrong);
    setBusy(true);
    setBad(null);
    try {
      const r = event ? await googleApi.change(event, f) : await googleApi.add(f);
      onDone(r.event, event ? "Changed on the calendar." : "It’s on the calendar, and on WCF’s Google calendar.");
    } catch (x) {
      setBad(calendarError(x));
      setBusy(false);
    }
  };
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`} ref={head} tabIndex={-1}>{event ? "Change it" : "Add to the calendar"}</h2></div>
      <p className="hint">Everyone who has WCF&rsquo;s Google calendar sees this, also on their phones. Leave out the names of people WCF serves and anything private about them.</p>
      <form className="stack cal-form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="field">
          <label htmlFor={`${id}-t`}>What is it?</label>
          <input id={`${id}-t`} type="text" maxLength={BOOKING_MAX.title} value={title} disabled={busy} aria-required="true" onChange={(e) => setTitle(e.target.value)} />
        </div>
        <label className="check"><input type="checkbox" checked={allDay} disabled={busy} onChange={(e) => setAllDay(e.target.checked)} /><span>All day</span></label>
        <div className="cal-two">
          {allDay ? (
            <>
              <div className="field"><label htmlFor={`${id}-d`}>First day</label><input id={`${id}-d`} type="date" value={day} disabled={busy} onChange={(e) => { setDay(e.target.value); if (lastDay < e.target.value) setLastDay(e.target.value); }} /></div>
              <div className="field"><label htmlFor={`${id}-l`}>Last day</label><input id={`${id}-l`} type="date" value={lastDay} disabled={busy} onChange={(e) => setLastDay(e.target.value)} /></div>
            </>
          ) : (
            <>
              <div className="field"><label htmlFor={`${id}-f`}>Starts <span className="opt">(Eastern time)</span></label><input id={`${id}-f`} type="datetime-local" value={from} disabled={busy} onChange={(e) => { const v = e.target.value; if (v.length === 16 && from.length === 16 && to.length === 16) setTo(later(v, from, to)); setFrom(v); }} /></div>
              <div className="field"><label htmlFor={`${id}-e`}>Ends <span className="opt">(Eastern time)</span></label><input id={`${id}-e`} type="datetime-local" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} /></div>
            </>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${id}-p`}>Where <span className="opt">(optional)</span></label>
          <input id={`${id}-p`} type="text" maxLength={BOOKING_MAX.place} value={place} disabled={busy} onChange={(e) => setPlace(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-n`}>Notes <span className="opt">(optional)</span></label>
          <textarea id={`${id}-n`} rows={3} maxLength={BOOKING_MAX.details} value={notes} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {bad && <p className="error" role="alert">{bad}</p>}
        <p className="row-actions">
          <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : event ? "Save the change" : "Add it"}</button>
          <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
        </p>
      </form>
    </section>
  );
}
/** The end moves along with the start, so a meeting keeps its length. */
function later(start: string, was: string, end: string): string {
  const ms = (s: string) => Date.parse(`${s}:00Z`), t = ms(end) + ms(start) - ms(was);
  return Number.isNaN(t) ? end : new Date(t).toISOString().slice(0, 16);
}
