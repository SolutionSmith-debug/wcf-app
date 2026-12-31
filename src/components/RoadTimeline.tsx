import { useMemo, useState, type CSSProperties } from "react";
import { shortDate } from "../lib/format";
import { itemHref, milestoneState, needsLook, type RoadItem, type RoadKind, type RoadList } from "../lib/roadmap";
import { QUARTERS, across, crosses, inView, lanesOf, quarterMonths, roadYear, yearMonths, type Bar, type Lane, type Months, type Quarter } from "../lib/roadmap-timeline";
import { onLink } from "../lib/router";
import { Filter } from "./Filter";
import { Stands, UpdateForm, Waits, type RoadCtx } from "./RoadmapParts";
import { Section } from "./Section";

const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ALSO: { kind: RoadKind; title: string; closed?: true }[] = [{ kind: "decision", title: "Decisions" }, { kind: "post", title: "Marketing calendar" }, { kind: "relationship", title: "Relationships", closed: true }];
const pct = (n: number): string => `${(n * 100).toFixed(3)}%`;

/** How a bar is drawn. The words beside it always say the same. */
function look(r: RoadItem, today: string): "late" | "done" | "moving" | "plan" {
  const v = r.values, s = r.kind === "milestone" ? milestoneState(v, today) : null;
  if (s === "late" || s === "blocked" || (r.kind !== "milestone" && needsLook(r, today))) return "late";
  if (s === "done" || ["Decided", "Closed", "Published"].includes(v.status ?? "")) return "done";
  return ["In progress", "Awaiting approval", "Complete", "In production", "Approved", "Scheduled", "Open"].includes(v.status ?? "") ? "moving" : "plan";
}

