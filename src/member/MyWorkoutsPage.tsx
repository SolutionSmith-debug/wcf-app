import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useFirst } from "../components/FirstRows";
import type { MemberFitness } from "../lib/fitness";
import { Careful, DayTable, HowTo } from "../components/LiftViews";
import { Icon } from "../components/Icon";
import { titleClass, todayEt } from "../lib/format";
import { LIFT_MAX, PLAN_MAX, findExercise, liftsOf, readPlan, sameName, setsText, slugOf, timed, type LiftSet, type MemberLifting } from "../lib/lifting";
import {
  BUILD_HREF, BUILT_MAX, MINE_HREF, asDay, builtHref, builtLiftOn, cleanWorkout, editHref, type BuiltLift, type BuiltRow, type MinePlace, type MyWorkout, type MyWorkouts,
} from "../lib/member-workouts";
import { navigate, onLink, onLinkUp } from "../lib/router";
import { memberApi } from "./api";
import { Sure } from "./forum-parts";
import { History, Private, SetForm, type LiftDone } from "./LiftingPage";
import { MyPlans, type Added } from "./MyPlans";
import { Message, longDay, useAction, useMemberRead } from "./parts";
import { ShareWorkout } from "./ShareWorkout";
import { workoutError } from "./workout-error";

type Change = (f: (d: MyWorkouts) => MyWorkouts) => void;

/**
 * Workouts a member builds (Seth, Dec 23 2026: "a workout builder for each person where they can share it with other
 * users or in posts"). The list, one workout, one exercise in it (reps and weight, as in WCF's programs), and the
 * builder, each with its own address. The list opens on WCF's workouts and programs they added (MyPlans.tsx). A workout is only theirs until they share it, one post or message at a time.
 */
export function MyWorkoutsPage({ place, tabs, community, fit, fitProblem, fitRetry, added, onPlanned, onDid, onEnd }: {
  place: MinePlace; tabs: ReactNode; community: boolean; fit: MemberFitness | null; fitProblem: "off" | "down" | null; fitRetry: () => void; added: Added | null;
  onPlanned: (ref: string, days: number[] | null) => void; onDid: (p: LiftDone) => void; onEnd: (why: string) => void;
}) {
  const r = useMemberRead(memberApi.workouts, onEnd), l = useMemberRead(memberApi.lifting, onEnd);
  const [data, setData] = useState<MyWorkouts | null>(null);
  useEffect(() => { if (r.data) setData(r.data); }, [r.data]);
  const change: Change = (f) => setData((d) => d && f(d));
  const [days, setDays] = useState<Record<string, number[] | null>>({});
  const programs = useMemo(() => (l.data?.programs ?? []).map((p) => ({ ...p, days: p.ref in days ? days[p.ref]! : p.days, weeks: readPlan(p.plan).weeks })), [l.data?.programs, days]);
  const planned = (ref: string, d: number[] | null) => {
    setDays((all) => ({ ...all, [ref]: d }));
    onPlanned(ref, d);
  };
  const problem = r.problem || l.problem || fitProblem;
  if (!data || !l.data || !fit) {
    return (
      <>
        {tabs}
        {!problem ? <p className="empty">Loading…</p> : problem === "off" ? <p className="notice-plain">This page isn&rsquo;t open yet.</p>
          : <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={() => { r.retry(); l.retry(); fitRetry(); }}>Try again</button></p>}
      </>
    );
  }
  const w = place.workout ? data.workouts.find((x) => slugOf(x.title) === place.workout) : undefined;
  if (place.workout && !w) return <Gone />;
  if (place.build) return <Builder key={w?.ref ?? "new"} w={w} others={data.workouts.filter((x) => x !== w)} world={l.data} change={change} />;
  if (!w) return <>{tabs}<List list={data.workouts}><MyPlans programs={programs} lifts={l.data.lifts} fit={fit} added={added} onDid={onDid} onDays={planned} /></List></>;
  const row = place.slot ? w.rows[place.slot - 1] : undefined;
  if (place.slot && !row) return <Gone />;
  return row ? <OneExercise key={`${w.ref}-${place.slot}`} w={w} row={row} slot={place.slot!} lifts={data.lifts} had={r.data?.lifts ?? data.lifts} world={l.data} change={change} />
    : <OneWorkout key={w.ref} w={w} lifts={data.lifts} community={community} change={change} onDid={onDid} onEnd={onEnd} />;
}

