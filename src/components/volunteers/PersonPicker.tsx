import { useId } from "react";
import { FoundEmail, PersonFind, whyFound } from "../PersonFind";

export interface Picked { id: string; name: string }

/** Find a volunteer by name, email or phone, and pick them. `forWhat` tells the searches on one page apart for a screen reader. */
export function PersonPicker({ who, forWhat, onPick }: { who: Picked | null; forWhat: string; onPick: (p: Picked | null) => void }) {
  const id = useId();
  if (who) return <p className="picked">Volunteer: <strong>{who.name}</strong> <button type="button" className="link-btn" onClick={() => onPick(null)}>Change</button></p>;
  return (
    <PersonFind id={id} label="Find the volunteer" named={`Find the volunteer, ${forWhat}`} rowClass="vol-row"
      none="Add new volunteers in Salesforce, or as a walk-in at an event.">
      {(p, name, q) => (
        <>
          <div className="vol-who"><span className="vol-name">{name}</span><FoundEmail p={p} q={q} /><span className="row-meta">{[whyFound(p), p.place, p.status].filter(Boolean).join(" · ")}</span></div>
          <div className="vol-acts"><button type="button" className="btn-line" aria-label={`Pick ${p.name}`} onClick={() => onPick({ id: p.id, name: p.name })}>Pick</button></div>
        </>
      )}
    </PersonFind>
  );
}
