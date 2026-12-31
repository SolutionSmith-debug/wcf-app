import "../styles/charts.css";
import "../styles/drop-off.css";
import { useState } from "react";
import { api } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { onLink, restate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { PART_TITLE, programOf, type Program } from "../lib/menu-parts";
import { point as pointOf } from "../lib/progress";
import { offered } from "../lib/tracks";
import {
  DOG_LEGS, DOG_STEPS, KINDS, PATH_LEGS, PATH_STEPS, SPEEDS, WINDOWS, biggestStop, daysText, hoursText, pct, quarterName,
  type CheckIn, type ClassSeats, type Leg, type PathData, type PathWindow, type Speed, type Step, type StepInfo, type WindowKey,
} from "../lib/path";
import { Section } from "../components/Section";
import { FormTimeLink } from "./FormTimePage";
import { HeatGrid, levelFor, type HeatCell } from "../components/charts/HeatGrid";
import { AsTable, Slab } from "../components/charts/parts";
import { RangeBars } from "../components/charts/RangeBars";
import { StackBars, type Tone } from "../components/charts/StackBars";

/**
 * Where people drop off (Seth, Dec 23 2026): how many people get from the interest form to the end of a class, how long
 * each step takes, how fast staff get back to people, later check-ins and class seats. Service dog applications are a page of their
 * own, "Where applicants drop off", with the same figures for them (Seth, Dec 31 2026: the two programs are kept apart). Counts
 * only, for anyone with the staff app; someone on a track gets their own program's parts. One row of time spans at the top drives everything down to the class seats.
 */
export function DropOffPage({ since, program }: { since: WindowKey; program: Program | null }) {
  const { data, err, retry } = useData<PathData>(() => api.path(), "path", { keep: true });
  const [sample, setSample] = useState(false);
  const dogs = programOf(program, useMyTrack().track) === "dogs";
  const d = sample ? data?.sample : data;
  return (
    <>
      <div className="page-head">
        <h1>{dogs ? PART_TITLE.dogDropoff : "Where people drop off"}</h1>
        <p className="fresh">{dogs ? "From starting a service dog application to placement" : "From the interest form to the end of a class"}, and how long each step takes. Counts only, never names.{data && <> Updated {timeOfDay(data.asOf)}.</>}</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!data && !err && <p className="empty">Loading…</p>}
      {data?.testPeople && (
        <div className="notice-plain drop-test">
          <p>{sample ? "These figures are made up, to show what the page looks like with a few classes on it." : "This is the test sandbox. Only made-up test people are counted here."}</p>
          {data.sample && <button type="button" className="btn-line" onClick={() => setSample(!sample)}>{sample ? "Back to the sandbox's own figures" : "Show it with sample figures"}</button>}
        </div>
      )}
      {d && !err && <Display d={d} since={since} dogs={dogs} />}
    </>
  );
}

