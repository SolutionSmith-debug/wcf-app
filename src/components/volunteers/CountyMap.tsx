import "../../styles/development.css";
import { useMemo } from "react";
import { STATES } from "../../lib/development";
import { WHOLE, frameOn } from "../../lib/donor-map";
import type { Shape } from "../../lib/topo";
import { countyId, fipsOf } from "../../lib/volunteer-areas";
import type { Level } from "../charts/HeatGrid";
import { UsMap } from "../UsMap";

interface Props {
  /** The county shapes and state borders, or why they aren't here (useMapShapes in UsMap.tsx). */
  shapes: { areas: Shape[]; borders: Shape[] } | "error" | null;
  /** The state whose counties are open; null = the whole country. */
  state: string | null;
  count: (id: string) => number;
  level: (n: number) => Level;
  picked: string | null;
  name: (id: string) => string;
  onPick: (id: string) => void;
  /** A state beside the open one was pressed. */
  onState: (code: string) => void;
  /** Everything the picture says, for screen readers. */
  label: string;
}

const CODE = new Map(Object.entries(STATES).map(([code, s]) => [s.fips, code]));

/** Volunteers by county, on the donor map's picture with this page's shades. The list beside it has every county with someone as a button. */
export function CountyMap({ shapes, state, count, level, picked, name, onPick, onState, label }: Props) {
  const fips = state ? STATES[state].fips : null;
  const shown = useMemo(() => {
    if (!shapes || shapes === "error") return null;
    const whole = fips ? shapes.borders.find((b) => b.id === fips) : undefined;
    return whole
      ? { areas: shapes.areas.filter((a) => a.id.startsWith(whole.id)), near: shapes.borders.filter((b) => b.id !== whole.id), borders: [whole], frame: frameOn(whole.box) }
      : { areas: shapes.areas, near: undefined, borders: shapes.borders, frame: undefined };
  }, [shapes, fips]);
  if (shapes === "error") return <p className="empty">The map didn&rsquo;t load. The list has every number.</p>;
  if (!shown) return <p className="empty am-wait">Loading the map…</p>;
  const said = (n: number) => (n === 0 ? "Nobody with a ZIP code here" : `${n} ${n === 1 ? "person" : "people"}`);
  return (
    <div className="vm-county">
      <UsMap {...shown} frame={shown.frame ?? WHOLE} picked={picked && fipsOf(picked)} label={label}
        step={(id) => { const n = count(countyId(id)); return n ? Number(level(n)) : 0; }}
        tip={(a) => (a.id.length === 5 ? { name: name(countyId(a.id)), said: said(count(countyId(a.id))) } : { name: a.name, said: "Press to open its counties" })}
        onPick={(id) => { const code = CODE.get(id); if (id.length === 5) onPick(countyId(id)); else if (code) onState(code); }} />
    </div>
  );
}
