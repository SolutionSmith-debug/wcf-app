import { Fragment, useState, type ReactNode } from "react";
import { plural } from "../lib/development-api";
import { ago, shortDate } from "../lib/format";
import {
  HEAT_WORDS, NOTE_MAX, ROAD, STATE_WORDS, decisionLate, itemHref, milestoneState, postLate, relationHeat, relationScore, waitsOn,
  type RoadDetail, type RoadField, type RoadItem, type RoadKind,
} from "../lib/roadmap";
import { roadApi, roadErrorText } from "../lib/roadmap-api";
import { onLink } from "../lib/router";
import { FirstRows } from "./FirstRows";
import { OpForm, type Field } from "./OpForm";

// The pieces the executive roadmap's tabs and one line's page share: how a line looks in a list, and the form that updates it.

/** What a list knows besides its own rows. */
export interface RoadCtx { today: string; all: RoadItem[] }

/** Words other lines already have in a box, so the same workstream or lead is spelled one way. */
const known = (kind: RoadKind, key: string, all: RoadItem[]): string[] =>
  ["lane", "lead", "type", "priority", "tone", "access"].includes(key)
    ? [...new Set(all.flatMap((x) => (key === "lane" || key === "lead" || x.kind === kind ? x.values[key] ?? [] : [])))].sort((a, b) => a.localeCompare(b)).slice(0, 60) : [];

/** The boxes for these fields, or for all of them. */
export function roadFields(kind: RoadKind, all: RoadItem[], pick: (f: RoadField) => boolean = () => true): Field[] {
  return ROAD[kind].fields.filter(pick).map((f): Field => {
    const base = { name: f.key, label: f.label, hint: f.hint, required: f.required };
    if (f.type === "area") return { ...base, kind: "area", max: f.max, rows: f.key === "caption" ? 6 : 3 };
    if (f.type === "date") return { ...base, kind: "date" };
    if (f.type === "pick" || f.type === "score") return { ...base, kind: "select", options: f.options! };
    return { ...base, kind: f.type === "link" ? "url" : f.type === "email" ? "email" : "text", max: f.max, list: known(kind, f.key, all) };
  });
}
export const NOTE: Field = { name: "note", label: "What happened", kind: "area", max: NOTE_MAX, rows: 2, hint: "It's kept in this line's history, with your name and the time." };

/** The few boxes that change as work goes on. */
export function UpdateForm({ r, all, onDone }: { r: RoadItem; all: RoadItem[]; onDone: (d: RoadDetail) => void }) {
  return (
    <>
      {r.kind === "milestone" && <p className="hint">Complete counts only with the day it was done, a link to the proof, and the day someone checked it. Until then it shows as &ldquo;Needs proof&rdquo;.</p>}
      <OpForm key={r.seen} fields={[...roadFields(r.kind, all, (f) => ROAD[r.kind].quick.includes(f.key)), NOTE]} initial={r.values} changedOnly submit="Save" red text={(e) => roadErrorText(e, r.kind)} onDone={onDone}
        run={({ note, ...values }) => roadApi.save({ id: r.id, kind: r.kind, code: null, values: values as RoadItem["values"], note: (note as string | undefined) ?? null, seen: r.seen })} />
    </>
  );
}

// ── how a line stands ────────────────────────────────────────────────────────

