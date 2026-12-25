import { useEffect, useId, useRef, useState } from "react";
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "../lib/api";
import { etTime, shortDate } from "../lib/format";
import { BACK_REASONS, eventOf, markText, type BackReason, type StaffLeaders, type StaffResult } from "../lib/leaderboard";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";
import { FirstRows } from "./FirstRows";
import { PersonLink, Section } from "./Section";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/leaderboard${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
const read = () => call<StaffLeaders>("");
function said(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "forbidden") return "Only admins can check leaderboard results.";
    if (e.code === "changed" || e.code === "not_found") return "Someone else already decided on this one, or the member took it back. The list now shows how it stands.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have saved. Refresh the page to see how it stands.";
  }
  return errorText(e);
}
type Run = (r: StaffResult, act: "approve" | "back" | "down", done: string, reason?: BackReason) => void;
const REASONS = (Object.keys(BACK_REASONS) as BackReason[]).filter((k) => k !== "off");
const what = (r: StaffResult) => { const e = eventOf(r.event)!; return `${e.label}, ${markText(e, r.mark)}`; };

/** Leaderboard results members sent (Seth, Dec 24 2026: proof is looked at and approved before anything is posted). Any admin, never their own. */
export function LeaderboardStaff() {
  const { data: d, err, reload, retry } = useData(read, "leaderboard", { keep: true, text: said });
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), box = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) box.current?.focus(); }, [msg]);
  const run: Run = async (r, act, done, reason) => {
    setBusy(true);
    setMsg(null);
    try {
      await call(`/${encodeURIComponent(r.id)}/${act}`, reason ? { reason } : {});
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: said(e) });
    } finally {
      setBusy(false);
      reload();
    }
  };
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
      {msg && <p ref={box} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <Section id="lead-wait" title="Waiting for you to check" count={d.waiting.length} hint="Nobody else sees a result until you approve it. Then every member does, volunteers and donors included. The proof is deleted once you decide, unless the member chose to show their video.">
        {d.own > 0 && <p className="notice-plain">You have a result of your own waiting. Another admin has to check it.</p>}
        {d.waiting.length === 0 ? <p className="empty">Nothing is waiting.</p> : <ul className="dp-list">{d.waiting.map((r) => <li key={r.id}><Waiting r={r} busy={busy} run={run} /></li>)}</ul>}
      </Section>
      <Section id="lead-posted" title="On the leaderboard" count={d.posted.length}>
        {d.posted.length === 0 ? <p className="empty">Nothing yet.</p> : (
          <FirstRows rows={d.posted} what="results">{(shown) => <ul className="dp-list">{shown.map((r) => <li key={r.id}><Posted r={r} busy={busy} run={run} /></li>)}</ul>}</FirstRows>
        )}
      </Section>
    </>
  );
}

function Waiting({ r, busy, run }: { r: StaffResult; busy: boolean; run: Run }) {
  const [open, setOpen] = useState(false), [seen, setSeen] = useState(false), [broken, setBroken] = useState(false), [back, setBack] = useState(false), [reason, setReason] = useState<BackReason | "">("");
  const id = useId(), e = eventOf(r.event)!, url = `/api/leaderboard/${encodeURIComponent(r.id)}/proof`, name = <span className="sr-only">: {r.name}, {what(r)}</span>;
  return (
    <>
      <h3 className="dp-name"><PersonLink id={r.personId} name={r.name} />: {what(r)}</h3>
      <p className="row-meta">{r.list} · Done {shortDate(r.date)}{r.sentOn && ` · Sent ${etTime(r.sentOn)}`}</p>
      {r.shows && <p className="notice-plain">{r.name} chose to show this video to every member. Before you approve, watch all of it: nobody else&rsquo;s face, no children, and nothing private in view. If it shows any, send it back.</p>}
      {open && (
        <>
          <ul className="tips">{e.rules.map((x) => <li key={x}>{x}</li>)}</ul>
          {broken ? <p className="error" role="alert">This proof won&rsquo;t open here. Refresh and try again. If it still won&rsquo;t, send it back and ask for another.</p>
            : r.proof === "video" ? <video className="lead-proof" src={url} controls playsInline preload="metadata" aria-label={`Proof from ${r.name}: ${what(r)}`} onLoadedData={() => setSeen(true)} onError={() => setBroken(true)} />
            : <img className="lead-proof" src={url} alt={`Proof from ${r.name}: ${what(r)}`} onLoad={() => setSeen(true)} onError={() => setBroken(true)} />}
        </>
      )}
      {back ? (
        <div className="field">
          <label htmlFor={id}>Why it can&rsquo;t go up</label>
          <p className="hint" id={`${id}-h`}>{r.name} reads this. They don&rsquo;t see who decided.</p>
          <select id={id} aria-describedby={`${id}-h`} value={reason} onChange={(x) => setReason(x.target.value as BackReason)}>
            <option value="">Choose one</option>
            {REASONS.map((k) => <option key={k} value={k}>{BACK_REASONS[k]}</option>)}
          </select>
          <div className="row-actions">
            <button type="button" className="btn-line" disabled={busy || !reason} onClick={() => reason && run(r, "back", `Sent back to ${r.name.replace(/\.$/, "")}.`, reason)}>Send it back</button>
            <button type="button" className="link-btn" onClick={() => setBack(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-actions">
          {!open && <button type="button" className="btn-line" onClick={() => setOpen(true)}>Look at the proof{name}</button>}
          {open && seen && <button type="button" className="btn-red" disabled={busy} onClick={() => run(r, "approve", `Approved. ${r.name} is on the leaderboard.`)}>Approve{name}</button>}
          {open && <button type="button" className="btn-line" disabled={busy} onClick={() => setBack(true)}>Send back{name}</button>}
        </div>
      )}
    </>
  );
}

function Posted({ r, busy, run }: { r: StaffResult; busy: boolean; run: Run }) {
  const [sure, setSure] = useState(false), [open, setOpen] = useState(false);
  return (
    <div className="lead-row">
      <div><h3 className="dp-name"><PersonLink id={r.personId} name={r.name} />: {what(r)}</h3>
      <p className="row-meta">{r.list} · {shortDate(r.date)}{r.shows && " · Members can watch the video"}</p></div>
      <div className="row-actions">
        {r.shows && !open && <button type="button" className="link-btn" onClick={() => setOpen(true)}>Watch the video<span className="sr-only">: {r.name}, {what(r)}</span></button>}
        {!sure ? <button type="button" className="link-btn" onClick={() => setSure(true)}>Take off<span className="sr-only">: {r.name}, {what(r)}</span></button> : (
          <>
            <button type="button" className="btn-stop" disabled={busy} onClick={() => run(r, "down", `Taken off. ${r.name} can see that it was.`)}>Yes, take it off</button>
            <button type="button" className="link-btn" onClick={() => setSure(false)}>Keep it</button>
          </>
        )}
      </div>
      {open && <video className="lead-proof" src={`/api/leaderboard/${encodeURIComponent(r.id)}/proof`} controls playsInline preload="metadata" aria-label={`Video from ${r.name}: ${what(r)}`} />}
    </div>
  );
}
