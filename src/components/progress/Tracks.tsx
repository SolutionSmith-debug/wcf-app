import { AREAS, gain, gainText, people, score, shown, toward, type AreaKey, type Cell } from "../../lib/progress";

/**
 * All eight areas on one scale, from the worst possible score on the left to the best possible on the right: a hollow
 * dot where people started, a solid one where they are now. Each row picks its area for the charts below.
 */
export function Tracks(props: { cells: Record<AreaKey, Cell | null>; picked: AreaKey; onPick: (a: AreaKey) => void; most: AreaKey | null }) {
  return (
    <div className="tracks">
      <p className="track-head" aria-hidden="true"><span>Worst possible score</span><span>Best possible</span></p>
      <ul>
        {AREAS.map((a) => {
          const c = props.cells[a.key];
          const from = shown(c) ? toward(a, c.start) * 100 : 0, to = shown(c) ? toward(a, c.now) * 100 : 0;
          const g = shown(c) ? gain(a, c) : 0;
          return (
            <li key={a.key}>
              <button type="button" className="track" aria-pressed={props.picked === a.key} onClick={() => props.onPick(a.key)}>
                <span className="track-name"><b>{a.label}</b>{props.most === a.key && <span className="most">Biggest gain</span>}</span>
                <span className="track-line" aria-hidden="true">
                  {shown(c) && (
                    <>
                      <i className={g < 0 ? "move down" : "move"} style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }} />
                      <i className="from" style={{ left: `${from}%` }} />
                      <i className="to" style={{ left: `${to}%` }} />
                    </>
                  )}
                </span>
                {shown(c) ? (
                  <span className="track-gain">
                    <b>{gainText(a, g)}</b>
                    <span className="track-was"><span className="sr-only">Average </span>{score(a, c.start)}<span aria-hidden="true"> {"\u2192"} </span><span className="sr-only"> to </span>{score(a, c.now)}<span className="sr-only">, {c.better} of {people(c.n)} better</span></span>
                  </span>
                ) : <span className="track-gain muted">{c ? "Under 5 people" : "Nothing yet"}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
