import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { OUTREACH_STATUSES } from "../lib/types";

/** Saves one outreach update and holds its result message. Used on the person page and the summaries. */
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
      setMsg({ ok: true, text: `Saved as ${status}.` });
      onSaved();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const result = msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>;
  return { busy, save, result, saved: msg?.ok === true };
}

export function OutreachForm({ id, busy, onSave }: { id: string; busy: boolean; onSave: (status: string, note: string) => Promise<boolean> }) {
  const [status, setStatus] = useState<string>("");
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
        <legend>Record outreach</legend>
        <div className="radios">
          {OUTREACH_STATUSES.map((s) => (
            <label key={s} className={status === s ? "on" : ""}>
              <input type="radio" name={`st-${id}`} value={s} checked={status === s} onChange={() => setStatus(s)} />
              {s}
            </label>
          ))}
        </div>
        <label className="note">
          Note (optional)
          <textarea value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="What happened, and what's next" />
        </label>
        <button type="submit" className="btn-red" disabled={!status || busy}>{busy ? "Saving…" : "Save to Salesforce"}</button>
      </fieldset>
    </form>
  );
}
