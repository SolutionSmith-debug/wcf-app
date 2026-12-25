import { PageTabs } from "../components/PageTabs";
import "../styles/events.css";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FitnessBar, FitnessCard } from "../components/FitnessCard";
import { Icon } from "../components/Icon";
import { Careful } from "../components/LiftViews";
import { useFirst } from "../components/FirstRows";
import { ApiError } from "../lib/api";
import {
  BACK_DAYS, EFFORTS, FITNESS_TABS, LOG_WEEKS, MINUTES_MAX, NOTE_MAX, SHARE_TERMS, challengeProgress, challengeState, fitnessWeeks, goalText,
  type Effort, type FitnessItem, type FitnessKind, type FitnessShare, type FitnessTab, type LoggedWorkout, type MemberFitness,
} from "../lib/fitness";
import { todayEt } from "../lib/format";
import { minutesText } from "../lib/practice";
import { navigate, onLink } from "../lib/router";
import type { LiftPlace } from "../lib/lifting";
import type { MinePlace } from "../lib/member-workouts";
import { memberApi, memberError } from "./api";
import { LeaderboardPage } from "./LeaderboardPage";
import { LiftingPage, type LiftDone } from "./LiftingPage";
import { AddPlan, type Added } from "./MyPlans";
import { MyWorkoutsPage } from "./MyWorkoutsPage";
import { Message, fullDate, longDay, useAction, useMemberRead } from "./parts";

const daysAgo = (n: number) => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const QUICK_MINUTES = [10, 15, 20, 30, 45, 60];

function fitnessError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "bad_details") return `Check the details: a day in the last ${BACK_DAYS} days, what you did, and minutes from 1 to ${MINUTES_MAX}.`;
    if (e.code === "day_full") return "You already have 5 workouts on that day, the most the log holds. Take one back first, or pick another day.";
    if (e.code === "challenge_over") return "That challenge has ended, so nobody can join it now.";
    if (e.code === "changed") return "The words about sharing just changed. Reload the page and read them first.";
  }
  return memberError(e);
}

type Change = (f: (d: MemberFitness) => MemberFitness) => void;

/**
 * "Fitness" (Seth and A.J., Dec 23 2026: "a workout log … branded types of workouts … challenges … recipes"). The log is
 * the member's own: nobody at WCF sees any of it unless they turn sharing on, and then only days and minutes a week.
 */
export function FitnessPage({ tab, athlete, lift, mine, community, onEnd }: { tab: FitnessTab; athlete?: string; lift?: LiftPlace; mine?: MinePlace; community: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.fitness, onEnd);
  const [data, setData] = useState<MemberFitness | null>(null);
  useEffect(() => { if (r.data) setData(r.data); }, [r.data]);
  const change: Change = useCallback((f) => setData((d) => d && f(d)), []);
  // A WCF workout they chose "I did this" on, or a program they did a day of: the form on the first tab starts from it.
  // picked counts each choice and each "Log something else": that is when the form starts over. Once the workout is logged it
  // is let go without starting over, so the next thing they log from the same form doesn't go under its name.
  const [doing, setDoing] = useState<LiftDone | null>(null), [picked, setPicked] = useState(0);
  const pick = (i: LiftDone | null) => { setDoing(i); setPicked((n) => n + 1); };
  const did = (i: LiftDone) => { pick(i); navigate("/member/fitness"); };
  // One of WCF's they just added to their own: My workouts says so, until they go somewhere else.
  const [added, setAdded] = useState<Added | null>(null);
  useEffect(() => { if (tab !== "mine") setAdded(null); }, [tab]);
  const planned = useCallback((ref: string, days: number[] | null) => change((d) => ({ ...d, items: d.items.map((i) => (i.ref === ref ? { ...i, days } : i)) })), [change]);
  const of = (kind: FitnessKind) => data?.items.filter((i) => i.kind === kind) ?? [];
  const top = (
    <>
      <h1>Fitness</h1>
      <PageTabs label="Fitness" tabs={FITNESS_TABS.map((t) => ({ href: t.key ? `/member/fitness/${t.key}` : "/member/fitness", label: t.label, on: t.key === tab }))} />
    </>
  );
  // Programs go deep, so they have their own page, their own data, and their own title below the first page.
  if (tab === "leaderboard") return <LeaderboardPage tabs={top} who={athlete} onEnd={onEnd} />;
  if (tab === "stretch") return <LiftingPage place={undefined} stretch tabs={top} onDid={did} onAdded={setAdded} onEnd={onEnd} />;
  if (tab === "programs") return <LiftingPage place={lift} tabs={top} onDid={did} onAdded={setAdded} onEnd={onEnd} />;
  if (tab === "mine") return <MyWorkoutsPage place={mine ?? {}} tabs={top} community={community} fit={data} fitProblem={r.problem} fitRetry={r.retry} added={added} onPlanned={planned} onDid={did} onEnd={onEnd} />;
  return (
    <>
      {top}
      {!data && !r.problem && <p className="empty">Loading…</p>}
      {r.problem && (r.problem === "off" ? <p className="notice-plain">This page isn&rsquo;t open yet.</p> : (
        <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      ))}
      {data && tab === "" && <MyLog data={data} change={change} doing={doing} picked={picked} onDone={() => pick(null)} onLogged={() => setDoing(null)} />}
      {data && tab === "workouts" && <Workouts list={of("Workout")} onDid={did} onAdded={(a, ref) => { planned(ref, a.days); setAdded(a); }} />}
      {data && tab === "challenges" && <Challenges list={of("Challenge")} log={data.log} change={change} />}
      {data && tab === "recipes" && <Recipes list={of("Recipe")} />}
    </>
  );
}

