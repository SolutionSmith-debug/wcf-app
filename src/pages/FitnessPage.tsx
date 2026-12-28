import "../styles/events.css";
import "../styles/donor-pages.css";
import "../styles/fitness.css";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { FirstRows } from "../components/FirstRows";
import { FitnessCard } from "../components/FitnessCard";
import { LeaderboardStaff } from "../components/LeaderboardStaff";
import { DayTable, HowTo } from "../components/LiftViews";
import { PageTabs } from "../components/PageTabs";
import { plural } from "../lib/development-api";
import { PersonLink, Section } from "../components/Section";
import { oneLine } from "../lib/donor-pages";
import {
  EFFORTS, EXERCISE_AREAS, areaOf, GOAL_TYPES, ITEM_MAX, NO_WORDS, QUIET_DAYS, SHARED_WEEKS, daysText, itemProblems,
  type Effort, type FitnessKind, type FitnessWords, type GoalType, type SharedLog, type StaffFitnessItem,
} from "../lib/fitness";
import { fitnessError, getItems, getShared, saveItem, sharedError, turnItem } from "../lib/fitness-api";
import { etTime, shortDate, todayEt, yesClass } from "../lib/format";
import { PLAN_HELP, PLAN_MAX, readPlan, sameName, slugOf, videoOf, watchUrl, withoutPage, type PlanWeek } from "../lib/lifting";
import { useMyTrack } from "../lib/my-track";
import { minutesText } from "../lib/practice";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";

type Tab = { key: FitnessKind | "shared" | "leaderboard"; href: string; label: string };
const SHARED: Tab = { key: "shared", href: "/fitness?tab=shared", label: "Shared logs" };
const WRITTEN: Tab[] = [
  { key: "Program", href: "/fitness?tab=programs", label: "Programs" }, { key: "Exercise", href: "/fitness?tab=exercises", label: "Exercises" },
  { key: "Workout", href: "/fitness?tab=workouts", label: "Workouts" }, { key: "Challenge", href: "/fitness?tab=challenges", label: "Challenges" },
  { key: "Recipe", href: "/fitness?tab=recipes", label: "Recipes" }, { key: "leaderboard", href: "/fitness?tab=leaderboard", label: "Leaderboard" },
];

/**
 * Member fitness (staff; Seth and A.J., Dec 23 2026): any admin writes the workouts, challenges, recipes, lifting programs
 * and exercise pages members see.
 * Shared logs are for the Shared workout logs role only, and show days and minutes of members who turned sharing on.
 * Whoever holds that role gets Shared logs first and opens on it (Seth, Dec 23 2026); for everyone else it stays last.
 */
export function FitnessPage({ tab: asked, event, list }: { tab: FitnessKind | "shared" | "leaderboard" | "first"; event: string | null; list: string | null }) {
  const tabs = useMyTrack().roles.includes("WCF_Fitness_Viewer") ? [SHARED, ...WRITTEN] : [...WRITTEN, SHARED];
  const tab = asked === "first" ? tabs[0]!.key : asked;
  return (
    <>
      <div className="page-head">
        <h1>Member fitness</h1>
        <p className="fresh">What members find on their Fitness page.</p>
      </div>
      <PageTabs label="Member fitness" tabs={tabs.map((t) => ({ href: t.href, label: t.label, on: t.key === tab }))} />
      {tab === "shared" ? <Shared /> : tab === "leaderboard" ? <LeaderboardStaff event={event} list={list} /> : <Items key={tab} kind={tab} />}
    </>
  );
}

// ── what WCF writes ─────────────────────────────────────────

const NEW = "new";
type Msg = { ok: boolean; text: string } | null;

