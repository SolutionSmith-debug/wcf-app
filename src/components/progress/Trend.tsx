import { gain, gainText, people, score, shown, type Area, type Cell, type Point, type PointKey, type Shown } from "../../lib/progress";
import { LineChart, domainFor, type Domain, type Place, type Series } from "../charts/LineChart";

export type At = (p: PointKey) => Cell | null;
const START: Place = { key: "start", long: "Start", short: "Start" };

/** One axis for every chart of an area, so cohorts can be read against each other. */
export function areaDomain(a: Area, groups: At[], points: readonly Point[]): Domain {
  const cells = groups.flatMap((at) => [at("latest"), ...points.map((p) => at(p.key))]).filter(shown);
  return domainFor(cells.flatMap((c) => [c.start, c.now]), { limits: [a.min, a.max], least: 10 ** -a.digits });
}

/** A group's averages: the start they all share first, then one figure per check-in point. */
function line(at: At, points: readonly Point[], pick: (c: Shown) => number): Series["values"] {
  const first = at("latest");
  return [shown(first) ? first.start : null, ...points.map((p) => { const c = at(p.key); return shown(c) ? pick(c) : c ? "gap" as const : null; })];
}

/**
 * Averages along the check-in points, better always up. The dashed line is where the same people started: who has done
 * each check-in changes from point to point, so the start is worked out again for each one.
 */
export function Trend(props: {
  area: Area; name: string; at: At; behind?: { name: string; at: At }; points: readonly Point[]; domain: Domain;
  picked: PointKey; onPick?: (p: PointKey) => void; size?: "full" | "small"; summary: string;
}) {
  const { area: a, at, behind, points } = props;
  const i = points.findIndex((p) => p.key === props.picked);
  const series: Series[] = [
    ...(behind ? [{ key: "behind", name: behind.name, look: "back" as const, values: line(behind.at, points, (c) => c.now) }] : []),
    { key: "then", name: "Where the same people started", look: "dashed", values: line(at, points, (c) => c.start) },
    { key: "now", name: props.name, look: "main", values: line(at, points, (c) => c.now) },
  ];
  const tip = (n: number) => {
    const c = n === 0 ? at("latest") : at(points[n - 1].key), b = n === 0 ? null : behind?.at(points[n - 1].key);
    if (n === 0) return shown(c) ? <span className="tip-main">{score(a, c.start)}</span> : <span className="muted">Nothing to show</span>;
    return (
      <>
        {shown(c) ? (
          <>
            <span className="tip-main">{score(a, c.start)} {"\u2192"} {score(a, c.now)}</span>
            <span>{gainText(a, gain(a, c))}</span>
            <span className="muted">{c.better} of {people(c.n)} better</span>
          </>
        ) : <span className="muted">{c ? "Fewer than 5 people: not shown" : "No check-ins yet"}</span>}
        {shown(b) && <span className="tip-back">{behind!.name}: {score(a, b.start)} {"\u2192"} {score(a, b.now)}</span>}
      </>
    );
  };
  return (
    <LineChart places={[START, ...points.map((p) => ({ key: p.key, long: p.label, short: p.short, tiny: p.tiny }))]} series={series} domain={props.domain}
      format={(v) => score(a, v).replace(/\.0$/, "")} summary={props.summary} tip={tip} flip={!a.higherIsBetter} band={["then", "now"]} picked={i < 0 ? null : i + 1} pickedFrom="then"
      onPick={props.onPick && ((n) => props.onPick!(points[n - 1].key))} off={(n) => n === 0 || !at(points[n - 1].key)} pickLabel="compare the start with this check-in"
      openFirst gapText="under 5" note={"\u2191 better"} size={props.size} drawKey={`${a.key}-${props.name}`} />
  );
}
