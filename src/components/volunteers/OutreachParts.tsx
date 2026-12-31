import "../../styles/outreach.css";
import { useId, useState, type FormEvent } from "react";
import { dueDate, fullDay } from "../../lib/format";
import { howLabel, kindLabel, resultLabel, sayCount, type OutreachEntry, type OutreachTotals, type TaskInput, OUTREACH_MAX, dueOk } from "../../lib/volunteer-outreach";
import { LinkCaution } from "../LinkCaution";

/** One save at a time on a staff page: what is busy, and what went wrong in words. */
export function useSave(words: (e: unknown) => string) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try { await work(); } catch (e) { setErr(words(e)); } finally { setBusy(false); }
  };
  return { busy, err, setErr, run };
}

export function Totals({ t }: { t: OutreachTotals }) {
  return (
    <dl className="ov-totals">
      <div><dt>Last 30 days</dt><dd>{sayCount(t.month)}</dd></div>
      <div><dt>This year</dt><dd>{sayCount(t.year)}</dd></div>
    </dl>
  );
}

/** One time a volunteer reached out, in their own words. */
export function Recorded({ e }: { e: OutreachEntry }) {
  return (
    <>
      <p className="ov-head"><strong>{e.who}</strong> <span className="tag">{resultLabel(e.result)}</span></p>
      <p className="row-meta">{[fullDay(e.day), howLabel(e.how), kindLabel(e.kind), e.people && `about ${e.people.toLocaleString("en-US")} ${e.people === 1 ? "person" : "people"}`].filter(Boolean).join(" · ")}</p>
      {e.task && <p className="row-meta">For the task: {e.task}</p>}
      {e.notes && <p className="details-text">{e.notes}</p>}
      {e.wants && <p className="ov-ask">Asked WCF to follow up: {e.reach}</p>}
      <LinkCaution staff text={[e.who, e.notes, e.reach].join(" ")} />
    </>
  );
}

/** What there is to do, details and a day. inquiry = the inquiry itself says what it is, so only a note and the day are asked. */
export function TaskFields({ today, busy, err, button, inquiry = false, onSave }: { today: string; busy: boolean; err: string | null; button: string; inquiry?: boolean; onSave: (t: TaskInput) => void }) {
  const [title, setTitle] = useState(""), [details, setDetails] = useState(""), [due, setDue] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const id = useId();
  const send = (e: FormEvent) => {
    e.preventDefault();
    const w = !inquiry && !title.trim() ? "Say what there is to do." : due && !dueOk(due, today) ? "Pick a day from today on." : null;
    setWrong(w);
    if (!w) onSave({ title: title.trim(), details: details.trim() || null, due: due || null });
  };
  return (
    <form className="ov-form" onSubmit={send} noValidate aria-label={button}>
      {!inquiry && <div className="field"><label htmlFor={`${id}-t`}>What is there to do?</label><input id={`${id}-t`} type="text" autoComplete="off" maxLength={OUTREACH_MAX.title} value={title} disabled={busy} aria-invalid={wrong !== null && !title.trim()} onChange={(e) => setTitle(e.target.value)} /></div>}
      <div className="field">
        <label htmlFor={`${id}-d`}>{inquiry ? "A note for the volunteer (optional)" : "Details (optional)"}</label>
        <p className="hint" id={`${id}-dh`}>They read this in the app. Leave out anything about someone in a WCF program.</p>
        <textarea id={`${id}-d`} rows={3} maxLength={OUTREACH_MAX.details} value={details} disabled={busy} aria-describedby={`${id}-dh`} onChange={(e) => setDetails(e.target.value)} />
      </div>
      <div className="field ov-day"><label htmlFor={`${id}-w`}>By when? (optional)</label><input id={`${id}-w`} type="date" min={today} value={due} disabled={busy} onChange={(e) => setDue(e.target.value)} /></div>
      {(wrong ?? err) && <p className="error" role="alert">{wrong ?? err}</p>}
      <div className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : button}</button></div>
    </form>
  );
}
export const dueWords = (due: string | null, today: string): string | null => (due ? (due < today ? `Late: was due ${dueDate(due)}` : due === today ? "Due today" : `Due ${dueDate(due)}`) : null);
