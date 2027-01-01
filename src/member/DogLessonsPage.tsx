import { DogLessonList } from "../components/DogLessonList";
import { lessonGroups } from "../lib/dog-lessons";
import type { HandlerInfo } from "../lib/handler";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";
import { TrainingTabs } from "./TrainingPage";

type Props = { info: HandlerInfo | null; open: boolean; onEnd: (why: string) => void };

/** Training's 3D dog tab, for handlers: dog anatomy and first aid, as drafts, only where members are made up (worker/dog-lessons.ts). */
export function DogLessonsPage({ info, open, onEnd }: Props) {
  return (
    <>
      <h1>Training lessons</h1>
      {open && (info?.handler || info?.approved) && <TrainingTabs on="dog" drafts />}
      {!open ? <p className="notice-plain">These lessons aren&rsquo;t ready yet.</p>
        : !info ? <p className="empty">Loading…</p>
        : !info.handler && !info.approved ? <p className="notice-plain">These lessons open once WCF approves your service dog application.</p>
        : <Lessons onEnd={onEnd} />}
    </>
  );
}

function Lessons({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.dogLessons, onEnd);
  const d = r.data;
  return (
    <>
      <p>Dog anatomy, first aid and care, shown step by step on a 3D dog.</p>
      <p className="notice-plain">
        <strong>These are drafts. A vet hasn&rsquo;t reviewed them yet.</strong> Don&rsquo;t rely on them for a real dog. In an emergency, call your vet or the nearest emergency animal hospital.
      </p>
      {!d && !r.problem && <p className="empty">Loading…</p>}
      {r.problem && <p className="error" role="alert">We can&rsquo;t show the lessons right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {d && !d.ready && <p className="notice-plain">The 3D dog isn&rsquo;t on this copy of the app yet.</p>}
      {d?.ready && (
        <>
          <p className="link-line"><a className="btn-line" href="/dog3d/?for=member">Explore the 3D dog</a> <span className="hint">It&rsquo;s a large download, so the first time takes longer.</span></p>
          {lessonGroups(d.lessons).map((g, i) => (
            <section key={g.title} className="panel" aria-labelledby={`lessons-${i}`}>
              <div className="panel-head"><h2 id={`lessons-${i}`}>{g.title}</h2><span className="progress">{g.lessons.length} lesson{g.lessons.length === 1 ? "" : "s"}</span></div>
              <DogLessonList lessons={g.lessons} forMember />
            </section>
          ))}
        </>
      )}
    </>
  );
}
