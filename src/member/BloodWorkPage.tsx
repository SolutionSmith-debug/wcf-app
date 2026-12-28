import { useEffect, useId, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { shortDate, todayEt } from "../lib/format";
import { LAB_NAME_MAX, LAB_READ_BY, REPORTS_MAX, type LabLine, type LabReport, type MemberLabs } from "../lib/labs";
import { FirstRows } from "../components/FirstRows";
import { LabLines } from "../components/LabLines";
import { memberApi, memberError } from "./api";
import { LabRows, blankRow, checkedLines, typed, useLabReader } from "./LabForm";
import { Message, useAction, useMemberRead } from "./parts";

/**
 * "Blood work": a member's own blood tests, each with the range on its paper. The paper is read on this device and never sent; only
 * the lines they checked are saved. Who at WCF reads them is said before anything is added. Nothing here says what a result means.
 */
export function BloodWorkPage({ open, onEnd }: { open: boolean; onEnd: (why: string) => void }) {
  if (open) return <Loaded onEnd={onEnd} />;
  return <><h1>Blood work</h1><p className="notice-plain">This page isn&rsquo;t open yet. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p></>;
}

function Loaded({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.labs, onEnd);
  const [d, setD] = useState<MemberLabs | null>(null);
  useEffect(() => { if (r.data) setD(r.data); }, [r.data]);
  const [adding, setAdding] = useState(false);
  const a = useAction(memberError);
  const change = (work: () => Promise<MemberLabs>, done: string, then?: () => void) => void a.run(async () => { setD(await work()); then?.(); }, done);
  const dated = d?.reports.map((p) => ({ date: p.date, lines: p.lines })) ?? [];
  return (
    <>
      <h1>Blood work</h1>
      <p className="notice-plain"><strong>Who can see this:</strong> {LAB_READ_BY}</p>
      <p>Keep your blood tests in one place and see how a number changes. The app shows the range on your paper. It doesn&rsquo;t say what a result means: ask your doctor. Nobody at WCF checks these for problems.</p>
      <Message msg={a.msg} near />
      {r.problem && !d && <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {!d && !r.problem && <p className="empty">Loading…</p>}
      {d && (adding
        ? <AddForm busy={a.busy} onCancel={() => setAdding(false)} onSave={(v) => change(() => memberApi.saveLab(v), "Saved.", () => setAdding(false))} />
        : d.reports.length < REPORTS_MAX
          ? <p className="row-actions"><button type="button" className="btn-red" onClick={() => { a.setMsg(null); setAdding(true); }}>Add a blood test</button></p>
          : <p className="hint">You have {REPORTS_MAX} blood tests here, the most it can hold. Take an old one off to add another.</p>)}
      {d && (
        <section className="panel" aria-labelledby="mine-h">
          <div className="panel-head"><h2 id="mine-h">Your blood tests</h2></div>
          {d.reports.length === 0 ? <p className="empty">None yet.</p> : (
            <FirstRows rows={d.reports} what="blood tests" first={6}>
              {(shown) => shown.map((p, i) => <Paper key={p.ref} p={p} open={i === 0} papers={dated} busy={a.busy} onRemove={() => change(() => memberApi.removeLab(p.ref), "Taken off.")} />)}
            </FirstRows>
          )}
        </section>
      )}
    </>
  );
}

function Paper({ p, open, papers, busy, onRemove }: { p: LabReport; open: boolean; papers: { date: string; lines: LabLine[] }[]; busy: boolean; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  const day = shortDate(p.date);
  return (
    <details className="more" open={open}>
      <summary>{day}{p.lab && ` · ${p.lab}`} · {p.lines.length} {p.lines.length === 1 ? "test" : "tests"}</summary>
      <LabLines lines={p.lines} date={p.date} papers={papers} whose="person" caption={`Blood test, ${day}`} />
      <div className="row-actions">
        {sure ? (
          <>
            <p className="hint">It comes off for WCF staff too, and can&rsquo;t be put back.</p>
            <button type="button" className="btn-stop" disabled={busy} onClick={onRemove}>Yes, take it off</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
          </>
        ) : <button type="button" className="link-btn" disabled={busy} onClick={() => setSure(true)}>Take it off<span className="sr-only">: {day}</span></button>}
      </div>
    </details>
  );
}

function AddForm({ busy, onSave, onCancel }: { busy: boolean; onSave: (v: { date: string; lab: string | null; lines: LabLine[] }) => void; onCancel: () => void }) {
  const id = useId();
  const [rows, setRows] = useState(() => [blankRow()]);
  const [date, setDate] = useState("");
  const [lab, setLab] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const reader = useLabReader((r) => {
    setRows(typed(r.lines));
    if (r.date && r.date <= todayEt()) setDate(r.date);
  });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const r = checkedLines(rows);
    if (!date || date > todayEt()) return setProblem("Pick the day the blood was taken. It can't be in the future.");
    if ("problem" in r) return setProblem(r.problem);
    setProblem(null);
    onSave({ date, lab: lab.trim() || null, lines: r.lines });
  };
  return (
    <form className="panel lab-form" onSubmit={save} aria-labelledby={`${id}-t`}>
      <div className="panel-head"><h2 id={`${id}-t`}>Add a blood test</h2></div>
      <div className="field">
        <label htmlFor={`${id}-f`}>Photo or PDF of the paper (optional)</label>
        <input id={`${id}-f`} type="file" accept="image/jpeg,image/png,image/heic,image/heif,application/pdf,.pdf,.heic" aria-describedby={`${id}-fh`} disabled={busy || reader.reading}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void reader.read(async () => f); }} />
        <p id={`${id}-fh`} className="hint">It&rsquo;s read on this device and never sent to WCF. Only the rows you save are.</p>
      </div>
      {reader.note}
      <div className="field"><label htmlFor={`${id}-d`}>Day the blood was taken</label><input id={`${id}-d`} type="date" required max={todayEt()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="field"><label htmlFor={`${id}-l`}>Lab (optional)</label><input id={`${id}-l`} type="text" autoComplete="off" maxLength={LAB_NAME_MAX} value={lab} onChange={(e) => setLab(e.target.value)} /></div>
      <LabRows rows={rows} whose="person" onChange={setRows} />
      {problem && <p className="error" role="alert">{problem}</p>}
      <p className="hint"><strong>Who can see this:</strong> {LAB_READ_BY}</p>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy || reader.reading}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