/** Where a line stands, in a word: the color never says it alone. */
export function Stands({ r, today }: { r: RoadItem; today: string }) {
  const v = r.values;
  if (r.kind === "milestone") {
    const s = milestoneState(v, today);
    return <span className={s === "late" ? "tag-overdue" : s === "blocked" || s === "decision" || s === "proof" ? "tag tag-miss" : "tag"}>{s === "watch" && v.status ? v.status : STATE_WORDS[s]}</span>;
  }
  if (r.kind === "relationship") { const h = relationHeat(v, today); return <span className={h === "now" || h === "expired" ? "tag tag-miss" : "tag"}>{HEAT_WORDS[h]}</span>; }
  if (r.kind === "post") { const late = postLate(v, today); return <>{v.status && <span className="tag">{v.status}</span>}{late && <span className="tag-overdue">{late}</span>}</>; }
  if (r.kind === "decision") return <>{v.status && <span className={v.status === "Open" ? "tag tag-miss" : "tag"}>{v.status}</span>}{decisionLate(v, today) && <span className="tag-overdue">Review date passed</span>}</>;
  if (r.kind === "signal") return <>{v.priority && <span className={v.priority === "Time-sensitive" ? "tag tag-miss" : "tag"}>{v.priority}</span>}</>;
  return null;
}
/** What a milestone still waits on. */
export function Waits({ r, ctx }: { r: RoadItem; ctx: RoadCtx }) {
  const w = waitsOn(r.values, ctx.all, ctx.today);
  const codes = (say: string, all: string[]) => all.length > 0 && <span className="road-sub">{say} {all.map((c, i) => <span key={c} className="road-code">{c}{i < all.length - 1 && ", "}</span>)}</span>;
  return <>{codes("Waits on", w.open)}{codes("Not on the roadmap:", w.unknown)}</>;
}
const days = (day: string, today: string): number => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
export function Day({ day, today, plain }: { day: string | null | undefined; today: string; plain?: boolean }) {
  if (!day) return <None>No date</None>;
  const n = days(day, today);
  return <><span className="road-day">{shortDate(day)}</span>{!plain && <span className="road-sub">{n === 0 ? "Today" : n < 0 ? `${plural(-n, "day")} ago` : `In ${plural(n, "day")}`}</span>}</>;
}
const None = ({ children }: { children?: ReactNode }) => <span className="muted">{children ?? "None noted"}</span>;
/** The start of a long text. The whole of it is on the line's own page. */
export function short(s: string | null | undefined, most = 150): string | null {
  if (!s) return null;
  const one = s.replace(/\s+/g, " ");
  return one.length <= most ? one : `${one.slice(0, most).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "")}…`;
}

// ── the lists ────────────────────────────────────────────────────────────────

interface Col { head: string; cell: (r: RoadItem, c: RoadCtx) => ReactNode; wide?: true }
/** A web or email address has nowhere to break, so only a cell with a word that long may break one. */
const words = (head: string, key: string, wide?: true): Col => ({ head, wide, cell: (r) => { const t = short(r.values[key]); return t ? /\S{24,}/.test(t) ? <span className="road-any">{t}</span> : t : <None />; } });
const ID: Col = { head: "ID", cell: (r) => <a className="link-btn road-id" href={itemHref(r.id)} onClick={onLink}>{r.code}<span className="sr-only">: {r.values.title}</span></a> };
const opens = (head: string): Col => ({ head, wide: true, cell: (r) => <a className="go" href={itemHref(r.id)} onClick={onLink}>{r.values.title}</a> });
const named = (head: string, under?: (r: RoadItem, c: RoadCtx) => ReactNode): Col => ({ head, wide: true, cell: (r, c) => <><strong>{r.values.title}</strong>{under?.(r, c)}</> });
const sub = (s: string | null | undefined) => (s ? <span className="road-sub">{s}</span> : null);
const stands: Col = { head: "Standing", cell: (r, c) => <span className="road-tags"><Stands r={r} today={c.today} /></span> };

