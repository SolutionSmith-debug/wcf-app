import { useMemo, useState, type ReactNode } from "react";
import { FitnessBar, FitnessCard } from "../components/FitnessCard";
import { useFirst } from "../components/FirstRows";
import { Icon } from "../components/Icon";
import { NO_WORDS, type Effort, type FitnessItem, type LoggedWorkout, type MemberFitness } from "../lib/fitness";
import { longDay, shortDate, todayEt } from "../lib/format";
import { programHref, setsText, type Lift, type PlanWeek, type ProgramText } from "../lib/lifting";
import { WEEKDAYS, daysFor, daysText, myWeek, programDone, thenAndNow, type Session } from "../lib/my-plans";
import { MINE_HREF } from "../lib/member-workouts";
import { weekStart } from "../lib/practice";
import { navigate, onLink } from "../lib/router";
import { memberApi } from "./api";
import { Sure } from "./forum-parts";
import type { LiftDone } from "./LiftingPage";
import { Message, useAction } from "./parts";
import { planError } from "./workout-error";

/**
 * WCF's workouts and programs among a member's own (Seth, Dec 25 2026: "click a button to move it to your workouts, and
 * then it's tracked under that tab, so you can see what days of the week you need to go, what exercises you're going to be
 * doing ... and see your progress"). A program moves on only when they log a day of it, so nothing here ever reads "missed".
 */
export type OwnProgram = ProgramText & { weeks: PlanWeek[] };
/** What was just added, said once on My workouts. */
export interface Added { title: string; days: number[] }

/** One press: on their list, on days that suit it, and there they can change them. weeks null = a single workout. */
export function AddPlan({ item, weeks, main, onAdded }: { item: { ref: string; title: string; days: number[] | null }; weeks: PlanWeek[] | null; main?: boolean; onAdded: (a: Added, ref: string) => void }) {
  const a = useAction(planError);
  if (item.days) return <a className="go" href={MINE_HREF} onClick={onLink}>See it in My workouts<span className="sr-only">: {item.title}</span></a>;
  const add = () => void a.run(async () => {
    const days = daysFor(weeks);
    await memberApi.planDays(item.ref, days);
    onAdded({ title: item.title, days }, item.ref);
    navigate(MINE_HREF);
    window.scrollTo(0, 0);
  });
  return (
    <>
      <button type="button" className={main ? "btn-red" : "btn-line"} disabled={a.busy} onClick={add}><Icon name="dumbbell" />{a.busy ? "Adding…" : "Add to my workouts"}<span className="sr-only">: {item.title}</span></button>
      <Message msg={a.msg} />
    </>
  );
}

export function MyPlans({ programs, lifts, fit, added, onDid, onDays }: {
  programs: OwnProgram[]; lifts: Lift[]; fit: MemberFitness; added: Added | null; onDid: (p: LiftDone) => void; onDays: (ref: string, days: number[] | null) => void;
}) {
  const own = programs.filter((p) => p.days), workouts = fit.items.filter((i) => i.kind === "Workout" && i.days);
  const cards = [
    ...own.map((p) => ({ ref: p.ref, el: <OneProgram p={p} lifts={lifts} onDays={onDays} /> })),
    ...workouts.map((w) => ({ ref: w.ref, el: <OneWorkout w={w} log={fit.log} onDid={onDid} onDays={onDays} /> })),
  ];
  const { shown, more } = useFirst(cards, "workouts");
  return (
    <>
      {added && <Message msg={{ ok: true, text: `${added.title} is in your workouts, on ${daysText(added.days).replace("Every", "every")}. Other days suit you better? Press Change my days.` }} />}
      {cards.length > 0 && <Week programs={own} workouts={workouts} lifts={lifts} log={fit.log} onDid={onDid} />}
      <section className="my-wcf" aria-labelledby="wcf-h">
        <h2 id="wcf-h">From WCF</h2>
        {cards.length === 0 && <p className="notice-plain">Pick a program or a workout from WCF and press &ldquo;Add to my workouts&rdquo;. It shows here, with the days you do it and how far along you are.</p>}
        <ul className="fit-list">{shown.map((c) => <li key={c.ref}>{c.el}</li>)}</ul>
        {more}
        <div className="row-actions">
          <a className="go" href="/member/fitness/programs" onClick={onLink}>Find a program</a>
          <a className="go" href="/member/fitness/workouts" onClick={onLink}>Find a workout</a>
        </div>
      </section>
    </>
  );
}

