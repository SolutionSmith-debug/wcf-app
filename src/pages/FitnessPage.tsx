import "../styles/events.css";
import "../styles/donor-pages.css";
import "../styles/fitness.css";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FirstRows } from "../components/FirstRows";
import { FitnessCard } from "../components/FitnessCard";
import { PersonLink, Section } from "../components/Section";
import { oneLine } from "../lib/donor-pages";
import {
  EFFORTS, GOAL_TYPES, ITEM_MAX, QUIET_DAYS, SHARED_WEEKS, daysText, itemProblems,
  type Effort, type FitnessKind, type FitnessWords, type GoalType, type SharedLog, type StaffFitnessItem,
} from "../lib/fitness";
import { fitnessError, getItems, getShared, saveItem, sharedError, turnItem } from "../lib/fitness-api";
import { etTime, shortDate, todayEt, yesClass } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { minutesText } from "../lib/practice";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

type Tab = { key: FitnessKind | "shared"; href: string; label: string };
const SHARED: Tab = { key: "shared", href: "/fitness?tab=shared", label: "Shared logs" };
const WRITTEN: Tab[] = [
  { key: "Workout", href: "/fitness?tab=workouts", label: "Workouts" }, { key: "Challenge", href: "/fitness?tab=challenges", label: "Challenges" },
  { key: "Recipe", href: "/fitness?tab=recipes", label: "Recipes" },
];

/**
 * Member fitness (staff; Seth and A.J., Dec 23 2026): any admin writes the workouts, challenges and recipes members see.
 * Shared logs are for the Shared workout logs role only, and show days and minutes of members who turned sharing on.
 * Whoever holds that role gets Shared logs first and opens on it (Seth, Dec 23 2026); for everyone else it stays last.
 */
export function FitnessPage({ tab: asked }: { tab: FitnessKind | "shared" | "first" }) {
  const tabs = useMyTrack().roles.includes("WCF_Fitness_Viewer") ? [SHARED, ...WRITTEN] : [...WRITTEN, SHARED];
  const tab = asked === "first" ? tabs[0]!.key : asked;
  return (
    <>
      <div className="page-head">
        <h1>Member fitness</h1>
        <p className="fresh">The workouts, challenges and recipes on the member&rsquo;s Fitness page.</p>
      </div>
      <nav className="vtabs" aria-label="Member fitness">
        {tabs.map((t) => <a key={t.key} href={t.href} onClick={onLink} aria-current={t.key === tab ? "page" : undefined}>{t.label}</a>)}
      </nav>
      {tab === "shared" ? <Shared /> : <Items key={tab} kind={tab} />}
    </>
  );
}

// ── workouts, challenges and recipes ─────────────────────────────────────────

const NEW = "new";
type Msg = { ok: boolean; text: string } | null;