// ── my log ───────────────────────────────────────────────────────────────────

function MyLog({ data, change, doing, picked, onDone, onLogged }: { data: MemberFitness; change: Change; doing: LiftDone | null; picked: number; onDone: () => void; onLogged: () => void }) {
  const today = todayEt();
  const now = data.items.filter((i) => i.kind === "Challenge" && i.joined && challengeState(i, today) === "now");
  return (
    <>
      <p className="lede-sub">Log what you do and see your weeks add up. Your log is yours: only you see it, unless you choose to share it. <a className="link-btn" href="#share">Sharing your log</a></p>
      <LogForm key={picked} activities={data.activities} doing={doing} onDone={onDone}
        onAdded={(w) => { onLogged(); change((d) => ({ ...d, log: [w, ...d.log].sort((x, y) => y.date.localeCompare(x.date)) })); }} />
      {now.length > 0 && (
        <section className="panel" aria-labelledby="now-h">
          <div className="panel-head"><h2 id="now-h">Your challenges</h2><a className="go see-all" href="/member/fitness/challenges" onClick={onLink}>See all challenges</a></div>
          <ul className="fit-now">{now.map((c) => <li key={c.ref}><strong>{c.title}</strong><Progress c={c} log={data.log} /></li>)}</ul>
        </section>
      )}
      <Weeks log={data.log} today={today} />
      <Logged log={data.log} onRemoved={(ref) => change((d) => ({ ...d, log: d.log.filter((w) => w.ref !== ref) }))} />
      <Share share={data.share} onChanged={(share) => change((d) => ({ ...d, share }))} />
    </>
  );
}

