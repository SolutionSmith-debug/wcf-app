import type { DogLesson } from "../lib/dog-lessons";

/** Every 3D dog lesson: open it on the dog, or read its steps here. forMember keeps a handler on the member side (dog-lessons.ts). */
export function DogLessonList({ lessons, forMember = false }: { lessons: DogLesson[]; forMember?: boolean }) {
  if (lessons.length === 0) return <p className="empty">No lessons yet.</p>;
  return (
    <ol className="dog-lessons">
      {lessons.map((l) => (
        <li key={l.id}>
          <h3>{l.title}</h3>
          <p className="row-meta">Draft, waiting for a vet to review</p>
          <a className="btn-line" href={`/dog3d/?lesson=${encodeURIComponent(l.id)}${forMember ? "&for=member" : ""}`} aria-label={`Open on the 3D dog: ${l.title}`}>Open on the 3D dog</a>
          {l.steps.length > 0 && (
            <details className="more">
              <summary>Read the {l.steps.length === 1 ? "step" : `${l.steps.length} steps`}<span className="sr-only"> of {l.title}</span></summary>
              <ol>
                {l.steps.map((s, i) => (
                  <li key={i}>
                    <strong>{s.title}</strong>
                    <p>{s.text}</p>
                    {s.note && <p>Note: {s.note}</p>}
                    {s.sources.length > 0 && <p className="row-meta">Sources: {s.sources.join("; ")}</p>}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}