function Items({ kind }: { kind: FitnessKind }) {
  const { data: d, err, reload } = useData(getItems, "fitness-items", { keep: true, text: fitnessError });
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const one = kind.toLowerCase();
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
  if (!d) return err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>;
  const mine = d.items.filter((i) => i.kind === kind), live = mine.filter((i) => i.shown), drafts = mine.filter((i) => !i.shown);
  const editing = mine.find((i) => i.id === edit) ?? null, form = edit === NEW || editing !== null;
  const open = (id: string) => { setMsg(null); setEdit(id); };
  const save = async (i: StaffFitnessItem | null, v: FitnessWords) => {
    const bad = await run(() => saveItem(i, v), i?.shown ? "Saved. Members see the change now." : `Saved. Members don't see it until you show it.`);
    if (!bad) setEdit(null);
    return bad;
  };
  const rows = (list: StaffFitnessItem[]) => (
    <FirstRows rows={list} what={`${one}s`}>
      {(shown) => <ul className="dp-list">{shown.map((i) => <li key={i.id}><Item i={i} busy={busy} run={run} onEdit={() => open(i.id)} /></li>)}</ul>}
    </FirstRows>
  );
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      {!form && <Said msg={msg} />}
      {form
        ? <ItemForm key={edit} kind={kind} i={editing} activities={d.activities} onSave={save} onCancel={() => setEdit(null)} />
        : <button type="button" className="btn-red" onClick={() => open(NEW)}>Add a {one}</button>}
      <Section id="fit-live" title="Members see these" count={live.length}>
        {live.length === 0 ? <p className="empty">Nothing yet.</p> : rows(live)}
      </Section>
      <Section id="fit-drafts" title="Not shown" count={drafts.length} hint="Drafts, and ones you hid.">
        {drafts.length === 0 ? <p className="empty">Nothing here.</p> : rows(drafts)}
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

function Item({ i, busy, run, onEdit }: { i: StaffFitnessItem; busy: boolean; run: (work: () => Promise<unknown>, done: string) => Promise<string | null>; onEdit: () => void }) {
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
        {i.kind === "Challenge" ? `${shortDate(i.starts)} to ${shortDate(i.ends)}` : `${i.minutes} minutes${i.activity ? `, ${i.activity}` : ""}`}
        {i.shown && i.shownOn && <>. Shown{i.shownBy && ` by ${i.shownBy}`}, {etTime(i.shownOn)}</>}
        {i.used && (i.kind === "Challenge" ? ". Someone has joined, so its goal and dates are locked" : i.kind === "Workout" ? ". Someone has logged it" : "")}
      </p>
      <details className="dp-preview" open={ask === "show" || undefined}>
        <summary>See it as members do<span className="sr-only">: {i.title}</span></summary>
        <FitnessCard item={i} level={4} />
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

function ItemForm({ kind, i, activities, onSave, onCancel }: {
  kind: FitnessKind; i: StaffFitnessItem | null; activities: string[]; onSave: (i: StaffFitnessItem | null, v: FitnessWords) => Promise<string | null>; onCancel: () => void;
}) {
  const id = useId(), f = (n: string) => `${id}-${n}`;
  const [v, setV] = useState({
    title: i?.title ?? "", about: i?.about ?? "", activity: i?.activity ?? "", minutes: typed(i?.minutes), level: i?.level ?? "", needs: (i?.needs ?? []).join("\n"), steps: (i?.steps ?? []).join("\n"),
    serves: typed(i?.serves), goalType: i?.goalType ?? "Days", goal: typed(i?.goal), starts: i?.starts ?? "", ends: i?.ends ?? "",
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const [opened] = useState(i?.version), [problems, setProblems] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const top = useRef<HTMLHeadingElement>(null), bad = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus(), []);
  useEffect(() => { if (problems.length) bad.current?.focus(); }, [problems]);
  const c = kind === "Challenge", w = kind === "Workout", r = kind === "Recipe", locked = c && i?.used === true;
  const count = (s: string) => (/^\d{1,6}$/.test(s.replace(/,/g, "").trim()) ? Number(s.replace(/,/g, "")) : null);
  const rows = (s: string) => s.split("\n").map(oneLine).filter(Boolean);
  const read: FitnessWords = {
    kind, title: oneLine(v.title), about: oneLine(v.about), activity: r ? null : v.activity || null, minutes: c ? null : count(v.minutes), level: w ? (v.level as Effort) || null : null,
    needs: c ? [] : rows(v.needs), steps: c ? [] : rows(v.steps), serves: r ? count(v.serves) : null,
    goalType: c ? (v.goalType as GoalType) : null, goal: c ? count(v.goal) : null, starts: c ? v.starts || null : null, ends: c ? v.ends || null : null,
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = itemProblems(read);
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
  const area = (k: "needs" | "steps", label: string, hint: string) => (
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
        {!r && (
          <div className="field">
            <label htmlFor={f("a")}>{c ? "Which workouts count" : "Kind of workout"}</label>
            <select id={f("a")} disabled={locked} value={v.activity} onChange={set("activity")}>
              <option value="">{c ? "Any workout" : "Choose one"}</option>
              {[...new Set([...activities, ...(i?.activity ? [i.activity] : [])])].map((x) => <option key={x}>{x}</option>)}
            </select>
          </div>
        )}
        {w && (
          <div className="fit-pair">
            {box("minutes", "Minutes")}
            <div className="field"><label htmlFor={f("l")}>How hard</label><select id={f("l")} value={v.level} onChange={set("level")}><option value="">Choose one</option>{EFFORTS.map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>
        )}
        {r && <div className="fit-pair">{box("minutes", "Minutes to make")}{box("serves", "People it feeds")}</div>}
        {!c && area("needs", r ? "Ingredients" : "What they need", `One on each line.${w ? " Leave it empty if they need nothing." : ""}`)}
        {!c && area("steps", "Steps", "One on each line. The app numbers them.")}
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

// ── logs members share ───────────────────────────────────────────────────────

const CHANGE = { quiet: `Nothing logged for ${QUIET_DAYS} days or more`, less: "Much less last week than usual" } as const;

function Shared() {
  const { data: d, err } = useData(getShared, "fitness-shared", { text: sharedError });
  if (!d) return err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>;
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
