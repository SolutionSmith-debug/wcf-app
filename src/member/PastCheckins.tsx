import { Fragment, useState } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { lessonPage, type CheckinTab, type CourseLesson, type PastCheckin, type PastCheckins, type TextBlock, type TextPart } from "../lib/checkin";
import { titleClass } from "../lib/format";
import { onLink } from "../lib/router";
import type { MemberProgress } from "../lib/types";
import { lessonHref } from "../lib/workbook";
import { SinceYouStarted } from "./AfterCourse";
import { fullDate } from "./parts";

type Read = { data: PastCheckins | null; problem: "off" | "down" | null; retry: () => void };

/**
 * The tabs beside the check-in (Seth, Dec 29 2026): the results letter for each past check-in, "Since you started", and a short
 * lesson on each thing the course teaches. Every area of a letter links straight to its lessons.
 */
export function PastTab({ tab, read, items }: { tab: Exclude<CheckinTab, "">; read: Read; items: MemberProgress["items"] }) {
  if (tab === "progress") return items.length > 0 ? <SinceYouStarted items={items} lessons={read.data?.lessons ?? []} /> : <p className="notice-plain">There&rsquo;s nothing to compare yet.</p>;
  if (!read.data) return <NotRead read={read} />;
  return tab === "results" ? <Results checkins={read.data.checkins} lessons={read.data.lessons} /> : <Lessons lessons={read.data.lessons} />;
}

function NotRead({ read }: { read: Read }) {
  if (!read.problem) return <p className="empty">Loading…</p>;
  return <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={read.retry}>Try again</button></p>;
}

function Results({ checkins, lessons }: { checkins: PastCheckin[]; lessons: CourseLesson[] }) {
  if (checkins.length === 0) return <p className="notice-plain">Once you hand in a check-in, it will be listed here.</p>;
  return (
    <section className="panel" aria-labelledby="past-h">
      <div className="panel-head"><h2 id="past-h">Your past check-ins</h2></div>
      <p className="hint">Each one opens to the results letter WCF sent you after it. It isn&rsquo;t a diagnosis.</p>
      <ul className="progress-list">
        {checkins.map((c, i) => (
          <li key={i}>
            <h3>{c.label}{c.on ? `, ${fullDate(c.on)}` : ""}</h3>
            {!c.parts ? <p>There&rsquo;s no letter to show for this one.</p> : (
              <details>
                <summary>Open your results<span className="sr-only">: {c.label}{c.on ? `, ${fullDate(c.on)}` : ""}</span></summary>
                <Letter parts={c.parts} shortened={c.shortened} lessons={lessons} />
              </details>
            )}
          </li>
        ))}
      </ul>
      <p className="hint after">Questions about your results? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </section>
  );
}

/** One letter, a part at a time: how it starts, then each area with its lessons. */
function Letter({ parts, shortened, lessons }: { parts: TextPart[]; shortened: boolean; lessons: CourseLesson[] }) {
  const [at, setAt] = useState(0);
  const p = parts[at] ?? parts[0];
  return (
    <div className="ck-letter">
      {parts.length > 1 && (
        <div className="chips" role="group" aria-label="Choose a part of your results">
          {parts.map((x, i) => <button key={i} type="button" className="chip" aria-pressed={i === at} onClick={() => setAt(i)}>{x.title ?? "Overview"}</button>)}
        </div>
      )}
      <div>
        {p.title && <h4>{p.title}</h4>}
        <Blocks blocks={p.blocks} />
        {p.area && <LessonLinks area={p.area} lessons={lessons} />}
      </div>
      {shortened && <p className="hint">The last part of the letter is left out here. It was about the days right after this check-in.</p>}
    </div>
  );
}

function Blocks({ blocks }: { blocks: TextBlock[] }) {
  return blocks.map((b, i) => (
    <Fragment key={i}>{"p" in b ? <p>{b.p}</p> : <ul className="plain-list">{b.list.map((t, k) => <li key={k}>{t}</li>)}</ul>}</Fragment>
  ));
}

/** The lessons that go with one area. Nothing when there are none. */
export function LessonLinks({ area, lessons }: { area: string; lessons: CourseLesson[] }) {
  const mine = lessons.filter((l) => l.areas.includes(area));
  if (mine.length === 0) return null;
  return (
    <>
      <p className="ck-lessons">Lessons that go with this</p>
      <LessonList lessons={mine} label={`Lessons for ${area}`} />
    </>
  );
}

const LessonList = ({ lessons, label }: { lessons: CourseLesson[]; label: string }) => (
  <ul className="link-line" aria-label={label}>
    {lessons.map((l) => <li key={l.key}><a className="go" href={lessonPage(l.key)} onClick={onLink}>{l.title}</a></li>)}
  </ul>
);

function Lessons({ lessons }: { lessons: CourseLesson[] }) {
  if (lessons.length === 0) return <p className="notice-plain">Short lessons from the course will be here soon.</p>;
  return (
    <section className="panel" aria-labelledby="lessons-h">
      <div className="panel-head"><h2 id="lessons-h">Lessons from the course</h2></div>
      <p className="hint">A short lesson on each thing the Resiliency class teaches.</p>
      <ul className="progress-list">
        {[...new Set(lessons.map((l) => l.week))].map((w) => (
          <li key={w}><h3>Week {w}</h3><LessonList lessons={lessons.filter((l) => l.week === w)} label={`Week ${w}`} /></li>
        ))}
      </ul>
    </section>
  );
}

/** One lesson, on its own page. book: that week's workbook is switched on here. */
export function LessonPage({ read, lesson, book }: { read: Read; lesson: string; book: boolean }) {
  const l = read.data?.lessons.find((x) => x.key === lesson);
  if (!l) return <><h1>Lessons</h1>{read.data ? <p className="notice-plain">This lesson isn&rsquo;t here anymore.</p> : <NotRead read={read} />}</>;
  const more = read.data!.lessons.filter((x) => x !== l && (x.week === l.week || x.areas.some((a) => l.areas.includes(a))));
  return (
    <>
      <h1 className={titleClass(l.title)}>{l.title}</h1>
      <p className="hint">A short lesson from Week {l.week} of the Resiliency class.{l.areas.length > 0 && <> It goes with {l.areas.join(" and ")}.</>}</p>
      {l.parts.map((p, i) => (
        <section key={i} className="panel" aria-label={p.title ? undefined : l.title} aria-labelledby={p.title ? `lp-${i}` : undefined}>
          {p.title && <div className="panel-head"><h2 id={`lp-${i}`}>{p.title}</h2></div>}
          <Blocks blocks={p.blocks} />
        </section>
      ))}
      {book && <p><a className="go" href={lessonHref("class", l.week)} onClick={onLink}>Open the Week {l.week} workbook</a></p>}
      {more.length > 0 && (
        <section className="panel" aria-labelledby="more-h">
          <div className="panel-head"><h2 id="more-h">Lessons close to this one</h2></div>
          <LessonList lessons={more} label="Lessons close to this one" />
        </section>
      )}
    </>
  );
}
