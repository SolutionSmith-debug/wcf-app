// Cloudflare Turnstile on the create-account, sign-up and new-password pages (worker/turnstile.ts checks the answer).
// Nothing loads while the check is off. When it's on, Cloudflare's script loads on these pages only, and the check
// runs when the person presses a button: most people never see it, and someone who does gets Cloudflare's own
// accessible prompt in the box below the form.

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { memberApi } from "./api";

interface Turnstile {
  render(el: HTMLElement, o: Record<string, unknown>): string;
  execute(id: string): void;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window { turnstile?: Turnstile }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<Turnstile> | null = null;
function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("no turnstile")));
    s.onerror = () => {
      loading = null;
      reject(new Error("turnstile didn't load"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** How long to wait for an answer: on its own, and while the person is doing what it asks. */
const QUIET_MS = 20_000, ASKING_MS = 180_000;

/**
 * `box` goes on the element the check may show in (pass it as a ref). `token()` runs the check and gives the answer
 * to send with the form, or undefined when the check is off. Each answer works once, so every press runs it again.
 * A check that never answers ends with an error the page shows: before, the button stayed grey and nothing said why.
 * `asking` is true while Cloudflare wants the person to do something in the box.
 */
export function useBotCheck(action: "join" | "reset" | "signup") {
  const [siteKey, setSiteKey] = useState<string | null | undefined>(undefined);
  // A callback ref (setNode), so the check follows the box when a page moves to its next step.
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const widget = useRef<{ ts: Turnstile; id: string } | null>(null);
  const waiting = useRef<{ ok: (t: string) => void; no: (e: Error) => void; wait: (ms: number) => void } | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    memberApi.botCheck().then((r) => { if (live) setSiteKey(r.siteKey); }).catch(() => { if (live) setSiteKey(null); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!siteKey || !node) return;
    let gone = false;
    loadTurnstile().then((ts) => {
      if (gone) return;
      const id = ts.render(node, {
        sitekey: siteKey, action, execution: "execute", appearance: "interaction-only", "response-field": false,
        callback: (t: string) => { waiting.current?.ok(t); waiting.current = null; },
        "error-callback": () => { waiting.current?.no(new Error("bot_check")); waiting.current = null; return true; },
        "before-interactive-callback": () => { if (waiting.current) { waiting.current.wait(ASKING_MS); setAsking(true); } },
        "after-interactive-callback": () => { waiting.current?.wait(QUIET_MS); setAsking(false); },
        "unsupported-callback": () => { waiting.current?.no(new Error("bot_check")); waiting.current = null; },
        "timeout-callback": () => { waiting.current?.no(new Error("bot_check")); waiting.current = null; },
      });
      widget.current = { ts, id };
    }).catch(() => { /* the Worker will say no, and the page says to reload */ });
    return () => {
      gone = true;
      if (widget.current) widget.current.ts.remove(widget.current.id);
      widget.current = null;
    };
  }, [siteKey, node, action]);

  const token = useCallback(async (): Promise<string | undefined> => {
    const w = widget.current;
    if (!siteKey || !w) return undefined;
    let timer = 0;
    return new Promise<string>((ok, no) => {
      const wait = (ms: number) => {
        clearTimeout(timer);
        timer = window.setTimeout(() => { waiting.current = null; no(new ApiError(0, "bot_check_stuck")); }, ms);
      };
      waiting.current = { ok, no, wait };
      wait(QUIET_MS);
      w.ts.reset(w.id);
      w.ts.execute(w.id);
    }).catch((e: unknown) => {
      if (e instanceof ApiError) throw e;
      return undefined; // the Worker says no, and the page says what to do
    }).finally(() => { clearTimeout(timer); setAsking(false); });
  }, [siteKey]);

  return { box: setNode, token, asking };
}
