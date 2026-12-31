import "../styles/charts.css";
import "../styles/progress.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { onLink, restate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import {
  AREAS, TIMELINE, POINTS, area as areaOf, gain, gainShare, gainText, lookup, people, point as pointOf, score, shown,
  type Area, type AreaKey, type Group, type PointKey, type ProgressData, type Shown,
} from "../lib/progress";
import { Section } from "../components/Section";
import { HeatGrid, levelFor, type HeatCell } from "../components/charts/HeatGrid";
import { AsTable, Dots, Meters, PairBars, Slab } from "../components/charts/parts";
import { Tracks } from "../components/progress/Tracks";
import { Trend, areaDomain, type At } from "../components/progress/Trend";

/** How dark a square is: the gain as a share of the whole scale, so different questionnaires can sit side by side. */
const CUTS = [0.04, 0.08, 0.13, 0.19] as const;
const ALL = "all";
const span = (a: Area): string => `${score(a, a.min).replace(/\.0$/, "")} to ${score(a, a.max).replace(/\.0$/, "")}`;

/**
 * Participant progress: how check-in scores change after people start (Seth, Dec 23 2026). Averages of groups of 5 or
 * more only; WCF Participant Progress permission set or the score viewer. One row of choices at the top (who, and which
 * check-in to compare the start with) and the area picked in the first chart drive everything below.
 */
export function ProgressPage(props: { group: string | null; area: AreaKey | null; point: PointKey }) {
  const { data, err, retry } = useData<ProgressData>(() => api.progress(), "progress", { keep: true });
  const [sample, setSample] = useState(false);
  const d = sample ? data?.sample : data;
  return (
    <>
      <div className="page-head">
        <h1>Participant progress</h1>
        <p className="fresh">How check-in scores change after people start. Averages only, never one person&rsquo;s score.{data && <> Updated {timeOfDay(data.asOf)}.</>}</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!data && !err && <p className="empty">Loading…</p>}
      {data?.testPeople && (
        <div className="notice-plain prog-test">
          <p>{sample ? "These figures are made up, to show what the page looks like with a few classes on it." : "This is the test sandbox. Only made-up test people are counted here."}</p>
          {data.sample && <button type="button" className="btn-line" onClick={() => { setSample(!sample); restate("/progress"); }}>{sample ? "Back to the sandbox's own figures" : "Show it with sample figures"}</button>}
        </div>
      )}
      {d && !err && <Display key={sample ? "sample" : "own"} d={d} {...props} />}
    </>
  );
}