function Display({ d, since, dogs: forDogs }: { d: PathData; since: WindowKey; dogs: boolean }) {
  const mine = useMyTrack();
  // On a track, the parts that belong to another one are left out instead of each saying there is no access.
  const show = (part: unknown) => !mine.track || !!part;
  const span = WINDOWS.find((w) => w.key === since)!;
  const people = d.path?.windows.find((w) => w.window === since);
  // Asking for a dog is the service dog program's. Every other request WCF gets is counted with the Resiliency Program's.
  const requests = (d.followUps?.windows.find((w) => w.window === since)?.kinds ?? []).filter((k) => (k.kind === "Service Dog Application") === forDogs);
  const checkIns = d.checkIns?.windows.find((w) => w.window === since)?.points ?? [];
  const dogs = d.dogs?.windows.find((w) => w.window === since);
  const longer = since === "all" ? "" : " Pick a longer time.";
  const few = (what: string) => `Fewer than ${d.minGroup} ${what} ${span.during}, so nothing is worked out.${longer}`;

  const speed = show(d.followUps) && (
    <Section id="do-speed" title="How fast we get back to people" available={!!d.followUps} hint="From the request coming in to the first time staff reached the person or tried to. High-risk and check-in follow-ups are not on this page.">
      {requests.length ? <Speeds kinds={requests} /> : <p className="empty">No requests came in {span.during}.</p>}
    </Section>
  );

  return (
    <>
      <div className="drop-pick" role="group" aria-labelledby="do-when">
        <span className="drop-label" id="do-when">{forDogs ? "Applications and requests that came in" : "People who asked, and requests that came in"}</span>
        <div className="chips">
          {WINDOWS.map((w) => <button key={w.key} type="button" className="chip" aria-pressed={w.key === since} onClick={() => restate(`/drop-off?program=${forDogs ? "dogs" : "class"}${w.key === "all" ? "" : `&since=${w.key}`}`)}>{w.label}</button>)}
        </div>
      </div>

      {forDogs ? (
        <>
          <Section id="do-dogs" title="Service dog applications" available={!!d.dogs} hint="Applications started in this time. Each bar is every one that got that far: those that went on to the next step, those still on the way, and those that stopped there.">
            {dogs?.steps.length ? (
              <>
                <Steps steps={dogs.steps} info={DOG_STEPS} unit="applications" caption="How many service dog applications got to each step" waitedSince="since sending it in" />
                <h3 className="drop-h3">How long it takes</h3>
                <Legs legs={dogs.legs} info={DOG_LEGS} caption="Days between steps of a service dog application" />
              </>
            ) : <p className="empty">{dogs?.total === 0 ? `No applications started ${span.during}.` : few("applications started")}</p>}
            {d.dogs && d.dogs.unknownStage !== 0 && <p className="muted small">{d.dogs.unknownStage ?? "A few"} closed applications have no record of how far they got, so they count as far as being sent in.</p>}
          </Section>
          {speed}
        </>
      ) : (
        <>
          {!!people?.steps.length && <Headline w={people} speed={requests.find((k) => k.kind === "New Interest")} />}

          {show(d.path) && <Section id="do-path" title="From the form to the end of class" available={!!d.path} hint="Each bar is everyone who got that far: those who went on to the next step, those still on the way, and those who stopped there.">
            {people?.steps.length ? <Steps steps={people.steps} info={PATH_STEPS} unit="people" caption="How many people got to each step" />
              : <p className="empty">{people?.total === 0 ? `Nobody sent an interest form ${span.during}.` : few("people sent an interest form")}</p>}
            {d.path && d.path.noForm !== 0 && <p className="muted small">{d.path.noForm ?? "A few"} more people did an intake or were in a class with no interest form on file, so they aren&rsquo;t counted here.</p>}
          </Section>}

          {!!people?.legs.length && (
            <Section id="do-days" title="How long each step takes" hint="The dot is the middle person: half were faster, half slower. The bar is where the middle half of people fall. Only people who took the step.">
              <Legs legs={people.legs} info={PATH_LEGS} caption="Days between steps" />
            </Section>
          )}

          {show(d.checkIns) && <Section id="do-checkins" title="After class: the check-ins" available={!!d.checkIns} hint="Check-ins answered, out of those sent. Someone who finished lately hasn't been sent the later ones yet.">
            {checkIns.length ? (
              <CheckIns rows={checkIns} />
            ) : <p className="empty">No check-ins sent {span.during}.</p>}
            {offered(mine, "progress") && <p className="small"><a className="go" href="/progress" onClick={onLink}>How scores change after people start</a></p>}
          </Section>}

          {speed}
          {show(d.seats) && <Seats seats={d.seats} minGroup={d.minGroup} />}
          {d.path && <Quarters quarters={d.path.quarters} />}
        </>
      )}

      <Section id="do-notes" title="Reading these figures">
        <ul className="drop-notes">
          <li>Getting to a later step counts as having passed the earlier ones, even when one of them isn&rsquo;t on file.</li>
          <li>&ldquo;Stopped&rdquo; means {forDogs ? "declined, removed or withdrawn" : "declined, removed, withdrawn, or no reply to the invitation for 30 days"}. Someone who comes back counts as on the way again.</li>
          <li>Days come only from dates in Salesforce. The page leaves a step out for anyone whose dates are missing or out of order.</li>
          <li>Nothing is worked out for a group of fewer than {d.minGroup}. Small groups move a lot when one person does.</li>
        </ul>
        <p><FormTimeLink /></p>
      </Section>
    </>
  );
}

