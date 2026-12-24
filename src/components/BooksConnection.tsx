import { useState, type ReactNode } from "react";
import { booksErrorText } from "../lib/books-api";
import { useCameBack } from "../lib/useCameBack";
import { Section } from "./Section";

/** What Intuit's page sent us back with. whose: the company someone should have picked there. */
export function cameBack(whose: string): { ok: boolean; text: string } | undefined {
  switch (new URLSearchParams(location.search).get("quickbooks")) {
    case "connected": return { ok: true, text: "QuickBooks is connected." };
    case "cancelled": return { ok: false, text: "QuickBooks wasn't connected: the request was turned down on Intuit's page." };
    case "expired": return { ok: false, text: "That took too long, so QuickBooks wasn't connected. Try again." };
    case "failed": return { ok: false, text: `QuickBooks wasn't connected. Try again, signed in to Intuit as someone who manages ${whose}.` };
    default: return undefined;
  }
}

/** Opens Intuit's own page, where someone picks the company and says yes. */
export function Connect({ label, ask }: { label: string; ask: () => Promise<{ url: string }> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useCameBack(() => setBusy(false));
  const go = async () => {
    setBusy(true);
    setErr(null);
    try { location.assign((await ask()).url); } catch (e) { setErr(booksErrorText(e)); setBusy(false); }
  };
  return (
    <>
      <div className="row-actions"><button type="button" className="btn-red" disabled={busy} onClick={() => void go()}>{busy ? "Opening Intuit…" : label}</button></div>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

/** The company the app is connected to, and a way to end it that asks first. */
export function Connection(props: { id: string; title: string; disconnect: () => Promise<unknown>; onEnded: () => void; children: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = async () => {
    setBusy(true);
    setErr(null);
    try { await props.disconnect(); props.onEnded(); } catch (e) { setErr(booksErrorText(e)); setBusy(false); }
  };
  return (
    <Section id={props.id} title={props.title}>
      {props.children}
      <div className="row-actions">
        {asking
          ? <><button type="button" className="btn-stop" disabled={busy} onClick={() => void end()}>Yes, disconnect QuickBooks</button> <button type="button" className="btn-line" disabled={busy} onClick={() => setAsking(false)}>Keep it</button></>
          : <button type="button" className="btn-line" onClick={() => setAsking(true)}>Disconnect</button>}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </Section>
  );
}
