import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { FitnessCard } from "../components/FitnessCard";
import { useFirst } from "../components/FirstRows";
import { Careful, DayTable, HardWords, HowTo } from "../components/LiftViews";
import { Icon } from "../components/Icon";
import { ApiError } from "../lib/api";
import { BACK_DAYS, EXERCISE_AREAS, NO_WORDS, type Effort, type ExerciseArea } from "../lib/fitness";
import { shortDate, titleClass, todayEt } from "../lib/format";
import { eventNamed, sendHref } from "../lib/leaderboard";
import {
  LIFT_MAX, exerciseHref, findExercise, liftAt, liftsOf, nextDay, programHref, readPlan, sameName, setsOk, setsText, slugOf, timed,
  type ExercisePage, type Lift, type LiftPlace, type LiftSet, type MemberLifting, type PlanRow, type PlanWeek, type ProgramText,
} from "../lib/lifting";
import { poundsText, targetFor, type Target } from "../lib/lift-targets";
import { daysText } from "../lib/my-plans";
import { onLink, onLinkUp } from "../lib/router";
import { memberApi, memberError } from "./api";
import { AddPlan, type Added } from "./MyPlans";
import { Message, longDay, useAction, useMemberRead } from "./parts";

type Program = ProgramText & { weeks: PlanWeek[] };
interface World { mail: string; programs: Program[]; exercises: ExercisePage[]; lifts: Lift[] }
type SetLifts = (f: (all: Lift[]) => Lift[]) => void;
/** What "Add it to my log" starts the log form from. ref "" = a workout of their own, which the log keeps no link to. */
export type LiftDone = Pick<ProgramText, "ref" | "title" | "activity" | "minutes">;

const daysAgo = (n: number) => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

function liftError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "bad_details") return "We couldn't save that. The program may have just changed: reload the page and look at it again.";
    if (e.code === "not_found") return "WCF no longer shows this program, so nothing was saved. Reload the page.";
  }
  return memberError(e);
}

/**
 * Lifting programs (Seth, Dec 23 2026: "preset different workouts, such as a weekly warrior lifting program", with links
 * in the tables to record "reps and weight", an explanation and a YouTube video). Four depths, each with its own address:
 * all programs, one program, one day, and one exercise of that day. Reps and weight are the member's own: staff never
 * see them, even when a member shares their log. stretch: the Stretch and bands tab, which lists the same exercises by area.
 */
