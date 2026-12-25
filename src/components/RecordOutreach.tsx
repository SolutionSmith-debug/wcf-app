import { useEffect, useId, useRef, useState } from "react";
import { api, errorText, timeErrorText } from "../lib/api";
import { onLink } from "../lib/router";
import { QUICK_MINUTES, duration } from "../lib/time";
import { OUTCOMES, outcomeEffect, outcomeLabel } from "../lib/followups";

/** Saves what happened on one follow-up and holds its result message. Used on the person page and the summaries. */
export function useRecordOutreach(id: string, onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);

  // The Save button is disabled or gone after saving, so move focus to the result:
  // keyboard users keep their place and screen readers read it out.
  useEffect(() => {
    if (msg) msgRef.current?.focus();
  }, [msg]);

  /** True when it saved. */
  const save = async (status: string, note: string): Promise<boolean> => {
    setBusy(true);
    setMsg(null);
    try {
      await api.updateOutreach(id, status, note);
      setMsg({ ok: true, text: `Saved: ${outcomeLabel(status)}.` });
      onSaved();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const result = msg && (
    <>
      <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>
      {msg.ok && <TimeAfterOutreach outreachId={id} />}
    </>
  );
  return { busy, save, result, saved: msg?.ok === true };
}

/** "How long did that take?" One tap logs it to My time, with the person and program from the follow-up. */
export function TimeAfterOutreach({ outreachId }: { outreachId: string }) {
  const id = useId();
  const [state, setState] = useState<"ask" | "busy" | "skipped">("ask");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const log = async (minutes: number) => {
    setState("busy");
    setMsg(null);
    try {
      await api.timeAfterOutreach(outreachId, minutes);
      setMsg({ ok: true, text: `${duration(minutes)} added to your time.` });
    } catch (e) {
      setMsg({ ok: false, text: timeErrorText(e) });
      setState("ask");
    }
  };
  if (state === "skipped") return null;
  if (msg?.ok) return <p className="ok" role="status">{msg.text} <a className="link-btn" href="/time" onClick={onLink}>My time</a></p>;
  return (
    <div className="time-ask" role="group" aria-labelledby={`${id}-q`}>
      <span id={`${id}-q`}>How long did that take?</span>
      {QUICK_MINUTES.map((m) => (
        <button key={m} type="button" className="chip" disabled={state === "busy"} onClick={() => void log(m)}>{duration(m)}</button>
      ))}
      <button type="button" className="link-btn" onClick={() => setState("skipped")}>Skip</button>
      {msg && <p className="error" role="alert">{msg.text}</p>}
    </div>
  );
}

/** What happened on a follow-up. It opens in place when someone presses "Record what happened", so the first choice takes the focus. */
export function OutreachForm({ id, reason, busy, onSave, start = "" }: {
  id: string; reason: string; busy: boolean; onSave: (status: string, note: string) => Promise<boolean>;
  /** What is picked when it opens, for someone who just said they reached them. */
  start?: string;
}) {
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const [status, setStatus] = useState<string>(start);
  const [note, setNote] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return;
    if (await onSave(status, note)) {
      setStatus("");
      setNote("");
    }
  };
  return (
    <form className="update" onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>What happened?</legend>
        <div className="radios">
          {OUTCOMES.map((o, k) => (
            <label key={o.value} className={status === o.value ? "on" : ""}>
              <input ref={k === 0 ? first : undefined} type="radio" name={`st-${id}`} value={o.value} checked={status === o.value} onChange={() => setStatus(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
        <p className="hint" role="status">{status && outcomeEffect(status, reason)}</p>
        <label className="note">
          Note (optional)
          <textarea value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="What was said, and what's next" />
        </label>
        <button type="submit" className="btn-red" disabled={!status || busy}>{busy ? "Saving…" : "Save"}</button>
      </fieldset>
    </form>
  );
}