// ── this week ────────────────────────────────────────────────────────────────

function Week({ programs, workouts, lifts, log, onDid }: { programs: OwnProgram[]; workouts: FitnessItem[]; lifts: Lift[]; log: LoggedWorkout[]; onDid: (p: LiftDone) => void }) {
  const today = todayEt();
  const { sessions, next } = useMemo(() => myWeek(programs, workouts, lifts, log, today), [programs, workouts, lifts, log, today]);
  const days = [...new Set(sessions.map((s) => s.date))];
  const row = (s: Session) => <Row key={`${s.ref}${s.at?.week}-${s.at?.day}`} s={s} today={s.date === today} workout={workouts.find((w) => w.ref === s.ref)} onDid={onDid} />;
  return (
    <section className="panel" aria-labelledby="week-h">
      <div className="panel-head"><h2 id="week-h">Your week</h2></div>
      {!days.includes(today) && <p>{next || sessions.some((s) => s.date > today) ? "Nothing planned today." : "Nothing left to do. You reached the end."}</p>}
      <ol className="my-week">
        {days.map((d) => (
          <li key={d} className={d === today ? "now" : undefined}>
            <h3>{d === today ? `Today, ${longDay(d)}` : longDay(d)}</h3>
            {sessions.filter((s) => s.date === d).map(row)}
          </li>
        ))}
      </ol>
      {next && <p><strong>After that</strong>: {longDay(next.date)}, {next.title}{next.at && `, week ${next.at.week}, day ${next.at.day}`}.</p>}
      {programs.length > 0 && <p className="hint">Life happens. If a day goes by, your program waits: the next day of it moves to your next workout day.</p>}
    </section>
  );
}

function Row({ s, today, workout, onDid }: { s: Session; today: boolean; workout: FitnessItem | undefined; onDid: (p: LiftDone) => void }) {
  const at = s.at, all = at !== null && at.logged === at.exercises.length;
  const doing = today && (!s.done || (at !== null && !all));
  const state = !s.done ? null : !at || all ? "Done" : `${at.logged} of ${at.exercises.length} exercises logged`;
  return (
    <div className="my-session">
      <p><strong>{s.title}</strong>{at && `, week ${at.week}, day ${at.day}: ${at.name}`}</p>
      <p className="sent-meta">{at ? at.exercises.join(", ") : [workout?.minutes && `${workout.minutes} minutes`, workout?.level].filter(Boolean).join(" · ")}</p>
      {state && <p className="my-done">{(!at || all) && <Icon name="check" size={18} />}{state}</p>}
      {at ? <a className={doing ? "btn-red" : "go"} href={programHref(s.title, at.week, at.day)} onClick={onLink}>{doing ? (s.done ? "Finish today’s workout" : "Start today’s workout") : s.done ? "See what you did" : "See this day"}<span className="sr-only">: {s.title}, week {at.week}, day {at.day}</span></a>
        : doing && workout && <button type="button" className="btn-red" onClick={() => onDid(workout)}>I did this<span className="sr-only">: {s.title}</span></button>}
    </div>
  );
}

// ── one program or workout ───────────────────────────────────────────────────

function OneProgram({ p, lifts, onDays }: { p: OwnProgram; lifts: Lift[]; onDays: (ref: string, days: number[] | null) => void }) {
  const { done, all } = programDone(p, lifts), rows = useMemo(() => thenAndNow(p, lifts), [p, lifts]);
  return (
    <FitnessCard level={3} item={{ ...NO_WORDS, kind: "Program", title: p.title, about: p.about, minutes: p.minutes, level: p.level as Effort | null, needs: p.needs, steps: p.steps, plan: p.plan }} tag={daysText(p.days!)}>
      <FitnessBar done={done} goal={all} text={`${done} of ${all} ${all === 1 ? "workout" : "workouts"} done.`} />
      {rows.length > 0 ? (
        <details className="fit-how">
          <summary>See how your lifts are going<span className="sr-only">: {p.title}</span></summary>
          <Then rows={rows} title={p.title} />
        </details>
      ) : done > 0 && <p className="hint">Once you&rsquo;ve done an exercise on two days, your first and latest sets show here side by side.</p>}
      <Days item={p} fewest={Math.max(...p.weeks.map((w) => w.days.length))} onDays={onDays} more={<a className="btn-line" href={programHref(p.title)} onClick={onLink}>See the whole program<span className="sr-only">: {p.title}</span></a>} />
    </FitnessCard>
  );
}

