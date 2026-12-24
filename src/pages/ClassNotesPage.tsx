import "../styles/classes.css";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CLASS_NOTE_MAX, type ClassNotePerson, type ClassNotes } from "../lib/class-plan";
import { classApi, classErrorText } from "../lib/class-plan-api";
import { fullDay } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { Said } from "../components/Said";
import { PersonLink, Section } from "../components/Section";

/**
 * Class notes (Seth, Dec 23 2026: whoever runs a class "will be able to do notes at the end ... on different people").
 * Everyone in one class, with notes from this class and earlier ones. The person never sees them in the app.
 */
export function ClassNotesPage({ cohort }: { cohort: string }) {
  const { data, err } = useData(() => classApi.notes(cohort), cohort, { text: classErrorText });
  const [d, setD] = useState<ClassNotes | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => setD(data), [data]);
  const remove = async (note: string) => {
    setSaid(null);
    setProblem(null);
    try {
      setD(await classApi.removeNote(cohort, note));
      setSaid("Note removed.");
    } catch (e) {
      setProblem(classErrorText(e));
    }
  };
  const row = (p: ClassNotePerson) => (
    <li key={p.personId} className="nc-row">
      {p.own ? <span>{p.name} <span className="muted small">(you)</span></span> : <PersonLink id={p.personId} name={p.name} />}
      <span className="row-meta">{p.own ? "Notes about you are for other staff." : p.notes.length === 0 ? "No notes yet" : `${p.notes.length} ${p.notes.length === 1 ? "note" : "notes"}`}</span>
      {!p.own && open !== p.personId && <button type="button" className="btn-line" onClick={() => { setOpen(p.personId); setSaid(null); }}>Add a note<span className="sr-only"> about {p.name}</span></button>}
      {open === p.personId && d && <Form cohort={cohort} p={p} choices={d.choices} onCancel={() => setOpen(null)} onSaved={(next) => { setD(next); setOpen(null); setSaid(`Saved your note about ${p.name}.`); }} />}
      {p.notes.length > 0 && (
        <ul className="nc-notes">
          {p.notes.map((n) => (
            <li key={n.id}>
              {n.tookPart && <p><strong>{n.tookPart}</strong></p>}
              {n.text && <p>{n.text}</p>}
              <span className="muted small">{[n.on && fullDay(n.on), n.by, !n.here && n.cohort && `from ${n.cohort}`].filter(Boolean).join(" · ")}</span>{" "}
              {n.here && <button type="button" className="link-btn" onClick={() => void remove(n.id)}>Remove<span className="sr-only"> this note about {p.name}</span></button>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
  const here = d?.people.filter((p) => !p.left) ?? [], left = d?.people.filter((p) => p.left) ?? [];
  return (
    <>
      <p className="back"><a href={`/resiliency?cohort=${encodeURIComponent(cohort)}`} onClick={onLink}>Back to the class</a></p>
      <div className="page-head">
        <h1>Class notes</h1>
        <p className="fresh">{d ? `${d.cohort.name}. ` : ""}How each person did, for the staff who run classes.</p>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <Said text={said} />
          {problem && <p className="error" role="alert">{problem}</p>}
          <Section id="cn-class" title="In this class" count={here.length} hint="Seen only by staff with the Class planning role. The person doesn't see notes in the app.">
            {here.length === 0 ? <p className="empty">Nobody is in this class yet.</p> : <ul className="rows">{here.map(row)}</ul>}
          </Section>
          {left.length > 0 && <Section id="cn-left" title="Left this class" count={left.length}><ul className="rows">{left.map(row)}</ul></Section>}
        </>
      )}
    </>
  );
}

function Form({ cohort, p, choices, onSaved, onCancel }: { cohort: string; p: ClassNotePerson; choices: string[]; onSaved: (d: ClassNotes) => void; onCancel: () => void }) {
  const id = useId(), first = useRef<HTMLInputElement>(null);
  const [part, setPart] = useState<string | null>(null), [text, setText] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  useEffect(() => first.current?.focus(), []);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!part && !text.trim()) return setErr("Pick how they took part, or write a note first.");
    setBusy(true);
    setErr(null);
    try {
      onSaved(await classApi.addNote({ cohort, person: p.personId, tookPart: part, text }));
    } catch (x) {
      setErr(classErrorText(x));
      setBusy(false);
    }
  };
  return (
    <form className="nc-form" onSubmit={save} aria-label={`A note about ${p.name}`}>
      <fieldset className="field">
        <legend>How did they take part?</legend>
        {choices.map((c, i) => <label key={c} className="check"><input ref={i === 0 ? first : undefined} type="radio" name={`${id}-c`} checked={part === c} onChange={() => setPart(c)} /><span>{c}</span></label>)}
        {part && <button type="button" className="link-btn" onClick={() => setPart(null)}>Clear</button>}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-t`}>Your note <span className="hint-inline">(optional)</span></label>
        <textarea id={`${id}-t`} rows={3} maxLength={CLASS_NOTE_MAX} value={text} aria-describedby={`${id}-h`} onChange={(e) => setText(e.target.value)} />
        <span className="hint" id={`${id}-h`}>{p.name} doesn&rsquo;t see this in the app, but write it as if they might read it one day. Leave out health and family details. Worried about someone&rsquo;s safety? Tell the safety lead: a note here alerts nobody.</span>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <p className="form-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save the note"}</button>
        <button type="button" className="btn-line" onClick={onCancel}>Cancel</button>
      </p>
    </form>
  );
}