/** The biggest stop in one line, with how many get into a class, how long it takes, and how soon staff call. */
function Headline({ w, speed }: { w: PathWindow; speed?: Speed }) {
  const stop = biggestStop(w.steps), info = PATH_STEPS.find((s) => s.key === stop?.key);
  const placed = w.steps.find((s) => s.key === "class")!, whole = w.legs.find((l) => l.key === "whole");
  const share = { figure: pct(placed.reached, w.total!), text: `got a place in a class: ${placed.reached} of ${w.total}` };
  return (
    <Slab label="In short"
      figure={stop && info ? <>{stop.stopped} of {stop.reached}</> : <>{placed.reached} of {w.total}</>}
      text={stop && info ? `people ${info.at} ${info.stopped}. That is where most people stop.` : "people who sent the interest form got a place in a class."}
      facts={[
        ...(stop ? [share] : []),
        ...(whole?.median != null ? [{ figure: daysText(whole.median), text: "is typical from the form to the first class night" }] : []),
        ...(speed?.halfHours != null ? [{ figure: hoursText(speed.halfHours), text: "until half of new interests had heard from staff" }] : []),
      ]} />
  );
}

/** " (typically 21 days so far, 3 over a month)", or nothing under 5 people. */
function waited(s: Step, since = "so far"): string {
  if (s.waitDays === null) return "";
  return ` (typically ${s.waitDays === 0 ? "since today" : `${daysText(s.waitDays)} ${since}`}${s.overMonth ? `, ${s.overMonth} over a month` : ""})`;
}

function Steps({ steps, info, unit, caption, waitedSince }: { steps: Step[]; info: readonly StepInfo[]; unit: string; caption: string; waitedSince?: string }) {
  const total = steps[0].reached, stop = biggestStop(steps);
  const rows = steps.map((s, i) => ({ s, i: info[i], on: i === steps.length - 1 ? s.reached : steps[i + 1].reached, last: i === steps.length - 1 }));
  const tone = (s: Step): Tone => (s.key === stop?.key ? "peak" : "stripes");
  return (
    <>
      <StackBars
        legend={[{ tone: "ink", label: "Went on" }, { tone: "mid", label: "Still on the way" }, { tone: "stripes", label: "Stopped" }, ...(stop ? [{ tone: "peak" as const, label: "Biggest stop" }] : [])]}
        rows={rows.map(({ s, i, on, last }) => ({
          key: s.key, name: i.name, of: total, figure: <><b>{s.reached}</b> <span className="muted">{s === steps[0] ? unit : pct(s.reached, total)}</span></>,
          parts: [{ key: "on", n: on, tone: "ink", label: last ? i.name : "Went on" }, { key: "waiting", n: s.waiting, tone: "mid", label: "Still on the way" }, { key: "stopped", n: s.stopped, tone: tone(s), label: "Stopped" }],
          note: !last && (s.waiting > 0 || s.stopped > 0) && (
            <>
              {s.waiting > 0 && <span><b>{s.waiting}</b> {i.waiting}{waited(s, s === steps[0] ? undefined : waitedSince)}</span>}
              {s.stopped > 0 && <span><b>{s.stopped}</b> {i.stopped}</span>}
            </>
          ),
        }))} />
      <AsTable caption={caption} head={["Step", "Got this far", "Share", "Went on", "Still on the way", "Stopped"]}
        rows={rows.map(({ s, i, on, last }) => ({ key: s.key, cells: [i.name, s.reached, pct(s.reached, total), last ? "–" : on, last ? "–" : s.waiting, last ? "–" : s.stopped] }))} />
    </>
  );
}

function Legs({ legs, info, caption }: { legs: Leg[]; info: readonly { key: string; label: string }[]; caption: string }) {
  const rows = info.flatMap((i) => { const l = legs.find((x) => x.key === i.key); return l ? [{ ...l, label: i.label }] : []; });
  const range = (l: Leg) => (l.low !== null && l.median !== null && l.high !== null ? { low: l.low, middle: l.median, high: l.high } : null);
  const none = (l: Leg) => (l.n === 0 ? "No dates yet" : "Under 5 people");
  return (
    <>
      <RangeBars tick={(n) => (n === 0 ? "0" : `${n} days`)}
        rows={rows.map((l) => ({ key: l.key, name: l.label, range: range(l), figure: l.median !== null ? daysText(l.median) : none(l), note: l.median === null ? undefined : l.low === l.high ? "for most people" : `half take ${l.low} to ${l.high} days` }))} />
      <AsTable caption={caption} head={["Step", "People", "A quarter within", "Half within", "Three quarters within"]}
        rows={rows.map((l) => ({ key: l.key, cells: [l.label, l.n ?? "Under 5", ...[l.low, l.median, l.high].map((v) => (v === null ? "–" : `${v} ${v === 1 ? "day" : "days"}`))] }))} />
    </>
  );
}

