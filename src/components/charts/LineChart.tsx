import "../../styles/charts.css";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * The staff displays' shared chart parts (Seth, Dec 23 2026): LineChart, HeatGrid and parts.tsx, with charts.css.
 * Marks are ink or gray. Red marks only what is picked, or the one thing to notice. Better or more is up, and darker.
 */

/** One place along the bottom. long: said in full. short: on a computer. tiny: on a phone. */
export interface Place { key: string; long: string; short: string; tiny?: string }
/**
 * One line. main: ink. back: gray, to compare with. dashed: where something started, or a target.
 * A number per place; null = nothing there (the line carries on); "gap" = a figure left out (the line breaks).
 */
export interface Series { key: string; name: string; look: "main" | "back" | "dashed"; values: (number | null | "gap")[] }
export interface Domain { min: number; max: number; ticks: number[] }

/** Round axis steps around the values, kept inside limits. zero: start the axis at 0 (amounts of money, counts). least: the smallest step. */
export function domainFor(values: number[], opts: { zero?: boolean; limits?: [number, number]; least?: number } = {}): Domain {
  const [low, high] = opts.limits ?? [-Infinity, Infinity];
  if (!values.length) return { min: Number.isFinite(low) ? low : 0, max: Number.isFinite(high) ? high : 1, ticks: [] };
  const top = Math.max(...values), bottom = opts.zero ? Math.min(0, ...values) : Math.min(...values);
  const room = Math.max((top - bottom) * 0.16, Number.isFinite(high - low) ? (high - low) * 0.03 : 0, Math.abs(top) * 1e-3) || 1;
  const lo = opts.zero ? bottom : bottom - room, hi = top + (opts.zero ? 0 : room);
  const unit = 10 ** Math.floor(Math.log10((hi - lo || 1) / 3));
  const step = Math.max(opts.least ?? 0, [1, 2, 5, 10].map((m) => m * unit).find((s) => (hi - lo) / s <= 4.2) ?? unit * 10);
  const min = Math.max(low, Math.floor(lo / step + 1e-9) * step), max = Math.min(high, Math.ceil(hi / step - 1e-9) * step);
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + step * 1e-6; t += step) ticks.push(Number(t.toPrecision(10)));
  return { min, max, ticks };
}

/** The width of an element, kept up to date, so a chart is drawn at its real size and its text stays readable. */
export function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