function Then({ rows, title }: { rows: ReturnType<typeof thenAndNow>; title: string }) {
  const { shown, more } = useFirst(rows, "exercises", 10);
  const cell = (x: { date: string; sets: Lift["sets"] }, sec: boolean) => <>{setsText(x.sets, sec)}<span className="lift-note">{shortDate(x.date)}</span></>;
  return (
    <>
      <table className="dtable">
        <caption className="sr-only">Your first and latest sets in {title}</caption>
        <thead><tr><th scope="col">Exercise</th><th scope="col">First time</th><th scope="col">Latest</th></tr></thead>
        <tbody>{shown.map((r) => <tr key={r.exercise}><td data-label="Exercise">{r.exercise}</td><td data-label="First time">{cell(r.first, r.sec)}</td><td data-label="Latest">{cell(r.last, r.sec)}</td></tr>)}</tbody>
      </table>
      {more}
    </>
  );
}

function OneWorkout({ w, log, onDid, onDays }: { w: FitnessItem; log: LoggedWorkout[]; onDid: (p: LiftDone) => void; onDays: (ref: string, days: number[] | null) => void }) {
  const its = log.filter((l) => l.workout === w.title), goal = w.days!.length;
  const week = new Set(its.filter((l) => l.date >= weekStart(todayEt())).map((l) => l.date)).size;
  return (
    <FitnessCard level={3} item={w} tag={daysText(w.days!)}>
      <FitnessBar done={week} goal={goal} text={`${week} of ${goal} this week. ${its.length === 1 ? "Once" : `${its.length} times`} in the last 3 months.`} />
      <Days item={w} onDays={onDays} more={<button type="button" className="btn-line" onClick={() => onDid(w)}>I did this<span className="sr-only">: {w.title}</span></button>} />
    </FitnessCard>
  );
}

/** Change the days, or take it off. fewest: how many days a week the program has. */
function Days({ item, fewest, more, onDays }: { item: { ref: string; title: string; days: number[] | null }; fewest?: number; more: ReactNode; onDays: (ref: string, days: number[] | null) => void }) {
  const [open, setOpen] = useState<"days" | "off" | null>(null), [pick, setPick] = useState(item.days!);
  const a = useAction(planError);
  const save = (days: number[]) => void a.run(async () => {
    const r = await memberApi.planDays(item.ref, days);
    setOpen(null);
    onDays(item.ref, r.days);
  });
  const turn = (d: number) => setPick((all) => (all.includes(d) ? all.filter((x) => x !== d) : [...all, d].sort()));
  return (
    <>
      <Message msg={a.msg} />
      {open === "days" && (
        <fieldset className="my-days">
          <legend>Days you do {item.title}</legend>
          <div className="quick">{WEEKDAYS.map((n, k) => <button key={n} type="button" className="chip" aria-pressed={pick.includes(k + 1)} onClick={() => turn(k + 1)}>{n}</button>)}</div>
          {fewest !== undefined && pick.length > 0 && pick.length !== fewest && <p className="hint">The program has {fewest} {fewest === 1 ? "day" : "days"} a week. With {pick.length}, it just takes {pick.length < fewest ? "longer" : "less time, with less rest"}.</p>}
          <div className="row-actions">
            <button type="button" className="btn-red" disabled={a.busy} onClick={() => (pick.length ? save(pick) : a.setMsg({ ok: false, text: "Pick at least one day." }))}>{a.busy ? "Saving…" : "Save my days"}</button>
            <button type="button" className="btn-line" onClick={() => { setPick(item.days!); setOpen(null); }}>Cancel</button>
          </div>
        </fieldset>
      )}
      {open === "off" && (
        <Sure label={`Take off ${item.title}`} busy={a.busy} yes="Take it off" no="Keep it" onYes={() => save([])} onNo={() => setOpen(null)}>
          Take {item.title} off your workouts? What you logged stays. Add it again any time and you pick up where you were.
        </Sure>
      )}
      {open === null && (
        <div className="row-actions">
          {more}
          <button type="button" className="btn-line" onClick={() => { setPick(item.days!); setOpen("days"); }}>Change my days<span className="sr-only">: {item.title}</span></button>
          <button type="button" className="link-btn" onClick={() => setOpen("off")}>Take it off<span className="sr-only">: {item.title}</span></button>
        </div>
      )}
    </>
  );
}