export function LiftingPage({ place, stretch, tabs, onDid, onAdded, onEnd }: { place: LiftPlace | undefined; stretch?: boolean; tabs: ReactNode; onDid: (p: LiftDone) => void; onAdded: (a: Added) => void; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.lifting, onEnd);
  const [data, setData] = useState<MemberLifting | null>(null);
  useEffect(() => { if (r.data) setData(r.data); }, [r.data]);
  const setLifts: SetLifts = useCallback((f) => setData((d) => d && { ...d, lifts: f(d.lifts) }), []);
  const programs = useMemo(() => (data?.programs ?? []).map((p) => ({ ...p, weeks: readPlan(p.plan).weeks })), [data?.programs]);
  if (!data) {
    return (
      <>
        {tabs}
        {!r.problem ? <p className="empty">Loading…</p> : r.problem === "off" ? <p className="notice-plain">This page isn&rsquo;t open yet.</p>
          : <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      </>
    );
  }
  const w: World = { mail: data.mail, programs, exercises: data.exercises, lifts: data.lifts };
  if (stretch) return <>{tabs}<Stretch w={w} onDid={onDid} /></>;
  if (place?.exercise !== undefined) {
    const x = w.exercises.find((e) => slugOf(e.title) === place.exercise);
    return x ? <OneExercise x={x} w={w} /> : place.exercise ? <Gone what="exercise" /> : <AllExercises w={w} />;
  }
  const at = place?.at;
  if (!at) return <>{tabs}<Programs w={w} onAdded={onAdded} /></>;
  const p = programs.find((x) => slugOf(x.title) === at.program);
  if (!p) return <Gone what="program" />;
  if (!at.week || !at.day) return <OneProgram p={p} w={w} setLifts={setLifts} onAdded={onAdded} />;
  const day = p.weeks[at.week - 1]?.days[at.day - 1], row = at.slot ? day?.rows[at.slot - 1] : undefined;
  if (!day || (at.slot && !row)) return <Gone what={at.slot ? "exercise" : "day"} />;
  const here = { p, w, week: at.week, day: at.day };
  return row ? <DayExercise key={programHref(p.title, at.week, at.day, at.slot)} {...here} slot={at.slot!} row={row} setLifts={setLifts} /> : <OneDay {...here} onDid={onDid} />;
}

const Gone = ({ what }: { what: string }) => (
  <>
    <h1>Not here any more</h1>
    <p>WCF may have changed or taken down this {what}. What you logged is still yours, on the page of each exercise.</p>
  </>
);

// ── all programs ─────────────────────────────────────────────────────────────

function Programs({ w, onAdded }: { w: World; onAdded: (a: Added) => void }) {
  const { shown, more } = useFirst(w.programs, "programs"), id = useId();
  return (
    <>
      <p className="lede-sub">Lifting programs from WCF, day by day. Add one to your workouts to get it on your days of the week, and open an exercise to see how it&rsquo;s done and write down your reps and weight.</p>
      {w.programs.length === 0 && <p className="notice-plain">No programs yet. New ones show here.</p>}
      <ul className="fit-list">
        {shown.map((p) => {
          const next = nextDay(p, w.lifts), started = w.lifts.some((l) => l.now && l.program === p.ref);
          return (
            <li key={p.ref}>
              <FitnessCard item={{ ...NO_WORDS, kind: "Program", title: p.title, about: p.about, minutes: p.minutes, level: p.level as Effort | null, needs: p.needs, steps: p.steps, plan: p.plan }} tag={p.days ? "In your workouts" : started ? "You started this" : undefined}>
                <div className="row-actions">
                  {started && next && <a className="btn-red" href={programHref(p.title, next.week, next.day)} onClick={onLink}>Go to week {next.week}, day {next.day}</a>}
                  <a className="btn-line" href={programHref(p.title)} onClick={onLink}>See the program<span className="sr-only">: {p.title}</span></a>
                  <AddPlan item={p} weeks={p.weeks} onAdded={onAdded} />
                </div>
              </FitnessCard>
            </li>
          );
        })}
      </ul>
      {more}
      {w.exercises.length > 0 && <p><a className="go" href="/member/fitness/exercises" onClick={onLink}>See all {w.exercises.length} exercises</a></p>}
      <section className="panel" aria-labelledby={`${id}-own`}>
        <div className="panel-head"><h2 id={`${id}-own`}>Want your own workout in here?</h2></div>
        <p>Email it to WCF Admin at <a href={`mailto:${w.mail}?subject=${encodeURIComponent("Add my workout to the app")}`}>{w.mail}</a>. A spreadsheet, a photo or a typed list all work.</p>
        <p className="hint">Once WCF adds a workout, everyone who uses this page can see it, so leave out anything private.</p>
      </section>
      <Private />
      <Careful />
    </>
  );
}
export const Private = () => <p className="hint">Your reps and weight are only for you. Staff don&rsquo;t see them in the app, even if you share your log.</p>;

// ── one program ──────────────────────────────────────────────────────────────

const doneIn = (p: Program, lifts: Lift[], week: number, day: number): number =>
  p.weeks[week - 1]!.days[day - 1]!.rows.filter((r, k) => liftAt(lifts, p.ref, week, day, k + 1, r.exercise)).length;

function OneProgram({ p, w, setLifts, onAdded }: { p: Program; w: World; setLifts: SetLifts; onAdded: (a: Added) => void }) {
  const next = nextDay(p, w.lifts), started = w.lifts.some((l) => l.now && l.program === p.ref);
  const [week, setWeek] = useState(next?.week ?? 1);
  const days = (p.weeks[week - 1] ?? p.weeks[0]!).days;
  const id = useId();
  return (
    <>
      <h1 className={titleClass(p.title)}>{p.title}</h1>
      <p className="lede-sub">{p.about}</p>
      <section className="panel" aria-labelledby={`${id}-next`}>
        <div className="panel-head"><h2 id={`${id}-next`}>{next ? (started ? "Your next day" : "Start here") : "You reached the end"}</h2></div>
        {next ? (
          <>
            <p><strong>Week {next.week}, day {next.day}</strong>: {p.weeks[next.week - 1]!.days[next.day - 1]!.name}</p>
            <a className="btn-red" href={programHref(p.title, next.week, next.day)} onClick={onLink}><Icon name="dumbbell" />Open this day</a>
          </>
        ) : <p>That&rsquo;s the whole program. Good work. You can start it over below, with what you lifted this time to go by.</p>}
      </section>
      <section className="panel" aria-labelledby={`${id}-mine`}>
        <div className="panel-head"><h2 id={`${id}-mine`}>{p.days ? "In your workouts" : "Make it yours"}</h2></div>
        <p>{p.days ? <>You do this on <strong>{daysText(p.days)}</strong>.</> : "Add it to My workouts to see which days to go, what you’re doing each day, and how far along you are."}</p>
        <AddPlan item={p} weeks={p.weeks} onAdded={onAdded} />
      </section>
      <section className="panel" aria-labelledby={`${id}-how`}>
        <div className="panel-head"><h2 id={`${id}-how`}>How it works</h2></div>
        <ul className="lift-list">{p.steps.map((s, k) => <li key={k}>{s}</li>)}</ul>
        {p.needs.length > 0 && <><h3>What you need</h3><ul className="lift-list">{p.needs.map((s, k) => <li key={k}>{s}</li>)}</ul></>}
        <HardWords weeks={p.weeks} />
        <Careful />
      </section>
      <section className="panel" aria-labelledby={`${id}-weeks`}>
        <div className="panel-head"><h2 id={`${id}-weeks`}>Week by week</h2></div>
        <div className="quick" role="group" aria-label="Choose a week">
          {p.weeks.map((_, k) => <button key={k} type="button" className="chip" aria-pressed={week === k + 1} onClick={() => setWeek(k + 1)}>{k === 0 && "Week "}{k > 0 && <span className="sr-only">Week </span>}{k + 1}</button>)}
        </div>
        {days.map((d, k) => {
          const done = doneIn(p, w.lifts, week, k + 1);
          return (
            <div key={`${week}-${k}`} className="lift-block">
              <h3><a className="go" href={programHref(p.title, week, k + 1)} onClick={onLink}>Day {k + 1}: {d.name}</a></h3>
              {done > 0 && <p className="sent-meta">{done === d.rows.length ? "All logged" : `${done} of ${d.rows.length} exercises logged`}</p>}
              <DayTable day={d} caption={`Week ${week}, day ${k + 1}: ${d.name}`}
                link={(r, slot) => <a className="go" href={programHref(p.title, week, k + 1, slot)} onClick={onLink}>{r.exercise}</a>} />
            </div>
          );
        })}
      </section>
      {started && <Restart p={p} setLifts={setLifts} onDone={() => setWeek(1)} />}
    </>
  );
}

function Restart({ p, setLifts, onDone }: { p: Program; setLifts: SetLifts; onDone: () => void }) {
  const [sure, setSure] = useState(false);
  const a = useAction(liftError);
  return (
    <section className="panel" aria-labelledby="again-h">
      <div className="panel-head"><h2 id="again-h">Start over</h2></div>
      <p>The tables start empty again from week 1. What you logged so far stays in your history for each exercise.</p>
      <Message msg={a.msg} />
      <div className="row-actions">
        {!sure ? <button type="button" className="btn-line" onClick={() => setSure(true)}>Start this program over</button> : (
          <>
            <button type="button" className="btn-stop" disabled={a.busy} onClick={() => void a.run(async () => {
              await memberApi.restartProgram(p.ref);
              setLifts((all) => all.map((l) => (l.program === p.ref ? { ...l, now: false } : l)));
              onDone();
              window.scrollTo(0, 0);
            })}>Yes, start over</button>
            <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep going</button>
          </>
        )}
      </div>
    </section>
  );
}

// ── one day ──────────────────────────────────────────────────────────────────

interface Here { p: Program; w: World; week: number; day: number }

function OneDay({ p, w, week, day, onDid }: Here & { onDid: (p: LiftDone) => void }) {
  const d = p.weeks[week - 1]!.days[day - 1]!, done = doneIn(p, w.lifts, week, day);
  const all = p.weeks.flatMap((x, i) => x.days.map((_, j) => ({ week: i + 1, day: j + 1 }))), at = all.findIndex((x) => x.week === week && x.day === day);
  const go = (x: { week: number; day: number } | undefined, label: string) => x && <a className="btn-line" href={programHref(p.title, x.week, x.day)} onClick={onLink}>{label}</a>;
  return (
    <>
      <h1 className={titleClass(d.name)}>{d.name}</h1>
      <p className="lede-sub">Week {week}, day {day}. Open an exercise to see how it&rsquo;s done and write down your sets.</p>
      <section className="panel" aria-label="Exercises">
        <DayTable day={d} caption={`Week ${week}, day ${day}: ${d.name}`}
          link={(r, slot) => <a className="go" href={programHref(p.title, week, day, slot)} onClick={onLink}>{r.exercise}</a>}
          logged={(r, slot) => {
            const l = liftAt(w.lifts, p.ref, week, day, slot, r.exercise);
            if (l) return <strong>{setsText(l.sets, timed(r.reps))}</strong>;
            const aim = poundsText(targetFor(p, w.lifts, week, day, slot, todayEt())?.pounds ?? null);
            return <>{aim && <span className="lift-aim">Target {aim}</span>}<a className="btn-line" href={programHref(p.title, week, day, slot)} onClick={onLink}>Log sets<span className="sr-only">: {r.exercise}</span></a></>;
          }} />
        <HardWords weeks={[{ days: [d] }]} />
      </section>
      <section className="panel" aria-labelledby="done-h">
        <div className="panel-head"><h2 id="done-h">{done === d.rows.length ? "Every exercise logged. Good work" : "When you’re done"}</h2></div>
        <p>Add the workout to your log, so it counts in your weeks and your challenges.</p>
        <button type="button" className="btn-red" onClick={() => onDid(p)}><Icon name="dumbbell" />Add it to my log</button>
      </section>
      <div className="row-actions">{go(all[at - 1], "Day before")}{go(all[at + 1], "Next day")}</div>
      <Private />
      <Careful />
    </>
  );
}

// ── one exercise of a day: log the sets ──────────────────────────────────────

function DayExercise({ p, w, week, day, slot, row, setLifts }: Here & { slot: number; row: PlanRow; setLifts: SetLifts }) {
  const d = p.weeks[week - 1]!.days[day - 1]!, x = findExercise(w.exercises, row.exercise), sec = timed(row.reps);
  const now = liftAt(w.lifts, p.ref, week, day, slot, row.exercise);
  const before = liftsOf(w.lifts, x ?? { title: row.exercise, also: [] }).filter((l) => l !== now), next = d.rows[slot];
  const at = { program: p.ref, week, day, slot, exercise: row.exercise };
  const keep = async (sets: LiftSet[], date: string) => {
    await memberApi.saveLift({ ...at, date, sets });
    setLifts((all) => {
      const old = liftAt(all, p.ref, week, day, slot, row.exercise), rest = all.filter((l) => l !== old);
      return sets.length ? [{ ...at, now: true, date, sets }, ...rest].sort((x, y) => y.date.localeCompare(x.date)) : rest;
    });
  };
  const facts: [string, ReactNode][] = [["Sets", row.sets], ["Reps", row.reps], ["How hard", row.hard], ["Rest", row.rest]];
  return (
    <>
      <h1 className={titleClass(row.exercise)}>{row.exercise}</h1>
      <p className="lede-sub">{p.title}, week {week}, day {day}. Exercise {slot} of {d.rows.length}.</p>
      <section className="panel" aria-labelledby="sets-h">
        <div className="panel-head"><h2 id="sets-h">Your sets</h2></div>
        <dl className="lift-facts">{facts.map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {row.note && <p>{row.note}</p>}
        {row.pair && <p>{d.rows.filter((r) => r.pair?.[0] === row.pair![0] && r !== row).map((r) => r.exercise).join(" and ")}: do {row.sets === 1 ? "it" : "a set"} back to back with this one.</p>}
        {before[0] && <p><strong>Last time</strong>, {longDay(before[0].date)}: {setsText(before[0].sets, sec)}{sameName(before[0].exercise) !== sameName(row.exercise) && ` (${before[0].exercise})`}</p>}
        <SetForm row={row} sec={sec} now={now} last={before[0]} aim={now ? null : targetFor(p, w.lifts, week, day, slot, todayEt())} keep={keep} />
        <HardWords weeks={[{ days: [{ name: "", rows: [row] }] }]} />
      </section>
      <div className="row-actions">
        {next ? <a className="btn-line" href={programHref(p.title, week, day, slot + 1)} onClick={onLink}>Next: {next.exercise}</a>
          : <a className="btn-line" href={programHref(p.title, week, day)} onClick={onLinkUp}>Back to the whole day</a>}
      </div>
      {x && <section className="panel" aria-label={`How to do it: ${x.title}`}>{sameName(x.title) !== sameName(row.exercise) && <p>This is a kind of <strong>{x.title.toLowerCase()}</strong>.</p>}<HowTo x={x} /></section>}
      {!x && <p className="notice-plain">WCF hasn&rsquo;t written this one up yet. Ask someone who knows it to show you before you add weight.</p>}
      <History lifts={before} title={row.exercise} sec={sec} />
      <Careful />
    </>
  );
}

/** What was typed, or 0 when it isn't a number: setsOk refuses that. */
const count = (s: string): number => (/^\d{1,4}(\.\d+)?$/.test(s.trim()) ? Number(s) : 0);
/** Empty and 0 both mean no weight added. */
const poundsOf = (s: string): number | null => (/^\s*0*\s*$/.test(s) ? null : count(s));

/**
 * The sets of one exercise. keep saves them (none = take them back). onDay: this line can be done on many days, so choosing
 * a day shows that day's. aim: the weight to go for, in gray where theirs goes. It is only a suggestion: it is saved once they
 * type it, press "Fill in the target", or say yes when a set has reps and its weight is still gray.
 */
export function SetForm({ row, sec, now, last, day, aim, onDay, keep }: {
  row: { sets: number; reps?: string }; aim?: Target | null; sec: boolean; now: Pick<Lift, "date" | "sets"> | undefined; last: Pick<Lift, "sets"> | undefined; day?: string; onDay?: (d: string) => void; keep: (sets: LiftSet[], date: string) => Promise<void>;
}) {
  const id = useId(), unit = sec ? "Seconds" : "Reps";
  const empty = (n: number) => Array.from({ length: n }, () => ({ reps: "", pounds: "" }));
  const start = Array.from({ length: Math.max(row.sets, now?.sets.length ?? 0) }, (_, k) => ({ reps: now?.sets[k] ? String(now.sets[k].reps) : "", pounds: now?.sets[k]?.pounds ? String(now.sets[k].pounds) : "" }));
  const [rows, setRows] = useState(start), [date, setDate] = useState(now?.date ?? day ?? todayEt()), [sure, setSure] = useState(false), [ask, setAsk] = useState(false);
  const a = useAction(liftError);
  const goal = poundsText(aim?.pounds ?? null), goalAt = (k: number): number | null => (aim?.pounds && (k < aim.pounds.length ? aim.pounds[k] : aim.pounds.at(-1))) ?? null;
  const filled = (all: typeof rows, only: (r: (typeof rows)[number]) => boolean) => all.map((r, k) => (!r.pounds.trim() && goalAt(k) !== null && only(r) ? { ...r, pounds: String(goalAt(k)) } : r));
  const gray = rows.flatMap((r, k) => (r.reps.trim() && !r.pounds.trim() && goalAt(k) !== null ? [goalAt(k)] : []));
  const set = (k: number, part: "reps" | "pounds", v: string) => setRows((all) => all.map((r, i) => (i === k ? { ...r, [part]: v } : r)));
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (gray.length) {
      a.setMsg(null);
      return setAsk(true);
    }
    send(rows);
  };
  const send = (all: typeof rows) => {
    setAsk(false);
    setRows(all);
    const used = all.filter((r) => r.reps.trim() || r.pounds.trim());
    const sets = used.map((r) => ({ reps: count(r.reps), pounds: poundsOf(r.pounds) }));
    if (date < daysAgo(BACK_DAYS) || date > todayEt()) return a.setMsg({ ok: false, text: `Pick a day in the last ${BACK_DAYS} days.` });
    if (!sets.length) return a.setMsg({ ok: false, text: `Type the ${unit.toLowerCase()} for at least one set.` });
    if (!setsOk(sets)) return a.setMsg({ ok: false, text: `Check each set: ${unit.toLowerCase()} as a whole number, and weight up to ${LIFT_MAX.pounds.toLocaleString("en-US")} pounds in steps of half a pound. Leave the weight empty if you used none.` });
    void a.run(() => keep(sets, date), `Saved: ${setsText(sets, sec)}.`);
  };
  return (
    <form className="stack lift-form" onSubmit={save} noValidate>
      <Message msg={a.msg} />
      {aim && <p className="lift-goal" id={`${id}-g`}>{goal && <><strong>Target: {goal}.</strong> </>}{aim.why}</p>}
      <div className="lift-sets">
        {rows.map((r, k) => (
          <fieldset key={k}>
            <legend>Set {k + 1}</legend>
            <div><label htmlFor={`${id}-r${k}`}>{unit}<span className="sr-only">, set {k + 1}</span></label><input id={`${id}-r${k}`} inputMode="numeric" autoComplete="off" placeholder={aim && row.reps && /^\d+(-\d+)?$/.test(row.reps) ? row.reps : undefined} value={r.reps} onChange={(e) => set(k, "reps", e.target.value)} /></div>
            <div><label htmlFor={`${id}-p${k}`}>Pounds<span className="sr-only">, set {k + 1}</span></label><input id={`${id}-p${k}`} inputMode="decimal" autoComplete="off" placeholder={goalAt(k) === null ? undefined : String(goalAt(k))} aria-describedby={aim ? `${id}-g` : undefined} value={r.pounds} onChange={(e) => set(k, "pounds", e.target.value)} /></div>
          </fieldset>
        ))}
      </div>
      <p className="hint">{goal ? "Gray numbers are only a target. Type what you did over them, or 0 for no weight." : "No weight, or a band? Leave pounds empty."} For two dumbbells, type the weight of one.</p>
      <div className="quick">
        {goal && rows.some((r, k) => !r.pounds.trim() && goalAt(k) !== null) && <button type="button" className="chip" onClick={() => setRows((all) => filled(all, () => true))}>Fill in the target weight</button>}
        {rows.length > 1 && <button type="button" className="chip" disabled={!rows[0]!.reps && !rows[0]!.pounds} onClick={() => setRows((all) => all.map((r) => (r.reps || r.pounds ? r : all[0]!)))}>Copy set 1 to the empty ones</button>}
        {last && !now && <button type="button" className="chip" onClick={() => setRows((all) => all.map((r, k) => (last.sets[k] ? { reps: String(last.sets[k].reps), pounds: last.sets[k].pounds === null ? "" : String(last.sets[k].pounds) } : r)))}>Fill in last time&rsquo;s</button>}
        {rows.length < LIFT_MAX.sets && <button type="button" className="chip" onClick={() => setRows((all) => [...all, { reps: "", pounds: "" }])}>Add a set</button>}
      </div>
      <div className="field">
        <label htmlFor={`${id}-d`}>Day you did it</label>
        <input id={`${id}-d`} type="date" required min={daysAgo(BACK_DAYS)} max={todayEt()} value={date} onChange={(e) => { const d = e.target.value || todayEt(); setDate(d); onDay?.(d); }} />
      </div>
      {ask && gray.length > 0 && (
        <div className="notice-plain" role="alert">
          <p>The weight is still gray on {gray.length === 1 ? "1 set" : `${gray.length} sets`}. Did you lift the target, {poundsText(gray)}?</p>
          <div className="row-actions">
            <button type="button" className="btn-red" disabled={a.busy} onClick={() => send(filled(rows, (r) => r.reps.trim() !== ""))}>Yes, save it</button>
            <button type="button" className="btn-line" disabled={a.busy} onClick={() => send(rows)}>No weight</button>
            <button type="button" className="link-btn" onClick={() => setAsk(false)}>Let me type it</button>
          </div>
        </div>
      )}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : now ? "Save changes" : "Save my sets"}</button>
        {now && (!sure ? <button type="button" className="link-btn" onClick={() => setSure(true)}>Take these back</button>
          : <button type="button" className="btn-stop" disabled={a.busy} onClick={() => void a.run(async () => { await keep([], date); setRows(empty(row.sets)); setSure(false); }, "Taken back. Nothing is logged here now.")}>Yes, take them back</button>)}
      </div>
    </form>
  );
}