function LogForm({ activities, doing, onAdded, onDone }: { activities: string[]; doing: LiftDone | null; onAdded: (w: LoggedWorkout) => void; onDone: () => void }) {
  const [date, setDate] = useState(todayEt());
  const [activity, setActivity] = useState(doing?.activity && activities.includes(doing.activity) ? doing.activity : "");
  const [minutes, setMinutes] = useState(doing?.minutes ? String(doing.minutes) : "");
  const [effort, setEffort] = useState<Effort | null>(null);
  const [note, setNote] = useState("");
  const a = useAction(fitnessError);
  const id = useId(), f = (n: string) => `${id}-${n}`;
  const head = useRef<HTMLHeadingElement>(null);
  // Coming from a WCF workout, the form is what they asked for.
  useEffect(() => { if (doing) head.current?.focus(); }, [doing]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(minutes.trim());
    if (!activity) return a.setMsg({ ok: false, text: "Choose what you did." });
    if (!Number.isInteger(n) || n < 1 || n > MINUTES_MAX) return a.setMsg({ ok: false, text: `Type how many minutes, from 1 to ${MINUTES_MAX}.` });
    void a.run(async () => {
      const { entry } = await memberApi.logWorkout({ date, activity, minutes: n, effort, note: note.trim() || null, workout: doing?.ref || null });
      onAdded(entry);
      setActivity("");
      setMinutes("");
      setEffort(null);
      setNote("");
      // The form keeps its message: it starts over by itself when they pick another workout.
    }, `Logged ${minutesText(n)}. Good work.`);
  };

  return (
    <section className="panel" aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")} ref={head} tabIndex={-1}>Log a workout</h2></div>
      <form className="stack" onSubmit={save} noValidate>
        <Message msg={a.msg} />
        {doing && !a.msg?.ok && <p className="notice-plain">You&rsquo;re logging <strong>{doing.title}</strong>. <button type="button" className="link-btn" onClick={onDone}>Log something else</button></p>}
        <div className="field">
          <label htmlFor={f("a")}>What you did</label>
          <select id={f("a")} required value={activity} onChange={(e) => setActivity(e.target.value)}>
            <option value="">Choose one</option>
            {activities.map((x) => <option key={x}>{x}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={f("m")}>Minutes</label>
          <input id={f("m")} type="text" inputMode="numeric" pattern="[0-9]*" required autoComplete="off" className="short" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          <div className="quick" role="group" aria-label="Quick minutes">
            {QUICK_MINUTES.map((m) => <button key={m} type="button" className="chip" aria-pressed={minutes === String(m)} onClick={() => setMinutes(String(m))}>{m}<span className="sr-only"> minutes</span></button>)}
          </div>
        </div>
        <div className="field">
          <label htmlFor={f("d")}>Day</label>
          <p className="hint" id={f("dh")}>Up to {BACK_DAYS} days back.</p>
          <input id={f("d")} type="date" required min={daysAgo(BACK_DAYS)} max={todayEt()} aria-describedby={f("dh")} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <details>
          <summary>Add how it felt or a note</summary>
          <div className="stack">
            <div className="field">
              <span id={f("e")} className="fit-label">How hard it felt</span>
              <div className="quick" role="group" aria-labelledby={f("e")}>
                {EFFORTS.map((x) => <button key={x} type="button" className="chip" aria-pressed={effort === x} onClick={() => setEffort(effort === x ? null : x)}>{x}</button>)}
              </div>
            </div>
            <div className="field">
              <label htmlFor={f("n")}>Note to yourself</label>
              <p className="hint" id={f("nh")}>Staff can&rsquo;t see this in the app, even if you share your log. Up to {NOTE_MAX} characters.</p>
              <textarea id={f("n")} rows={3} maxLength={NOTE_MAX} aria-describedby={f("nh")} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
        </details>
        <button type="submit" className="btn-red" disabled={a.busy}><Icon name="dumbbell" />Log workout</button>
      </form>
      <Careful />
    </section>
  );
}

function Weeks({ log, today }: { log: LoggedWorkout[]; today: string }) {
  const weeks = fitnessWeeks(log, today), [now, last] = weeks;
  const most = Math.max(60, ...weeks.map((w) => w.minutes));
  return (
    <section className="panel" aria-labelledby="weeks-h">
      <div className="panel-head"><h2 id="weeks-h">Your weeks</h2></div>
      <dl className="totals">
        <div><dt>This week</dt><dd>{minutesText(now.minutes)}</dd></div>
        <div><dt>Days this week</dt><dd>{now.days}</dd></div>
        <div><dt>Last week</dt><dd>{minutesText(last.minutes)}</dd></div>
      </dl>
      <table className="dtable weeks">
        <caption className="sr-only">Minutes and days in each of the last {LOG_WEEKS} weeks</caption>
        <thead><tr><th scope="col">Week of</th><th scope="col">Minutes</th><th scope="col">Days</th></tr></thead>
        <tbody>
          {weeks.map((w, i) => (
            <tr key={w.start}>
              <td data-label="Week of">{i === 0 ? "This week" : longDay(w.start).replace(/^\w+, /, "")}</td>
              <td data-label="Minutes"><span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.minutes / most) * 100)}%` }} /></span>{minutesText(w.minutes)}</td>
              <td data-label="Days">{w.days}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Weeks start on Monday.</p>
    </section>
  );
}

function Logged({ log, onRemoved }: { log: LoggedWorkout[]; onRemoved: (ref: string) => void }) {
  const { shown, more } = useFirst(log, "workouts", 10);
  return (
    <section className="panel" aria-labelledby="logged-h">
      <div className="panel-head"><h2 id="logged-h">What you&rsquo;ve logged</h2></div>
      {log.length === 0 ? <p>Nothing yet. Each workout you log shows here.</p> : <ul className="sent">{shown.map((w) => <Entry key={w.ref} w={w} onRemoved={onRemoved} />)}</ul>}
      {more}
      {log.length > 0 && <p className="hint">The last 3 months. Made a mistake? Take it back and log it again.</p>}
    </section>
  );
}

function Entry({ w, onRemoved }: { w: LoggedWorkout; onRemoved: (ref: string) => void }) {
  const [sure, setSure] = useState(false);
  const a = useAction(fitnessError);
  const title = `${longDay(w.date)}, ${w.activity}, ${minutesText(w.minutes)}`;
  return (
    <li>
      <p className="sent-head"><strong>{w.workout ?? w.activity}</strong>, {minutesText(w.minutes)}</p>
      <p className="sent-meta">{[longDay(w.date), w.workout && w.activity, w.effort && `Felt ${w.effort.toLowerCase()}`].filter(Boolean).join(" · ")}</p>
      {w.note && <p className="sent-note">{w.note}</p>}
      <Message msg={a.msg} />
      <div className="row-actions">
        {!sure ? <button type="button" className="link-btn" onClick={() => setSure(true)}>Take back<span className="sr-only"> {title}</span></button> : (
          <>
            <button type="button" className="btn-stop" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.removeWorkout(w.ref); onRemoved(w.ref); })}>Yes, take it back</button>
            <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
          </>
        )}
      </div>
    </li>
  );
}

function Share({ share, onChanged }: { share: FitnessShare; onChanged: (s: FitnessShare) => void }) {
  const a = useAction(fitnessError);
  const turn = (on: boolean) => void a.run(async () => onChanged(await memberApi.shareFitness(on)), on ? "Sharing is on." : "Sharing is off. Staff can't see your log.");
  return (
    <section className="panel fit-share" aria-labelledby="share">
      <div className="panel-head"><h2 id="share">Share your log with WCF</h2></div>
      <p><strong>{share.on ? `On since ${fullDate(share.since)}.` : "Off. No one at WCF sees your log in the app."}</strong>{!share.on && " It’s your choice, and nothing else in the app changes either way."}</p>
      <Message msg={a.msg} />
      <p>{share.on ? "While it’s on:" : "If you turn it on:"}</p>
      <ul className="plain-list">{SHARE_TERMS.points.map((x) => <li key={x}>{share.on ? x.replace("from today on", "from that day on") : x}</li>)}</ul>
      <button type="button" className="btn-line" disabled={a.busy} onClick={() => turn(!share.on)}>{share.on ? "Stop sharing" : "Share my days and minutes"}</button>
    </section>
  );
}

// ── what WCF shows ───────────────────────────────────────────────────────────

function Workouts({ list, onDid, onAdded }: { list: FitnessItem[]; onDid: (i: FitnessItem) => void; onAdded: (a: Added, ref: string) => void }) {
  const { shown, more } = useFirst(list, "workouts");
  return (
    <>
      <p className="lede-sub">Workouts from WCF. Do one your way and log it, or add it to your workouts to do it each week.</p>
      {list.length === 0 && <p className="notice-plain">Nothing here yet. You can still log any workout of your own. <a className="go" href="/member/fitness" onClick={onLink}>Open My log</a></p>}
      <ul className="fit-list">
        {shown.map((i) => (
          <li key={i.ref}>
            <FitnessCard item={i} tag={i.days ? "In your workouts" : undefined}>
              <div className="row-actions">
                <AddPlan item={i} weeks={null} onAdded={onAdded} />
                <button type="button" className="btn-line" onClick={() => onDid(i)}>I did this<span className="sr-only">: {i.title}</span></button>
              </div>
            </FitnessCard>
          </li>
        ))}
      </ul>
      {more}
      <Careful />
    </>
  );
}

function Progress({ c, log }: { c: FitnessItem; log: LoggedWorkout[] }) {
  const p = challengeProgress(c, log), state = challengeState(c, todayEt());
  const far = `${p.done.toLocaleString("en-US")} of ${goalText(c.goalType, p.goal)}`;
  return <FitnessBar done={p.done} goal={p.goal} text={p.met ? `Done! ${far}.` : state === "over" ? `Ended. You reached ${far}.` : `${far}. Ends ${longDay(c.ends)}.`} />;
}

const STATES = { soon: "Starts soon", now: "On now", over: "Ended" } as const;
function Challenges({ list, log, change }: { list: FitnessItem[]; log: LoggedWorkout[]; change: Change }) {
  const today = todayEt(), order = { now: 0, soon: 1, over: 2 };
  // One that ended is only worth showing to someone who took part.
  const rows = list.filter((c) => c.joined || challengeState(c, today) !== "over").sort((x, y) => order[challengeState(x, today)] - order[challengeState(y, today)] || x.ends!.localeCompare(y.ends!));
  const { shown, more } = useFirst(rows, "challenges");
  return (
    <>
      <p className="lede-sub">Join one and your log keeps count. Only you see how you&rsquo;re doing, and no one sees who joined.</p>
      {rows.length === 0 && <p className="notice-plain">No challenges right now. New ones show here.</p>}
      <ul className="fit-list">{shown.map((c) => <li key={c.ref}><Challenge c={c} log={log} today={today} change={change} /></li>)}</ul>
      {more}
      <Careful />
    </>
  );
}

function Challenge({ c, log, today, change }: { c: FitnessItem; log: LoggedWorkout[]; today: string; change: Change }) {
  const a = useAction(fitnessError);
  const state = challengeState(c, today);
  const turn = (join: boolean) => void a.run(async () => {
    await memberApi.joinChallenge(c.ref, join);
    change((d) => ({ ...d, items: d.items.map((i) => (i.ref === c.ref ? { ...i, joined: join } : i)) }));
  }, join ? "You're in. Workouts you log between those dates count." : "You left the challenge. Your log stays as it is.");
  return (
    <FitnessCard item={c} tag={STATES[state]}>
      {c.joined && state !== "soon" && <Progress c={c} log={log} />}
      {c.joined && state === "soon" && <p><strong>You&rsquo;re in.</strong> It starts {longDay(c.starts)}.</p>}
      <Message msg={a.msg} />
      {state !== "over" && (
        <div className="row-actions">
          <button type="button" className={c.joined ? "link-btn" : "btn-red"} disabled={a.busy} onClick={() => turn(!c.joined)}>{c.joined ? "Leave" : "Join"}<span className="sr-only"> {c.title}</span></button>
        </div>
      )}
    </FitnessCard>
  );
}

function Recipes({ list }: { list: FitnessItem[] }) {
  const { shown, more } = useFirst(list, "recipes");
  return (
    <>
      <p className="lede-sub">Simple food from WCF.</p>
      {list.length === 0 && <p className="notice-plain">No recipes yet. New ones show here.</p>}
      <ul className="fit-list">{shown.map((i) => <li key={i.ref}><FitnessCard item={i} /></li>)}</ul>
      {more}
      <p className="hint">Check the ingredients against any allergies, and ask your doctor or pharmacist about foods that don&rsquo;t mix with your medicine.</p>
    </>
  );
}
