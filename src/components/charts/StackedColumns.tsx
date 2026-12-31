import "../../styles/charts.css";
import { useState, type ReactNode } from "react";
import type { Place } from "./LineChart";
import { domainFor } from "./scale";

/** One part of every column. tone: 1 is the darkest gray, 4 the lightest; "open" (striped) is for what isn't settled yet. */
export interface Part { key: string; name: string; tone: 1 | 2 | 3 | 4 | "open" }

/** The small square that says which part is which, for a list or key beside the chart. */
export const PartMark = ({ tone, picked }: { tone: Part["tone"]; picked?: boolean }) => <i className={`part p-${picked ? "picked" : tone}`} aria-hidden="true" />;

/**
 * Columns split into parts, the first part at the bottom. Four grays and one striped part at most: put anything more
 * together. Pick a part and it moves to the bottom in red, so it can be read along the baseline, with the rest faded above.
 */
export function StackedColumns(props: {
  places: Place[];
  parts: Part[];
  value: (part: string, place: number) => number;
  format: (n: number) => string;
  /** One sentence for screen readers: the chart's point. Offer the figures as a table too (AsTable). */
  summary: string;
  /** What pointing at a column shows, under its name. Every part and the total when left out. */
  tip?: (place: number) => ReactNode;
  picked?: string | null;
  /** Show the key above the chart. Leave it out when a list beside the chart carries the marks. */
  legend?: boolean;
  /** Counts of people or things: the scale never shows half of one. */
  whole?: boolean;
}) {
  const { places, parts, value, format, picked = null } = props;
  const [hover, setHover] = useState<number | null>(null);
  const totals = places.map((_, i) => parts.reduce((s, p) => s + value(p.key, i), 0));
  const domain = domainFor(totals, { zero: true, least: props.whole ? 1 : 0 });
  const order = [...parts].sort((a, b) => Number(b.key === picked) - Number(a.key === picked));
  const near = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(Math.min(places.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / (box.width || 1)) * places.length))));
  };
  return (
    <div className="sc">
      {props.legend && (
        <ul className="sc-key" aria-hidden="true">{parts.map((p) => <li key={p.key}><PartMark tone={p.tone} />{p.name}</li>)}</ul>
      )}
      <div className="sc-frame">
        <div className="sc-ticks" aria-hidden="true">
          {domain.ticks.map((t) => <span key={t} style={{ bottom: `${(t / (domain.max || 1)) * 100}%` }}>{format(t)}</span>)}
        </div>
        <div className="sc-plot" role="img" aria-label={props.summary} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setHover(null)}>
          {domain.ticks.map((t) => <i key={t} className="sc-grid" style={{ bottom: `${(t / (domain.max || 1)) * 100}%` }} />)}
          {places.map((c, i) => (
            <div key={c.key} className="sc-col" data-on={hover === i || undefined}>
              <div className="sc-stack" style={{ height: `${(totals[i] / (domain.max || 1)) * 100}%` }}>
                {order.map((p) => {
                  const v = value(p.key, i);
                  return v > 0 && <i key={p.key} className={`p-${picked === null ? p.tone : p.key === picked ? "picked" : "faded"}`} style={{ flexGrow: v }} />;
                })}
              </div>
            </div>
          ))}
          {hover !== null && (
            <div className="lc-tip" style={hover >= places.length / 2 ? { right: `${(1 - hover / places.length) * 100}%` } : { left: `${((hover + 1) / places.length) * 100}%` }} aria-hidden="true">
              <strong>{places[hover].long}</strong>
              {props.tip ? props.tip(hover) : (
                <>
                  <span className="tip-main">{format(totals[hover])}</span>
                  {[...parts].reverse().map((p) => value(p.key, hover) > 0 && <span key={p.key} className="tip-part"><PartMark tone={p.tone} picked={p.key === picked} />{p.name} <b>{format(value(p.key, hover))}</b></span>)}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="sc-axis" aria-hidden="true">
        {places.map((c) => <span key={c.key}><i className="wide">{c.short}</i><i className="tight">{c.tiny ?? c.short}</i></span>)}
      </div>
    </div>
  );
}
