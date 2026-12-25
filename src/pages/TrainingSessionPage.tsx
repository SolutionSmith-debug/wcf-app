import { useEffect, useId, useState, type ClipboardEvent, type FormEvent } from "react";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { onLink } from "../lib/router";
import { ago, etInput, etTime, fromEtInput } from "../lib/format";
import {
  PART_KEYS, PART_MAX, ROUGH_MAX, SESSION_LENGTHS, linkInInvitation, practiceItems, sessionOver, suitsText, zoomLink,
  type PartKey, type SessionParts, type StaffSessionDetail, type StaffSessionSaved, type StaffSessions,
} from "../lib/training-sessions";
import { sessionErrorText, sessionsApi, toldText } from "../lib/training-sessions-api";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import "../styles/training-sessions.css";

const PART: Record<PartKey, { label: string; hint: string }> = {
  workedOn: { label: "What you worked on", hint: "In plain words, so they remember the session." },
  howItWent: { label: "How it went", hint: "What the dog did well, and what is still hard." },
  practiceNext: { label: "What to practice next", hint: "One thing a line. They see it as a list." },
  watchFor: { label: "What to watch for", hint: "How this dog tells them to stop, slow down or ask again." },
};

/** One one-on-one session: what the handler asked, its time, and the notes. */
export function TrainingSessionPage({ id }: { id: string }) {
  const read = useData(() => sessionsApi.one(id), `session-${id}`, { text: sessionErrorText });
  const list = useData(sessionsApi.list, "training-sessions", { text: sessionErrorText });
  const [saved, setSaved] = useState<StaffSessionDetail | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = saved ?? read.data;

  const run = async (work: () => Promise<StaffSessionSaved>, done: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true); setErr(null); setSaid(null);
    try {
      const r = await work();
      setSaved(r.session);
      setSaid(done + toldText(r.told));
      return true;
    } catch (e) {
      setErr(sessionErrorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!d) return <><h1>One-on-one session</h1>{read.err ? <LoadError err={read.err} retry={read.retry} /> : <p className="empty">Loading…</p>}</>;
  const open = d.status === "Asked" || d.status === "Scheduled";
  return (
    <>
      <div className="page-head">
        <h1>{d.dog ?? "One-on-one session"} with {d.person}</h1>
        <p className="fresh">{d.status === "Asked" ? `Waiting for a time. Asked ${ago(d.askedOn)}.` : d.status === "Cancelled" ? "Called off." : `${etTime(d.startsAt)}, ${d.minutes} minutes${d.trainer ? `, with ${d.trainer}` : ""}.`}</p>
        {d.personId && <p><a className="go" href={`/person/${d.personId}`} onClick={onLink}>Open {d.person}&rsquo;s page</a></p>}
      </div>
      <Said text={said} />
      {err && <p className="error" role="alert">{err}</p>}
      <Section id="ask" title="What they asked for">
        {d.topics.length > 0 && <p><b>{d.topics.join(", ")}</b></p>}
        {d.ask && <p className="details-text">{d.ask}</p>}
        <p className="hint">{d.newTime ? "The time that was set doesn’t work for them. " : ""}Suits them: {suitsText(d.days, d.times)} (Eastern time).</p>
      </Section>
      {open && <TimePanel d={d} trainers={list.data?.trainers ?? null} listErr={list.err} busy={busy} run={run} />}
      {(d.status === "Scheduled" || d.status === "Done") && <Notes d={d} busy={busy} run={run} />}
      {d.earlier.length > 0 && (
        <Section id="earlier" title="Earlier notes for this dog" count={d.earlier.length} fold={`Last session: ${etTime(d.earlier[0].startsAt)}`}>
          {d.earlier.map((e) => <div key={e.id} className="os-earlier"><h3>{etTime(e.startsAt)}</h3><PartsRead p={e} /></div>)}
        </Section>
      )}
      {open && <CallOff d={d} busy={busy} run={run} />}
    </>
  );
}
type Run = (work: () => Promise<StaffSessionSaved>, done: string) => Promise<boolean>;

function TimePanel({ d, trainers, listErr, busy, run }: { d: StaffSessionDetail; trainers: StaffSessions["trainers"] | null; listErr: string | null; busy: boolean; run: Run }) {
  const [change, setChange] = useState(false);
  const id = useId();
  const [at, setAt] = useState(etInput(d.startsAt)), [minutes, setMinutes] = useState(d.minutes ?? 30);
  const [picked, setPicked] = useState<string | null>(null), [link, setLink] = useState(d.link ?? "");
  const [wrong, setWrong] = useState<string | null>(null);
  // Whoever had it before, else the person setting it, if they take sessions.
  const trainer = picked ?? (trainers?.some((t) => t.id === d.trainerId) ? d.trainerId! : trainers?.find((t) => t.me)?.id ?? "");
  const set = d.status === "Scheduled";
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const found = linkInInvitation(e.clipboardData.getData("text"));
    if (found) { e.preventDefault(); setLink(found); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const iso = fromEtInput(at)?.replace(/\.\d{3}Z$/, "Z") ?? null;
    const no = !iso || Date.parse(iso) <= Date.now() ? "Pick a day and time that is still ahead." : !trainer ? "Pick who takes this session."
      : !zoomLink(link) ? "Paste the link that joins the Zoom meeting. It has /j/ in it. A link that starts the meeting (/s/) would make the handler the host." : null;
    setWrong(no);
    if (no || !iso) return;
    if (await run(() => sessionsApi.schedule(d.id, { rev: d.rev, startsAt: iso, minutes, trainer, link: zoomLink(link)! }), `Saved: ${etTime(iso)}.`)) setChange(false);
  };
  return (
    <Section id="time" title={set ? "Day, time and link" : "Set a time"}>
      {set && !change ? (
        <>
          <p>{etTime(d.startsAt)}, {d.minutes} minutes{d.trainer ? `, with ${d.trainer}` : ""}.</p>
          <p className="os-acts">
            {d.link && <a className="btn-line" href={d.link} target="_blank" rel="noopener noreferrer">Join on Zoom<span className="sr-only"> (opens in a new tab)</span></a>}
            <button type="button" className="btn-line" onClick={() => setChange(true)}>Change</button>
          </p>
        </>
      ) : (
        <form className="stack os-form" onSubmit={(e) => void save(e)} noValidate>
          <div className="os-two">
            <div className="field"><label htmlFor={`${id}-at`}>Day and time (Eastern)</label><input id={`${id}-at`} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></div>
            <div className="field"><label htmlFor={`${id}-m`}>How long</label>
              <select id={`${id}-m`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{SESSION_LENGTHS.map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></div>
          </div>
          <div className="field">
            <label htmlFor={`${id}-t`}>Trainer</label>
            <select id={`${id}-t`} value={trainer} disabled={!trainers} onChange={(e) => setPicked(e.target.value)}>
              <option value="">{trainers ? "Pick someone" : listErr ? "Couldn’t load the trainers" : "Loading…"}</option>
              {trainers?.map((t) => <option key={t.id} value={t.id}>{t.name}{t.me ? " (you)" : ""}</option>)}
            </select>
            <p className="hint">Anyone with the Handler training role. The handler sees &ldquo;a WCF trainer&rdquo;, never the name.</p>
          </div>
          <div className="field">
            <label htmlFor={`${id}-l`}>Zoom link</label>
            <input id={`${id}-l`} type="url" inputMode="url" autoComplete="off" value={link} aria-describedby={`${id}-lh`} onPaste={paste} onChange={(e) => setLink(e.target.value)} />
            <p id={`${id}-lh`} className="hint">Make the meeting in Zoom, then paste its invitation here. The app keeps only the link to join.</p>
          </div>
          {wrong && <p className="error" role="alert">{wrong}</p>}
          <p className="hint">Saving emails the handler the day and time if it is new. The email says only that they have a meeting with WCF.</p>
          <p className="os-acts">
            <button className="btn-red" disabled={busy}>{busy ? "Saving…" : set ? "Save the change" : "Set this time"}</button>
            {set && <button type="button" className="btn-line" onClick={() => { setChange(false); setWrong(null); }}>Keep it as it is</button>}
          </p>
        </form>
      )}
    </Section>
  );
}

const typed = (d: StaffSessionDetail) => ({ rough: d.rough ?? "", ...Object.fromEntries(PART_KEYS.map((k) => [k, d[k] ?? ""])) }) as Record<PartKey | "rough", string>;

/** Notes typed and not saved yet, by session, for as long as this tab is open: they are still there after a look at another page. Never kept in the browser. */
const drafts = new Map<string, { rev: StaffSessionDetail["rev"]; v: ReturnType<typeof typed> }>();

function Notes({ d, busy, run }: { d: StaffSessionDetail; busy: boolean; run: Run }) {
  const id = useId();
  const [v, setV] = useState(() => drafts.get(d.id)?.v ?? typed(d));
  // The session was saved by someone in between: say so, since saving these would replace what is there.
  const [from, setFrom] = useState(() => drafts.get(d.id)?.rev ?? d.rev);
  const shared = d.status === "Done", started = d.startsAt !== null && Date.parse(d.startsAt) <= Date.now();
  const dirty = JSON.stringify(v) !== JSON.stringify(typed(d)), empty = PART_KEYS.every((k) => !v[k].trim());
  useEffect(() => { if (dirty) drafts.set(d.id, { rev: from, v }); else drafts.delete(d.id); }, [d.id, dirty, from, v]);
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);
  const save = (share: boolean) => run(async () => {
    const r = await sessionsApi.notes(d.id, { rev: d.rev, share, ...v });
    setV(typed(r.session));
    setFrom(r.session.rev);
    return r;
  }, !share ? "Draft saved. The handler can’t see it." : shared ? "Updated in the handler’s account. It shows as new again." : "Shared. The notes are in the handler’s account.");
  return (
    <Section id="notes" title="Notes" hint={shared ? `In the handler’s account since ${etTime(d.sharedOn)}. ${d.seenOn ? "They have read them." : "Not read yet."}` : sessionOver(d) ? "The handler sees that the notes are on the way." : undefined}>
      <div className="stack os-form">
        {dirty && from !== d.rev && <p className="notice-plain">This session was changed after you typed these notes. Check them before you save.</p>}
        <div className="field">
          <label htmlFor={`${id}-r`}>Your own notes</label>
          <textarea id={`${id}-r`} rows={4} maxLength={ROUGH_MAX} value={v.rough} aria-describedby={`${id}-rh`} onChange={(e) => setV({ ...v, rough: e.target.value })} />
          <p id={`${id}-rh`} className="hint">Type these during the call. Only WCF staff see them, never the handler.</p>
        </div>
        <h3 className="os-for">For the handler</h3>
        <p className="hint os-tight">About this dog and what to do next. Leave out anything about the handler&rsquo;s own health. If you&rsquo;re worried about them, tell the safety lead instead.</p>
        {PART_KEYS.map((k) => (
          <div key={k} className="field">
            <label htmlFor={`${id}-${k}`}>{PART[k].label}</label>
            <textarea id={`${id}-${k}`} rows={3} maxLength={PART_MAX} value={v[k]} aria-describedby={`${id}-${k}h`} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            <p id={`${id}-${k}h`} className="hint">{PART[k].hint}</p>
          </div>
        ))}
        {!started && <p className="hint">You can share these once the session has started. Until then, save a draft.</p>}
        <p className="os-acts">
          <button type="button" className="btn-red" disabled={busy || !started || empty || (shared && !dirty)} onClick={() => void save(true)}>{busy ? "Saving…" : shared ? "Share the changes" : "Share with the handler"}</button>
          {!shared && <button type="button" className="btn-line" disabled={busy || !dirty} onClick={() => void save(false)}>Save a draft</button>}
        </p>
      </div>
    </Section>
  );
}

function PartsRead({ p }: { p: SessionParts }) {
  return (
    <dl className="os-parts">
      {PART_KEYS.filter((k) => p[k]).map((k) => (
        <div key={k}><dt>{PART[k].label}</dt><dd>{k === "practiceNext" ? <ul>{practiceItems(p[k]).map((x, i) => <li key={i}>{x}</li>)}</ul> : p[k]}</dd></div>
      ))}
    </dl>
  );
}

function CallOff({ d, busy, run }: { d: StaffSessionDetail; busy: boolean; run: Run }) {
  const [sure, setSure] = useState(false);
  return (
    <Section id="off" title="Call it off">
      {!sure ? <button type="button" className="btn-line" onClick={() => setSure(true)}>Call off this session</button> : (
        <>
          <p>We&rsquo;ll email the handler that it isn&rsquo;t going ahead. They can ask for another one. This can&rsquo;t be undone.</p>
          <p className="os-acts">
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void run(() => sessionsApi.cancel(d.id, d.rev), "Called off.")}>Yes, call it off</button>
            <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
          </p>
        </>
      )}
    </Section>
  );
}
