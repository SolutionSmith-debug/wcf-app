import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { STATES } from "../lib/development";
import { charityLinks } from "../lib/reg-links";
import { MAP_KEY, TILES, countWords, countdown, mapColor } from "../lib/reg-map";
import { REG_PLACES, daysLeft, placeName, regHref, standingLabel, type Registration } from "../lib/registrations";
import { navigate, onLink } from "../lib/router";
import { Filter } from "./Filter";
import { StateLinks } from "./RegistrationParts";
import { JumpTo } from "./Section";
import { useMapShapes } from "./UsMap";

/** Where a state's words fit on the 975 x 610 picture, and how much room there is (the volunteer map's file, by FIPS code). */
type Spots = Record<string, [x: number, y: number, room: number]>;
let file: Promise<Spots> | null = null;
function useSpots(): Spots | "error" | null {
  const [spots, setSpots] = useState<Spots | "error" | null>(null);
  useEffect(() => {
    let live = true;
    file ??= fetch("/geo/volunteer-areas.json", { credentials: "same-origin" }).then((r) => (r.ok ? (r.json() as Promise<{ states: Spots }>) : Promise.reject(new Error(`map ${r.status}`)))).then((g) => g.states);
    file.then((s) => live && setSpots(s)).catch(() => { file = null; if (live) setSpots("error"); });
    return () => { live = false; };
  }, []);
  return spots;
}

const W = 975, H = 610, TIGHT = 13, COLUMN = 920;
const CODE = new Map(Object.entries(STATES).map(([code, s]) => [s.fips, code]));

/**
 * Where WCF is registered, on a map: a color for each standing, and the days left until its date (Seth, Dec 28 2026). Where there is less room, a phone too, the
 * same thing is squares big enough to read and press. The table under it has every place too, so the drawn map is one picture to a screen reader.
 */