function CheckIns({ rows }: { rows: CheckIn[] }) {
  const open = (c: CheckIn) => (c.asked ?? 0) - c.done - c.lapsed;
  return (
    <>
      <StackBars legend={[{ tone: "ink", label: "Answered" }, { tone: "mid", label: "Still open" }, { tone: "stripes", label: "Ran out of time" }]}
        rows={rows.map((c) => ({
          key: c.point, name: pointOf(c.point).label, of: c.asked ?? 1,
          parts: [{ key: "done", n: c.done, tone: "ink", label: "Answered" }, { key: "open", n: open(c), tone: "mid", label: "Still open" }, { key: "lapsed", n: c.lapsed, tone: "stripes", label: "Ran out of time" }],
          figure: c.asked === null ? <span className="muted">Under 5 sent</span> : <><b>{pct(c.done, c.asked)}</b> <span className="muted">{c.done} of {c.asked}</span></>,
          note: c.asked !== null && (
            <>
              {c.days !== null && <span>Usually answered {c.days === 0 ? "the same day" : `within ${daysText(c.days)}`}</span>}
              {open(c) > 0 && <span><b>{open(c)}</b> still open</span>}
              {c.lapsed > 0 && <span><b>{c.lapsed}</b> ran out of time</span>}
            </>
          ),
        }))} />
      <AsTable caption="Check-ins sent and answered" head={["Check-in", "Sent", "Answered", "Still open", "Ran out of time"]}
        rows={rows.map((c) => ({ key: c.point, cells: [pointOf(c.point).label, c.asked ?? "Under 5", ...(c.asked === null ? ["–", "–", "–"] : [c.done, open(c), c.lapsed])] }))} />
    </>
  );
}

const SPEED_TONES: Tone[] = [5, 4, 3, 2, "stripes"];
function Speeds({ kinds }: { kinds: Speed[] }) {
  const label = (k: Speed) => KINDS.find((x) => x.key === k.kind)!.label;
  return (
    <>
      <StackBars legend={SPEEDS.map((s, i) => ({ tone: SPEED_TONES[i], label: s }))}
        rows={kinds.map((k) => ({
          key: k.kind, name: label(k), of: k.n ?? 1, parts: k.buckets.map((n, i) => ({ key: SPEEDS[i], n, tone: SPEED_TONES[i], label: SPEEDS[i] })),
          figure: k.n === null ? <span className="muted">Under 5 requests</span> : k.halfHours === null ? <><b>Under half</b> <span className="muted">of {k.n} so far</span></> : <><b>{hoursText(k.halfHours)}</b> <span className="muted">for half of {k.n}</span></>,
          note: k.n !== null && (
            <>
              <span><b>{pct(k.buckets[0], k.n)}</b> within a day</span>
              {k.buckets[3] > 0 && <span><b>{k.buckets[3]}</b> took over a week</span>}
              {k.buckets[4] > 0 && <span><b>{k.buckets[4]}</b> not yet</span>}
            </>
          ),
        }))} />
      <AsTable caption="How long until staff first reached or tried each person" head={["Request", "Came in", ...SPEEDS]}
        rows={kinds.map((k) => ({ key: k.kind, cells: [label(k), k.n ?? "Under 5", ...SPEEDS.map((_, i) => (k.n === null ? "–" : k.buckets[i]))] }))} />
      <p className="small"><a className="go" href="/work" onClick={onLink}>Open the follow-ups waiting now</a></p>
    </>
  );
}