function Display({ d, ...route }: { d: ProgressData; group: string | null; area: AreaKey | null; point: PointKey }) {
  const cell = useMemo(() => lookup(d), [d]);
  const cohorts = d.groups.filter((g) => g.kind === "cohort");
  const everyone = d.groups.find((g) => g.kind === "all");
  const who: Group | undefined = cohorts.find((g) => g.id === route.group) ?? everyone;
  // Only the check-ins somebody has reached.
  const points = TIMELINE.filter((p) => AREAS.some((a) => cell(ALL, a.key, p.key)));
  const point: PointKey = points.some((p) => p.key === route.point) ? route.point : "latest";
  const detail = useRef<HTMLDivElement>(null);
  // On a phone the choices slide sideways: keep the picked ones in view.
  const pick = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const row of pick.current?.querySelectorAll<HTMLElement>(".chips") ?? []) {
      const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
    }
  }, [who?.id, point]);
  if (!who) return <p className="empty">No check-ins with a score yet.</p>;

  const now = AREAS.flatMap((a) => { const c = cell(who.id, a.key, point); return shown(c) ? [{ a, c }] : []; });
  const most = now.reduce<{ a: (typeof AREAS)[number]; c: Shown } | null>((x, y) => (gainShare(y.a, y.c) > (x ? gainShare(x.a, x.c) : 0) ? y : x), null);
  const least = now.reduce<(typeof now)[number] | null>((x, y) => (!x || gainShare(y.a, y.c) < gainShare(x.a, x.c) ? y : x), null);
  const reached = Math.max(0, ...now.map((x) => x.c.n));
  const area = areaOf(route.area ?? most?.a.key ?? "pcl5");
  const go = (next: { group?: string; area?: AreaKey; point?: PointKey }) => {
    const g = next.group ?? who.id, a = next.area ?? route.area, p = next.point ?? point;
    const q = [g !== ALL && `cohort=${g}`, a && `area=${a}`, p !== "latest" && `point=${p}`].filter(Boolean).join("&");
    restate(`/progress${q ? `?${q}` : ""}`);
  };
  /** On a phone the chart for the picked area is below the list, so bring it up. */
  const pickArea = (a: AreaKey) => {
    go({ area: a });
    const el = detail.current;
    if (el && el.getBoundingClientRect().top > window.innerHeight * 0.75)
      el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };

  const p = pointOf(point), when = point === "latest" ? "at their latest check-in" : p.label === "End of course" ? "at the end of the course" : p.label;
  const up = now.filter((x) => gain(x.a, x.c) > 0).length;
  const at = (g: string): At => (k) => cell(g, area.key, k);
  const isAll = who.id === ALL;
  /** A class still on its first weeks: there is a start and nothing to compare it with. */
  const nothing = !AREAS.some((a) => POINTS.some((x) => cell(who.id, a.key, x.key)));
  const withFigures = cohorts.filter((g) => points.some((x) => shown(cell(g.id, area.key, x.key))) || shown(cell(g.id, area.key, "latest")));
  const domain = areaDomain(area, [at(ALL), ...withFigures.map((g) => at(g.id))], points);
  const main = cell(who.id, area.key, point);
  const sent = d.turnout.filter((t) => t.group === who.id).sort((x, y) => POINTS.findIndex((i) => i.key === x.point) - POINTS.findIndex((i) => i.key === y.point));

  return (
    <>
      <div className="prog-pick" ref={pick}>
        <div role="group" aria-labelledby="pp-who">
          <span className="prog-label" id="pp-who">Who</span>
          <div className="chips">
            {[everyone!, ...cohorts].map((g) => <button key={g.id} type="button" className="chip" aria-pressed={g.id === who.id} onClick={() => go({ group: g.id })}>{g.name}</button>)}
          </div>
        </div>
        <div role="group" aria-labelledby="pp-when">
          <span className="prog-label" id="pp-when">Compare the start with</span>
          <div className="chips">
            {POINTS.filter((x) => x.key === "latest" || points.some((y) => y.key === x.key)).map((x) => <button key={x.key} type="button" className="chip" aria-pressed={x.key === point} onClick={() => go({ point: x.key })}>{x.label}</button>)}
          </div>
        </div>
      </div>

      {now.length > 0 ? (
        <Slab label="In short" figure={<>{up} of {now.length}</>} text={<>areas better on average{isAll ? "" : ` for ${who.name}`}, {when}</>}
          facts={[
            ...(most ? [{ figure: most.a.label, text: `biggest gain: ${gainText(most.a, gain(most.a, most.c))} on a scale of ${span(most.a)}` }] : []),
            ...(least && least.a !== most?.a ? [{ figure: least.a.label, text: `${gain(least.a, least.c) > 0 ? "smallest gain: " : ""}${gainText(least.a, gain(least.a, least.c))} on a scale of ${span(least.a)}` }] : []),
            { figure: who.started ? `${reached} of ${who.started}` : people(reached), text: `${who.started ? "people with a start check-in " : ""}have ${point === "latest" ? "a later one" : "this one"}${who.starts ? `. The class began ${shortDate(who.starts)}` : ""}` },
          ]} />
      ) : (
        <p className="notice-plain">
          {AREAS.some((a) => cell(who.id, a.key, point))
            ? <>Fewer than {d.minGroup} people{isAll ? "" : ` in ${who.name}`} have done this check-in, or showing it would give away a smaller group, so there are no averages. Pick another check-in{isAll ? "" : ", or Everyone"}.</>
            : <>Nobody in {isAll ? "the program" : who.name} has done {nothing ? "a later check-in yet. The first one comes at the end of the course, and the charts start then" : "this check-in yet"}.</>}
        </p>
      )}

      {!nothing && <>
      <Section id="pp-now" title="Start to now" hint={now.length > 0 ? `The hollow dot is the average when people started, the solid dot is their average ${when}. Further right is always better. Pick an area to see it in detail.` : "Pick an area to see it for everyone below."}>
        <Tracks cells={Object.fromEntries(AREAS.map((a) => [a.key, cell(who.id, a.key, point)])) as Record<AreaKey, Shown | null>} picked={area.key} onPick={pickArea} most={most?.a.key ?? null} />
      </Section>

      <div ref={detail} className="prog-detail">
        <Section id="pp-area" title={`${area.label} over time`} hint={`${area.about} (${area.instrument}, ${span(area)}, ${area.higherIsBetter ? "higher" : "lower"} is better). Pick a check-in under the chart to compare it with the start.`}>
          <div className="prog-split">
            <div>
              <ul className="line-key" aria-hidden="true">
                <li><i />{who.name}</li>
                {!isAll && <li><i className="behind" />Everyone</li>}
                <li><i className="dashed" />Where the same people started</li>
              </ul>
              <Trend area={area} name={who.name} at={at(who.id)} behind={isAll ? undefined : { name: "Everyone", at: at(ALL) }} points={points} domain={domain} picked={point}
                onPick={(k) => go({ point: k })} summary={trendSummary(area.label, who.name, points.map((x) => ({ label: x.label, c: cell(who.id, area.key, x.key) })), area.key)} />
              <AsTable caption={`${area.label}, ${who.name}: start and later averages`} head={["Check-in", "People", "Start", "Then", "Change", "Better"]}
                rows={[...points, pointOf("latest")].map((x) => {
                  const c = cell(who.id, area.key, x.key);
                  return { key: x.key, cells: shown(c) ? [x.label, c.n, score(area, c.start), score(area, c.now), gainText(area, gain(area, c)), `${c.better} of ${c.n}`] : [x.label, c ? "Under 5" : "None yet", "–", "–", "–", "–"] };
                })} />
            </div>
            <div className="prog-read" aria-live="polite">
              <p className="prog-label">{who.name}, {p.label.toLowerCase()}</p>
              {shown(main) ? (
                <>
                  <p className="prog-big"><b>{Math.abs(gain(area, main)).toFixed(area.digits)}</b> {gain(area, main) === 0 ? "no change" : `points ${gain(area, main) > 0 ? "better" : "worse"}`}</p>
                  <p>From an average of <b>{score(area, main.start)}</b> to <b>{score(area, main.now)}</b>.</p>
                  <Dots total={main.n} on={main.better} />
                  <p><b>{main.better} of {people(main.n)}</b> {main.better === 1 ? "is" : "are"} better than when they started.</p>
                </>
              ) : <p className="muted">{main ? "Under 5 people, so no figures." : "No check-ins here yet."}</p>}
            </div>
          </div>
        </Section>
      </div>

      {withFigures.length > 0 && (
        <Section id="pp-cohorts" title={`${area.label} by cohort`} hint="The strong line is the cohort, the gray one is everyone, all on the same scale. Pick a cohort to see all of its areas above.">
          <ul className="prog-small">
            {withFigures.map((g) => {
              const c = cell(g.id, area.key, point);
              return (
                <li key={g.id} data-picked={g.id === who.id || undefined}>
                  <h3><button type="button" className="link-btn" aria-pressed={g.id === who.id} onClick={() => go({ group: g.id === who.id ? ALL : g.id })}>{g.name}</button></h3>
                  <p className="prog-small-n"><b>{shown(c) ? gainText(area, gain(area, c)) : c ? "Under 5 people" : "Not there yet"}</b>{shown(c) && <span className="muted"> {score(area, c.start)} {"\u2192"} {score(area, c.now)}, {people(c.n)}</span>}</p>
                  <Trend area={area} name={g.name} at={at(g.id)} behind={{ name: "Everyone", at: at(ALL) }} points={points} domain={domain} picked={point} size="small"
                    summary={trendSummary(area.label, g.name, points.map((x) => ({ label: x.label, c: cell(g.id, area.key, x.key) })), area.key)} />
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section id="pp-grid" title="Every cohort, every check-in" hint={`${area.label}: points gained since the start. The darker the square, the bigger the gain.`}>
        <HeatGrid caption={`${area.label}: average points gained since the start, by cohort and check-in`} head="Cohort" ends={["Smaller gain", "Bigger gain"]} downText="Worse than at the start"
          cols={points.map((x) => ({ key: x.key, name: x.short, picked: x.key === point, onPick: () => go({ point: x.key }) }))}
          rows={[everyone!, ...cohorts.filter((g) => points.some((x) => cell(g.id, area.key, x.key)))].map((g) => ({
            key: g.id, name: g.name, note: g.starts ? `Began ${shortDate(g.starts)}` : undefined, picked: g.id === who.id, onPick: () => go({ group: g.id }),
            cells: points.map((x) => square(area.key, g.name, x.label, cell(g.id, area.key, x.key))),
          }))}><span>Small number: people</span></HeatGrid>
      </Section>

      <Section id="pp-areas" title={`Every area, ${who.name}`} hint="The same squares for all eight areas. Shades compare each gain with the length of its own scale, so areas can be read side by side.">
        <HeatGrid caption={`${who.name}: average points gained since the start, by area and check-in`} head="Area" ends={["Smaller gain", "Bigger gain"]} downText="Worse than at the start"
          cols={points.map((x) => ({ key: x.key, name: x.short, picked: x.key === point, onPick: () => go({ point: x.key }) }))}
          rows={AREAS.map((a) => ({
            key: a.key, name: a.label, picked: a.key === area.key, onPick: () => go({ area: a.key }),
            cells: points.map((x) => square(a.key, a.label, x.label, cell(who.id, a.key, x.key))),
          }))}><span>Small number: people</span></HeatGrid>
      </Section>

      <DogSection cell={cell} point={point} when={when} />

      {sent.length > 0 && (
        <Section id="pp-turnout" title="How many check-ins come back" hint={`${who.name}: check-ins done out of those sent. The averages speak only for people who answered.`}>
          <Meters rows={sent.map((t) => ({ key: t.point, name: pointOf(t.point).label, share: t.done / t.sent, figure: `${Math.round((t.done / t.sent) * 100)}%`, note: `${t.done} of ${t.sent}` }))} />
          <p className="small"><a className="go" href="/drop-off?program=class" onClick={onLink}>Where people drop off before this</a></p>
        </Section>
      )}
      </>}

      <Section id="pp-notes" title="Reading these figures">
        <ul className="prog-notes">
          <li>Each figure compares the same people: their average when they started, and their average at that check-in.</li>
          <li>Groups are small, so one person can move an average by several points. Look for the same direction across check-ins.</li>
          <li>There is no comparison group, so these figures can&rsquo;t say the program caused a change.</li>
          <li>&ldquo;Better&rdquo; means moved the right way by any amount. It is not a clinical judgment about anyone.</li>
          <li>Nothing is shown for fewer than {d.minGroup} people, or where it would let someone work out a smaller group.</li>
        </ul>
      </Section>
    </>
  );
}

function square(key: AreaKey, name: string, when: string, c: ReturnType<ReturnType<typeof lookup>>): HeatCell {
  if (!shown(c)) return c ? { level: "off", text: "Under 5", title: `${name}, ${when.toLowerCase()}: fewer than 5 people, or it would give away a smaller group` } : { level: "none", text: "–", title: `${name}, ${when.toLowerCase()}: none yet` };
  const a = areaOf(key), g = gain(a, c);
  return {
    level: g < 0 ? "down" : levelFor(gainShare(a, c), CUTS), text: `${g > 0 ? "+" : g < 0 ? "\u2212" : ""}${Math.abs(g).toFixed(a.digits)}`, small: String(c.n), smallLabel: "people",
    title: `${name}, ${when.toLowerCase()}: ${score(a, c.start)} to ${score(a, c.now)}, ${gainText(a, g)}, ${c.better} of ${people(c.n)} better`,
  };
}

function trendSummary(label: string, who: string, rows: { label: string; c: ReturnType<ReturnType<typeof lookup>> }[], key: AreaKey): string {
  const a = areaOf(key), have = rows.filter((r) => shown(r.c));
  if (!have.length) return `${label}, ${who}: no averages to show yet.`;
  return `${label}, ${who}, compared with the start: ${have.map((r) => `${gainText(a, gain(a, r.c as Shown))} at ${r.label.toLowerCase()}`).join(", ")}.`;
}

/** People with a placed service dog and people in the Resiliency Program only. */
function DogSection({ cell, point, when }: { cell: ReturnType<typeof lookup>; point: PointKey; when: string }) {
  const rows = AREAS.map((a) => ({ a, dog: cell("dog", a.key, point), no: cell("nodog", a.key, point) }));
  const any = rows.find((r) => shown(r.dog) && shown(r.no));
  const names: [string, string] = ["With a service dog", "Resiliency Program only"];
  const bar = (r: (typeof rows)[number], c: (typeof rows)[number]["dog"]) => (shown(c) ? { value: gainShare(r.a, c), text: gainText(r.a, gain(r.a, c)) } : null);
  return (
    <Section id="pp-dog" title="With and without a service dog" hint={`Everyone, ${when}: how far each group moved, as a share of the scale. People with a dog were chosen for one, so the two groups differ in more than the dog.`}>
      {any ? (
        <>
          <p className="muted small prog-ns">{names[0]}: {people((any.dog as Shown).n)}. {names[1]}: {people((any.no as Shown).n)}.</p>
          <PairBars names={names} rows={rows.map((r) => ({ key: r.a.key, name: r.a.label, bars: [bar(r, r.dog), bar(r, r.no)] }))} />
          <AsTable caption="With and without a service dog" head={["Area", `${names[0]}: start`, "Then", `${names[1]}: start`, "Then"]}
            rows={rows.map((r) => ({ key: r.a.key, cells: [r.a.label, ...[r.dog, r.no].flatMap((c) => (shown(c) ? [score(r.a, c.start), score(r.a, c.now)] : ["–", "–"]))] }))} />
        </>
      ) : <p className="empty">Fewer than 5 people in one of the two groups at this check-in, so neither is shown.</p>}
    </Section>
  );
}
