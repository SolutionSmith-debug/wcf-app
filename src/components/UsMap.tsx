import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { WHOLE, type Frame } from "../lib/donor-map";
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

/** Null loads nothing: for a page that shows this map only sometimes. */
export function useMapShapes(level: "state" | "county" | null): { areas: Shape[]; borders: Shape[] } | "error" | null {
  const [s, setS] = useState<{ areas: Shape[]; borders: Shape[] } | "error" | null>(null);
  useEffect(() => {
    let live = true;
    setS(null);
    if (!level) return;
    load(level).then((x) => live && setS(x)).catch(() => live && setS("error"));
    return () => { live = false; };
  }, [level]);
  return s;
}

/** Moves the picture from the part it shows to another in under half a second, or at once for someone who asked for less motion. */
function useZoom(to: Frame): Frame {
  const [now, setNow] = useState<Frame>(WHOLE);
  const at = useRef<Frame>(WHOLE);
  const key = to.join();
  useEffect(() => {
    const from = at.current, put = (f: Frame) => { at.current = f; setNow(f); };
    if (from.join() === key) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { put(to); return; }
    let id = 0, start: number | null = null;
    const step = (t: number) => {
      start ??= t;
      const k = Math.min(1, (t - start) / 420), e = 1 - (1 - k) ** 3;
      put(k === 1 ? to : (from.map((v, i) => v + (to[i] - v) * e) as Frame));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return now;
}

/**
 * A shaded map of the U.S. (Alaska and Hawaii moved below), one shade per area: `step` 0 = none, 1-5 light to dark.
 * `frame` is the part on show: a state, once it is opened, with `near` (the other states) plain around it.
 * The picture is one image to screen readers (its label says what it shows). Pressing an area does what its name in the
 * table under the map does, so nothing here needs a mouse.
 */
export function UsMap(props: {
  areas: Shape[]; borders: Shape[]; near?: Shape[]; label: string;
  frame?: Frame; picked?: string | null;
  step: (id: string) => number;
  tip: (area: Shape) => { name: string; said: string };
  onPick: (id: string) => void;
}) {
  const { areas, borders, near, step, onPick } = props;
  const [over, setOver] = useState<string | null>(null);
  const view = useZoom(props.frame ?? WHOLE);
  const zoomed = props.frame !== undefined;
  const byId = useMemo(() => new Map([...(near ?? []), ...areas].map((a) => [a.id, a])), [areas, near]);
  const shades = areas.map((a) => step(a.id)).join("");
  // Up to 3,100 counties: drawn again only when a shade changes, never while the pointer moves or the map zooms.
  const drawn = useMemo(() => (
    <>
      {near?.map((a) => <path key={a.id} data-id={a.id} d={a.d} className="geo-near" />)}
      {areas.map((a, i) => <path key={a.id} data-id={a.id} d={a.d} className={`geo geo-${shades[i]}`} />)}
    </>
  ), [areas, near, shades]);
  const idAt = (e: { target: EventTarget }) => (e.target as Element).getAttribute("data-id");
  const move = (e: PointerEvent) => setOver(e.pointerType === "touch" ? null : idAt(e));
  const hovered = over ? byId.get(over) : undefined, picked = props.picked ? byId.get(props.picked) : undefined;
  const pct = (v: number) => Math.min(96, Math.max(4, v * 100));
  const spot = hovered && {
    x: pct(((hovered.box[0] + hovered.box[2]) / 2 - view[0]) / view[2]), y: pct(((hovered.box[1] + hovered.box[3]) / 2 - view[1]) / view[3]),
  };
  const words = hovered && props.tip(hovered);
  return (
    <div className="geo-box" onPointerLeave={() => setOver(null)}>
      <svg className={`usmap ${zoomed ? "geo-zoomed" : ""}`} viewBox={view.join(" ")} role="img" aria-label={props.label} focusable="false">
        <g onPointerOver={move} onClick={(e) => { const id = idAt(e); if (id) { setOver(null); onPick(id); } }}>{drawn}</g>
        {borders.length > 0 && (
          <g className="geo-borders" aria-hidden="true">
            {borders.map((b) => <path key={b.id} d={b.d} />)}
          </g>
        )}
        {picked && <path className="geo-picked" d={picked.d} />}
        {hovered && <path className="geo-over" d={hovered.d} />}
      </svg>
      {spot && words && (
        <div className="lc-tip geo-tip" aria-hidden="true" style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
          data-flip={spot.y < 25 || undefined} data-side={spot.x < 15 ? "left" : spot.x > 85 ? "right" : undefined}>
          <strong>{words.name}</strong><span className="tip-main">{words.said}</span>
        </div>
      )}
    </div>
  );
}