const Gone = () => (
  <>
    <h1>Not here any more</h1>
    <p>You may have renamed or deleted this workout. What you logged is still yours, on the page of each exercise.</p>
  </>
);

function List({ list, children }: { list: MyWorkout[]; children: ReactNode }) {
  const { shown, more } = useFirst(list, "workouts");
  return (
    <>
      <p className="lede-sub">What you do and when: WCF&rsquo;s programs and workouts you added, and workouts you build.</p>
      {children}
      <h2 id="built-h">Workouts you built</h2>
      <p>Build a workout of your own, log what you lift, and share it if you want to. Only you see it until you share it.</p>
      <p><a className="btn-red" href={BUILD_HREF} onClick={onLink}><Icon name="dumbbell" />Build a workout</a></p>
      {list.length === 0 && <p className="notice-plain">Nothing here yet. Build one, or save a copy of one another member shares.</p>}
      <ul className="fit-list">
        {shown.map((w) => (
          <li key={w.ref}>
            <article className="fit-card">
              <header className="fit-face">
                <p className="fit-num"><b>{w.rows.length}</b> {w.rows.length === 1 ? "exercise" : "exercises"}</p>
                <div className="fit-name"><h3 className="fit-title">{w.title}</h3></div>
                <span className="fit-mark"><Icon name="dumbbell" size={44} /></span>
              </header>
              <div className="fit-body">
                <p>{w.rows.map((r) => r.exercise).join(", ")}</p>
                <div className="row-actions"><a className="btn-line" href={builtHref(w.title)} onClick={onLink}>Open<span className="sr-only"> {w.title}</span></a></div>
              </div>
            </article>
          </li>
        ))}
      </ul>
      {more}
      <Private />
      <Careful />
    </>
  );
}

// ── one workout ──────────────────────────────────────────────────────────────

function OneWorkout({ w, lifts, community, change, onDid, onEnd }: { w: MyWorkout; lifts: BuiltLift[]; community: boolean; change: Change; onDid: (p: LiftDone) => void; onEnd: (why: string) => void }) {
  const today = todayEt(), [sure, setSure] = useState(false);
  const a = useAction(workoutError);
  const remove = () => void a.run(async () => {
    await memberApi.removeBuilt(w.ref);
    change((d) => ({ ...d, workouts: d.workouts.filter((x) => x.ref !== w.ref) }));
    navigate(MINE_HREF, true);
  });
  return (
    <>
      <h1 className={titleClass(w.title)}>{w.title}</h1>
      <p className="lede-sub">Open an exercise to write down your sets.</p>
      <section className="panel" aria-label="Exercises">
        <DayTable day={asDay(w)} caption={w.title}
          link={(r, slot) => <a className="go" href={builtHref(w.title, slot)} onClick={onLink}>{r.exercise}</a>}
          logged={(r, slot) => {
            const l = builtLiftOn(lifts, w.ref, slot, r.exercise, today);
            return l ? <strong>{setsText(l.sets, timed(r.reps))}</strong> : <a className="btn-line" href={builtHref(w.title, slot)} onClick={onLink}>Log sets<span className="sr-only">: {r.exercise}</span></a>;
          }} />
        <p className="hint">&ldquo;You did&rdquo; shows today&rsquo;s sets and starts empty each day. Earlier days are on each exercise.</p>
        <div className="row-actions"><a className="btn-line" href={editHref(w.title)} onClick={onLink}>Change this workout</a></div>
      </section>
      <section className="panel" aria-labelledby="done-h">
        <div className="panel-head"><h2 id="done-h">When you&rsquo;re done</h2></div>
        <p>Add the workout to your log, so it counts in your weeks and your challenges.</p>
        <button type="button" className="btn-red" onClick={() => onDid({ ref: "", title: w.title, activity: "Strength", minutes: null })}><Icon name="dumbbell" />Add it to my log</button>
      </section>
      <ShareWorkout w={w} community={community} onEnd={onEnd} />
      <Private />
      <Message msg={a.msg} />
      {!sure ? <p><button type="button" className="link-btn" onClick={() => setSure(true)}>Delete this workout</button></p> : (
        <Sure label={`Delete ${w.title}`} busy={a.busy} yes="Delete it" no="Keep it" onYes={remove} onNo={() => setSure(false)}>
          Delete {w.title}? What you logged stays in your history. If you shared it, that copy stays until you take back the post or message.
        </Sure>
      )}
      <Careful />
    </>
  );
}

