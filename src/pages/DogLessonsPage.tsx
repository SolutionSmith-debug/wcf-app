import { api } from "../lib/api";
import { useData } from "../lib/useData";
import { Section } from "../components/Section";

/** The 3D dog for trainers: every guided lesson, and the dog itself to explore. The 3D app is a page of its own (/dog3d/). */
export function DogLessonsPage() {
  const { data: d, err } = useData(() => api.dogLessons(), "dog-lessons");
  return (
    <>
      <div className="page-head">
        <h1>3D dog lessons</h1>
        <p className="fresh">Dog anatomy, first aid and care, shown step by step on a 3D dog.</p>
      </div>
      <p className="notice-plain">
        <strong>Drafts, waiting for a vet to review.</strong> Don&rsquo;t teach from these lessons or rely on them for a real dog yet. In an emergency, call a vet.
        Handlers can&rsquo;t see this page.
      </p>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !d.ready && <p className="notice-plain">The 3D dog isn&rsquo;t on this copy of the app yet.</p>}
      {d?.ready && (
        <>
          <Section id="lessons" title="Lessons" count={d.lessons.length} hint="Each one opens the 3D dog at its first step. The dog is a large download, so the first time takes longer.">
            {d.lessons.length === 0 ? <p className="empty">No lessons yet.</p> : (
              <ol className="rows">
                {d.lessons.map((l) => (
                  <li key={l.id}>
                    <a href={`/dog3d/?lesson=${encodeURIComponent(l.id)}`}>{l.title}</a>
                    {l.steps && <span className="row-meta">{l.steps} steps</span>}
                  </li>
                ))}
              </ol>
            )}
          </Section>
          <p><a href="/dog3d/">Explore the 3D dog</a></p>
        </>
      )}
    </>
  );
}