function Items({ kind }: { kind: FitnessKind }) {
  const { data: d, err, reload, retry } = useData(getItems, "fitness-items", { keep: true, text: fitnessError });
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [find, setFind] = useState("");
  const ids = useId(), one = kind.toLowerCase(), q = sameName(find);
  const run = async (work: () => Promise<unknown>, done: string): Promise<string | null> => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
      setMsg({ ok: true, text: done });
      return null;
    } catch (e) {
      const text = fitnessError(e);
      setMsg({ ok: false, text });
      return text;
    } finally {
      setBusy(false);
      reload();   // show how things stand now, whatever happened
    }
  };
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const mine = d.items.filter((i) => i.kind === kind && [i.title, ...i.also].some((n) => sameName(n).includes(q))), pages = d.items.filter((i) => i.kind === "Exercise"), live = mine.filter((i) => i.shown), drafts = mine.filter((i) => !i.shown);
  const editing = d.items.find((i) => i.id === edit) ?? null, form = edit === NEW || editing !== null;
  const open = (id: string) => { setMsg(null); setEdit(id); };
  const save = async (i: StaffFitnessItem | null, v: FitnessWords) => {
    const bad = await run(() => saveItem(i, v), i?.shown ? "Saved. Members see the change now." : `Saved. Members don't see it until you show it.`);
    if (!bad) setEdit(null);
    return bad;
  };
  const rows = (list: StaffFitnessItem[]) => (
    <FirstRows rows={list} what={`${one}s`}>
      {(shown) => <ul className="dp-list">{shown.map((i) => <li key={i.id}><Item i={i} pages={pages} busy={busy} run={run} onEdit={() => open(i.id)} /></li>)}</ul>}
    </FirstRows>
  );
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
      {!form && <Said msg={msg} />}
      {form
        ? <ItemForm key={edit} kind={kind} i={editing} activities={d.activities} others={d.items.filter((i) => i.kind === kind && i.id !== edit)} pages={pages} onSave={save} onCancel={() => setEdit(null)} />
        : <button type="button" className="btn-red" onClick={() => open(NEW)}>Add {kind === "Exercise" ? "an" : "a"} {one}</button>}
      {kind === "Exercise" && <div className="field"><label htmlFor={ids}>Find an exercise</label><input id={ids} type="search" autoComplete="off" maxLength={60} value={find} onChange={(e) => setFind(e.target.value)} /></div>}
      <Section id="fit-live" title="Members see these" count={live.length}>
        {live.length === 0 ? <p className="empty">{q ? "None with that name." : "Nothing yet."}</p> : rows(live)}
      </Section>
      <Section id="fit-drafts" title="Not shown" count={drafts.length} hint="Drafts, and ones you hid.">
        {drafts.length === 0 ? <p className="empty">{q ? "None with that name." : "Nothing here."}</p> : rows(drafts)}
      </Section>
    </>
  );
}

function Said({ msg }: { msg: Msg }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) ref.current?.focus(); }, [msg]);
  return msg && <p ref={ref} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>;
}

const DONE = { show: "Members can see it now.", hide: "Members don't see it any more.", remove: "Deleted." } as const;

