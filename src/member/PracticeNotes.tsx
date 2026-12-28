// How the dog did: a note with every practice, and the earlier notes about the skills picked now (Seth, Dec 28 2026).
import { useId } from "react";
import { NOTE_MAX } from "../lib/handler";
import { earlierNotes, type PracticeSession } from "../lib/practice";
import { longDay } from "./parts";

export function NoteField({ dog, note, onChange }: { dog: string; note: string; onChange: (note: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>How did {dog} do?</label>
      <p className="hint" id={`${id}-h`}>What went well, and what to work on next. You see this again when you pick the same skill, and your trainer can read it.</p>
      <textarea id={id} rows={3} required maxLength={NOTE_MAX} aria-describedby={`${id}-h`} value={note} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** What they wrote the last times they worked on the skills picked. Nothing until a skill with a note is picked. */
export function EarlierNotes({ sessions, dog, picked }: { sessions: PracticeSession[]; dog: string; picked: string[] }) {
  const headId = useId();
  const notes = earlierNotes(sessions, dog, picked);
  if (!notes.length) return null;
  return (
    <section className="earlier" aria-labelledby={headId}>
      <h3 id={headId}>Your last notes</h3>
      <ul>
        {notes.map(({ session: s, about }) => (
          <li key={s.ref}>
            <p className="sent-meta"><strong>{about.join(", ")}</strong> · {longDay(s.date)}</p>
            <p className="sent-note">{s.note}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
