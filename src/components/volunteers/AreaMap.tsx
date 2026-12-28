import { useEffect, useState, type CSSProperties } from "react";
import { FLORIDA_AREAS, areaCounties, areaName, areaShort } from "../../lib/volunteer-areas";
import { STATES } from "../../lib/development";
import { useMapShapes } from "../UsMap";
import type { Level } from "../charts/HeatGrid";

/** public/geo/volunteer-areas.json, made by scripts/build-volunteer-geo.mjs. */
interface Geo {
  florida: { width: number; height: number; areas: { id: string; d: string; lines: string; at: [number, number]; left: number; right: number }[] };
  /** By FIPS code, on the donor map's 975 x 610 picture: where a number fits, and how much room it has. */
  states: Record<string, [x: number, y: number, room: number]>;
}
let file: Promise<Geo> | null = null;
function useGeo(): Geo | "error" | null {
  const [geo, setGeo] = useState<Geo | "error" | null>(null);
  useEffect(() => {
    let live = true;
    file ??= fetch("/geo/volunteer-areas.json", { credentials: "same-origin" }).then((r) => (r.ok ? (r.json() as Promise<Geo>) : Promise.reject(new Error(`map ${r.status}`))));
    file.then((g) => live && setGeo(g)).catch(() => { file = null; if (live) setGeo("error"); });
    return () => { live = false; };
  }, []);
  return geo;
}

/** Names go in the sea beside the coast areas, and under the number in the wide ones. */
const LEFT = new Set(["FL-tampa-bay", "FL-sarasota", "FL-southwest"]);
const INSIDE = new Set(["FL-panhandle", "FL-gainesville", "FL-orlando", "FL-heartland"]);
const FL_IDS = new Set(FLORIDA_AREAS.map((a) => a.id));
const CODE = new Map(Object.entries(STATES).map(([code, s]) => [s.fips, code]));
/** A state with less room than this for its number gets it out at sea, on a line. */
const ROOM = 13;

interface Props {
  where: "fl" | "us";
  /** Volunteers in an area with the skill picked. */
  count: (id: string) => number;
  level: (n: number) => Level;
  picked: string | null;
  onPick: (id: string) => void;
  /** Everything the picture says, for screen readers. */
  label: string;
}

/**
 * Florida by area, or the U.S. by state: the darker, the more volunteers, with the number on it. One picture to a screen
 * reader; the list beside it has every area as a button, so nothing here needs a mouse.
 */
export function AreaMap(props: Props) {
  const { where, count, level, picked, onPick } = props;
  const geo = useGeo();
  const [over, setOver] = useState<string | null>(null);
  const us = useMapShapes("state");
  if (geo === "error" || (where === "us" && us === "error")) return <p className="empty">The map didn&rsquo;t load. The list has every number.</p>;
  if (!geo || (where === "us" && (us === null || us === "error"))) return <p className="empty am-wait">Loading the map…</p>;

  const [w, h] = where === "fl" ? [geo.florida.width, geo.florida.height] : [975, 610];
  const areas = where === "fl"
    ? geo.florida.areas.filter((a) => FL_IDS.has(a.id))
    : (us as { areas: { id: string; d: string }[] }).areas.flatMap((s) => {
      const code = CODE.get(s.id), at = geo.states[s.id];
      return code && at ? [{ id: code, d: s.d, lines: "", at: [at[0], at[1]] as [number, number], room: at[2], left: 0, right: 0 }] : [];
    });
  const at = (x: number, y: number): CSSProperties => ({ left: `${(x / w) * 100}%`, top: `${(y / h) * 100}%` });
  const shade = (id: string) => (id === picked ? "am-picked" : `am-${level(count(id))}`);

  // Small states with volunteers: their numbers in a column off the Atlantic coast.
  const tight = where === "us" ? areas.filter((a) => (a as { room?: number }).room! < ROOM && a.id !== "HI" && count(a.id) > 0).sort((a, b) => a.at[1] - b.at[1]) : [];
  const column = new Map<string, number>();
  let y = 150;
  for (const a of tight) { y = Math.max(y, a.at[1]); column.set(a.id, y); y += 34; }
  const hovered = over ? areas.find((a) => a.id === over) : undefined;
  const people = (n: number) => (n === 0 ? "Nobody yet" : `${n} ${n === 1 ? "person" : "people"}`);

  return (
    <div className={`am am-${where}`} style={{ "--ratio": `${w} / ${h}` } as CSSProperties}>
      <div className="am-box" onPointerLeave={() => setOver(null)}>
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={props.label} focusable="false">
          {areas.map((a) => (
            <g key={a.id} className={`am-area ${shade(a.id)}`} onClick={() => onPick(a.id)} onPointerEnter={(e) => e.pointerType !== "touch" && setOver(a.id)}>
              <path d={a.d} />
              {a.lines && <path className="am-lines" d={a.lines} />}
            </g>
          ))}
          {/* Drawn again on top, so the neighbors' edges don't cut into the outline. */}
          {hovered && <path className="am-over" d={hovered.d} />}
          {tight.map((a) => <line key={a.id} className="am-lead" x1={a.at[0]} y1={a.at[1]} x2={928} y2={column.get(a.id)} />)}
        </svg>
        <div aria-hidden="true">
          {areas.map((a) => {
            const n = count(a.id), out = column.get(a.id);
            if (out !== undefined) return <span key={a.id} className="am-n am-out" style={at(934, out)}>{a.id} {n}</span>;
            const shown = n > 0 || a.id === picked;
            if (where === "us") return shown && <span key={a.id} className={`am-n on-${shade(a.id)}`} style={at(...a.at)}>{n}</span>;
            const inside = INSIDE.has(a.id), left = LEFT.has(a.id);
            return (
              <span key={a.id}>
                {(shown || inside) && <span className={`am-n on-${shade(a.id)}`} style={at(...a.at)}>{shown && n}{inside && <small className={shown ? undefined : "alone"}>{areaShort(a.id)}</small>}</span>}
                {!inside && <span className={`am-name ${left ? "is-left" : ""}`} data-none={n === 0 || undefined} style={at(left ? a.left : a.right, a.at[1])}>{areaShort(a.id)}</span>}
              </span>
            );
          })}
          {hovered && (
            <div className="lc-tip am-tip" style={at(...hovered.at)} data-flip={hovered.at[1] < h * 0.25 || undefined} data-end={hovered.at[0] > w * 0.7 || undefined}>
              <strong>{areaName(hovered.id)}</strong><span className="tip-main">{people(count(hovered.id))}</span>
              {areaCounties(hovered.id) && <span>{areaCounties(hovered.id)}</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
