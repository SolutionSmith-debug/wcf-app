import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { signupsApi, signupsErrorText } from "../lib/event-signups-api";
import { NOTE_MAX, priorityTypes, type EventNote, type NoteFacts, type PersonSignups, type SignupState } from "../lib/event-signups";
import { fullDay } from "../lib/format";
import { onLink } from "../lib/router";
import { ApiError } from "../lib/api";
import "../styles/event-signups.css";

export const STATE_WORDS: Record<SignupState, string> = { signed_up: "Signed up", came: "Came", no_show: "Didn't come", canceled: "Canceled", invited: "Invited, no answer" };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const hoursWords = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${n === 1 ? "hour" : "hours"}`;

/** What someone's notes add up to, in one line. Nothing when there are none. */
export function Facts({ f }: { f: NoteFacts }) {
  if (f.notes === 0) return null;
  return (
    <span className="es-facts">
      {f.great > 0 && <span className="tag">Great job{f.great > 1 && ` × ${f.great}`}</span>}
      {f.problems > 0 && <span className="tag">Had problems{f.problems > 1 && ` × ${f.problems}`}</span>}
      {f.types.length > 0 && <span>Ask first for: {f.types.join(", ")}</span>}
      {f.great + f.problems === 0 && f.types.length === 0 && <span>{plural(f.notes, "note")}</span>}
    </span>
  );
}
export const factsFrom = (p: PersonSignups): NoteFacts =>
  ({ notes: p.notes.length, great: p.notes.filter((n) => n.rating === "Great job").length, problems: p.notes.filter((n) => n.rating === "Had problems").length, types: priorityTypes(p) });

/**
 * A note about one person: how it went, what to ask them for first, and what happened. events: let the staff member say which
 * event it's from (null = no event in particular); without it the note is about eventId.
 */
export function NoteForm({ personId, name, eventId, events, ratings, types, onSaved, onCancel }: {
  personId: string; name: string; eventId: string | null; events?: { id: string; name: string; start: string }[]; ratings: string[]; types: string[];
  onSaved: (p: PersonSignups) => void; onCancel?: () => void;
}) {
  const id = useId();
  const [event, setEvent] = useState(eventId);
  const [rating, setRating] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { if (onCancel) first.current?.focus(); }, []); // opened by a button in a list: go to it
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!rating && picked.length === 0 && !text.trim()) return setErr("Pick how it went, pick a kind of event, or write a note first.");
    setBusy(true);
    setErr(null);
    try {
      const p = await signupsApi.addNote({ personId, eventId: event, rating, types: picked, text });
      setRating(null);
      setPicked([]);
      setText("");
      onSaved(p);
    } catch (x) {
      setErr(signupsErrorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="es-note-form" onSubmit={save} aria-label={`A note about ${name}`}>
      {events && (
        <div className="field">
          <label htmlFor={`${id}-e`}>Which event?</label>
          <select id={`${id}-e`} value={event ?? ""} onChange={(e) => setEvent(e.target.value || null)}>
            <option value="">No event in particular</option>
            {events.map((e) => <option key={e.id} value={e.id}>{e.name}, {fullDay(e.start)}</option>)}
          </select>
        </div>
      )}
      <fieldset className="field es-rating">
        <legend>How did it go?</legend>
        {ratings.map((r, i) => (
          <label key={r} className="check"><input ref={i === 0 ? first : undefined} type="radio" name={`${id}-r`} checked={rating === r} onChange={() => setRating(r)} /><span>{r}</span></label>
        ))}
        {rating && <button type="button" className="link-btn" onClick={() => setRating(null)}>Clear</button>}
      </fieldset>
      <fieldset className="skills">
        <legend>Ask them first for</legend>
        {types.map((t) => (
          <label key={t} className="check"><input type="checkbox" checked={picked.includes(t)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t] : p.filter((x) => x !== t)))} /><span>{t}</span></label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-t`}>What happened? <span className="hint-inline">(optional)</span></label>
        <textarea id={`${id}-t`} rows={3} maxLength={NOTE_MAX} value={text} aria-describedby={`${id}-h`} onChange={(e) => setText(e.target.value)} />
        <span className="hint" id={`${id}-h`}>{name} doesn&rsquo;t see this in the app, but write it as if they might read it one day. Leave out health, program and family details.</span>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <p className="form-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save note"}</button>
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>}
      </p>
    </form>
  );
}

