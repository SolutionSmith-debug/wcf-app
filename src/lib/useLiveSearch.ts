import { useEffect, useState } from "react";
import { errorText } from "./api";

/** How long typing has to stop before Salesforce is asked, so a whole name is one or two questions and not one a letter. */
export const SEARCH_WAIT_MS = 250;

/** What is typed, once typing stops. Nothing until there is a letter or a number in it. now() is Enter: don't wait. */
export function useSettled(text: string): { term: string; settled: string; asked: number; now: () => void } {
  const t = text.trim(), term = /[\p{L}\p{N}]/u.test(t) ? t : "";
  const [settled, setSettled] = useState("");
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!term) { setSettled(""); return; }
    const wait = setTimeout(() => setSettled(term), SEARCH_WAIT_MS);
    return () => clearTimeout(wait);
  }, [term]);
  return { term, settled: term ? settled : "", asked, now: () => { setSettled(term); setAsked((n) => n + 1); } };
}

export interface Answer<T> { q: string; data: T | null; err: string | null }

/**
 * Search as you type (Seth, Dec 23 2026: everywhere staff look someone up). The last answer stays on screen until the next one
 * arrives, and an older answer never replaces a newer one. ask must send the text in a POST body: it never goes in an address.
 */
export function useLiveSearch<T>(text: string, ask: (q: string) => Promise<T>): { term: string; answer: Answer<T> | null; busy: boolean; now: () => void } {
  const { term, settled, asked, now } = useSettled(text);
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  useEffect(() => {
    if (!settled) { setAnswer(null); return; }
    let live = true;
    ask(settled).then((data) => live && setAnswer({ q: settled, data, err: null })).catch((e) => live && setAnswer({ q: settled, data: null, err: errorText(e) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, asked]);
  return { term, answer: term ? answer : null, busy: term !== "" && answer?.q !== term, now };
}
