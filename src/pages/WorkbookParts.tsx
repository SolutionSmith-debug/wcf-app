import { useEffect, useRef, useState } from "react";
import { LoadError } from "../components/LoadError";
import { movedOn, workbookError } from "../lib/workbook-api";

// What every tab of Workbook questions uses.

export const Waiting = ({ err, retry }: { err: string | null; retry: (() => void) | null }) => (err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>);


/** What the last change did. It takes the focus, since the button that was pressed often goes away. */
export function Done({ text }: { text: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) ref.current?.focus(); }, [text]);
  return text ? <p ref={ref} tabIndex={-1} className="notice-ok" role="status">{text}</p> : null;
}

/** One change at a time, with what went wrong kept beside what was being changed. onMoved: someone else changed it first, so the page is read again and says so. */
export function useChange(onMoved?: (why: string) => void) {
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setBad(null);
    try { await work(); } catch (e) { if (onMoved && movedOn(e)) onMoved(workbookError(e)); else setBad(workbookError(e)); } finally { setBusy(false); }
  };
  return { busy, run, problem: bad && <p className="error" role="alert">{bad}</p> };
}