export function NoteRow({ n, event, onRemove }: { n: EventNote; event: string | null; onRemove?: () => Promise<void> }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const which = `${event ?? "the note"}${n.on ? ` from ${fullDay(n.on)}` : ""}`;
  return (
    <li className="es-note">
      <p className="es-note-head">{n.rating && <span className="tag">{n.rating}</span>}<strong>{event ?? "No event in particular"}</strong></p>
      {n.text && <p className="es-note-text">{n.text}</p>}
      {n.types.length > 0 && <p>Ask first for: {n.types.join(", ")}</p>}
      <p className="row-meta">{[n.by, n.on && fullDay(n.on)].filter(Boolean).join(" · ")}</p>
      {onRemove && (sure ? (
        <div className="row-actions" role="group" aria-label={`Remove the note about ${which}?`}>
          <span>Remove this note?</span>
          <button type="button" className="btn-line" autoFocus disabled={busy} onClick={() => { setBusy(true); void onRemove().finally(() => { setBusy(false); setSure(false); }); }}>Remove it</button>
          <button type="button" className="link-btn" onClick={() => setSure(false)}>Keep it</button>
        </div>
      ) : <button type="button" className="link-btn" onClick={() => setSure(true)}>Remove<span className="sr-only"> the note about {which}</span></button>)}
    </li>
  );
}

/** On someone's page: their events and what staff noted. Nothing for staff without the role, or when there's nothing to show. */
export function EventNotesPanel({ personId }: { personId: string }) {
  const [p, setP] = useState<PersonSignups | null>(null);
  const [down, setDown] = useState(false);
  useEffect(() => {
    let live = true;
    setP(null);
    setDown(false);
    signupsApi.person(personId).then((x) => live && setP(x)).catch((e) => live && setDown(!(e instanceof ApiError && (e.status === 403 || e.status === 404 || e.status === 401))));
    return () => { live = false; };
  }, [personId]);
  if (down) return <section className="panel" aria-labelledby="es-panel"><div className="panel-head"><h2 id="es-panel">Events and volunteering</h2></div><p className="empty">Event sign-ups can&rsquo;t be shown right now.</p></section>;
  if (!p || (p.events.length === 0 && p.notes.length === 0 && !p.agreedOn)) return null;
  const types = priorityTypes(p), came = p.events.filter((e) => e.state === "came").length;
  const eventName = (id: string | null) => p.events.find((e) => e.id === id)?.name ?? null;
  return (
    <section className="panel" aria-labelledby="es-panel">
      <div className="panel-head"><h2 id="es-panel">Events and volunteering</h2></div>
      <p>{[`${plural(p.events.filter((e) => e.state !== "canceled" && e.state !== "invited").length, "event")} signed up for`, `came to ${came}`, p.hours > 0 ? `${hoursWords(p.hours)} given` : null].filter(Boolean).join(" · ")}</p>
      {types.length > 0 && <p><strong>Ask first for:</strong> {types.join(", ")}</p>}
      {p.notes.length > 0 && <ul className="rows">{p.notes.slice(0, 3).map((n) => <NoteRow key={n.id} n={n} event={eventName(n.eventId)} />)}</ul>}
      <p><a href={`/event-signups/person/${p.personId}`} onClick={onLink}>{p.notes.length > 3 ? `See all ${p.notes.length} notes, or add one` : "See their events, or add a note"}</a></p>
    </section>
  );
}