export function History({ lifts, title, sec }: { lifts: Lift[]; title: string; sec: boolean }) {
  const { shown, more } = useFirst(lifts, "times", 10);
  if (!lifts.length) return null;
  return (
    <section className="panel" aria-labelledby="history-h">
      <div className="panel-head"><h2 id="history-h">Every time you did it</h2></div>
      <table className="dtable lift-history">
        <caption className="sr-only">What you logged for {title}, newest first</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Your sets</th></tr></thead>
        <tbody>
          {shown.map((l, k) => (
            <tr key={k}>
              <td data-label="Day">{shortDate(l.date)}</td>
              <td data-label="Your sets">{setsText(l.sets, sec)}{sameName(l.exercise) !== sameName(title) && <span className="lift-note">{l.exercise}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {more}
    </section>
  );
}

// ── exercises on their own ───────────────────────────────────────────────────

const AREA_WORDS: Record<ExerciseArea, string> = {
  Stretching: "Hold each one still and breathe. Best when you're warm, like after a walk or a workout.",
  "Range of motion": "Move slowly through as much of the motion as feels comfortable.",
  Bands: "Light and slow. Pick a band you can do 10 to 15 with, and check it for tears first.",
};

/** Stretches, range of motion and band work (Seth and A.J., Dec 24 2026). General exercise, never anyone's therapy plan. */
function Stretch({ w, onDid }: { w: World; onDid: (p: LiftDone) => void }) {
  const [area, setArea] = useState<ExerciseArea>("Stretching"), id = useId();
  const all = useMemo(() => w.exercises.filter((x) => x.area === area).sort((a, b) => a.title.localeCompare(b.title)), [w.exercises, area]);
  const { shown, more } = useFirst(all, "exercises", 25);
  return (
    <>
      <p className="lede-sub">Stretches, range of motion and band exercises. Each has steps and a video.</p>
      <div className="quick" role="group" aria-label="Choose a kind">
        {EXERCISE_AREAS.map((x) => <button key={x} type="button" className="chip" aria-pressed={x === area} onClick={() => setArea(x)}>{x}</button>)}
      </div>
      <section className="panel" aria-labelledby={`${id}-h`}>
        <div className="panel-head"><h2 id={`${id}-h`}>{area}</h2></div>
        <p>{AREA_WORDS[area]}</p>
        {all.length === 0 ? <p className="empty">Nothing here yet. New ones show here.</p>
          : <ul className="sent">{shown.map((x) => <li key={x.title}><p><a className="go" href={exerciseHref(x.title)} onClick={onLink}>{x.title}</a></p><p className="sent-meta">{x.about}</p></li>)}</ul>}
        {more}
      </section>
      <section className="panel" aria-labelledby={`${id}-done`}>
        <div className="panel-head"><h2 id={`${id}-done`}>When you&rsquo;re done</h2></div>
        <p>Add it to your log, so it counts in your weeks. You can also build a workout with the ones you use most. <a className="go" href="/member/fitness/build" onClick={onLink}>Build a workout</a></p>
        <button type="button" className="btn-red" onClick={() => onDid({ ref: "", title: area === "Bands" ? "Band work" : area, activity: area === "Bands" ? "Strength" : "Stretching or yoga", minutes: 15 })}><Icon name="dumbbell" />Add it to my log</button>
      </section>
      <p className="hint">This is general exercise, not physical therapy or medical advice. If a doctor or therapist gave you exercises, do theirs. Stop for sharp pain, numbness or new weakness, and ask them about it.</p>
      <Careful />
    </>
  );
}

function AllExercises({ w }: { w: World }) {
  const [find, setFind] = useState(""), id = useId(), q = sameName(find);
  const list = useMemo(() => [...w.exercises].sort((a, b) => a.title.localeCompare(b.title)), [w.exercises]);
  const hits = q ? list.filter((x) => [x.title, ...x.also].some((n) => sameName(n).includes(q))) : list;
  const { shown, more } = useFirst(hits, "exercises", 25);
  return (
    <>
      <h1>Exercises</h1>
      <p className="lede-sub">How to do each one, with a video.</p>
      <div className="field"><label htmlFor={id}>Find an exercise</label><input id={id} type="search" autoComplete="off" maxLength={60} value={find} onChange={(e) => setFind(e.target.value)} /></div>
      <p className="hint" role="status">{hits.length === 1 ? "1 exercise" : `${hits.length} exercises`}</p>
      <ul className="sent">{shown.map((x) => <li key={x.title}><p><a className="go" href={exerciseHref(x.title)} onClick={onLink}>{x.title}</a></p><p className="sent-meta">{x.about}</p></li>)}</ul>
      {more}
    </>
  );
}

function OneExercise({ x, w }: { x: ExercisePage; w: World }) {
  // Logged in seconds if a program asks for seconds.
  const sec = w.programs.some((p) => p.weeks.some((k) => k.days.some((d) => d.rows.some((r) => timed(r.reps) && findExercise([x], r.exercise)))));
  const ranked = eventNamed(x.title);
  return (
    <>
      <h1 className={titleClass(x.title)}>{x.title}</h1>
      <section className="panel" aria-label="How to do it"><HowTo x={x} /></section>
      <History lifts={liftsOf(w.lifts, x)} title={x.title} sec={sec} />
      {ranked && (
        <section className="panel" aria-labelledby="ranked-h">
          <div className="panel-head"><h2 id="ranked-h">On the leaderboard</h2></div>
          <p>There&rsquo;s a one-rep max list for this lift. What you write down here never goes on it: you send a video, and WCF checks it first.</p>
          <a className="go" href={sendHref(ranked.key)} onClick={onLink}>Send your result</a>
        </section>
      )}
      <Careful />
    </>
  );
}