const COLS: Record<RoadKind, Col[]> = {
  milestone: [ID, named("What gets delivered", (r) => sub(r.values.lane)), { head: "Standing", cell: (r, c) => <><Stands r={r} today={c.today} /><Waits r={r} ctx={c} /></> },
    { head: "Target date", cell: (r, c) => <Day day={r.values.due} today={c.today} plain={["done", "closed"].includes(milestoneState(r.values, c.today))} /> }, words("Lead", "lead"), words("Next action", "next", true)],
  decision: [ID, named("Decision needed", (r) => sub(short(r.values.outcome))), stands, { head: "Review by", cell: (r, c) => <Day day={r.values.due} today={c.today} plain={r.values.status !== "Open"} /> }, words("Who decides", "lead"), words("Milestones", "milestones")],
  measure: [opens("Measure"), ...["q1", "q2", "q3", "q4"].map((q) => ({ head: q.toUpperCase(), cell: (r: RoadItem) => r.values[q] ?? <None /> })), { head: "Year", cell: (r) => (r.values.target ? <strong>{r.values.target}</strong> : <None />) },
    { head: "Verified so far", cell: (r) => (r.values.actual ? <strong>{r.values.actual}</strong> : <None>Nothing verified yet</None>) }],
  project: [ID, named("Project"), words("Lead", "lead"), words("Where it stands", "progress", true), words("What comes next", "next", true)],
  review: [{ head: "Review", cell: (r) => <a className="go" href={itemHref(r.id)} onClick={onLink}>{r.values.title}{r.values.due && <span className="sr-only">, {shortDate(r.values.due)}</span>}</a> }, { head: "When", cell: (r, c) => <Day day={r.values.due} today={c.today} /> }, words("What leadership decided", "decisions", true), words("Follow-up", "followup", true)],
  post: [ID, { head: "Goes out", cell: (r, c) => <Day day={r.values.due} today={c.today} plain={r.values.status === "Published"} /> }, named("Day or campaign", (r) => sub(short(r.values.caption, 110))), stands, words("Who it is for", "lane"), words("Who makes it", "lead")],
  relationship: [opens("Relationship"), stands, { head: "Score", cell: (r) => relationScore(r.values) ?? <None>Not scored</None> }, words("Gate", "gate"), words("Next step", "next", true), { head: "Look again", cell: (r, c) => <Day day={r.values.due} today={c.today} /> }],
  signal: [opens("About"), words("Kind", "type"), stands, words("What happened", "finding", true), words("What to do", "move", true), { head: "Checked", cell: (r, c) => <Day day={r.values.checked} today={c.today} plain /> }],
  contact: [opens("Organization"), words("Contact", "person"), words("Kind", "type"), words("Priority", "priority"), { head: "Last in touch", cell: (r, c) => <Day day={r.values.latest} today={c.today} plain /> }, words("Next step", "next", true)],
  guide: [opens("About"), { head: "Rule or link", wide: true, cell: (r) => <>{r.values.text && <span className="road-words">{r.values.text}</span>}{r.values.sourceLink && <Out href={r.values.sourceLink}>Open the file</Out>}</> }],
};

/** A link that leaves the app. */
export const Out = ({ href, children }: { href: string; children: ReactNode }) => <a className="go" href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens in a new tab)</span></a>;

/** A list of one kind. Each line can be updated where it stands. */
export function RoadTable({ rows, ctx, caption, onSaved }: { rows: RoadItem[]; ctx: RoadCtx; caption: string; onSaved: (r: RoadItem) => void }) {
  const [open, setOpen] = useState<string | null>(null), [saved, setSaved] = useState<string | null>(null);
  if (!rows.length) return null;
  const cols = COLS[rows[0].kind];
  return (
    <div className="road-box">
      <table className="dtable road-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{cols.map((c) => <th key={c.head} scope="col">{c.head}</th>)}<th scope="col"><span className="sr-only">Update</span></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.id}>
              <tr>
                {cols.map((c) => <td key={c.head} data-label={c.head} className={c.wide && "road-wide"}>{c.cell(r, ctx)}</td>)}
                <td className="road-do">
                  <button id={`up-${r.id}`} type="button" className="link-btn" aria-expanded={open === r.id} onClick={() => { setOpen(open === r.id ? null : r.id); setSaved(null); }}>{open === r.id ? "Close" : "Update"}<span className="sr-only">: {r.values.title}</span></button>
                  {saved === r.id && <span className="road-saved" role="status">Saved</span>}
                </td>
              </tr>
              {open === r.id && (
                <tr className="road-edit"><td colSpan={cols.length + 1}><UpdateForm r={r} all={ctx.all} onDone={(d) => {
                  setOpen(null);
                  setSaved(r.id);
                  onSaved(d.item);
                  requestAnimationFrame(() => document.getElementById(`up-${r.id}`)?.focus({ preventScroll: true }));
                }} /></td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
/** What needs a look stands first and is never folded away. */
export function RoadLists({ now, rest, ctx, onSaved, what }: { now: RoadItem[]; rest: RoadItem[]; ctx: RoadCtx; onSaved: (r: RoadItem) => void; what: string }) {
  return (
    <>
      {now.length > 0 && <><h3>Needs a look ({now.length})</h3><RoadTable rows={now} ctx={ctx} onSaved={onSaved} caption={`${what} that need a look`} /></>}
      {rest.length > 0 && <>{now.length > 0 && <h3>The rest ({rest.length})</h3>}<FirstRows rows={rest} what={what}>{(some) => <RoadTable rows={some} ctx={ctx} onSaved={onSaved} caption={now.length ? `The other ${what}` : what} />}</FirstRows></>}
    </>
  );
}
export const changedWords = (on: string | null, by: string | null): string => (on ? `Last changed ${ago(on)}${by ? ` by ${by}` : ""}.` : "");