type XY = [number, number];
const path = (pts: XY[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

export function LineChart(props: {
  places: Place[];
  series: Series[];
  /** From domainFor(). Give several charts the same one when they sit side by side. */
  domain: Domain;
  format: (n: number) => string;
  /** One sentence for screen readers: the chart's point. Offer the figures as a table too (AsTable). */
  summary: string;
  /** What pointing at a place shows. Never the only way to get a figure. */
  tip: (i: number) => ReactNode;
  /** Lower is better: the axis is turned over, so better is still up. */
  flip?: boolean;
  /** Shade the space between two lines, by key. */
  band?: [string, string];
  /** The place that is picked, marked in red on the main line, with a red bar up from this line's key. */
  picked?: number | null;
  pickedFrom?: string;
  onPick?: (i: number) => void;
  /** Places that can't be picked. */
  off?: (i: number) => boolean;
  /** Said for screen readers before a place's name on its button, e.g. "Compare the start with". */
  pickLabel?: string;
  /** Written where a figure is left out. */
  gapText?: string;
  /** Written at the top left, e.g. "↑ better". */
  note?: string;
  size?: "full" | "small";
  /** A new value draws the lines in again. */
  drawKey?: string;
}) {
  const { places, series, domain, format, flip = false, size = "full", picked = null, onPick } = props;
  const small = size === "small";
  const [box, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const clip = useId();
  const h = small ? 132 : w < 480 ? 240 : 308;
  const longest = Math.max(1, ...domain.ticks.map((t) => format(t).length));
  const pad = { l: 10 + longest * 7.5 + (small ? 0 : 4), r: small ? 10 : w < 480 ? 16 : 28, t: small ? 12 : 28, b: 10 };
  const inner = Math.max(0, w - pad.l - pad.r), last = Math.max(1, places.length - 1);
  const x = (i: number) => pad.l + (inner * i) / last;
  const y = (v: number) => {
    const f = (v - domain.min) / (domain.max - domain.min || 1);
    return pad.t + (h - pad.t - pad.b) * (flip ? f : 1 - f);
  };
  /** The pieces of a line that can be joined up. */
  const pieces = (s: Series): XY[][] => {
    const out: XY[][] = [];
    let run: XY[] = [];
    s.values.forEach((v, i) => {
      if (typeof v === "number") run.push([x(i), y(v)]);
      else if (v === "gap" && run.length) { out.push(run); run = []; }
    });
    return run.length ? [...out, run] : out;
  };
  const by = (k: string | undefined) => series.find((s) => s.key === k);
  const main = series.find((s) => s.look === "main");
  const [bandA, bandB] = (props.band ?? []).map((k) => { const s = by(k); return s ? pieces(s) : []; });
  const at = picked === null ? null : main?.values[picked];
  const from = picked === null ? null : by(props.pickedFrom)?.values[picked];
  const near = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0;
    setHover(Math.min(places.length - 1, Math.max(0, Math.round(((clientX - left - pad.l) / (inner || 1)) * last))));
  };
  const can = (i: number) => !!onPick && !props.off?.(i);

  return (
    <div className={small ? "lc small" : "lc"}>
      <div ref={box} className="lc-box" style={{ height: h, cursor: onPick ? "pointer" : undefined }}
        onPointerMove={(e) => near(e.clientX)} onPointerDown={(e) => near(e.clientX)} onPointerLeave={() => setHover(null)}
        onClick={() => { if (hover !== null && can(hover)) onPick!(hover); }}>
        {w > 0 && (
          <svg width={w} height={h} role="img" aria-label={props.summary} key={props.drawKey}>
            <defs><clipPath id={clip}><rect className="lc-wipe" width={w} height={h} /></clipPath></defs>
            {domain.ticks.map((t) => (
              <g key={t}>
                <line className="lc-grid" x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
                <text className="lc-tick" x={pad.l - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text>
              </g>
            ))}
            {hover !== null && <line className="lc-cross" x1={x(hover)} x2={x(hover)} y1={pad.t - 4} y2={h - pad.b} />}
            <g clipPath={`url(#${clip})`}>
              {bandA?.map((p, i) => bandB?.[i]?.length === p.length && p.length > 1 && (
                <path key={i} className="lc-band" d={`${path(p)}${path([...bandB[i]].reverse()).replace("M", "L")}Z`} />
              ))}
              {(["back", "dashed", "main"] as const).flatMap((look) => series.filter((s) => s.look === look)
                .flatMap((s) => pieces(s).map((p, i) => <path key={`${s.key}-${i}`} className={`lc-${look}`} d={path(p)} />)))}
            </g>
            {main?.values.map((v, i) => typeof v === "number" && <circle key={places[i].key} className="lc-dot" cx={x(i)} cy={y(v)} r={small ? 4 : 5} />)}
            {picked !== null && typeof at === "number" && (
              <g className="lc-picked">
                {typeof from === "number" && <line x1={x(picked)} x2={x(picked)} y1={y(from)} y2={y(at)} />}
                <circle cx={x(picked)} cy={y(at)} r={small ? 5 : 7} />
              </g>
            )}
            {!small && props.gapText && main?.values.map((v, i) => v === "gap" && (
              <text key={places[i].key} className="lc-gap" x={x(i)} y={h - pad.b - 8} textAnchor={i === places.length - 1 ? "end" : "middle"}>{props.gapText}</text>
            ))}
            {props.note && !small && <text className="lc-note" x={pad.l} y={14}>{props.note}</text>}
          </svg>
        )}
        {hover !== null && (
          <div className="tip" style={x(hover) > w / 2 ? { right: w - x(hover) + 12 } : { left: x(hover) + 12 }} aria-hidden="true">
            <strong>{places[hover].long}</strong>
            {props.tip(hover)}
          </div>
        )}
      </div>
      {!small && (
        <div className="lc-axis" style={{ marginLeft: pad.l, marginRight: pad.r }} aria-hidden={onPick ? undefined : true}>
          {places.map((p, i) => {
            const words = <><i className="wide">{p.short}</i><i className="tight" aria-hidden="true">{p.tiny ?? p.short}</i></>;
            const style = { left: `${(i / last) * 100}%` };
            return can(i)
              ? <button key={p.key} type="button" style={style} aria-pressed={i === picked} aria-label={`${props.pickLabel ? `${props.pickLabel}: ` : ""}${p.long}`} onClick={() => onPick!(i)}>{words}</button>
              : <span key={p.key} style={style}>{words}</span>;
          })}
        </div>
      )}
    </div>
  );
}
