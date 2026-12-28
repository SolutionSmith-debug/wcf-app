import { useEffect, useState, type ReactNode } from "react";
import {
  CHECK_MAX as MAX, DECISIONS, FINAL, ITEM_STATES, QUESTION_STATES, cantDecide, dayFrom, doneText, isDone, live, pick, rowOf, tally, undone,
  type CheckGate, type CheckPage, type CheckRow, type CheckSave, type Decision, type LiveItem, type LivePart, type Show,
} from "../../lib/event-checklist";
import { costTotal, largeBottom, type LargeEvent } from "../../lib/event-plan";
import { checkApi, planErrorText } from "../../lib/event-plan-api";
import { dueDate, fullDay, fullDays, money, monthDay, shortDate } from "../../lib/format";
import { onLink } from "../../lib/router";
import { saveOnce } from "../../lib/save-once";
import { useData } from "../../lib/useData";
import { Filter } from "../Filter";
import { LoadError } from "../LoadError";
import { OpForm, type Field } from "../OpForm";
import { Section } from "../Section";
import { Adder } from "./PlanParts";
import { useRun } from "./usePlan";
import "../../styles/event-checklist.css";

/** The checklist as it stands, and the ways to change it. */
interface List extends ReturnType<typeof live> {
  p: CheckPage; d: LargeEvent; busy: boolean;
  save: (s: CheckSave) => Promise<void>;
  tap: (s: CheckSave, said: string) => void;
  drop: (key: string) => void;
  leadName: (id: string) => string;
}
function useList(d: LargeEvent) {
  const id = d.large.id, { data, err, retry } = useData(() => checkApi.page(id), `check-${id}`, { text: planErrorText });
  const [p, setP] = useState<CheckPage | null>(null), { busy, run, status, clear } = useRun();
  useEffect(() => { setP(data); }, [data]);
  const put = (r: { rows: CheckRow[] }) => setP((x) => x && { ...x, rows: r.rows });
  const l: List | null = p && {
    p, d, busy, ...live(p, d.large), leadName: (x) => p.list.leads.find((f) => f.id === x)?.name ?? "",
    save: async (s) => { clear(); put(await checkApi.save(id, s)); },
    tap: (s, said) => void run(async () => put(await checkApi.save(id, s)), said),
    drop: (key) => void run(async () => put(await checkApi.remove(id, key)), "Taken off."),
  };
  return { l, status, wait: err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p> };
}

const StateTag = ({ s }: { s: string }) => <span className={s === "Blocked" || s === "Hold" ? "tag-overdue" : s === "At risk" || s === "Conditional" ? "tag tag-miss" : s === "Verified" || s === "Go" ? "tag ck-good" : "tag"}>{s}</span>;
/** "14 days before", the way the checklist counts. */
const daysText = (n: number): string => (n === 0 ? "on the day" : `${Math.abs(n)} ${Math.abs(n) === 1 ? "day" : "days"} ${n < 0 ? "before" : "after"}`);
const whose = (l: List, i: LiveItem): string => `${l.leadName(i.lead)}${i.also ? `, with ${l.leadName(i.also)}` : ""}`;
const savedText = (r: { by: string | null; doneOn: string | null }): string => [r.by && `saved by ${r.by}`, r.doneOn && shortDate(r.doneOn)].filter(Boolean).join(", ");

/** One line of a list, with a button that opens its form underneath. */
function Line({ label, what, children, form }: { label: string; what: string; children: ReactNode; form: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="ep-row ck-line">
      <div>{children}</div>
      <div className="ep-acts"><button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Cancel" : label}<span className="sr-only">: {what}</span></button></div>
      {open && <div className="ep-edit">{form(() => setOpen(false))}</div>}
    </li>
  );
}

// ── the tab ──────────────────────────────────────────────────────────────────