// ── one exercise: log the sets ───────────────────────────────────────────────

function OneExercise({ w, row, slot, lifts, had, world, change }: { w: MyWorkout; row: BuiltRow; slot: number; lifts: BuiltLift[]; had: BuiltLift[]; world: MemberLifting; change: Change }) {
  const sec = timed(row.reps), x = findExercise(world.exercises, row.exercise), next = w.rows[slot];
  // day = the day on the form. A day with sets on it opens them; any other keeps what is being typed.
  const [day, setDay] = useState(todayEt()), at = { workout: w.ref, slot, exercise: row.exercise };
  const [form, setForm] = useState(day);
  const now = builtLiftOn(lifts, w.ref, slot, row.exercise, day);
  // Every other time: here on another day, in another of their workouts, or in one of WCF's programs.
  // The programs' answer, read once, holds what was logged here too, without saying for which workout: `lifts` says it.
  const before = useMemo(() => {
    const named = x ?? { title: row.exercise, also: [] };
    const own = lifts.map((l) => ({ ...l, program: null, now: true, week: 1, day: 1 }));
    return liftsOf([...world.lifts.filter((l) => l.program !== null || !l.now || !had.some((o) => o.slot === l.slot && o.date === l.date && sameName(o.exercise) === sameName(l.exercise))), ...own.filter((l) => l.workout !== w.ref || l.slot !== slot || l.date !== day)], named);
  }, [world.lifts, had, lifts, x, row.exercise, w.ref, slot, day]);
  const pick = (d: string) => {
    if (now || builtLiftOn(lifts, w.ref, slot, row.exercise, d)) setForm(d);
    setDay(d);
  };
  const keep = async (sets: LiftSet[], date: string) => {
    await memberApi.saveBuiltLift({ ...at, date, sets });
    change((d) => {
      const old = builtLiftOn(d.lifts, w.ref, slot, row.exercise, date), rest = d.lifts.filter((l) => l !== old);
      return { ...d, lifts: sets.length ? [{ ...at, date, sets }, ...rest] : rest };
    });
  };
  const facts: [string, ReactNode][] = [["Sets", row.sets], ["Reps", row.reps], ["Rest", row.rest]];
  return (
    <>
      <h1 className={titleClass(row.exercise)}>{row.exercise}</h1>
      <p className="lede-sub">Exercise {slot} of {w.rows.length}.</p>
      <section className="panel" aria-labelledby="sets-h">
        <div className="panel-head"><h2 id="sets-h">Your sets</h2></div>
        <dl className="lift-facts">{facts.map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {row.note && <p>{row.note}</p>}
        {before[0] && <p><strong>Last time</strong>, {longDay(before[0].date)}: {setsText(before[0].sets, sec)}</p>}
        <SetForm key={form} row={row} sec={sec} now={now} last={before[0]} day={day} onDay={pick} keep={keep} />
      </section>
      <div className="row-actions">
        {next ? <a className="btn-line" href={builtHref(w.title, slot + 1)} onClick={onLink}>Next: {next.exercise}</a> : <a className="btn-line" href={builtHref(w.title)} onClick={onLinkUp}>Back to the whole workout</a>}
      </div>
      {x && <section className="panel" aria-label={`How to do it: ${x.title}`}>{sameName(x.title) !== sameName(row.exercise) && <p>This is a kind of <strong>{x.title.toLowerCase()}</strong>.</p>}<HowTo x={x} /></section>}
      {!x && <p className="notice-plain">WCF has no page for this exercise. Ask someone who knows it to show you before you add weight.</p>}
      <History lifts={before} title={row.exercise} sec={sec} />
      <Careful />
    </>
  );
}

// ── the builder ──────────────────────────────────────────────────────────────

interface Draft { key: number; exercise: string; sets: string; reps: string; rest: string; note: string }

function Builder({ w, others, world, change }: { w: MyWorkout | undefined; others: MyWorkout[]; world: MemberLifting; change: Change }) {
  const id = useId(), nextKey = useRef(0), last = useRef<HTMLInputElement>(null), added = useRef(false);
  const draft = (r?: BuiltRow): Draft => ({ key: nextKey.current++, exercise: r?.exercise ?? "", sets: String(r?.sets ?? 3), reps: r?.reps ?? "10", rest: r?.rest ?? "", note: r?.note ?? "" });
  const [title, setTitle] = useState(w?.title ?? ""), [rows, setRows] = useState<Draft[]>(() => (w ? w.rows.map(draft) : [draft()]));
  const a = useAction(workoutError);
  useEffect(() => {
    if (added.current) last.current?.focus();
    added.current = false;
  }, [rows.length]);
  const names = useMemo(() => world.exercises.map((x) => x.title).sort((x, y) => x.localeCompare(y)), [world.exercises]);
  const set = (key: number, part: keyof Omit<Draft, "key">, v: string) => setRows((all) => all.map((r) => (r.key === key ? { ...r, [part]: v } : r)));
  const move = (k: number, by: 1 | -1) => setRows((all) => {
    const out = [...all], [r] = out.splice(k, 1);
    out.splice(k + by, 0, r!);
    return out;
  });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const no = (text: string) => a.setMsg({ ok: false, text });
    const used = rows.filter((r) => r.exercise.trim());
    if (!title.trim()) return no("Give your workout a name.");
    if (!slugOf(title)) return no("Use letters or numbers in the name.");
    // The name is also the page's address, where é and e are the same letter.
    if (others.some((x) => slugOf(x.title) === slugOf(title))) return no("You already have a workout with this name, or one very close to it. Give this one another name.");
    if (!used.length) return no("Add at least one exercise.");
    for (const [k, r] of used.entries()) {
      const n = Number(r.sets);
      if (!Number.isInteger(n) || n < 1 || n > LIFT_MAX.sets) return no(`Exercise ${k + 1}, ${r.exercise.trim()}: type how many sets, from 1 to ${LIFT_MAX.sets}.`);
      if (!r.reps.trim()) return no(`Exercise ${k + 1}, ${r.exercise.trim()}: type the reps, such as 8-10 or 30 sec.`);
    }
    const v = cleanWorkout(title, used.map(({ exercise, sets, reps, rest, note }) => ({ exercise, sets: Number(sets), reps, rest, note })));
    if (!v) return no("We couldn't read one of the exercises. Check each one and try again.");
    void a.run(async () => {
      const { workout } = await memberApi.saveWorkout(w?.ref ?? null, v);
      // Each save makes a new handle for the same workout, so what was logged for it moves to that one.
      change((d) => ({ workouts: [workout, ...d.workouts.filter((x) => x.ref !== w?.ref)], lifts: d.lifts.map((l) => (w && l.workout === w.ref ? { ...l, workout: workout.ref } : l)) }));
      navigate(builtHref(workout.title), true);
      window.scrollTo(0, 0);
    });
  };
  return (
    <>
      <h1>{w ? "Change your workout" : "Build a workout"}</h1>
      <form className="stack" onSubmit={save} noValidate>
        <Message msg={a.msg} />
        <div className="field">
          <label htmlFor={`${id}-t`}>Name</label>
          <input id={`${id}-t`} type="text" required autoComplete="off" maxLength={BUILT_MAX.title} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <p className="hint">Start typing an exercise to pick one from WCF&rsquo;s list of {names.length}, which come with how to do them. You can also type your own.</p>
        <datalist id={`${id}-l`}>{names.map((n) => <option key={n} value={n} />)}</datalist>
        <ol className="build-rows">
          {rows.map((r, k) => {
            const f = (part: string) => `${id}-${part}${r.key}`, what = r.exercise.trim() || `exercise ${k + 1}`;
            return (
              <li key={r.key}>
                <fieldset>
                  <legend>Exercise {k + 1}</legend>
                  <div className="field"><label htmlFor={f("e")}>Exercise</label><input ref={k === rows.length - 1 ? last : undefined} id={f("e")} type="text" list={`${id}-l`} autoComplete="off" maxLength={LIFT_MAX.name} value={r.exercise} onChange={(e) => set(r.key, "exercise", e.target.value)} /></div>
                  <div className="build-three">
                    <div className="field"><label htmlFor={f("s")}>Sets</label><input id={f("s")} type="text" inputMode="numeric" autoComplete="off" maxLength={2} value={r.sets} onChange={(e) => set(r.key, "sets", e.target.value)} /></div>
                    <div className="field"><label htmlFor={f("r")}>Reps or time</label><input id={f("r")} type="text" autoComplete="off" maxLength={PLAN_MAX.cell} value={r.reps} onChange={(e) => set(r.key, "reps", e.target.value)} /></div>
                    <div className="field"><label htmlFor={f("p")}>Rest <span className="muted">(optional)</span></label><input id={f("p")} type="text" autoComplete="off" maxLength={PLAN_MAX.cell} value={r.rest} onChange={(e) => set(r.key, "rest", e.target.value)} /></div>
                  </div>
                  <details open={r.note ? true : undefined}>
                    <summary>Add a note<span className="sr-only"> to {what}</span></summary>
                    <div className="field"><label htmlFor={f("n")}>Note</label><p className="hint" id={f("nh")}>Anyone you share the workout with sees this too.</p><input id={f("n")} type="text" autoComplete="off" maxLength={PLAN_MAX.note} aria-describedby={f("nh")} value={r.note} onChange={(e) => set(r.key, "note", e.target.value)} /></div>
                  </details>
                  {rows.length > 1 && (
                    <div className="quick">
                      {k > 0 && <button type="button" className="chip" onClick={() => move(k, -1)}>Move up<span className="sr-only">: {what}</span></button>}
                      {k < rows.length - 1 && <button type="button" className="chip" onClick={() => move(k, 1)}>Move down<span className="sr-only">: {what}</span></button>}
                      <button type="button" className="chip" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>Take off<span className="sr-only">: {what}</span></button>
                    </div>
                  )}
                </fieldset>
              </li>
            );
          })}
        </ol>
        {rows.length < BUILT_MAX.rows ? <p><button type="button" className="btn-line" onClick={() => { added.current = true; setRows((all) => [...all, draft()]); }}>Add an exercise</button></p>
          : <p className="hint">A workout holds up to {BUILT_MAX.rows} exercises.</p>}
        <div className="row-actions">
          <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : w ? "Save changes" : "Save workout"}</button>
          <a className="btn-line" href={w ? builtHref(w.title) : MINE_HREF} onClick={onLinkUp}>Cancel</a>
        </div>
      </form>
      {w && <p className="hint">Changes don&rsquo;t reach copies you already shared.</p>}
      <Careful />
    </>
  );
}
