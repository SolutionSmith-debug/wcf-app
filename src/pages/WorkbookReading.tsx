import { useId, useState, type FormEvent } from "react";
import { Filter } from "../components/Filter";
import { ReadWords } from "../components/ReadBlocks";
import { Section } from "../components/Section";
import { readParts } from "../lib/plain-text";
import { useData } from "../lib/useData";
import { WORKBOOK_MAX, lessonsOf, partProblems, type PartWords, type StaffLesson, type StaffPart, type StaffReading } from "../lib/workbook";
import { getReading, removePart, savePart, turnParts, workbookError } from "../lib/workbook-api";
import { Done, Waiting, useChange } from "./WorkbookParts";

const placeName = (week: number | null): string => (week === null ? "Whole program" : `Week ${week}`);
type OnDone = (all: StaffReading, text: string) => void;

/**
 * What the class workbook has to read, a week at a time, in the order members see it (Seth, Dec 29 2026: a reference guide for people who
 * finished). Members see a part once an admin shows it. The Check-in page's short lessons stand among them, to read here only.
 */
export function ReadingTab() {
  const { data, err, retry } = useData(getReading, "workbook-reading", { text: workbookError });
  const [now, setNow] = useState<StaffReading | null>(null);
  const [week, setWeek] = useState<number | null>(1);
  const [done, setDone] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const onMoved = (why: string) => { setDone(null); setMoved(why); setNow(null); retry?.(); };
  const { busy, run, problem } = useChange(onMoved);
  const d = now ?? data;
  if (!d) return <Waiting err={err} retry={retry} />;
  const parts = d.parts.filter((p) => p.week === week), hidden = parts.filter((p) => !p.shown), shown = parts.filter((p) => p.shown), place = placeName(week);
  const rows = [...parts, ...d.lessons.filter((l) => l.week === week)].sort((a, b) => a.order - b.order);
  const onDone: OnDone = (all, text) => { setNow(all); setMoved(null); setDone(text); setAdding(false); };
  const turn = (which: StaffPart[], to: "show" | "hide") => void run(async () => onDone(await turnParts(which, to), to === "show" ? `Members can read ${which.length === 1 ? "it" : `these ${which.length} parts`} now.` : `Hidden from members. ${which.length === 1 ? "It is" : "They are"} still here.`));
  return (
    <>
      <p className="hint">What each week teaches, for members to read during the class and to come back to after they finish. A new part stays hidden until {d.admin ? "you show it" : "an admin shows it"}.</p>
      <Filter label="Where">
        {[...lessonsOf("class"), null].map((w) => <button key={w ?? "all"} type="button" className="chip" aria-pressed={week === w} onClick={() => { setWeek(w); setAdding(false); setDone(null); }}>{placeName(w)}</button>)}
      </Filter>
      <Done text={done} />
      {moved && <p className="error" role="alert">{moved}</p>}
      {problem}
      {adding && <Section id="wb-part-new" title="New part"><PartForm p={null} week={week} onDone={onDone} onCancel={() => setAdding(false)} /></Section>}
      {d.admin && !adding && (
        <div className="row-actions book-add">
          {hidden.length > 0 && <button type="button" className="btn-line" disabled={busy} onClick={() => turn(hidden, "show")}>Show {hidden.length === 1 ? "the hidden one" : `the ${hidden.length} hidden ones`} to members</button>}
          {shown.length > 1 && <button type="button" className="btn-line" disabled={busy} onClick={() => turn(shown, "hide")}>Hide all {shown.length}</button>}
          <button type="button" className="btn-line" onClick={() => { setDone(null); setAdding(true); }}>Add a part</button>
        </div>
      )}
      {rows.length === 0 ? <p className="notice-plain">Nothing to read here yet.</p> : (
        <Section id="wb-reading" title={place} count={rows.length}>
          <ul className="book-list">
            {rows.map((r) => ("id" in r ? <PartRow key={`${r.id}-${r.version}`} p={r} admin={d.admin} onDone={onDone} onMoved={onMoved} onTurn={(to) => turn([r], to)} waiting={busy} /> : <LessonRow key={r.key} l={r} />))}
          </ul>
        </Section>
      )}
    </>
  );
}

function Preview({ title, body }: { title: string; body: string }) {
  return <details><summary>Read it<span className="sr-only">: {title}</span></summary><div className="wb-read"><ReadWords parts={readParts(body)} /></div></details>;
}
const When = ({ when }: { when: string | null }) => (when ? <p className="book-text book-help">For when {when}</p> : null);

/** A short lesson from the Check-in page: its words are approved one at a time and changed only in Salesforce. */
function LessonRow({ l }: { l: StaffLesson }) {
  return (
    <li className="book-entry">
      <p className="book-meta"><strong>Shown</strong><span>A lesson from the Check-in page, changed only in Salesforce</span></p>
      <h3 className="book-q">{l.title}</h3>
      <When when={l.when} />
      <Preview title={l.title} body={l.body} />
    </li>
  );
}

