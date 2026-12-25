import { useCallback, useId, useMemo, useState } from "react";
import { useFirst } from "../components/FirstRows";
import { LOG_WEEKS, daysText, fitnessWeeks, type FitnessWeek, type LoggedWorkout } from "../lib/fitness";
import { changeText, liftTrends, weekDetail, wentUp, type DidDay, type LiftTrend } from "../lib/lift-weeks";
import { programHref, readPlan, setsText, type MemberLifting } from "../lib/lifting";
import { minutesText } from "../lib/practice";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { longDay, useMemberRead } from "./parts";

type World = Pick<MemberLifting, "lifts"> & { programs: { ref: string; title: string; weeks: ReturnType<typeof readPlan>["weeks"] }[] };
interface Lifting { world: World | null; problem: "off" | "down" | null; retry: () => void }
const nothing = () => Promise.resolve(null);
const weekOf = (start: string): string => longDay(start).replace(/^\w+, /, "");

/**
 * "Your weeks" on My log (Seth, Dec 24 2026: "open up the weeks and see what workouts you did and overall progression and
 * weight"). Each week opens on its days, with every workout and set and how each lift changed. Reps and weight are read
 * only once a week or the lifts are opened, and only for the member.
 */
export function Weeks({ log, today, onEnd }: { log: LoggedWorkout[]; today: string; onEnd: (why: string) => void }) {
  const weeks = fitnessWeeks(log, today), [now, last] = weeks, most = Math.max(60, ...weeks.map((w) => w.minutes));
  const [want, setWant] = useState(false);
  const r = useMemberRead(useCallback((): Promise<MemberLifting | null> => (want ? memberApi.lifting() : nothing()), [want]), onEnd);
  const world = useMemo(() => r.data && { lifts: r.data.lifts, programs: r.data.programs.map((p) => ({ ref: p.ref, title: p.title, weeks: readPlan(p.plan).weeks })) }, [r.data]);
  const lifting: Lifting = { world, problem: r.problem, retry: r.retry }, open = () => setWant(true);
  return (
    <section className="panel" aria-labelledby="weeks-h">
      <div className="panel-head"><h2 id="weeks-h">Your weeks</h2></div>
      <dl className="totals">
        <div><dt>This week</dt><dd>{minutesText(now!.minutes)}</dd></div>
        <div><dt>Days this week</dt><dd>{now!.days}</dd></div>
        <div><dt>Last week</dt><dd>{minutesText(last!.minutes)}</dd></div>
      </dl>
      <p>Open a week to see what you did and how your lifts changed.</p>
      <ul className="fit-open" aria-label={`Each of the last ${LOG_WEEKS} weeks`}>
        {weeks.map((w, i) => <li key={w.start}><Week w={w} name={i === 0 ? "This week" : weekOf(w.start)} most={most} log={log} lifting={lifting} onOpen={open} /></li>)}
      </ul>
      <p className="hint">Weeks start on Monday.</p>
      <details className="fit-trend" onToggle={(e) => { if (e.currentTarget.open) open(); }}>
        <summary>See your lifts week by week</summary>
        <Loaded lifting={lifting}>{(x) => <Trends lifts={x.lifts} />}</Loaded>
      </details>
    </section>
  );
}

function Loaded({ lifting, children }: { lifting: Lifting; children: (w: World) => React.ReactNode }) {
  if (lifting.world) return <>{children(lifting.world)}</>;
  return lifting.problem ? <p className="error" role="alert">We can&rsquo;t show your lifts right now. <button type="button" className="link-btn" onClick={lifting.retry}>Try again</button></p> : <p className="empty">Loading…</p>;
}

// ── one week ─────────────────────────────────────────────────────────────────