/** The year across the months: every milestone a bar in its workstream, and each can be changed where it stands. */
export function RoadTimeline({ d, onSaved }: { d: RoadList; onSaved: (r: RoadItem) => void }) {
  const [span, setSpan] = useState<"year" | Quarter>("year"), [also, setAlso] = useState<RoadKind[]>(["decision"]), [lead, setLead] = useState("");
  const year = useMemo(() => roadYear(d.items, d.today), [d]), can = ALSO.filter((a) => (!a.closed || d.leadership) && d.items.some((x) => x.kind === a.kind && !x.off));
  const all = useMemo(() => lanesOf(d.items, ALSO.filter((a) => also.includes(a.kind) && (!a.closed || d.leadership))), [d, also]);
  // A phone starts with the workstreams folded, except one that has something to look at.
  const [shut, setShut] = useState<string[]>(() => (window.innerWidth >= 760 ? [] : lanesOf(d.items, ALSO).filter((l) => !l.bars.some((b) => needsLook(b.r, d.today))).map((l) => l.key)));
  const months = span === "year" ? yearMonths(all.flatMap((l) => l.bars), year, d.today) : quarterMonths(year, span);
  const mine = (r: RoadItem) => !lead || r.values.lead === lead;
  const lanes = all.map((l) => ({ ...l, bars: l.bars.filter((b) => mine(b.r) && crosses(b, months)), undated: span === "year" ? l.undated.filter(mine) : [] })).filter((l) => l.bars.length > 0 || l.undated.length > 0);
  const leads = [...new Set(d.items.flatMap((x) => (x.off || !["milestone", ...also].includes(x.kind) ? [] : x.values.lead ?? [])))].sort((a, b) => a.localeCompare(b));
  const open = lanes.filter((l) => !shut.includes(l.key)), flip = (key: string) => setShut((x) => (x.includes(key) ? x.filter((k) => k !== key) : [...x, key]));
  const count = lanes.reduce((n, l) => n + l.bars.filter((b) => b.r.kind === "milestone").length, 0);
  if (!d.items.some((x) => x.kind === "milestone" && !x.off)) return <Section id="timeline" title={`${year} timeline`}><p className="empty">Nothing is here yet. Add the first milestone under Workflow.</p></Section>;
  return (
    <Section id="timeline" title={`${year} timeline`} count={count} hint="Each bar runs from the start of a milestone's quarter to its target date. Press Update to change the date or the status, and the bar moves.">
      <div className="rt-pick">
        <Filter label="Show" wrap>
          <button type="button" className="chip" aria-pressed={span === "year"} onClick={() => setSpan("year")}>Whole year</button>
          {QUARTERS.map((q) => <button key={q} type="button" className="chip" aria-pressed={span === q} onClick={() => setSpan(q)}>{q}</button>)}
        </Filter>
        {can.length > 0 && (
          <Filter label="Add to it" wrap>
            {can.map((a) => <button key={a.kind} type="button" className="chip" aria-pressed={also.includes(a.kind)} onClick={() => setAlso((x) => (x.includes(a.kind) ? x.filter((k) => k !== a.kind) : [...x, a.kind]))}>{a.title}</button>)}
          </Filter>
        )}
        {leads.length > 1 && <div className="field"><label htmlFor="rt-lead">Lead</label><select id="rt-lead" value={lead} onChange={(e) => setLead(e.target.value)}><option value="">Everyone</option>{leads.map((x) => <option key={x} value={x}>{x}</option>)}</select></div>}
      </div>
      <div className="rt-key">
        <ul aria-label="What the bars mean">
          {([["moving", "Under way"], ["plan", "Planned"], ["done", "Finished"], ["late", "Late or blocked"]] as const).map(([k, words]) => <li key={k}><span className={`rt-bar rt-${k}`} aria-hidden="true" />{words}</li>)}
          {months.includes(d.today.slice(0, 7)) && <li><span className="rt-now" aria-hidden="true" />Today</li>}
        </ul>
        {lanes.length > 1 && <button type="button" className="link-btn" onClick={() => setShut(open.length ? lanes.map((l) => l.key) : [])}>{open.length ? "Fold all" : "Open all"}</button>}
      </div>
      <div className="rt-box">
        <div className="rt" style={{ "--months": months.length } as CSSProperties}>
          <div className="rt-row rt-axis" aria-hidden="true"><span /><div className="rt-months">{months.map((m, i) => <span key={m}><b>{NAMES[Number(m.slice(5)) - 1][0]}<span>{NAMES[Number(m.slice(5)) - 1].slice(1)}</span></b>{(i === 0 || m.endsWith("-01")) && <small>{m.slice(0, 4)}</small>}</span>)}</div></div>
          {lanes.length === 0 && <p className="empty">Nothing is due then.</p>}
          {lanes.map((l) => <LaneRows key={l.key} l={l} months={months} shut={shut.includes(l.key)} flip={() => flip(l.key)} ctx={{ today: d.today, all: d.items }} onSaved={onSaved} />)}
        </div>
      </div>
    </Section>
  );
}

