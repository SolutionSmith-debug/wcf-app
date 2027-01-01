import { useId, useState, type FormEvent } from "react";
import { api, errorText } from "../lib/api";
import { ago, timeOfDay } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";
import type { ModuleState, TrainingHandler, TrainingOverview, TrainingTryDetail, TrainingTryRow } from "../lib/training-types";
import { HandlerTrainingTabs } from "../components/HandlerTrainingTabs";
import { PersonLink, Section } from "../components/Section";
import { onLink } from "../lib/router";

const STATE_LABEL: Record<ModuleState, string> = { done: "Done", waiting: "To mark", open: "Open", locked: "Locked" };

/** Handler training for trainers: written answers to mark, and where every handler stands. */
export function TrainingStaffPage() {
  const { data: d, err, reload, retry } = useData(() => api.training(), "training", { keep: true });
  const { list, used } = useKeepPlace<HTMLUListElement>(d);
  const [said, setSaid] = useState("");
  const head = (
    <div className="page-head">
      <h1>Handler training</h1>
      <p className="fresh">Quizzes waiting for a trainer, and each handler&rsquo;s modules.{d?.asOf && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      <p><a className="go" href="/workbook?side=dogs" onClick={onLink}>What handlers ask in their lessons</a></p>
    </div>
  );
  if (err) return <>{head}<HandlerTrainingTabs on="modules" /><LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<HandlerTrainingTabs on="modules" /><p className="empty">Loading…</p></>;
  return (
    <>
      {head}
      <HandlerTrainingTabs on="modules" />
      <Section id="to-mark" title="Written answers to mark" count={d.toMark.length} hint="Oldest first. A handler can't retake a quiz while its written answers wait.">
        <div role="status">{said && <p className="ok">{said}</p>}</div>
        {d.toMark.length === 0 ? <p className="empty">Nothing waiting.</p> : (
          <ul ref={list} className="rows">
            {d.toMark.map((t, i) => <ToMark key={t.id} row={t} onMarked={(result) => { setSaid(`${t.personName ?? "Handler"}, module ${t.module ?? "?"}: ${result}`); used(i); reload(); }} />)}
          </ul>
        )}
      </Section>
      <Section id="handlers" title="Handlers" count={d.handlers.length} hint="Everyone matched with a dog (placement Pending or Active), and everyone whose application is approved and who has no dog right now. The lessons are open to them.">
        {d.handlers.length === 0 ? <p className="empty">The lessons aren&rsquo;t open to anyone right now.</p> : <Handlers d={d} onOpened={reload} />}
      </Section>
    </>
  );
}

function ToMark({ row, onMarked }: { row: TrainingTryRow; onMarked: (result: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <PersonLink id={row.personId} name={row.personName ?? "Handler"} />
      <span>Module {row.module ?? "?"}{row.moduleTitle ? `: ${row.moduleTitle}` : ""}</span>
      <span className="row-meta">Sent {ago(row.submittedAt)}, {row.written} written answer{row.written === 1 ? "" : "s"}</span>
      <button type="button" className="btn-line rec" aria-expanded={open} onClick={() => setOpen((x) => !x)}>{open ? "Close" : "Mark"}</button>
      {open && <div className="row-form"><MarkForm id={row.id} onMarked={onMarked} /></div>}
    </li>
  );
}

function MarkForm({ id, onMarked }: { id: string; onMarked: (result: string) => void }) {
  const { data: t, err, retry } = useData(() => api.trainingTry(id), `try-${id}`);
  const [points, setPoints] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState<TrainingTryDetail | null>(null);
  if (err) return <LoadError err={err} retry={retry} />;
  if (!t) return <p className="empty">Loading…</p>;
  const shown = saved ?? t;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const list = shown.writtenAnswers.map((w) => points[w.slot] ?? (w.points === null ? "" : String(w.points)));
    if (list.some((x) => x === "")) {
      setMsg("Give points for every written answer.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.markTry(id, list.map(Number));
      setSaved(r);
      // The row leaves the list once it is marked, so the page says how it came out.
      onMarked(r.status === "Passed" ? `passed with ${r.points} of ${r.possible} points.` : r.status === "Not passed" ? `not passed, ${r.points} of ${r.possible} points with ${r.needed} needed.` : "marks saved.");
    } catch (x) {
      setMsg(errorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="mark-form" onSubmit={save} noValidate>
      <p className="small">
        {shown.ref && <>{shown.ref}. </>}Choice questions: {shown.autoPoints} points. Needs {shown.needed} of {shown.possible} to pass.
      </p>
      {shown.writtenAnswers.map((w) => (
        <Written key={w.slot} w={w} value={points[w.slot] ?? (w.points === null ? "" : String(w.points))} disabled={!shown.canMark} onChange={(v) => setPoints((p) => ({ ...p, [w.slot]: v }))} />
      ))}
      {msg && <p className="error" role="alert">{msg}</p>}
      {shown.canMark ? <button type="submit" className="btn-red" disabled={busy}>Save marks</button>
        : <p className="empty">Your Salesforce access doesn&rsquo;t include marking. Ask an admin for the WCF Training Staff permission set.</p>}
    </form>
  );
}

function Written({ w, value, disabled, onChange }: { w: TrainingTryDetail["writtenAnswers"][number]; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <fieldset className="written">
      <legend>Question {w.n}{w.section ? `: ${w.section}` : ""}</legend>
      {w.stem && <p className="q-stem">{w.stem}</p>}
      <p className="small"><strong>Handler&rsquo;s answer</strong></p>
      <p className="details-text answer">{w.answer ?? "No answer"}</p>
      {w.guide && (
        <details>
          <summary>Marking guide</summary>
          <p className="details-text">{w.guide}</p>
        </details>
      )}
      <div className="inline-form">
        <label htmlFor={id}>Points</label>
        <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose</option>
          {Array.from({ length: w.max + 1 }, (_, k) => <option key={k} value={k}>{k} of {w.max}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

function Handlers({ d, onOpened }: { d: TrainingOverview; onOpened: () => void }) {
  return (
    <table className="dtable">
      <thead><tr><th scope="col">Handler</th><th scope="col">Dog</th><th scope="col">Done</th><th scope="col">Modules</th><th scope="col">Open early</th></tr></thead>
      <tbody>
        {d.handlers.map((h) => (
          <tr key={h.personId}>
            <td data-label="Handler"><PersonLink id={h.personId} name={h.personName ?? "Handler"} />{h.placement === "Pending" && <span className="row-meta"> (placement pending)</span>}{h.placement === "Approved" && <span className="row-meta"> (application approved)</span>}</td>
            <td data-label="Dog">{h.dogName ?? (h.placement === "Approved" ? "No dog right now" : "")}</td>
            <td data-label="Done">{h.done} of {d.modules.length}</td>
            <td data-label="Modules"><ModuleChips h={h} /></td>
            <td data-label="Open early"><OpenEarly h={h} titles={d.modules} onOpened={onOpened} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ModuleChips({ h }: { h: TrainingHandler }) {
  return (
    <ul className="mod-chips">
      {h.modules.map((m) => (
        <li key={m.number} className={`mc mc-${m.state}`}>
          <span>{m.number}</span><span className="sr-only">: {STATE_LABEL[m.state]}{m.openedEarly ? ", opened early" : ""}{m.ackNeeded && !m.ackSigned && m.state !== "locked" ? ", acknowledgment not signed" : ""}{m.tries ? `, ${m.tries} ${m.tries === 1 ? "try" : "tries"}` : ""}</span>
          <span className="mc-state" aria-hidden="true">{STATE_LABEL[m.state]}</span>
        </li>
      ))}
    </ul>
  );
}

function OpenEarly({ h, titles, onOpened }: { h: TrainingHandler; titles: TrainingOverview["modules"]; onOpened: () => void }) {
  const id = useId();
  const locked = h.modules.filter((m) => m.state === "locked" && m.number !== 0 && m.lockedBy !== 0);
  const [n, setN] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (locked.length === 0) {
    const safety = h.modules.find((m) => m.number === 0);
    return <span className="row-meta">{safety && safety.state !== "done" ? "After Module 0" : "Nothing locked"}</span>;
  }
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!n) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.openModule(h.personId, Number(n));
      setMsg({ ok: true, text: `Module ${n} is open for them.` });
      setN("");
      onOpened();
    } catch (x) {
      setMsg({ ok: false, text: errorText(x) });
    } finally {
      setBusy(false);
    }
  };
  const title = (k: number) => titles.find((t) => t.number === k)?.title ?? "";
  return (
    <form className="inline-form" onSubmit={go}>
      <label htmlFor={id} className="sr-only">Module to open for {h.personName ?? "this handler"}</label>
      <select id={id} value={n} onChange={(e) => setN(e.target.value)}>
        <option value="">Choose a module</option>
        {locked.map((m) => <option key={m.number} value={m.number}>Module {m.number}{title(m.number) ? `: ${title(m.number)}` : ""}</option>)}
      </select>
      <button type="submit" className="btn-line" disabled={busy || !n}>Open</button>
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
    </form>
  );
}