function Week({ w, name, most, log, lifting, onOpen }: { w: FitnessWeek; name: string; most: number; log: LoggedWorkout[]; lifting: Lifting; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => { setOpen(e.currentTarget.open); if (e.currentTarget.open) onOpen(); }}>
      <summary>
        <h3>{name}</h3>
        <span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.minutes / most) * 100)}%` }} /></span>
        <span className="fit-sum">{minutesText(w.minutes)}, {daysText(w.days)}</span>
      </summary>
      {open && <div className="fit-week"><Loaded lifting={lifting}>{(x) => <Days days={weekDetail(w.start, log, x.lifts, x.programs)} />}</Loaded></div>}
    </details>
  );
}

function Days({ days }: { days: DidDay[] }) {
  const lifts = days.flatMap((d) => d.sessions.flatMap((s) => s.lifts)), up = lifts.filter(wentUp).length;
  if (!days.length) return <p>Nothing logged this week.</p>;
  return (
    <>
      {up > 0 && <p><strong>{up === 1 ? "1 lift" : `${up} lifts`} went up</strong> from the time before.</p>}
      {days.map((d) => (
        <div key={d.date} className="fit-day">
          <h4>{longDay(d.date)}</h4>
          {d.workouts.map((w) => <p key={w.ref}><strong>{w.workout ?? w.activity}</strong>, {minutesText(w.minutes)}{w.effort && `. Felt ${w.effort.toLowerCase()}`}</p>)}
          {d.sessions.map((s, k) => {
            const what = s.program ? `${s.program}, week ${s.week}, day ${s.day}` : "Your own workout";
            return (
              <div key={k}>
                <p>{s.program ? <a className="link-btn" href={programHref(s.program, s.week, s.day)} onClick={onLink}>{what}</a> : <strong>{what}</strong>}</p>
                <table className="dtable">
                  <caption className="sr-only">{what}, {longDay(d.date)}</caption>
                  <thead><tr><th scope="col">Exercise</th><th scope="col">Your sets</th><th scope="col">Since the time before</th></tr></thead>
                  <tbody>{s.lifts.map((x) => <tr key={x.exercise}><td data-label="Exercise">{x.exercise}</td><td data-label="Your sets">{setsText(x.sets, x.sec)}</td><td data-label="Since the time before">{changeText(x.change, x.sec)}</td></tr>)}</tbody>
                </table>
              </div>
            );
          })}
          {d.workouts.length === 0 && <p className="hint">These sets have no minutes yet. To count the day, log the workout above.</p>}
        </div>
      ))}
    </>
  );
}

// ── each lift over the weeks ─────────────────────────────────────────────────

function Trends({ lifts }: { lifts: World["lifts"] }) {
  const all = useMemo(() => liftTrends(lifts), [lifts]), id = useId(), [pick, setPick] = useState("");
  const t = all.find((x) => x.exercise === pick) ?? all[0];
  if (!t) return <p>Once you&rsquo;ve logged the same exercise with weight in two different weeks, it shows here.</p>;
  return (
    <>
      <div className="field">
        <label htmlFor={id}>Exercise</label>
        <select id={id} value={t.exercise} onChange={(e) => setPick(e.target.value)}>{all.map((x) => <option key={x.exercise}>{x.exercise}</option>)}</select>
      </div>
      <Trend key={t.exercise} t={t} />
    </>
  );
}

function Trend({ t }: { t: LiftTrend }) {
  const { shown, more } = useFirst(t.weeks, "weeks", 16), most = Math.max(...t.weeks.map((w) => w.pounds)), n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 1 });
  const by = t.now - t.first;
  return (
    <>
      <p><strong>{n(t.first)} lb the first week, {n(t.now)} lb now.</strong>{by !== 0 && ` That's ${n(Math.abs(by))} lb ${by > 0 ? "more" : "less"}.`}</p>
      <ul className="week-lines" aria-label={`${t.exercise}: your heaviest set each week`}>
        {shown.map((w) => <li key={w.start}><span>{weekOf(w.start)}</span><span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.pounds / most) * 100)}%` }} /></span><span>{n(w.pounds)} lb</span></li>)}
      </ul>
      {more}
      <p className="hint">Your heaviest set each week. Lighter weeks are part of most programs.</p>
    </>
  );
}