function PartRow({ p, admin, waiting, onTurn, onDone, onMoved }: { p: StaffPart; admin: boolean; waiting: boolean; onTurn: (to: "show" | "hide") => void; onDone: OnDone; onMoved: (why: string) => void }) {
  const [doing, setDoing] = useState<"edit" | "remove" | null>(null);
  const { busy, run, problem } = useChange(onMoved);
  const name = <span className="sr-only">: {p.title}</span>, off = busy || waiting;
  if (doing === "edit") return <li className="book-entry"><PartForm p={p} week={p.week} onDone={onDone} onMoved={onMoved} onCancel={() => setDoing(null)} /></li>;
  return (
    <li className="book-entry">
      <p className="book-meta"><strong>{p.shown ? "Shown" : "Hidden"}</strong></p>
      <h3 className="book-q">{p.title}</h3>
      <When when={p.when} />
      <Preview title={p.title} body={p.body} />
      {problem}
      {admin && (doing === "remove" ? (
        <div className="row-actions">
          <button type="button" className="btn-stop" disabled={off} onClick={() => void run(async () => onDone(await removePart(p), "Deleted."))}>Delete it</button>
          <button type="button" className="link-btn" onClick={() => setDoing(null)}>Keep it</button>
        </div>
      ) : (
        <div className="row-actions">
          <button type="button" className="btn-line" disabled={off} onClick={() => onTurn(p.shown ? "hide" : "show")}>{p.shown ? "Hide" : "Show to members"}{name}</button>
          <button type="button" className="link-btn" disabled={off} onClick={() => setDoing("edit")}>Change{name}</button>
          {!p.shown && <button type="button" className="link-btn" disabled={off} onClick={() => setDoing("remove")}>Delete{name}</button>}
        </div>
      ))}
    </li>
  );
}

/** What each mark is for, as it is typed. */
const MARKS: [string, string][] = [
  ["## A heading", "Starts a new heading."],
  ["- one thing", "A list. Each line is one thing in it."],
  ["1. first step", "Numbered steps."],
  ["| It is | It isn’t |", "A table. The first line is its headings, and each line after it is one row."],
  ["[loop]", "On a line of its own, it draws the list after it as steps that go round again."],
  ["[flow]", "The same, but one after another."],
];

function PartForm({ p, week, onDone, onMoved, onCancel }: { p: StaffPart | null; week: number | null; onDone: OnDone; onMoved?: (why: string) => void; onCancel: () => void }) {
  const [v, setV] = useState<PartWords>(() => (p ? { week: p.week, title: p.title, when: p.when, body: p.body, order: p.order } : { week, title: "", when: null, body: "", order: 100 }));
  const { busy, run, problem } = useChange(onMoved);
  const [tried, setTried] = useState(false);
  const id = useId(), read = readParts(v.body), wrong = partProblems(v, read);
  const set = (x: Partial<PartWords>) => setV((was) => ({ ...was, ...x }));
  const save = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!wrong.length) void run(async () => onDone(await savePart(p, v), p ? "Saved." : "Added. Members see it once you show it."));
  };
  return (
    <form className="book-box" onSubmit={save}>
      <div className="field">
        <label htmlFor={`${id}-w`}>Where it shows</label>
        <select id={`${id}-w`} value={v.week ?? ""} onChange={(e) => set({ week: e.target.value === "" ? null : Number(e.target.value) })}>
          {lessonsOf("class").map((n) => <option key={n} value={n}>Week {n}</option>)}
          <option value="">Whole program, on the front page</option>
        </select>
      </div>
      <div className="field"><label htmlFor={`${id}-t`}>Title</label><input id={`${id}-t`} value={v.title} maxLength={WORKBOOK_MAX.title} onChange={(e) => set({ title: e.target.value })} /></div>
      <div className="field"><label htmlFor={`${id}-u`}>When to use it (optional)</label><input id={`${id}-u`} value={v.when ?? ""} maxLength={WORKBOOK_MAX.when} aria-describedby={`${id}-uh`} onChange={(e) => set({ when: e.target.value || null })} /><p className="hint" id={`${id}-uh`}>Finish the sentence &ldquo;When &hellip;&rdquo; It also puts this part on the front page, under Find what fits right now.</p></div>
      <div className="field"><label htmlFor={`${id}-b`}>Text</label><textarea id={`${id}-b`} rows={14} value={v.body} maxLength={WORKBOOK_MAX.body} onChange={(e) => set({ body: e.target.value })} /></div>
      <details>
        <summary>Headings, lists, steps and tables</summary>
        <dl className="wb-marks">{MARKS.map(([mark, what]) => <div key={mark}><dt><code>{mark}</code></dt><dd>{what}</dd></div>)}</dl>
      </details>
      <div className="field"><label htmlFor={`${id}-o`}>Place in the list</label><input id={`${id}-o`} type="number" min={1} max={999} value={Number.isNaN(v.order) ? "" : v.order} onChange={(e) => set({ order: e.target.valueAsNumber })} /></div>
      {read.length > 0 && <div className="wb-preview" role="group" aria-label="How members see it"><p className="book-topic">How members see it</p><div className="wb-read"><ReadWords parts={read} /></div></div>}
      {tried && wrong.length > 0 && <div className="error" role="alert">{wrong.map((w) => <p key={w}>{w}</p>)}</div>}
      {problem}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
