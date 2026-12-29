import { onLink } from "../lib/router";
import type { Journey } from "../lib/journey";

const SPOKEN: Record<"done" | "now" | "ahead", string> = { done: "done", now: "you are here", ahead: "still to come" };

/**
 * One program as a row of stops: done, where they are now, and what's still to come, with a line saying what's next.
 * The steps under it keep the dates; this is the one-glance view (research doc, Dec 21 2026: "Journey bar").
 * Read out as an ordered list, with the current stop marked.
 */
export function JourneyBar({ j }: { j: Journey }) {
  return (
    <div className="journey">
      <ol className={`journey-stops n${j.stops.length}`} aria-label="Where you are">
        {j.stops.map((s, i) => (
          <li key={i} className={`j-${s.state}`} aria-current={s.state === "now" ? "step" : undefined}>
            <span className="j-dot" aria-hidden="true">{s.state === "done" ? "✓" : ""}</span>
            <span className="j-label">{s.label}<span className="sr-only"> ({SPOKEN[s.state]})</span></span>
          </li>
        ))}
      </ol>
      {(j.now || j.link) && (
        <div className="journey-now">
          <p>{j.now ?? "Every step here is done."}</p>
          {j.link && <a className="go" href={j.link.href} onClick={onLink}>{j.link.text}</a>}
        </div>
      )}
    </div>
  );
}
