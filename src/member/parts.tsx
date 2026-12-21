import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { CrisisLine } from "../components/CrisisLine";
import { LegalFooter } from "../components/LegalFooter";

export function MemberFrame({ title, onSignOut, sample, children }: { title: string; onSignOut?: () => void; sample?: boolean; children: ReactNode }) {
  useEffect(() => {
    // Neutral on purpose: titles end up in browser history on shared devices.
    document.title = `${title} · WCF`;
    return () => { document.title = "WCF"; };
  }, [title]);
  return (
    <div className="member">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a href="/member" onClick={onLink} className="brand">
          <img src="/wordmark-white.png" alt="Warriors Choice Foundation home" width="240" height="21" />
        </a>
        {onSignOut && <button type="button" className="link-btn" onClick={onSignOut}>Sign out</button>}
      </header>
      <div className="redbar" aria-hidden="true" />
      <CrisisLine />
      {sample && <div className="sample" role="region" aria-label="Sample data notice">Sample data. This person is made up.</div>}
      <main id="main" tabIndex={-1} className="member-main">{children}</main>
      <LegalFooter member />
    </div>
  );
}

/** Shows a problem or a confirmation and moves to it, so it is seen and read out. */
export function Message({ msg }: { msg: { ok: boolean; text: string } | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (msg) ref.current?.focus();
  }, [msg]);
  return msg ? <p ref={ref} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p> : null;
}

export function EmailField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Email address</label>
      <input id={id} type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function PasswordField({ value, onChange, fresh = false }: { value: string; onChange: (v: string) => void; fresh?: boolean }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{fresh ? "Choose a password" : "Password"}</label>
      {fresh && <p className="hint" id={`${id}-h`}>At least 12 characters. A few words together work well, and spaces are fine.</p>}
      <div className="field-row">
        <input id={id} type={show ? "text" : "password"} name="password" autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false}
          required maxLength={600} aria-describedby={fresh ? `${id}-h` : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn-line" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}<span className="sr-only"> password</span></button>
      </div>
    </div>
  );
}

export function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>6-digit code from the email</label>
      <input id={id} className="code-input" type="text" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={9} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export const SharedDevice = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
  <Check checked={checked} onChange={onChange}>This is a shared or public device. Don&rsquo;t remember it.</Check>
);

/** One request at a time, with its message. */
export function useAction(errorText: (e: unknown) => string) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (work: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await work();
      if (done) setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, msg, setMsg, run };
}

/** The warning before sign-out. */
export function StillThere({ minutes, onStay, onOut }: { minutes: number; onStay: () => void; onOut: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="still" aria-labelledby="still-h" aria-describedby="still-p" onCancel={(e) => { e.preventDefault(); onStay(); }}>
      <h2 id="still-h">Are you still there?</h2>
      <p id="still-p">To keep your information private, you&rsquo;ll be signed out in about {minutes} minute{minutes === 1 ? "" : "s"}.</p>
      <div className="search-row">
        <button type="button" className="btn-red" onClick={onStay}>Stay signed in</button>
        <button type="button" className="btn-line" onClick={onOut}>Sign out now</button>
      </div>
    </dialog>
  );
}

/** The terms or privacy notice changed since this member last agreed to them. */
export function NoticesChanged({ refresh }: { refresh: () => Promise<void> }) {
  const a = useAction(memberError);
  return (
    <section className="notice-plain" aria-label="Changed notices">
      <Message msg={a.msg} />
      <p>We changed our <a href="/member/terms" target="_blank" rel="noopener">terms<span className="sr-only"> (opens in a new tab)</span></a> or <a href="/member/privacy" target="_blank" rel="noopener">privacy notice<span className="sr-only"> (opens in a new tab)</span></a> since you last agreed to them. Please read what&rsquo;s new.</p>
      <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.acceptNotices(); await refresh(); })}>I&rsquo;ve read them and agree</button>
    </section>
  );
}