function Seats({ seats, minGroup }: { seats: PathData["seats"]; minGroup: number }) {
  const longest = Math.max(1, ...(seats?.classes ?? []).map((c) => Math.max(c.capacity ?? 0, c.filled ?? 0)));
  const when = (c: ClassSeats) => (!c.starts ? "No start date yet" : `${c.state === "planned" ? "Begins" : "Began"} ${shortDate(c.starts)}`);
  const figure = (c: ClassSeats) => (c.filled === null ? <span className="muted">Under {minGroup}{c.capacity ? ` of ${c.capacity} seats` : " people"}</span>
    : <><b>{c.filled}</b> <span className="muted">{c.capacity ? `of ${c.capacity} seats` : `${c.filled === 1 ? "person" : "people"}, no seat number set`}</span></>);
  const open = (c: ClassSeats) => (c.filled !== null && c.capacity ? Math.max(0, c.capacity - c.filled) : 0);
  const left = (c: ClassSeats) => (c.left ? <span><b>{c.left}</b> left early</span> : null);
  return (
    <Section id="do-seats" title="Class seats" available={!!seats} hint="Every class, whatever time is picked at the top. People who moved to another class don't count as leaving.">
      {seats && (
        <>
          <p className="drop-line">
            {seats.waiting === 0 ? "Nobody is" : <><b>{seats.waiting ?? `Fewer than ${minGroup}`}</b> people are</>} waiting for a class after their intake.
            {seats.openSeats !== null && seats.classes.some((c) => c.state === "planned" && c.capacity) && <> <b>{seats.openSeats}</b> {seats.openSeats === 1 ? "seat is" : "seats are"} open in classes that haven&rsquo;t begun.</>}
          </p>
          {seats.classes.length ? (
            <>
              <StackBars legend={[{ tone: "ink", label: "Filled" }, { tone: "open", label: "Open" }]}
                rows={seats.classes.map((c, i) => ({
                  key: String(i), name: c.name, of: longest, figure: figure(c),
                  parts: [{ key: "filled", n: c.filled ?? 0, tone: "ink", label: "Filled" }, { key: "open", n: open(c), tone: "open", label: "Open" }],
                  note: <><span>{when(c)}</span>{c.state === "finished" && c.finished !== null && <span><b>{c.finished}</b> finished</span>}{left(c)}</>,
                }))} />
              <AsTable caption="Seats in each class" head={["Class", "Starts", "Seats", "Filled", "Finished", "Left early"]}
                rows={seats.classes.map((c, i) => ({ key: String(i), cells: [c.name, c.starts ? shortDate(c.starts) : "–", c.capacity ?? "Not set", c.filled ?? "Under 5", c.state === "finished" ? c.finished ?? "–" : "–", c.left ?? "–"] }))} />
            </>
          ) : <p className="empty">No classes yet.</p>}
          <p className="small"><a className="go" href="/resiliency" onClick={onLink}>Open the classes</a></p>
        </>
      )}
    </Section>
  );
}

const SHARES = [0.2, 0.4, 0.6, 0.8] as const;
/** The same steps for everyone who asked in a quarter: is it getting better? */
function Quarters({ quarters }: { quarters: NonNullable<PathData["path"]>["quarters"] }) {
  const last = quarters.reduce((at, q, i) => (q.n === 0 ? at : i), -1), rows = quarters.slice(0, last + 1);
  const steps = PATH_STEPS.slice(1);
  const cell = (q: (typeof quarters)[number], i: number): HeatCell => {
    if (q.n === 0) return { level: "none", text: "–" };
    if (q.n === null) return { level: "off", text: "Under 5" };
    const n = q.reached[i + 1];
    return { level: levelFor(n / q.n, SHARES), text: pct(n, q.n), small: String(n), smallLabel: "people", title: `${quarterName(q.starts)}: ${n} of ${q.n}` };
  };
  return (
    <Section id="do-quarters" title="Quarter by quarter" hint="Of the people who asked in each quarter, how many have got to each step by now. The newest quarters have had less time, so they fill in later.">
      {rows.length ? (
        <HeatGrid caption="Share of the people who asked in each quarter who got to each step" head="Asked in" ends={["Fewer got there", "More got there"]}
          cols={steps.map((s) => ({ key: s.key, name: s.short }))}
          rows={rows.map((q) => ({ key: q.starts, name: quarterName(q.starts), note: q.n === 0 ? "Nobody" : q.n === null ? undefined : `${q.n} people`, cells: steps.map((_, i) => cell(q, i)) }))}>
          <span>Small number: people</span>
        </HeatGrid>
      ) : <p className="empty">Nobody has sent an interest form in the last two years.</p>}
    </Section>
  );
}
