import "../styles/feedback.css";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FEEDBACK_KINDS, FEEDBACK_MAX, STATE_SENDER, feedbackProblems, kindInfo, type FeedbackKind, type FeedbackSend, type MyFeedback, type SentFeedback } from "../lib/feedback";
import { shortDate } from "../lib/format";
import { FirstRows } from "./FirstRows";

/** The box where a member or a staff member writes. page: the name of the page they came from, so a bug report starts with it. */
export function FeedbackForm({ page, note, send, errorText, children }: {
  page: string; note: ReactNode; send: (f: FeedbackSend) => Promise<unknown>; errorText: (e: unknown) => string;
  /** Under the button once something was sent. */
  children?: ReactNode;
}) {
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [about, setAbout] = useState(page);
  const [text, setText] = useState("");
  const [bad, setBad] = useState<{ kind?: string; text?: string }>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const first = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const info = kind && kindInfo(kind);

  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const wrong = feedbackProblems({ kind, text });
    setBad(wrong);
    setMsg(null);
    if (wrong.kind) return first.current?.focus();
    if (wrong.text) return box.current?.focus();
    setBusy(true);
    try {
      await send({ kind: kind!, about: about.trim() || null, text: text.trim() });
      setKind(null);
      setAbout("");
      setText("");
      setMsg({ ok: true, text: "Sent. Thank you for telling us." });
    } catch (x) {
      setMsg({ ok: false, text: errorText(x) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel fb-form" onSubmit={(e) => void go(e)} noValidate aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Tell us</h2></div>
      <fieldset className="choose" disabled={busy} aria-describedby={bad.kind ? `${id}-k` : undefined}>
        <legend>What is it?</legend>
        {bad.kind && <p id={`${id}-k`} className="error" role="alert">{bad.kind}</p>}
        <div className="radios">
          {FEEDBACK_KINDS.map((k, i) => (
            <label key={k.key} className={kind === k.key ? "on" : ""}>
              <input ref={i === 0 ? first : undefined} type="radio" name={`${id}-kind`} value={k.key} checked={kind === k.key} aria-invalid={bad.kind ? true : undefined}
                onChange={() => { setKind(k.key); setBad((b) => ({ ...b, kind: undefined })); }} />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-a`}>Which page is it about? <span className="opt">(optional)</span></label>
        <input id={`${id}-a`} type="text" autoComplete="off" maxLength={FEEDBACK_MAX.about} value={about} disabled={busy} onChange={(e) => setAbout(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-t`}>{info ? info.ask : "What would you like to tell us?"}</label>
        <p id={`${id}-th`} className="hint">{info ? `${info.hint} ` : ""}Leave out health details, passwords and card numbers.</p>
        {bad.text && <p id={`${id}-te`} className="error" role="alert">{bad.text}</p>}
        <textarea ref={box} id={`${id}-t`} rows={6} maxLength={FEEDBACK_MAX.text} value={text} disabled={busy} aria-required="true" aria-invalid={bad.text ? true : undefined}
          aria-describedby={`${id}-th${bad.text ? ` ${id}-te` : ""}`} onChange={(e) => { setText(e.target.value); setBad((b) => ({ ...b, text: undefined })); }} />
        {text.length > FEEDBACK_MAX.text - 200 && <p className="hint" role="status">{(FEEDBACK_MAX.text - text.length).toLocaleString("en-US")} characters left.</p>}
      </div>
      <p className="hint">{note}</p>
      <div className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Sending…" : "Send"}</button></div>
      {msg && <p className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {children}
    </form>
  );
}

/** What this person sent before, newest first, and where each one stands. */
export function SentBefore({ data }: { data: MyFeedback }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head"><h2 id={id}>What you sent</h2></div>
      {data.mine.length === 0 ? <p className="empty">Nothing yet.</p> : (
        <>
          <p className="hint">Closed means WCF is finished with it. It doesn&rsquo;t always mean something changed.</p>
          <FirstRows rows={data.mine} what="you sent">{(shown) => <ul className="sent">{shown.map((f, i) => <Sent key={`${f.on}-${i}`} f={f} />)}</ul>}</FirstRows>
          {data.more > 0 && <p className="hint">{data.more.toLocaleString("en-US")} older {data.more === 1 ? "one isn’t" : "ones aren’t"} listed.</p>}
        </>
      )}
    </section>
  );
}
function Sent({ f }: { f: SentFeedback }) {
  return (
    <li>
      <p className="sent-head"><strong>{kindInfo(f.kind).one}</strong> <span className="tag">{STATE_SENDER[f.state]}</span></p>
      <p className="sent-meta">{shortDate(f.on)}{f.about && ` · ${f.about}`}</p>
      <p className="fb-text">{f.text}</p>
    </li>
  );
}