function Item({ i, pages, busy, run, onEdit }: { i: StaffFitnessItem; pages: StaffFitnessItem[]; busy: boolean; run: (work: () => Promise<unknown>, done: string) => Promise<string | null>; onEdit: () => void }) {
  const [ask, setAsk] = useState<keyof typeof DONE | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ask) box.current?.focus(); }, [ask]);
  const name = <span className="sr-only"> {i.title}</span>, over = i.kind === "Challenge" && i.ends !== null && i.ends < todayEt();
  const what = ask === "show" ? `Show ${i.title} to members? Look at it above first.` : ask === "hide" ? `Hide ${i.title} from members? ${i.used ? "What they logged stays in their own log. " : ""}You can show it again.` : `Delete ${i.title}? This can't be undone.`;
  const yes = ask === "show" ? "Show to members" : ask === "hide" ? "Hide" : "Delete";
  return (
    <>
      <h3 className="dp-name">{i.title}{over && <> <span className="tag">Ended</span></>}</h3>
      <p className="row-meta">
        {i.kind === "Exercise" ? `${areaOf(i.activity) ? `${i.activity}. ` : ""}${i.about.replace(/\.$/, "")}` : i.kind === "Program" ? `${plural(readPlan(i.plan ?? "").weeks.length, "week")}, about ${i.minutes} minutes a day` : i.kind === "Challenge" ? `${shortDate(i.starts)} to ${shortDate(i.ends)}` : `${i.minutes} minutes${i.activity ? `, ${i.activity}` : ""}`}
        {i.shown && i.shownOn && <>. Shown{i.shownBy && ` by ${i.shownBy}`}, {etTime(i.shownOn)}</>}
        {i.used && (i.kind === "Challenge" ? ". Someone has joined, so its goal and dates are locked" : i.kind !== "Recipe" ? ". Someone has logged it" : "")}
      </p>
      <details className="dp-preview" open={ask === "show" || undefined}>
        <summary>See it as members do<span className="sr-only">: {i.title}</span></summary>
        {i.kind === "Exercise" ? <HowTo x={i} level={4} /> : <FitnessCard item={i} level={4} />}
        {i.kind === "Program" && <PlanView plan={i.plan ?? ""} pages={pages.filter((x) => x.shown)} />}
      </details>
      {ask ? (
        <div className="notice-plain" ref={box} tabIndex={-1} role="group" aria-label={yes}>
          <p className="dp-tight">{what}</p>
          <div className="row-actions">
            <button type="button" className={yesClass(yes)} disabled={busy} onClick={() => void run(() => turnItem(i, ask), DONE[ask]).then((bad) => { if (!bad) setAsk(null); })}>{busy ? "Saving…" : yes}</button>
            <button type="button" className="link-btn" onClick={() => setAsk(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-actions">
          {i.shown ? <button type="button" className="btn-line" onClick={() => setAsk("hide")}>Hide{name}</button> : !over && <button type="button" className="btn-line" onClick={() => setAsk("show")}>Show to members{name}</button>}
          <button type="button" className="btn-line" onClick={onEdit}>Edit{name}</button>
          {!i.shown && !i.used && <button type="button" className="btn-line" onClick={() => setAsk("remove")}>Delete{name}</button>}
        </div>
      )}
    </>
  );
}

const typed = (n: number | null | undefined) => (n ? String(n) : "");
const GOAL_LABEL: Record<GoalType, string> = { Workouts: "Workouts logged", Minutes: "Minutes, added up", Days: "Different days with a workout" };

function ItemForm({ kind, i, activities, others, pages, onSave, onCancel }: {
  kind: FitnessKind; i: StaffFitnessItem | null; activities: string[]; others: StaffFitnessItem[]; pages: StaffFitnessItem[]; onSave: (i: StaffFitnessItem | null, v: FitnessWords) => Promise<string | null>; onCancel: () => void;
}) {
  const id = useId(), f = (n: string) => `${id}-${n}`;
  const [v, setV] = useState({
    title: i?.title ?? "", about: i?.about ?? "", activity: i?.activity ?? "", minutes: typed(i?.minutes), level: i?.level ?? "", needs: (i?.needs ?? []).join("\n"), steps: (i?.steps ?? []).join("\n"),
    serves: typed(i?.serves), goalType: i?.goalType ?? "Days", goal: typed(i?.goal), starts: i?.starts ?? "", ends: i?.ends ?? "",
    plan: i?.plan ?? "", watch: (i?.watch ?? []).join("\n"), swap: i?.swap ?? "", video: i?.video ? watchUrl(i.video) : "", also: (i?.also ?? []).join("\n"),
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const [opened] = useState(i?.version), [problems, setProblems] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const top = useRef<HTMLHeadingElement>(null), bad = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus(), []);
  useEffect(() => { if (problems.length) bad.current?.focus(); }, [problems]);
  const c = kind === "Challenge", w = kind === "Workout", r = kind === "Recipe", p = kind === "Program", x = kind === "Exercise", locked = c && i?.used === true;
  const count = (s: string) => (/^\d{1,6}$/.test(s.replace(/,/g, "").trim()) ? Number(s.replace(/,/g, "")) : null);
  const rows = (s: string) => s.split("\n").map(oneLine).filter(Boolean);
  const read: FitnessWords = {
    ...NO_WORDS, kind, title: oneLine(v.title), about: oneLine(v.about), activity: r ? null : v.activity || null, minutes: c || x ? null : count(v.minutes), level: w || p ? (v.level as Effort) || null : null,
    needs: c ? [] : rows(v.needs), steps: c ? [] : rows(v.steps), serves: r ? count(v.serves) : null,
    goalType: c ? (v.goalType as GoalType) : null, goal: c ? count(v.goal) : null, starts: c ? v.starts || null : null, ends: c ? v.ends || null : null,
    plan: p ? v.plan : null, watch: x ? rows(v.watch) : [], swap: x ? oneLine(v.swap) || null : null, video: x && v.video.trim() ? videoOf(v.video) ?? "?" : null, also: x ? rows(v.also) : [],
  };
  // A program and an exercise have an address made from their name, so two can't share one.
  const twin = (p || x) && others.some((o) => slugOf(o.title) === slugOf(read.title));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = [...itemProblems(read), ...(twin ? [`There is already ${x ? "an exercise" : "a program"} with this name. Give it another one.`] : [])];
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    const said = await onSave(i, read);
    setBusy(false);
    if (said) setProblems([said]);
  };
  const box = (k: "minutes" | "serves" | "goal", label: string) => (
    <div className="field"><label htmlFor={f(k)}>{label}</label><input id={f(k)} inputMode="numeric" autoComplete="off" className="short" disabled={k === "goal" && locked} value={v[k]} onChange={set(k)} /></div>
  );
  const area = (k: "needs" | "steps" | "watch" | "also", label: string, hint: string) => (
    <div className="field"><label htmlFor={f(k)}>{label}</label><p className="hint" id={f(`${k}h`)}>{hint}</p><textarea id={f(k)} rows={k === "steps" ? 7 : 5} aria-describedby={f(`${k}h`)} value={v[k]} onChange={set(k)} /></div>
  );
  return (
    <section className="panel fit-form" aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")} ref={top} tabIndex={-1}>{i ? `Edit ${i.title}` : `New ${kind.toLowerCase()}`}</h2></div>
      <form className="stack" onSubmit={(e) => void submit(e)} noValidate>
        {problems.length > 0 && (
          <div ref={bad} tabIndex={-1} className="error" role="alert"><p className="dp-tight">This isn&rsquo;t saved yet:</p><ul className="plain-list">{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
        )}
        {i && opened !== i.version && <p className="notice-plain">Someone else changed this while you had it open. Saving puts your version in place of theirs. To see theirs, cancel and open it again.</p>}
        {i?.shown && <p className="notice-plain">Members see this now, so your change shows as soon as you save.</p>}
        <div className="field"><label htmlFor={f("t")}>Name</label><input id={f("t")} maxLength={ITEM_MAX.title} value={v.title} onChange={set("title")} /></div>
        <div className="field"><label htmlFor={f("b")}>What it is</label><p className="hint" id={f("bh")}>A sentence or two. Up to {ITEM_MAX.about} characters.</p><textarea id={f("b")} rows={2} maxLength={ITEM_MAX.about} aria-describedby={f("bh")} value={v.about} onChange={set("about")} /></div>
        {!r && !x && (
          <div className="field">
            <label htmlFor={f("a")}>{c ? "Which workouts count" : "Kind of workout"}</label>
            <select id={f("a")} disabled={locked} value={v.activity} onChange={set("activity")}>
              <option value="">{c ? "Any workout" : "Choose one"}</option>
              {[...new Set([...activities, ...(i?.activity ? [i.activity] : [])])].map((x) => <option key={x}>{x}</option>)}
            </select>
          </div>
        )}
        {x && (
          <div className="field">
            <label htmlFor={f("a")}>Where members find it</label>
            <p className="hint" id={f("ah")}>Every exercise is in the list of all exercises. Stretches, range of motion and band work can be on Stretch and bands too.</p>
            <select id={f("a")} aria-describedby={f("ah")} value={v.activity} onChange={set("activity")}>
              <option value="">All exercises only</option>
              {EXERCISE_AREAS.map((k) => <option key={k} value={k}>Stretch and bands: {k}</option>)}
            </select>
          </div>
        )}
        {(w || p) && (
          <div className="fit-pair">
            {box("minutes", p ? "Minutes for one day, about" : "Minutes")}
            <div className="field"><label htmlFor={f("l")}>How hard</label><select id={f("l")} value={v.level} onChange={set("level")}><option value="">Choose one</option>{EFFORTS.map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>
        )}
        {r && <div className="fit-pair">{box("minutes", "Minutes to make")}{box("serves", "People it feeds")}</div>}
        {!c && area("needs", r ? "Ingredients" : "What they need", `One on each line.${!r ? " Leave it empty if they need nothing." : ""}`)}
        {!c && area("steps", p ? "How it works" : "Steps", p ? "Which days, how to warm up, when to add weight, when to stop. One thing on each line. For members to see a target that goes up, write it as \"When you get every rep, add 5 pounds next time.\"" : "One on each line. The app numbers them.")}
        {p && <PlanField id={f("plan")} value={v.plan} onChange={set("plan")} pages={pages.filter((e) => e.shown)} />}
        {x && (
          <>
            {area("watch", "What to watch for", "Safety first, then common mistakes. One on each line.")}
            <div className="field"><label htmlFor={f("w")}>An easier way</label><p className="hint" id={f("wh")}>For someone who can&rsquo;t do it yet, or has less equipment.</p><input id={f("w")} maxLength={ITEM_MAX.swap} aria-describedby={f("wh")} value={v.swap} onChange={set("swap")} /></div>
            <div className="field"><label htmlFor={f("v")}>YouTube video</label><p className="hint" id={f("vh")}>Paste the address from the video&rsquo;s page. Watch it all the way through first.</p><input id={f("v")} inputMode="url" autoComplete="off" spellCheck={false} aria-describedby={f("vh")} value={v.video} onChange={set("video")} /></div>
            {area("also", "Other names", "Names a program may use for the same exercise, one on each line. They all open this page.")}
          </>
        )}
        {c && (
          <>
            {locked && <p className="hint">Someone has joined, so what counts, the goal and the dates can&rsquo;t change.</p>}
            <div className="fit-pair">
              <div className="field"><label htmlFor={f("g")}>What counts</label><select id={f("g")} disabled={locked} value={v.goalType} onChange={set("goalType")}>{GOAL_TYPES.map((x) => <option key={x} value={x}>{GOAL_LABEL[x]}</option>)}</select></div>
              {box("goal", "Goal")}
            </div>
            <div className="fit-pair">
              <div className="field"><label htmlFor={f("s")}>First day</label><input id={f("s")} type="date" disabled={locked} value={v.starts} onChange={set("starts")} /></div>
              <div className="field"><label htmlFor={f("e")}>Last day</label><input id={f("e")} type="date" disabled={locked} value={v.ends} onChange={set("ends")} /></div>
            </div>
          </>
        )}
        <div className="row-actions">
          <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : i?.shown ? "Save" : "Save as a draft"}</button>
          <button type="button" className="btn-line" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

/** The plan as text, and right under it what the app makes of it. */
function PlanField({ id, value, onChange, pages }: { id: string; value: string; onChange: (e: { target: { value: string } }) => void; pages: StaffFitnessItem[] }) {
  return (
    <div className="field">
      <label htmlFor={id}>The plan</label>
      <div id={`${id}-h`}>
        <p className="hint">A week line, a day line, then one line for each exercise: name, sets, reps, how hard, rest and a note, with | between them. Rows pasted from a spreadsheet work too. Put A1: and A2: in front of two exercises done back to back.</p>
        <pre className="lift-plan">{PLAN_HELP}</pre>
      </div>
      <textarea id={id} rows={18} className="lift-plan" spellCheck={false} maxLength={PLAN_MAX.chars} aria-describedby={`${id}-h`} value={value} onChange={onChange} />
      {value.trim() && <PlanView plan={value} pages={pages} open />}
    </div>
  );
}

/** Every week of a plan as members see it, what the app can't read, and the exercises members would find no page for. */
function PlanView({ plan, pages, open = false }: { plan: string; pages: StaffFitnessItem[]; open?: boolean }) {
  const { weeks, problems } = useMemo(() => readPlan(plan), [plan]);
  const missing = useMemo(() => withoutPage(weeks, pages), [weeks, pages]);
  const [n, setN] = useState(0), week: PlanWeek | undefined = weeks[Math.min(n, weeks.length - 1)];
  return (
    <div className="lift-look">
      {problems.length > 0 && <div className="notice-plain"><p className="dp-tight">The app can&rsquo;t read all of it yet:</p><ul className="plain-list">{problems.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {problems.length === 0 && missing.length > 0 && <p className="notice-plain">Members can&rsquo;t open an explanation or a video for {missing.length === 1 ? "this one" : `these ${missing.length}`} yet: {missing.join(", ")}. Add or show {missing.length === 1 ? "its page" : "their pages"} under Exercises, or add the name to a page that fits.</p>}
      {week && week.days.length > 0 && (
        <details open={open || undefined}>
          <summary>The tables</summary>
          <div className="quick" role="group" aria-label="Choose a week">{weeks.map((_, k) => <button key={k} type="button" className="chip" aria-pressed={week === weeks[k]} onClick={() => setN(k)}><span className="sr-only">Week </span>{k + 1}</button>)}</div>
          {week.days.map((d, k) => <div key={k} className="lift-block"><p className="fit-sub">Day {k + 1}: {d.name}</p><DayTable day={d} caption={`Day ${k + 1}: ${d.name}`} /></div>)}
        </details>
      )}
    </div>
  );
}

// ── logs members share ───────────────────────────────────────────────────────

const CHANGE = { quiet: `Nothing logged for ${QUIET_DAYS} days or more`, less: "Much less last week than usual" } as const;

function Shared() {
  const { data: d, err, retry } = useData(getShared, "fitness-shared", { text: sharedError });
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const changed = d.people.filter((p) => p.change), rest = d.people.filter((p) => !p.change);
  const rows = (list: SharedLog[]) => <ul className="sent">{list.map((p) => <li key={p.id}><Person p={p} /></li>)}</ul>;
  return (
    <>
      <p className="notice-plain">Only members who turned sharing on are here, from the day they did. You see days and minutes, never their notes or what they did. Each time you open this page, the activity log records that you looked.</p>
      <Section id="fit-changed" title="Weeks that changed" count={changed.length} hint="A quiet log can mean a busy week, a lost phone or nothing at all. It’s a reason to say hello, not a sign of how someone is.">
        {changed.length === 0 ? <p className="empty">Nobody right now.</p> : rows(changed)}
      </Section>
      <Section id="fit-rest" title="Everyone else who shares" count={rest.length}>
        {rest.length === 0 ? <p className="empty">Nobody else shares their log yet.</p> : <FirstRows rows={rest} what="people">{rows}</FirstRows>}
      </Section>
    </>
  );
}

function Person({ p }: { p: SharedLog }) {
  const [now, last] = p.weeks, most = Math.max(60, ...p.weeks.map((w) => w.minutes));
  return (
    <>
      <p className="sent-head"><strong><PersonLink id={p.id} name={p.name} /></strong>{p.change && <span className="tag">{CHANGE[p.change]}</span>}</p>
      <p className="sent-meta">
        This week {minutesText(now?.minutes ?? 0)}{last && <> · last week {minutesText(last.minutes)}</>} · {p.lastOn ? `last logged ${shortDate(p.lastOn)}` : "nothing logged yet"} · shares since {shortDate(p.since)}
      </p>
      <details className="more">
        <summary>Week by week<span className="sr-only"> for {p.name}</span></summary>
        <table className="dtable weeks fit-weeks">
          <caption className="sr-only">{p.name}: minutes and days in each of the last {SHARED_WEEKS} weeks they shared</caption>
          <thead><tr><th scope="col">Week of</th><th scope="col">Minutes</th><th scope="col">Days</th></tr></thead>
          <tbody>
            {p.weeks.map((w) => (
              <tr key={w.start}>
                <td data-label="Week of">{shortDate(w.start)}</td>
                <td data-label="Minutes"><span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.minutes / most) * 100)}%` }} /></span>{minutesText(w.minutes)}</td>
                <td data-label="Days">{daysText(w.days)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
