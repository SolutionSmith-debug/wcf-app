import { api } from "../lib/api";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { DogLessonList } from "../components/DogLessonList";
import { Section } from "../components/Section";

/** The 3D dog for trainers: every guided lesson, and the dog itself to explore. The 3D app is a page of its own (/dog3d/). */
export function DogLessonsPage() {
  const { data: d, err, retry } = useData(() => api.dogLessons(), "dog-lessons");
  return (
    <>
      <div className="page-head">
        <h1>3D dog lessons</h1>
        <p className="fresh">Dog anatomy, first aid and care, shown step by step on a 3D dog.</p>
      </div>
      <p className="notice-plain">
        <strong>Drafts, waiting for a vet to review.</strong> Don&rsquo;t teach from these lessons or rely on them for a real dog yet. In an emergency, call a vet.
        {d && (d.handlersToo ? " On this test site, dog handlers can see these drafts too. Real handlers can’t until a vet approves them." : " Dog handlers can’t see these lessons until a vet approves them.")}
      </p>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !d.ready && <p className="notice-plain">The 3D dog isn&rsquo;t on this copy of the app yet.</p>}
      {d?.ready && (
        <>
          <Section id="lessons" title="Lessons" count={d.lessons.length} hint="Each one opens the 3D dog at its first step. The dog is a large download, so the first time takes longer.">
            <DogLessonList lessons={d.lessons} />
          </Section>
          <p><a className="go" href="/dog3d/">Explore the 3D dog</a></p>
        </>
      )}
    </>
  );
}
