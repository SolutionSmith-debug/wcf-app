import { useId, useState, type FormEvent } from "react";
import { api, errorText } from "../../lib/api";
import type { SearchData } from "../../lib/types";

export interface Picked { id: string; name: string }

/** Find a volunteer by name, email or phone, and pick them. `forWhat` tells the searches on one page apart for a screen reader. */
export function PersonPicker({ who, forWhat, onPick }: { who: Picked | null; forWhat: string; onPick: (p: Picked | null) => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ data: SearchData | null; err: string | null }>({ data: null, err: null });
  const search = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q.length < 2) return setFound({ data: null, err: "Type at least 2 letters or numbers to search." });
    setFound({ data: null, err: null });
    api.people(q).then((data) => setFound({ data, err: null })).catch((x) => setFound({ data: null, err: errorText(x) }));
  };
  const pick = (p: Picked) => {
    onPick(p);
    setText("");
    setFound({ data: null, err: null });
  };
  if (who) return <p className="picked">Volunteer: <strong>{who.name}</strong> <button type="button" className="link-btn" onClick={() => onPick(null)}>Change</button></p>;
  return (
    <>
      <form className="search" role="search" aria-label={`Find the volunteer, ${forWhat}`} onSubmit={search}>
        <label htmlFor={id}>Find the volunteer</label>
        <div className="search-row">
          <input id={id} type="search" value={text} maxLength={80} autoComplete="off" placeholder="Name, email or phone" onChange={(x) => setText(x.target.value)} />
          <button type="submit" className="btn-line">Search</button>
        </div>
      </form>
      {found.err && <p className="error" role="alert">{found.err}</p>}
      {found.data && (found.data.people.length === 0 ? <p className="empty">No one found. Add new volunteers in Salesforce, or as a walk-in at an event.</p> : (
        <ul className="rows">
          {found.data.people.map((p) => (
            <li key={p.id} className="vol-row">
              <div className="vol-who"><span className="vol-name">{p.name}</span><span className="row-meta">{[p.place, p.status].filter(Boolean).join(" · ")}</span></div>
              <div className="vol-acts"><button type="button" className="btn-line" aria-label={`Pick ${p.name}`} onClick={() => pick({ id: p.id, name: p.name })}>Pick</button></div>
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}
