import { useEffect, useState } from "react";
import { shapes, type Shape, type Topology } from "../lib/topo";

/** The boundary files in public/geo/ (U.S. Census Bureau, via us-atlas): loaded once, only when a map is shown. */
const files: Record<"state" | "county", string> = { state: "/geo/states-albers-10m.json", county: "/geo/counties-albers-10m.json" };
const cache = new Map<string, Promise<{ areas: Shape[]; borders: Shape[] }>>();

function load(level: "state" | "county") {
  let p = cache.get(level);
  if (!p) {
    p = fetch(files[level], { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Topology>) : Promise.reject(new Error(`map ${r.status}`))))
      .then((t) => ({ areas: shapes(t, level === "state" ? "states" : "counties"), borders: level === "county" ? shapes(t, "states") : [] }));
    p.catch(() => cache.delete(level));
    cache.set(level, p);
  }
  return p;
}

export function useMapShapes(level: "state" | "county"): { areas: Shape[]; borders: Shape[] } | "error" | null {
  const [s, setS] = useState<{ areas: Shape[]; borders: Shape[] } | "error" | null>(null);
  useEffect(() => {
    let live = true;
    setS(null);
    load(level).then((x) => live && setS(x)).catch(() => live && setS("error"));
    return () => { live = false; };
  }, [level]);
  return s;
}

/**
 * A shaded map of the U.S. (Alaska and Hawaii moved below), one shade per area: `step` 0 = none, 1-5 light to dark.
 * The picture is one image to screen readers (its label says what it shows); the table beside it has every number.
 * Hover an area for its name and number.
 */
export function UsMap(props: {
  areas: Shape[]; borders: Shape[]; label: string;
  step: (id: string) => number;
  tip: (area: Shape) => string;
}) {
  return (
    <svg className="usmap" viewBox="0 0 975 610" role="img" aria-label={props.label} focusable="false">
      <g>
        {props.areas.map((a) => (
          <path key={a.id} d={a.d} className={`geo geo-${props.step(a.id)}`}><title>{props.tip(a)}</title></path>
        ))}
      </g>
      {props.borders.length > 0 && (
        <g className="geo-borders" aria-hidden="true">
          {props.borders.map((b) => <path key={b.id} d={b.d} />)}
        </g>
      )}
    </svg>
  );
}
