import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { joined, minutesOfMoment, dayOfMoment, weekdayOf, WEEK } from "../../lib/booking";
import { longDay } from "../../lib/format";
import { MEETING_LENGTHS, SCHEDULE_MAX, clashes, freeTimes, isRepeats, meetingProblem, momentAt, repeatText, type MeetingForm as Form, type Repeats, type Schedules } from "../../lib/schedule";
import { TimeChips } from "./TimeChips";

const lengthText = (m: number): string => (m < 60 ? `${m} minutes` : m % 60 === 0 ? `${m / 60} ${m === 60 ? "hour" : "hours"}` : `${Math.floor(m / 60)} ${m < 120 ? "hour" : "hours"} ${m % 60} minutes`);
/** How a meeting that starts on this day can repeat, in words. */
const repeats = (day: string): [Repeats, string][] => {
  const w = day ? WEEK[weekdayOf(day) - 1] : "same day";
  return [["none", "Just once"], ["week", `Every ${w}`], ["two_weeks", `Every other ${w}`], ["month", day ? repeatText({ day, repeats: "month", until: null }) : "Every month"]];
};

/**
 * Setting up a meeting, or changing one (Seth, Dec 31 2026: "set their time for meetings, and set recurring meetings"). one: a single day
 * of a repeating meeting, held at another time, so it can't repeat itself.
 */
