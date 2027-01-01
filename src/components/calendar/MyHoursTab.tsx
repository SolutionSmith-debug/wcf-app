import { useEffect, useId, useState, type FormEvent } from "react";
import { BOOKING_TRACK_LABEL, hoursProblem, inWeek, type BookingTrack } from "../../lib/booking";
import { momentIn, schedulesApi } from "../../lib/calendar-api";
import { addDays, todayEt } from "../../lib/format";
import { SCHEDULE_MAX, awayText, mayTakeCalls, momentAt, type Schedules, type StaffPerson } from "../../lib/schedule";
import { LoadError } from "../LoadError";
import { Said } from "../Said";
import { Section } from "../Section";
import { HoursRows } from "./HoursRows";
import { useSchedules } from "./useSchedules";

/**
 * One person's own week (Seth, Dec 31 2026: "set their availability for front-end users And also set their work availability only visible
 * to other backend users"): when they work and are away, for staff only, and when they take calls with members. Whose it is comes from
 * who signed in.
 */
export function MyHoursTab() {
  const s = useSchedules(), me = s.d?.people.find((p) => p.id === s.d?.me);
  if (!s.d) return s.err ? <LoadError err={s.err} retry={s.retry} /> : <p className="empty">Loading…</p>;
  return (
    <>
      <Said text={s.said} />
      {s.bad && <p className="error" role="alert">{s.bad}</p>}
      {me ? <Week key={me.id} me={me} mayTake={s.d.tracks.filter((t) => mayTakeCalls(me, [t]))} s={s} /> : <p className="notice-plain">Your hours can&rsquo;t be shown right now. Refresh the page.</p>}
      <TimeAway d={s.d} s={s} />
    </>
  );
}
type Use = ReturnType<typeof useSchedules>;

function Week({ me, mayTake, s }: { me: StaffPerson; mayTake: BookingTrack[]; s: Use }) {
  const id = useId();
  const [work, setWork] = useState(() => inWeek(me.work)), [book, setBook] = useState(() => inWeek(me.book)), [takes, setTakes] = useState<BookingTrack[]>(me.takes), [link, setLink] = useState(me.link ?? "");
  const [wrong, setWrong] = useState<string | null>(null), calls = mayTake.length > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const theirs = takes.filter((t) => mayTake.includes(t)), whose = book.length === 0 ? [] : mayTake.length === 1 ? mayTake : theirs, inWork = hoursProblem(work, 15), inBook = hoursProblem(book, 15);
    const bad = inWork ? `Hours you work: ${inWork}` : inBook ? `Hours for calls: ${inBook}` : book.length > 0 && whose.length === 0 ? "Tick whose calls you take." : null;
    setWrong(bad);
    if (!bad) void s.press(() => schedulesApi.hours({ work, book, takes: whose, link: link.trim() }), "Your hours are saved.");
  };
  return (
    <form onSubmit={submit} noValidate aria-label="Your hours">
      <Section id="work" title="When you work" hint="Only people in the Team Room see this, so they know when to reach you and when to set a meeting.">
        <HoursRows legend="Your work week" hours={work} busy={s.busy} onChange={setWork} />
      </Section>
      {calls && (
        <Section id="calls" title="When you take calls with members" hint="Members ask for a time with the parts of the week that suit them. They see which parts usually have someone at WCF, never whose hours they are. Your first name shows to a member only once a time is set with you.">
          <HoursRows legend="Hours for calls" hours={book} busy={s.busy} onChange={setBook} />
          {book.length === 0 && work.length > 0 && <p><button type="button" className="link-btn" disabled={s.busy} onClick={() => setBook(work)}>Use the same hours as your work week</button></p>}
          {mayTake.length > 1 && (
            <fieldset className="hours">
              <legend>Whose calls you take</legend>
              <div className="takes">
                {mayTake.map((t) => <label key={t} className="check"><input type="checkbox" checked={takes.includes(t)} disabled={s.busy} onChange={(e) => setTakes(e.target.checked ? [...takes, t] : takes.filter((x) => x !== t))} /><span>{BOOKING_TRACK_LABEL[t]}</span></label>)}
              </div>
            </fieldset>
          )}
        </Section>
      )}
      <section className="panel" aria-label="Your Zoom link, and Save">
        <div className="stack cal-form">
          <div className="field">
            <label htmlFor={`${id}-z`}>Your own Zoom link <span className="opt">(optional)</span></label>
            <p className="hint" id={`${id}-zh`}>The link people join with, filled in for you when you set a Zoom call or a meeting. Turn on the waiting room in Zoom.</p>
            <input id={`${id}-z`} type="url" maxLength={SCHEDULE_MAX.link} value={link} disabled={s.busy} aria-describedby={`${id}-zh`} onChange={(e) => setLink(e.target.value)} />
          </div>
          {wrong && <p className="error" role="alert">{wrong}</p>}
          <p className="row-actions"><button type="submit" className="btn-red" disabled={s.busy}>{s.busy ? "Saving…" : "Save my hours"}</button></p>
        </div>
      </section>
    </form>
  );
}

