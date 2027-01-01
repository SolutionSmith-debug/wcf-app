import { AREAS, gain, gainText, people, score, shown, toward, type AreaKey, type Cell } from "../../lib/progress";

/** One line from the worst possible score to the best: a hollow dot at the start, a solid one now. from and to: 0 to 1. Say the same in words beside it. */
export function TrackLine({ from, to, worse }: { from: number; to: number; worse: boolean }) {
  const at = (x: number) => `${x * 100}%`;
  return (
    <>
      <i className={worse ? "move down" : "move"} style={{ left: at(Math.min(from, to)), width: at(Math.abs(to - from)) }} />
      <i className="from" style={{ left: at(from) }} />
      <i className="to" style={{ left: at(to) }} />
    </>
  );
}

/**
 * All eight areas on one scale, from the worst possible score on the left to the best possible on the right: a hollow
 * dot where people started, a solid one where they are now. Each row picks its area for the charts below.
 */
export function Tracks(props: { cells: Record<AreaKey, Cell | null>; picked: AreaKey; onPick: (a: AreaKey) => void; most: AreaKey | null }) {
  return (
    <div className="tracks">
      <p className="tk-head" aria-hidden="true"><span>Worst possible score</span><span>Best possible</span></p>
      <ul>
        {AREAS.map((a) => {
          const c = props.cells[a.key];
          const g = shown(c) ? gain(a, c) : 0;
          return (
            <li key={a.key}>
              <button type="button" className="tk cut" aria-pressed={props.picked === a.key} onClick={() => props.onPick(a.key)}>
                <span className="tk-name"><b>{a.label}</b>{props.most === a.key && <span className="tk-most">Biggest gain</span>}</span>
                <span className="tk-line" aria-hidden="true">
                  {shown(c) && <TrackLine from={toward(a, c.start)} to={toward(a, c.now)} worse={g < 0} />}
                </span>
                {shown(c) ? (
                  <span className="tk-gain">
                    <b>{gainText(a, g)}</b>
                    <span className="tk-was"><span className="sr-only">Average </span>{score(a, c.start)}<span aria-hidden="true"> {"\u2192"} </span><span className="sr-only"> to </span>{score(a, c.now)}<span className="sr-only">, {c.better} of {people(c.n)} better</span></span>
                  </span>
                ) : <span className="tk-gain muted">{c ? "Under 5 people" : "Nothing yet"}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