const SHOW: [Show, string][] = [["next", "Do next"], ["trouble", "Blocked or at risk"], ["late", "Late"], ["all", "Everything"]];
const NONE: Record<Show, string> = { next: "Nothing is due in the next two weeks.", trouble: "Nothing is blocked or at risk.", late: "Nothing is late.", all: "" };

/** Every item on WCF's event checklist for one large event (A.J. and Seth, Dec 28 2026). */
export function ChecklistTab({ d }: { d: LargeEvent }) {
  const { l, status, wait } = useList(d), [show, setShow] = useState<Show>("next"), [lead, setLead] = useState("");
  if (!l) return wait;
  const t = tally(l.items), now = rowOf(l.p.rows, "about", "about")?.note, seen = pick(l.items, show, lead, l.p.today);
  return (
    <>
      {status}
      <Section id="ck-now" title="Where it stands">
        <dl className="facts">
          <div><dt>Verified</dt><dd>{t.verified}<span className="ck-of"> of {t.all - t.off}</span></dd></div>
          <div><dt>Blocked</dt><dd>{t.blocked}</dd></div>
          <div><dt>At risk</dt><dd>{t.risk}</dd></div>
          <div><dt>Late</dt><dd>{t.late}</dd></div>
        </dl>
        {now && <p><strong>Decision needed now:</strong> {now}</p>}
        <p><a className="go" href={`/large-events/${d.large.id}/summary`} onClick={onLink}>Open the summary to print</a></p>
      </Section>
      <Gates l={l} />
      <Section id="ck-items" title="The items" hint="An item is verified only once something shows it's done: a signed page, a receipt, a list. A promise isn't enough.">
        <Filter label="Show" wrap>
          {SHOW.map(([k, label]) => <button key={k} type="button" className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>{label} ({pick(l.items, k, lead, l.p.today).length})</button>)}
        </Filter>
        <div className="field ck-whose">
          <label htmlFor="ck-lead">Whose work</label>
          <select id="ck-lead" value={lead} onChange={(e) => setLead(e.target.value)}>
            <option value="">Everyone&rsquo;s</option>
            {l.p.list.leads.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
        {show !== "all" && (seen.length ? <ul className="rows">{seen.map((i) => <Item key={i.id} l={l} i={i} />)}</ul> : <p className="empty">{NONE[show]}</p>)}
      </Section>
      {show === "all" && l.parts.map((s) => <Part key={s.id} l={l} s={s} lead={lead} />)}
      <Questions l={l} />
      <Leads l={l} />
      <Scores l={l} />
      <About l={l} />
      <p className="hint">Only staff with the event role see this. Leave health details and anything private about a participant out.</p>
    </>
  );
}

function Item({ l, i }: { l: List; i: LiveItem }) {
  const usual = i.days === null ? null : dayFrom(l.d.large, i.days), named = l.p.rows.find((r) => r.kind === "lead" && r.key === i.lead)?.person;
  const fields: Field[] = [
    { name: "status", label: "Where it stands", kind: "select", required: true, options: ITEM_STATES },
    { name: "words", label: "What shows it's done, or what's in the way", kind: "area", max: MAX.words, rows: 3, hint: "Needed for Verified and Not applicable: name the paper and where it is kept, or say why it isn't needed." },
    { name: "person", label: "Owner", kind: "text", max: MAX.person, hint: named ? `One person. Blank means ${named}, who leads ${l.leadName(i.lead)}.` : `One person. Blank means whoever leads ${l.leadName(i.lead)}.` },
    { name: "due", label: "Due", kind: "date", hint: usual ? `Blank goes back to ${dueDate(usual)}, ${daysText(i.days!)}.` : "This one is checked every week, so it needs no day." },
  ];
  return (
    <Line label="Update" what={i.name} form={(close) => (
      <OpForm fields={fields} initial={{ status: i.state, words: i.words, person: i.ownOwner, due: i.due }} submit="Save" text={planErrorText} onDone={close}
        run={(b) => l.save({ what: "task", key: i.id, ...b, due: b.due === usual ? null : b.due } as CheckSave)} />
    )}>
      <p className="ck-name"><strong>{i.name}</strong> {i.state !== "Not started" && <StateTag s={i.state} />} {i.late && <span className="tag-overdue">Late</span>}</p>
      <span className="row-meta">{[i.owner ?? "No owner yet", whose(l, i), i.due ? `due ${dueDate(i.due)}` : "every week"].join(" · ")}</span>
      <span className="row-meta">Shows it&rsquo;s done: {i.evidence}</span>
      {i.words && <p className="ck-words">{i.words}{isDone(i) && savedText(i) && <span className="muted"> ({savedText(i)})</span>}</p>}
    </Line>
  );
}

function Part({ l, s, lead }: { l: List; s: LivePart; lead: string }) {
  const mine = pick(s.items, "all", lead, l.p.today), t = tally(s.items);
  if (lead && mine.length === 0) return null;
  if (!s.used) {
    return (
      <Section id={`ck-${s.id}`} title={s.name} fold="Not used for this event">
        <p>{s.hint}</p>
        <button type="button" className="btn-line" disabled={l.busy} onClick={() => l.tap({ what: "section", key: s.id, status: "Used", words: s.words }, `${s.name} is part of this event's checklist now.`)}>Use this part</button>
      </Section>
    );
  }
  return (
    <Section id={`ck-${s.id}`} title={s.name} fold={[doneText(t), t.blocked && `${t.blocked} blocked`, t.late && `${t.late} late`].filter(Boolean).join(" · ")} hint={s.hint}>
      <ul className="rows">{mine.map((i) => <Item key={i.id} l={l} i={i} />)}</ul>
      <p><strong>Before this part is finished:</strong> {s.release}</p>
      {s.words && <p className="ck-words"><strong>Exception:</strong> {s.words}</p>}
      <Adder label={s.words ? "Change the exception" : "Note an exception"}>{(close) => (
        <OpForm fields={[{ name: "words", label: "Exception, or a decision this part needs", kind: "area", max: MAX.words, rows: 3 }]} initial={s} submit="Save" text={planErrorText} onDone={close} run={(b) => l.save({ what: "section", key: s.id, status: "Used", ...b } as CheckSave)} />
      )}</Adder>
      {s.optional && <p><button type="button" className="link-btn" disabled={l.busy} onClick={() => l.tap({ what: "section", key: s.id, status: "Not used", words: s.words }, `${s.name} is off. What was written in it is kept.`)}>This event doesn&rsquo;t need this part</button></p>}
    </Section>
  );
}

// ── go or no-go ──────────────────────────────────────────────────────────────

const decidedText = (r: CheckRow): string => [r.person, r.on && shortDate(r.on)].filter(Boolean).join(", ");
const span = (g: { opens: string; closes: string }) => (g.opens === g.closes ? shortDate(g.opens) : `${shortDate(g.opens)} to ${shortDate(g.closes)}`);
const WHOLE: Pick<CheckGate, "id" | "name" | "covers"> = { id: FINAL, name: "The whole event", covers: "The final decision, and later its closeout" };

function Gates({ l }: { l: List }) {
  return (
    <Section id="ck-gates" title="Go or no-go" hint="This writes down a decision someone made. It doesn't make one, and it doesn't approve any payment.">
      <ul className="rows">
        {l.gates.map((g) => <Gate key={g.id} l={l} g={g} items={g.items} row={g.row} when={span(g)} />)}
        <Gate l={l} g={WHOLE} items={l.items} row={rowOf(l.p.rows, "gate", FINAL)} when={null} />
      </ul>
    </Section>
  );
}
function Gate({ l, g, items, row, when }: { l: List; g: Pick<CheckGate, "id" | "name" | "covers">; items: LiveItem[]; row: CheckRow | null; when: string | null }) {
  const no = cantDecide(items, l.p.list.stops), t = tally(items), can = DECISIONS.filter((x) => !no.includes(x)), made = row?.status && row.status !== "Open" ? row : null;
  const fields: Field[] = [
    { name: "status", label: "Decision", kind: "select", required: true, options: can.map((x) => ({ value: x, label: CHOICE[x] })), hint: !no.length ? undefined : no.includes("Conditional") ? "A safety or legal item is blocked, so only a hold can be recorded." : `${t.blocked === 1 ? "An item is" : `${t.blocked} items are`} blocked, so it can't be a go yet.` },
    { name: "person", label: "Who decided", kind: "text", max: MAX.person },
    { name: "on", label: "Day", kind: "date" },
    { name: "words", label: "What has to happen first, why it's on hold, or where it's written down", kind: "area", max: MAX.words, rows: 3, hint: "Needed for Go with conditions and Hold." },
  ];
  return (
    <Line label={made ? "Change" : "Record a decision"} what={g.name} form={(close) => <OpForm fields={fields} initial={{ ...row, status: can.find((x) => x === made?.status), on: row?.on ?? l.p.today }} submit="Save" text={planErrorText} onDone={close} run={(b) => l.save({ what: "gate", key: g.id, ...b, ...(b.status === "Open" ? { person: null, on: null } : {}) } as CheckSave)} />}>
      <p className="ck-name"><strong>{g.name}</strong> <StateTag s={made?.status ?? "Open"} /></p>
      <span className="row-meta">{[when, doneText(t), t.blocked && `${t.blocked} blocked`, t.late && `${t.late} late`].filter(Boolean).join(" · ")}</span>
      <span className="row-meta">{g.covers}</span>
      {made && <p className="ck-words">{decidedText(made)}{made.words && `: ${made.words}`}{savedText(made) && <span className="muted"> ({savedText(made)})</span>}</p>}
      {undone(row, items, l.p.list.stops) && <p className="ck-words"><strong>Something here was blocked after this decision. Look at it again.</strong></p>}
    </Line>
  );
}
const CHOICE: Record<Decision, string> = { Open: "Not decided", Go: "Go", Conditional: "Go with conditions", Hold: "Hold, or no-go", Closed: "Closed: everything is finished" };

// ── questions, leads, the scorecard ──────────────────────────────────────────

const QUESTION: Field[] = [
  { name: "words", label: "What needs deciding", kind: "area", max: MAX.words, rows: 2, required: true },
  { name: "person", label: "Who decides", kind: "text", max: MAX.person },
  { name: "due", label: "By", kind: "date" },
];
function Questions({ l }: { l: List }) {
  const all = l.p.rows.filter((r) => r.kind === "decision"), open = all.filter((r) => r.status !== "Settled"), settled = all.filter((r) => r.status === "Settled");
  const row = (r: CheckRow) => (
    <Line key={r.key} label={r.status === "Settled" ? "Change" : "Settle or change"} what={r.words ?? ""} form={(close) => (
      <>
        <OpForm fields={[...QUESTION, { name: "status", label: "Is it settled?", kind: "select", required: true, options: QUESTION_STATES }, { name: "note", label: "What was decided", kind: "text", max: MAX.note, hint: "Needed once it's settled." }]} initial={{ ...r, status: r.status ?? "Open" }} submit="Save" text={planErrorText} onDone={close} run={(b) => l.save({ what: "decision", key: r.key, ...b } as CheckSave)} />
        {r.status !== "Settled" && <button type="button" className="link-btn" disabled={l.busy} onClick={() => l.drop(r.key)}>Take it off, it was a mistake</button>}
      </>
    )}>
      <p className="ck-name"><strong>{r.words}</strong> {r.status === "Settled" ? <StateTag s="Settled" /> : r.due && r.due < l.p.today && <span className="tag-overdue">Late</span>}</p>
      <span className="row-meta">{[r.person ?? "Nobody named to decide", r.due && `by ${dueDate(r.due)}`].filter(Boolean).join(" · ")}</span>
      {r.note && <p className="ck-words">{r.note}{savedText(r) && <span className="muted"> ({savedText(r)})</span>}</p>}
    </Line>
  );
  return (
    <Section id="ck-questions" title="Waiting for a decision" count={open.length}>
      {open.length === 0 && <p className="empty">No open questions.</p>}
      <ul className="rows">{open.map(row)}{settled.map(row)}</ul>
      <Adder label="Add a question">{(close) => <OpForm fields={QUESTION} submit="Add it" text={planErrorText} onDone={close} run={(b) => saveOnce(`question-${l.d.large.id}`, b, (key) => l.save({ what: "decision", key: key.slice(0, 13), status: "Open", note: null, ...b } as CheckSave))} />}</Adder>
    </Section>
  );
}

const leadRow = (l: List, id: string) => rowOf(l.p.rows, "lead", id);
function Leads({ l }: { l: List }) {
  const all = l.p.list.leads, named = all.filter((f) => leadRow(l, f.id)?.person).length;
  return (
    <Section id="ck-leads" title="Who leads what" fold={`${named} of ${all.length} named`} hint="Whoever leads a kind of work owns its items, unless an item names someone else.">
      <ul className="rows">
        {all.map((f) => {
          const r = leadRow(l, f.id);
          return (
            <Line key={f.id} label={r?.person ? "Change" : "Name someone"} what={f.name} form={(close) => (
              <OpForm fields={[{ name: "person", label: "Lead", kind: "text", max: MAX.person }, { name: "backup", label: "Backup", kind: "text", max: MAX.person }]} initial={{ person: r?.person ?? f.usual, backup: r?.backup }} submit="Save" text={planErrorText} onDone={close} run={(b) => l.save({ what: "lead", key: f.id, ...b } as CheckSave)} />
            )}>
              <p className="ck-name"><strong>{f.name}:</strong> {r?.person ?? "nobody named yet"}{r?.backup && `, backup ${r.backup}`}</p>
              <span className="row-meta">{[f.does, !r?.person && f.usual && `usually ${f.usual}`].filter(Boolean).join(" · ")}</span>
            </Line>
          );
        })}
      </ul>
    </Section>
  );
}

/** What the app itself knows for a line of the scorecard. Money that came in only for who may see it. */
function known(d: LargeEvent, id: string): string | null {
  const b = largeBottom(d), sum = (k: "signedUp" | "came") => d.events.reduce((n, e) => n + e[k], 0);
  if (id === "costs") return `${money(costTotal(d))} so far`;
  if (id === "people") return `${sum("signedUp")} signed up${sum("came") ? `, ${sum("came")} came` : ""}`;
  if (id === "revenue") return b && `${money(b.came)} came in`;
  return id === "net" && b ? `${money(b.left)} after costs` : null;
}
function ScoreTable({ l, edit }: { l: List; edit?: (id: string) => ReactNode }) {
  return (
    <table className="dtable">
      <thead><tr><th scope="col">Measure</th><th scope="col">Target</th><th scope="col">Now</th><th scope="col">From the app</th>{edit && <th scope="col"><span className="sr-only">Change</span></th>}</tr></thead>
      <tbody>
        {l.p.list.measures.map((m) => {
          const r = rowOf(l.p.rows, "measure", m.id);
          return (
            <tr key={m.id}>
              <th scope="row" data-label="Measure">{m.name}</th><td data-label="Target">{r?.target ?? "–"}</td>
              <td data-label="Now">{r?.current ? `${r.current}${r.on ? ` (${monthDay(r.on)})` : ""}` : "–"}</td><td data-label="From the app">{known(l.d, m.id) ?? "–"}</td>
              {edit && <td className="move-cell">{edit(m.id)}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
function Scores({ l }: { l: List }) {
  const [at, setAt] = useState<string | null>(null), m = l.p.list.measures.find((x) => x.id === at), set = l.p.list.measures.filter((x) => rowOf(l.p.rows, "measure", x.id)?.target).length;
  return (
    <Section id="ck-scores" title="Scorecard" fold={`${set} of ${l.p.list.measures.length} targets set`} hint="Targets, and numbers the app doesn't know, are typed here. What the app knows is filled in.">
      <ScoreTable l={l} edit={(id) => <button type="button" className="link-btn" aria-expanded={at === id} onClick={() => setAt(at === id ? null : id)}>{at === id ? "Cancel" : "Change"}<span className="sr-only">: {l.p.list.measures.find((x) => x.id === id)?.name}</span></button>} />
      {m && (
        <div className="ep-edit" key={m.id}>
          <h3 className="sub-h">{m.name}</h3>
          <OpForm fields={[{ name: "target", label: "Target", kind: "text", max: MAX.value }, { name: "current", label: "Now", kind: "text", max: MAX.value }, { name: "on", label: "As of", kind: "date" }]} initial={rowOf(l.p.rows, "measure", m.id) ?? { on: l.p.today }} submit="Save" text={planErrorText} onDone={() => setAt(null)} run={(b) => l.save({ what: "measure", key: m.id, ...b } as CheckSave)} />
        </div>
      )}
    </Section>
  );
}

function About({ l }: { l: List }) {
  const r = rowOf(l.p.rows, "about", "about");
  return (
    <Section id="ck-about" title="Folder and notes" fold={r?.words ?? "Nothing written yet"}>
      <OpForm fields={[{ name: "note", label: "Decision needed now", kind: "text", max: MAX.note, hint: "Shows at the top of the checklist and the summary." }, { name: "words", label: "Working folder and milestone", kind: "area", max: MAX.words, rows: 2, hint: "Where the papers are kept." }]}
        initial={r ?? {}} submit="Save" text={planErrorText} run={(b) => l.save({ what: "about", key: "about", ...b } as CheckSave)} />
      <p className="hint">WCF&rsquo;s event checklist, version {l.p.list.version}.</p>
    </Section>
  );
}

// ── the summary, to print ────────────────────────────────────────────────────

/** What leadership reads at the weekly review: one page or two, with every item after it when that is asked for. */
export function SummaryView({ d }: { d: LargeEvent }) {
  const { l, wait } = useList(d), [every, setEvery] = useState(false);
  if (!l) return wait;
  const { today, rows } = l.p, about = rowOf(rows, "about", "about"), final = rowOf(rows, "gate", FINAL), t = tally(l.items);
  const trouble = pick(l.items, "trouble", "", today), late = pick(l.items, "late", "", today).filter((i) => !trouble.includes(i)), next = pick(l.items, "next", "", today).filter((i) => !trouble.includes(i) && !late.includes(i));
  const open = rows.filter((r) => r.kind === "decision" && r.status !== "Settled"), led = l.p.list.leads.filter((f) => leadRow(l, f.id)?.person), used = l.parts.filter((s) => s.used);
  return (
    <>
      <div className="ck-tools no-print">
        <button type="button" className="btn-red" onClick={() => window.print()}>Print or save as PDF</button>
        <label className="check" htmlFor="ck-every"><input id="ck-every" type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} /><span>Add every item after the summary</span></label>
      </div>
      <article className="panel ck-print" aria-labelledby="ck-title">
        <header>
          <img src="/lockup-white.png" alt="Warriors Choice Foundation" />
          <p>Event summary, {fullDay(today)}</p>
        </header>
        <h2 id="ck-title">{d.large.name}</h2>
        <p>{[fullDays(d.large.start, d.large.end), d.large.place].filter(Boolean).join(" · ")}</p>
        <p className="ck-big">{[doneText(t), `${t.blocked} blocked`, `${t.risk} at risk`, `${t.late} late`].join(" · ")}</p>
        {about?.note && <p><strong>Decision needed now:</strong> {about.note}</p>}
        <h3>Go or no-go</h3>
        <table className="dtable ck-gates">
          <thead><tr><th scope="col">Gate</th><th scope="col">When</th><th scope="col">Items</th><th scope="col">Decision</th><th scope="col">Who and why</th></tr></thead>
          <tbody>
            {[...l.gates.map((g) => ({ id: g.id, name: g.name, when: span(g), items: g.items, row: g.row })), { id: FINAL, name: WHOLE.name, when: "", items: l.items, row: final }].map((g) => (
              <tr key={g.id}>
                <th scope="row" data-label="Gate">{g.name}</th><td data-label="When">{g.when || "–"}</td><td data-label="Items">{doneText(tally(g.items))}</td>
                <td data-label="Decision">{CHOICE[DECISIONS.find((x) => x === g.row?.status) ?? "Open"].split(":")[0]}{undone(g.row, g.items, l.p.list.stops) && ". Blocked since: look again"}</td>
                <td data-label="Who and why">{g.row && g.row.status !== "Open" ? [decidedText(g.row), g.row.words].filter(Boolean).join(": ") : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Short l={l} title="Blocked or at risk" items={trouble} none="Nothing is blocked or at risk." />
        <Short l={l} title={trouble.some((i) => i.late) ? "Also late" : "Late"} items={late} none={trouble.some((i) => i.late) ? "Nothing else is late." : "Nothing is late."} />
        <Short l={l} title="Due in the next two weeks" items={next} none="Nothing else is due." />
        <h3>Waiting for a decision</h3>
        {open.length ? <ul>{open.map((r) => <li key={r.key}>{r.words} <span className="muted">{[r.person ?? "nobody named", r.due && `by ${dueDate(r.due)}`].filter(Boolean).join(", ")}</span></li>)}</ul> : <p>No open questions.</p>}
        <h3>Scorecard</h3>
        <ScoreTable l={l} />
        <h3>Who leads what</h3>
        {led.length ? <ul className="ck-two">{led.map((f) => { const r = leadRow(l, f.id)!; return <li key={f.id}><strong>{f.name}:</strong> {r.person}{r.backup && `, backup ${r.backup}`}</li>; })}</ul> : <p>Nobody is named yet.</p>}
        <h3>Each part, verified so far</h3>
        <ul className="ck-two">{used.map((s) => <li key={s.id}><strong>{s.name}:</strong> {doneText(tally(s.items)).replace(" verified", "")}{s.words && `. Exception: ${s.words}`}</li>)}</ul>
        {about?.words && <p><strong>Folder and milestone:</strong> {about.words}</p>}
        {every && (
          <section className="ck-every">
            <h3>Every item</h3>
            {used.map((s) => <Short key={s.id} l={l} title={s.name} items={s.items} none="" sub />)}
          </section>
        )}
        <p className="muted ck-foot">Internal to Warriors Choice Foundation. Checklist version {l.p.list.version}.</p>
      </article>
    </>
  );
}

function Short({ l, title, items, none, sub }: { l: List; title: string; items: LiveItem[]; none: string; sub?: boolean }) {
  const H = sub ? "h4" : "h3";
  return (
    <>
      <H>{title}{items.length > 0 && !sub && ` (${items.length})`}</H>
      {items.length === 0 ? <p>{none}</p> : (
        <table className="dtable ck-items">
          <thead><tr><th scope="col">Item</th><th scope="col">Owner</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col">Notes</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <th scope="row" data-label="Item">{i.name}</th><td data-label="Owner">{i.owner ?? l.leadName(i.lead)}</td><td data-label="Due">{i.due ? dueDate(i.due) : "Weekly"}{i.late && ", late"}</td>
                <td data-label="Status">{i.state}</td><td data-label="Notes">{i.words ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