function TimeAway({ d, s }: { d: Schedules; s: Use }) {
  const id = useId(), mine = d.away.filter((a) => a.mine && Date.parse(a.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)), today = todayEt();
  const [open, setOpen] = useState(false), [part, setPart] = useState(false), [first, setFirst] = useState(today), [last, setLast] = useState(today), [from, setFrom] = useState(`${today}T12:00`), [to, setTo] = useState(`${today}T17:00`), [note, setNote] = useState(""), [wrong, setWrong] = useState<string | null>(null);
  useEffect(() => { if (!open) setNote(""); }, [open]);
  const add = (e: FormEvent) => {
    e.preventDefault();
    const startsAt = part ? momentIn(from) : momentAt(first, "00:00"), endsAt = part ? momentIn(to) : last ? momentAt(addDays(last, 1), "00:00") : "";
    const bad = !startsAt || !endsAt ? "Fill in when you’re away." : endsAt <= startsAt ? "It ends before it starts." : Date.parse(endsAt) <= Date.now() ? "That is over already." : null;
    setWrong(bad);
    if (!bad) void s.press(() => schedulesApi.away({ startsAt, endsAt, note: note.trim() }), "Your time away is on the calendar for the Team Room.").then((ok) => { if (ok) setOpen(false); });
  };
  return (
    <Section id="away" title="Time away" count={mine.length} hint="Days off and hours you can’t. Everyone in the Team Room sees it. Meetings and calls already set stay as they are.">
      {mine.length === 0 ? <p className="empty">Nothing coming up.</p> : (
        <ul className="booked staff">
          {mine.map((a) => (
            <li key={a.id}>
              <p><strong>{awayText(a)}</strong>{a.note ? `. ${a.note}` : ""}</p>
              <p className="row-actions"><button type="button" className="btn-line" disabled={s.busy} onClick={() => void s.press(() => schedulesApi.back(a.id), "That time away is off the calendar.")}>I&rsquo;ll be here after all<span className="sr-only">: {awayText(a)}</span></button></p>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <form className="stack cal-form" onSubmit={add} noValidate aria-label="Add time away">
          <label className="check"><input type="checkbox" checked={part} disabled={s.busy} onChange={(e) => setPart(e.target.checked)} /><span>Only part of a day</span></label>
          <div className="cal-two">
            {part ? (
              <>
                <div className="field"><label htmlFor={`${id}-f`}>From <span className="opt">(Eastern time)</span></label><input id={`${id}-f`} type="datetime-local" value={from} disabled={s.busy} onChange={(e) => { setFrom(e.target.value); if (e.target.value.slice(0, 10) > to.slice(0, 10)) setTo(`${e.target.value.slice(0, 10)}${to.slice(10)}`); }} /></div>
                <div className="field"><label htmlFor={`${id}-t`}>To <span className="opt">(Eastern time)</span></label><input id={`${id}-t`} type="datetime-local" value={to} disabled={s.busy} onChange={(e) => setTo(e.target.value)} /></div>
              </>
            ) : (
              <>
                <div className="field"><label htmlFor={`${id}-d`}>First day away</label><input id={`${id}-d`} type="date" value={first} disabled={s.busy} onChange={(e) => { setFirst(e.target.value); if (last < e.target.value) setLast(e.target.value); }} /></div>
                <div className="field"><label htmlFor={`${id}-l`}>Last day away</label><input id={`${id}-l`} type="date" value={last} disabled={s.busy} onChange={(e) => setLast(e.target.value)} /></div>
              </>
            )}
          </div>
          <div className="field">
            <label htmlFor={`${id}-n`}>Note <span className="opt">(optional, everyone in the Team Room sees it)</span></label>
            <input id={`${id}-n`} type="text" maxLength={SCHEDULE_MAX.away} value={note} disabled={s.busy} onChange={(e) => setNote(e.target.value)} />
          </div>
          {wrong && <p className="error" role="alert">{wrong}</p>}
          <p className="row-actions"><button type="submit" className="btn-red" disabled={s.busy}>{s.busy ? "Saving…" : "Add it"}</button><button type="button" className="btn-line" disabled={s.busy} onClick={() => setOpen(false)}>Cancel</button></p>
        </form>
      ) : <p><button type="button" className="btn-line" onClick={() => { s.clear(); setWrong(null); setOpen(true); }}>Add time away</button></p>}
    </Section>
  );
}
