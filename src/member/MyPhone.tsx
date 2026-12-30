import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { PHONE_WORDS, ownPhone } from "../lib/call";
import { memberApi, memberError } from "./api";
import { Message, useAction, useMemberRead } from "./parts";

/** The box for a member's own number. It goes on their record at WCF, and the app only ever shows its last four digits again. */
export function PhoneField({ value, onChange, busy, bad, box }: { value: string; onChange: (v: string) => void; busy: boolean; bad: boolean; box: RefObject<HTMLInputElement | null> }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Your phone number</label>
      <p className="hint" id={`${id}-h`}>It goes on your record at WCF. No other member sees it.</p>
      {bad && <p className="field-error" id={`${id}-e`} role="alert">{PHONE_WORDS}</p>}
      <input ref={box} id={id} type="tel" autoComplete="tel" maxLength={25} value={value} disabled={busy} aria-required="true" aria-invalid={bad || undefined}
        aria-describedby={bad ? `${id}-h ${id}-e` : `${id}-h`} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Add or change the number, saved by itself: on Account, and while a call request is waiting. ending = its last four digits, or null. */
export function MyPhone({ ending, onSaved }: { ending: string | null; onSaved: (ending: string | null) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [bad, setBad] = useState(false);
  const { busy, msg, setMsg, run } = useAction(memberError);
  const box = useRef<HTMLInputElement>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const phone = ownPhone(text);
    setBad(!phone);
    if (!phone) { setMsg(null); box.current?.focus(); return; }
    void run(async () => {
      onSaved((await memberApi.savePhone(phone)).phoneEnding);
      setOpen(false);
      setText("");
    }, "Your phone number is saved.");
  };
  if (!open) {
    return (
      <>
        <Message msg={msg} />
        <p><button type="button" className="btn-line" onClick={() => { setMsg(null); setOpen(true); }}>{ending ? "Change your phone number" : "Add your phone number"}</button></p>
      </>
    );
  }
  return (
    <form className="stack" onSubmit={save} noValidate>
      <PhoneField value={text} onChange={(v) => { setText(v); setBad(false); }} busy={busy} bad={bad} box={box} />
      <Message msg={msg} />
      <p className="form-actions">
        <button type="submit" className="btn-line" disabled={busy}>{busy ? "Saving…" : "Save my number"}</button>
        <button type="button" className="link-btn" disabled={busy} onClick={() => { setMsg(null); setBad(false); setText(""); setOpen(false); }}>Cancel</button>
      </p>
    </form>
  );
}

/** "Your phone number" on Account, for every account. */
export function PhonePanel({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.phone, onEnd);
  const [saved, setSaved] = useState<{ ending: string | null } | null>(null);
  const now = saved ?? (r.data && { ending: r.data.phoneEnding });
  return (
    <section className="panel" aria-labelledby="number-h">
      <div className="panel-head"><h2 id="number-h">Your phone number</h2></div>
      {!now && !r.problem && <p className="empty">Loading…</p>}
      {!now && r.problem && <p className="empty">Your phone number can&rsquo;t be checked right now.</p>}
      {now && (
        <>
          <p>{now.ending ? <>WCF has a number for you ending in <strong>{now.ending}</strong>.</> : "WCF doesn’t have a phone number for you."}</p>
          <MyPhone ending={now.ending} onSaved={(ending) => setSaved({ ending })} />
        </>
      )}
    </section>
  );
}