export function RegMap({ rows, today, onAdd }: { rows: Registration[]; today: string; onAdd: (place: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const by = useMemo(() => new Map(rows.map((r) => [r.place, r])), [rows]);
  const color = (p: string) => mapColor(by.get(p), today);
  const said = (p: string): string => {
    const r = by.get(p);
    if (!r) return "Not on the list";
    return [standingLabel(r.standing), countdown(r, today) !== null && r.due && daysLeft(r.due, today)].filter(Boolean).join(", ");
  };
  const count = (key: string) => REG_PLACES.filter(([p]) => color(p) === key).length;
  const missing = REG_PLACES.filter(([p]) => !by.has(p));
  const pick = (p: string) => { const r = by.get(p); if (r) navigate(regHref(r.id)); else setOpen(p); };
  const addIt = (p: string) => () => onAdd(p);
  return (
    <div className="rm">
      <Drawn {...{ by, today, color, said, pick, open }} label={`Map of the U.S. ${MAP_KEY.filter((k) => count(k.key)).map((k) => `${k.label}: ${count(k.key)}`).join(". ")}. The table below has every place.`} />
      <ul className="rm-tiles" aria-label="Every state">
        {REG_PLACES.map(([p, name]) => {
          const r = by.get(p), n = countdown(r, today), at = { gridRow: TILES[p][0], gridColumn: TILES[p][1] };
          const inside = <><span aria-hidden="true">{p}{n !== null && <b>{n < 0 ? `\u2212${-n}` : n}</b>}</span><span className="sr-only">{name}: {said(p)}</span></>;
          return (
            <li key={p} style={at}>
              {r ? <a className={`cut rm-tile rm-${color(p)}`} href={regHref(r.id)} onClick={onLink}>{inside}</a>
                : <button type="button" className="cut rm-tile rm-empty" aria-pressed={open === p} onClick={() => setOpen(p)}>{inside}</button>}
            </li>
          );
        })}
      </ul>
      <ul className="rm-key" aria-label="What the colors mean">
        {MAP_KEY.filter((k) => count(k.key) > 0).map((k) => <li key={k.key}><span className={`rm-swatch rm-${k.key}`} aria-hidden="true" />{k.label} ({count(k.key)})</li>)}
        {rows.some((r) => (countdown(r, today) ?? 0) < 0) && <li className="rm-minus">A minus means days late.</li>}
      </ul>
      {missing.length > 0 && (
        <div className="rm-missing">
          <div aria-live="polite">
            {open && !by.has(open) && (
              <div className="rm-open">
                <h3>{placeName(open)}</h3>
                <p>Nobody has added this state yet. Check with its office before you decide it isn&rsquo;t needed.</p>
                <StateLinks links={charityLinks(open)} place={placeName(open)} />
                <p onClickCapture={addIt(open)}><JumpTo id="add" className="link-btn">Add {placeName(open)}</JumpTo></p>
              </div>
            )}
          </div>
          <div className="rm-chips"><Filter label="Not on the list" wrap>
            {missing.map(([p, name]) => <button key={p} type="button" className="chip" aria-pressed={open === p} onClick={() => setOpen(open === p ? null : p)}>{name}</button>)}
          </Filter></div>
        </div>
      )}
    </div>
  );
}

interface DrawnProps {
  by: Map<string, Registration>; today: string; label: string; open: string | null;
  color: (p: string) => string; said: (p: string) => string; pick: (p: string) => void;
}
function Drawn({ by, today, label, open, color, said, pick }: DrawnProps) {
  const us = useMapShapes("state"), spots = useSpots();
  const [over, setOver] = useState<string | null>(null);
  if (us === "error" || spots === "error") return <p className="empty rm-drawn">The map didn&rsquo;t load. The table has every place.</p>;
  if (!us || !spots) return <p className="empty rm-drawn rm-wait">Loading the map…</p>;
  const areas = us.areas.flatMap((s) => {
    const p = CODE.get(s.id), at = spots[s.id];
    return p && at ? [{ p, d: s.d, x: at[0], y: at[1], room: at[2] }] : [];
  });
  const spot = (x: number, y: number): CSSProperties => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
  // The small states of the Northeast: their words go in a column out at sea, on a line.
  const column = new Map<string, number>();
  let y = 92;
  for (const a of areas.filter((s) => s.room < TIGHT && s.p !== "HI").sort((a, b) => a.y - b.y)) { y = Math.max(y, a.y - 30); column.set(a.p, y); y += 35; }
  const words = (p: string) => { const n = countdown(by.get(p), today); return n === null ? null : countWords(n); };
  const hovered = over ? areas.find((a) => a.p === over) : undefined;
  const outline = areas.find((a) => a.p === open && !by.has(a.p));
  return (
    <div className="rm-drawn rm-box" style={{ aspectRatio: `${W} / ${H}` }} onPointerLeave={() => setOver(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} focusable="false">
        {areas.map((a) => <path key={a.p} d={a.d} className={`rm-area rm-${color(a.p)}`} onClick={() => pick(a.p)} onPointerEnter={(e) => e.pointerType !== "touch" && setOver(a.p)} />)}
        {[outline, hovered].map((a, i) => a && <path key={i} d={a.d} className="rm-over" />)}
        {areas.map((a) => column.has(a.p) && <line key={a.p} className="rm-lead" x1={a.x} y1={a.y} x2={COLUMN + 48} y2={column.get(a.p)} />)}
      </svg>
      <div aria-hidden="true">
        {areas.map((a) => {
          const out = column.get(a.p), n = words(a.p);
          if (out !== undefined) return <span key={a.p} className={`rm-out rm-${color(a.p)}`} style={spot(W, out)} onClick={() => pick(a.p)} onPointerEnter={() => setOver(a.p)}><small>{a.p}</small> {n}</span>;
          return <span key={a.p} className={`rm-n rm-${color(a.p)}`} data-under={a.p === "HI" || undefined} style={spot(a.x, a.y)}><small>{a.p}</small>{n}</span>;
        })}
        {hovered && (
          <div className="lc-tip rm-tip" style={spot(hovered.x, hovered.y)} data-flip={hovered.y < H * 0.3 || undefined} data-end={hovered.x > W * 0.7 || undefined} data-start={hovered.x < W * 0.2 || undefined}>
            <strong>{placeName(hovered.p)}</strong><span>{said(hovered.p)}</span>
            {by.get(hovered.p)?.next && <span className="rm-next">{by.get(hovered.p)!.next}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
