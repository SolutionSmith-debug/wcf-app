import { useCallback } from "react";
import { commandSlug, hasLevel, type CommandLevel, type PracticeLog } from "../lib/practice";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { LevelSlider } from "./CommandRow";
import { LessonView } from "./Lesson";
import { longDay, useMemberRead } from "./parts";

/** One command: its lesson first, then how each dog does with it and when they last practiced it. */
export function CommandPage({ slug, log, onLevel, onEnd }: {
  slug: string; log: PracticeLog; onLevel: (dog: string, skill: string, level: CommandLevel) => void; onEnd: (why: string) => void;
}) {
  const skill = log.skills.find((k) => commandSlug(k) === slug);
  const back = <p className="back"><a href="/member/practice" onClick={onLink}>Practice log</a></p>;
  if (!skill) return <>{back}<h1>Practice log</h1><p className="notice-plain">That command isn&rsquo;t on WCF&rsquo;s list any more.</p></>;
  const info = log.commands[skill];
  const times = log.sessions.filter((s) => s.skills.includes(skill));
  return (
    <>
      {back}
      <h1>{skill}</h1>
      {info?.lesson ? <CommandLesson skill={skill} slug={slug} onEnd={onEnd} /> : (
        <section className="panel" aria-labelledby="lesson-h">
          <div className="panel-head"><h2 id="lesson-h">Lesson</h2></div>
          <p>WCF hasn&rsquo;t added a lesson for this one yet. Until then, ask your trainer to show you.</p>
        </section>
      )}
      {typeof info?.module === "number" && (
        <p><a href={`/member/training/${info.module}${info.part ? `?part=${info.part}` : ""}`} onClick={onLink}>See what Module {info.module} says about it</a></p>
      )}
      <section className="panel" aria-labelledby="level-h">
        <div className="panel-head"><h2 id="level-h">How it&rsquo;s going</h2></div>
        {hasLevel(skill) && (
          <>
            <p>How often does your dog do it when you ask? At 100% the Proficient box is ticked.</p>
            {log.dogs.map((d) => (
              <div key={d.ref} className="cmd-one">
                {log.dogs.length > 1 && <p className="pick-label">{d.name}</p>}
                <LevelSlider dog={d} skill={skill} onSaved={(l) => onLevel(d.ref, skill, l)} />
              </div>
            ))}
          </>
        )}
        <p>{times.length === 0 ? "Not practiced in the last 13 weeks." : `Practiced ${times.length === 1 ? "once" : `${times.length} times`} in the last 13 weeks, last on ${longDay(times[0].date)}.`}</p>
      </section>
    </>
  );
}

function CommandLesson({ skill, slug, onEnd }: { skill: string; slug: string; onEnd: (why: string) => void }) {
  const r = useMemberRead(useCallback(() => memberApi.commandLesson(skill), [skill]), onEnd);
  if (r.problem) return <p className="error" role="alert">We can&rsquo;t show this lesson right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>;
  if (!r.data) return <p className="empty">Loading…</p>;
  if (!r.data.lesson) return <p className="notice-plain">This lesson isn&rsquo;t open right now. Ask your trainer to show you.</p>;
  return <LessonView lesson={r.data.lesson} href={`/member/practice/${slug}`} open={r.data.lesson.steps.length} />;
}