function LaneRows({ l, months, shut, flip, ctx, onSaved }: { l: Lane; months: Months; shut: boolean; flip: () => void; ctx: RoadCtx; onSaved: (r: RoadItem) => void }) {
  const [open, setOpen] = useState<string | null>(null), [saved, setSaved] = useState<string | null>(null), n = l.bars.length + l.undated.length, look = l.bars.filter((b) => needsLook(b.r, ctx.today)).length;
  return (
    <div className="rt-lane">
      <h3>
        <button type="button" className="cut rt-row rt-head" aria-expanded={!shut} onClick={flip}>
          <span className="rt-name"><span className="rt-turn" aria-hidden="true" /><span>{l.title} ({n})</span>{look > 0 && <span className="rt-look">{look} to look at</span>}</span>
          {shut && <Strip bars={l.bars} months={months} today={ctx.today} />}
        </button>
      </h3>
      {!shut && (
        <ul>
          {l.bars.map(({ r, ...b }) => (
            <li key={r.id}>
              <div className="rt-row">
                <div className="rt-say">
                  <a className="link-btn road-id" href={itemHref(r.id)} onClick={onLink}>{r.kind === "relationship" ? "Open" : r.code}<span className="sr-only">: {r.values.title}</span></a>
                  <div>
                    <strong>{r.values.title}</strong>
                    <p className="rt-more"><Stands r={r} today={ctx.today} /><span className={inView(b.to, months) ? "sr-only" : "rt-due"}>{shortDate(b.to)}</span>{r.values.lead && <span>{r.values.lead}</span>}{r.kind === "milestone" && <Waits r={r} ctx={ctx} />}</p>
                  </div>
                  <div className="rt-do">
                    <button id={`rt-${r.id}`} type="button" className="link-btn" aria-expanded={open === r.id} onClick={() => { setOpen(open === r.id ? null : r.id); setSaved(null); }}>{open === r.id ? "Close" : "Update"}<span className="sr-only">: {r.values.title}</span></button>
                    {saved === r.id && <span className="road-saved" role="status">Saved</span>}
                  </div>
                </div>
                <Track b={{ r, ...b }} months={months} today={ctx.today} />
              </div>
              {open === r.id && (
                <div className="road-edit rt-edit"><UpdateForm r={r} all={ctx.all} onDone={(x) => {
                  setOpen(null);
                  setSaved(r.id);
                  onSaved(x.item);
                  requestAnimationFrame(() => document.getElementById(`rt-${r.id}`)?.focus({ preventScroll: true }));
                }} /></div>
              )}
            </li>
          ))}
          {l.undated.length > 0 && <li className="rt-undated"><p>{l.undated.length === 1 ? "One has" : `${l.undated.length} have`} no date yet, so {l.undated.length === 1 ? "it isn't" : "they aren't"} on the timeline.</p></li>}
        </ul>
      )}
    </div>
  );
}

/** One line's bar. Everything it shows is in the words beside it, so a screen reader skips it. */
function Track({ b, months, today }: { b: Bar; months: Months; today: string }) {
  const end = across(b.to, months, true), start = b.from ? across(b.from, months) : end, how = look(b.r, today), here = inView(b.to, months);
  return (
    <span className="rt-track" aria-hidden="true">
      <Now months={months} today={today} />
      {b.from && <span className={`rt-bar rt-${how}`} style={{ left: pct(start), width: pct(end - start) }} />}
      {here && <><span className={`rt-end rt-${how}`} style={{ left: pct(end) }} /><span className="rt-date" style={{ left: pct(end) }}>{NAMES[Number(b.to.slice(5, 7)) - 1]} {Number(b.to.slice(8))}</span></>}
    </span>
  );
}
/** A folded workstream: a mark where something is due, with how many when it is more than one. Days too close to tell apart share a mark. */
function Strip({ bars, months, today }: { bars: Bar[]; months: Months; today: string }) {
  const marks: { at: number; here: string[] }[] = [];
  for (const b of bars.filter((x) => inView(x.to, months)).sort((x, y) => x.to.localeCompare(y.to))) {
    const at = across(b.to, months, true), last = marks.at(-1);
    if (last && at - last.at < 0.04) last.here.push(look(b.r, today));
    else marks.push({ at, here: [look(b.r, today)] });
  }
  return (
    <span className="rt-track" aria-hidden="true">
      <Now months={months} today={today} />
      {marks.map(({ at, here }) => {
        const left = pct(at), how = (["late", "moving", "plan", "done"] as const).find((k) => here.includes(k));
        return <span key={at}><span className={`rt-end rt-${how}`} style={{ left }} />{here.length > 1 && <span className="rt-date" style={{ left }}>{here.length}</span>}</span>;
      })}
    </span>
  );
}
const Now = ({ months, today }: { months: Months; today: string }) => (inView(today, months) ? <span className="rt-now" style={{ left: pct(across(today, months)) }} /> : null);