export function MeetingForm({ d, start, title, button, one = false, answered = false, busy, bad, onSave, onCancel }: {
  d: Schedules; start: Form; title: string; button: string; one?: boolean; /** Someone said yes or no already. */ answered?: boolean; busy: boolean; bad: string | null; onSave: (f: Form) => void; onCancel: () => void;
}) {
  const id = useId(), head = useRef<HTMLHeadingElement>(null), [f, setF] = useState(start), [wrong, setWrong] = useState<string | null>(null), [looking, setLooking] = useState(false);
  useEffect(() => { head.current?.focus(); }, []);
  const set = (part: Partial<Form>) => { setWrong(null); setF((x) => ({ ...x, ...part })); };
  const others = d.people.filter((p) => p.id !== d.me), self = d.people.find((p) => p.id === d.me), names = (ids: string[]) => ids.flatMap((x) => others.find((p) => p.id === x)?.name ?? []);
  const who = f.everyone ? d.people.map((p) => p.id) : [d.me, ...f.people], ready = /^\d{4}-\d{2}-\d{2}$/.test(f.day) && /^\d{2}:\d{2}$/.test(f.start), at = ready ? momentAt(f.day, f.start) : "";
  const free = useMemo(() => (looking ? freeTimes(d, { who: f.everyone ? d.people.filter((p) => p.work.length).map((p) => p.id) : [d.me, ...f.people], minutes: f.minutes, from: f.day }) : []), [looking, d, f.everyone, f.people, f.minutes, f.day]);
  // A meeting that is being changed is on everyone's calendar already, so it would only cross itself.
  const cross = ready && !start.title ? clashes(d, who, at, f.minutes).map((n) => (n === self?.name ? "You" : n)) : [], mine = self?.link ?? null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: Form = { ...f, title: f.title.trim(), place: f.place.trim(), link: f.link.trim(), notes: f.notes.trim(), until: f.repeats === "none" ? "" : f.until, people: f.everyone ? [] : f.people }, no = meetingProblem(next);
    setWrong(no);
    if (!no) onSave(next);
  };
  const moved = answered && (f.day !== start.day || f.start !== start.start || f.repeats !== start.repeats);
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`} ref={head} tabIndex={-1}>{title}</h2></div>
      <form className="stack cal-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor={`${id}-t`}>What is it?</label>
          <input id={`${id}-t`} type="text" maxLength={SCHEDULE_MAX.title} value={f.title} disabled={busy} aria-required="true" aria-describedby={`${id}-th`} onChange={(e) => set({ title: e.target.value })} />
          <p className="hint" id={`${id}-th`}>Leave out the names of people WCF serves.</p>
        </div>
        <fieldset className="hours">
          <legend>Who comes</legend>
          <div className="radios">
            <label><input type="radio" name={`${id}-e`} checked={!f.everyone} disabled={busy} onChange={() => set({ everyone: false })} />People I pick</label>
            <label><input type="radio" name={`${id}-e`} checked={f.everyone} disabled={busy} onChange={() => set({ everyone: true })} />Everyone in the Team Room</label>
          </div>
          {f.everyone ? <p className="hint after">Everyone sees it, and it goes on WCF&rsquo;s Google calendar.</p> : (
            <>
              {others.length === 0 ? <p className="hint after">Nobody else is in the Team Room yet.</p> : (
                <div className="takes">{others.map((p) => <label key={p.id} className="check"><input type="checkbox" checked={f.people.includes(p.id)} disabled={busy} onChange={(e) => set({ people: e.target.checked ? [...f.people, p.id] : f.people.filter((x) => x !== p.id) })} /><span>{p.name}</span></label>)}</div>
              )}
              <p className="hint">Only the people you pick see what it is. Everyone else sees that you&rsquo;re busy.</p>
            </>
          )}
        </fieldset>
        <div className="cal-two">
          <div className="field"><label htmlFor={`${id}-d`}>{f.repeats === "none" ? "Day" : "First day"}</label><input id={`${id}-d`} type="date" value={f.day} disabled={busy} onChange={(e) => set({ day: e.target.value })} /></div>
          <div className="field"><label htmlFor={`${id}-s`}>Starts <span className="opt">(Eastern time)</span></label><input id={`${id}-s`} type="time" value={f.start} disabled={busy} onChange={(e) => set({ start: e.target.value })} /></div>
          <div className="field">
            <label htmlFor={`${id}-m`}>How long</label>
            <select id={`${id}-m`} value={f.minutes} disabled={busy} onChange={(e) => set({ minutes: Number(e.target.value) })}>{[...new Set([...MEETING_LENGTHS, f.minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{lengthText(m)}</option>)}</select>
          </div>
          {!one && (
            <div className="field">
              <label htmlFor={`${id}-r`}>How often</label>
              <select id={`${id}-r`} value={f.repeats} disabled={busy} onChange={(e) => { if (isRepeats(e.target.value)) set({ repeats: e.target.value }); }}>{repeats(f.day).map(([k, text]) => <option key={k} value={k}>{text}</option>)}</select>
            </div>
          )}
          {!one && f.repeats !== "none" && (
            <div className="field"><label htmlFor={`${id}-u`}>Last day <span className="opt">(blank: it goes on)</span></label><input id={`${id}-u`} type="date" value={f.until} disabled={busy} onChange={(e) => set({ until: e.target.value })} /></div>
          )}
        </div>
        {(f.everyone || f.people.length > 0) && (looking ? (
          <div>
            <p className="book-label">Times that work for {f.everyone ? "everyone" : joined(["you", ...names(f.people)])}</p>
            {free.length === 0 ? <p className="hint">No time in the next three weeks is free for all of them.</p>
              : <TimeChips label="Times that work" times={free} picked={at} busy={busy} onPick={(t) => set({ day: dayOfMoment(t), start: hm(minutesOfMoment(t)) })} />}
            <p className="hint">Inside the hours people filled in, or 9 AM to 5 PM on weekdays for anyone who hasn&rsquo;t.</p>
          </div>
        ) : <p><button type="button" className="btn-line" disabled={busy} onClick={() => setLooking(true)}>Find a time that works</button></p>)}
        {cross.length > 0 && <p className="notice-plain" role="status">{joined(cross)} {cross.length === 1 && cross[0] !== "You" ? "has" : "have"} something else on {longDay(f.day)} at that time. You can still set it.</p>}
        <div className="cal-two">
          <div className="field"><label htmlFor={`${id}-p`}>Where <span className="opt">(optional)</span></label><input id={`${id}-p`} type="text" maxLength={SCHEDULE_MAX.place} value={f.place} disabled={busy} onChange={(e) => set({ place: e.target.value })} /></div>
          <div className="field">
            <label htmlFor={`${id}-z`}>Zoom link <span className="opt">(optional)</span></label>
            <input id={`${id}-z`} type="url" maxLength={SCHEDULE_MAX.link} value={f.link} disabled={busy} onChange={(e) => set({ link: e.target.value })} />
            {mine && f.link !== mine && <p className="after"><button type="button" className="link-btn" disabled={busy} onClick={() => set({ link: mine })}>Use my Zoom link</button></p>}
          </div>
        </div>
        <div className="field"><label htmlFor={`${id}-n`}>Notes <span className="opt">(optional)</span></label><textarea id={`${id}-n`} rows={3} maxLength={SCHEDULE_MAX.notes} value={f.notes} disabled={busy} onChange={(e) => set({ notes: e.target.value })} /></div>
        {moved && <p className="notice-plain" role="status">With a new day or time, everyone is asked again whether they can come.</p>}
        {(wrong ?? bad) && <p className="error" role="alert">{wrong ?? bad}</p>}
        <p className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : button}</button><button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button></p>
      </form>
    </section>
  );
}
const hm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
