import "../styles/fitness.css";
import { useState, type ReactNode } from "react";
import { playerUrl, watchUrl, type ExercisePage, type PlanDay, type PlanRow, type PlanWeek } from "../lib/lifting";

/** Said wherever someone is about to work out. */
export const Careful = () => <p className="hint">Talk with your doctor before you start something new. Go at your own pace, and stop if something hurts.</p>;

/**
 * One day of a lifting program as a table. Members get a link on each exercise and what they logged; staff see the same
 * table while they write the plan.
 */
export function DayTable({ day, caption, link, logged }: { day: PlanDay; caption: string; link?: (row: PlanRow, slot: number) => ReactNode; logged?: (row: PlanRow, slot: number) => ReactNode }) {
  const pairs = day.rows.some((r) => r.pair), hard = day.rows.some((r) => r.hard), rest = day.rows.some((r) => r.rest);
  return (
    <>
      <table className="dtable lift-day">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr><th scope="col">Exercise</th><th scope="col">Sets</th><th scope="col">Reps</th>{hard && <th scope="col">How hard</th>}{rest && <th scope="col">Rest</th>}{logged && <th scope="col">You did</th>}</tr>
        </thead>
        <tbody>
          {day.rows.map((r, k) => (
            <tr key={k}>
              <th scope="row">{r.pair && <span className="lift-pair">{r.pair}</span>}{link ? link(r, k + 1) : r.exercise}{r.note && <span className="lift-note">{r.note}</span>}</th>
              <td data-label="Sets">{r.sets}</td>
              <td data-label="Reps">{r.reps}</td>
              {hard && <td data-label="How hard" className={r.hard ? undefined : "lift-none"}>{r.hard}</td>}
              {rest && <td data-label="Rest" className={r.rest ? undefined : "lift-none"}>{r.rest}</td>}
              {logged && <td data-label="You did">{logged(r, k + 1)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {pairs && <p className="hint">Exercises with the same letter (A1, A2) go together: do one set of each in turn, then rest.</p>}
    </>
  );
}

/** What the "How hard" column means, only for the kinds this plan uses. */
export function HardWords({ weeks }: { weeks: PlanWeek[] }) {
  const all = weeks.flatMap((w) => w.days.flatMap((d) => d.rows.map((r) => r.hard ?? ""))).join(" ");
  const rpe = /\brpe\b/i.test(all), max = /%/.test(all), short = /\bshort\b/i.test(all);
  if (!rpe && !max && !short) return null;
  return (
    <details className="fit-how">
      <summary>What &ldquo;How hard&rdquo; means</summary>
      <ul>
        {short && <li><strong>Stop 3 short</strong>: end the set when you could still do about 3 more good reps.</li>}
        {rpe && <li><strong>RPE</strong> is how hard a set feels, from 1 to 10. RPE 7 means about 3 more reps were in you, 8 means 2, 9 means 1, and 10 means none.</li>}
        {max && <li><strong>%</strong> is a part of the most you could lift one time. If you don&rsquo;t know yours, don&rsquo;t test it to find out: pick a weight that lets you do every rep with a few to spare.</li>}
      </ul>
    </details>
  );
}

/** YouTube's player, only once someone asks for it: until then nothing is loaded from YouTube and it learns nothing. */
export function Video({ id, title }: { id: string; title: string }) {
  const [on, setOn] = useState(false);
  return (
    <div className="lift-video">
      {on ? (
        // The app sends no address to other sites; YouTube's player refuses to start without this one.
        <iframe src={playerUrl(id)} title={`Video: ${title}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      ) : (
        <button type="button" className="cut" onClick={() => setOn(true)}><span className="lift-play" aria-hidden="true" /><span>Play the video<span className="sr-only">: {title}</span></span></button>
      )}
      <p className="hint">Made by someone outside WCF. Playing it here connects you to YouTube, which can see your internet address. <a className="link-btn" href={watchUrl(id)} target="_blank" rel="noopener noreferrer">Open on YouTube<span className="sr-only">: {title} (opens in a new tab)</span></a></p>
    </div>
  );
}

/** How to do one exercise. level: the heading it sits under is one above. */
export function HowTo({ x, level = 2 }: { x: Omit<ExercisePage, "area">; level?: 2 | 4 }) {
  const H = `h${level}` as const;
  const part = (title: string, rows: string[], ordered = false) => {
    const items = rows.map((r, k) => <li key={k}>{r}</li>);
    return rows.length > 0 && <div><H>{title}</H>{ordered ? <ol>{items}</ol> : <ul>{items}</ul>}</div>;
  };
  return (
    <div className="lift-how">
      <p>{x.about}</p>
      {x.video && <Video id={x.video} title={x.title} />}
      {part("How to do it", x.steps, true)}
      {part("Watch for", x.watch)}
      {x.swap && <div><H>An easier way</H><p>{x.swap}</p></div>}
      {part("What you need", x.needs)}
    </div>
  );
}
