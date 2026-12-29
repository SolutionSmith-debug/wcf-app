import { useCallback, useEffect, useRef } from "react";
import { MAX_FORM_PARTS, MAX_SEND_SECONDS } from "../lib/form-time";
import { memberApi } from "./api";

/** A page left alone this long stops counting, until they touch it again. */
const STILL_MS = 120_000;

/**
 * Counts the seconds someone spends on each part of a check-in or application, and sends them with every page turn, when
 * they leave, and when they hand it in (finish). Only while the form is on screen (shown) and in use. Seconds and the part's
 * short name, never an answer. A lost send is dropped quietly: it must never get in the way of the form.
 */
export function useFormTime(form: string, part: string, shown = true): { finish: () => void } {
  const spent = useRef<Record<string, number>>({});
  const now = useRef({ form, part, shown });
  const done = useRef(false);
  const touched = useRef(Date.now());
  now.current = { form, part, shown };

  const send = useCallback((last: boolean) => {
    if (done.current) return;
    const parts = Object.fromEntries(Object.entries(spent.current).filter(([, s]) => s > 0).slice(0, MAX_FORM_PARTS).map(([k, s]) => [k, Math.min(s, MAX_SEND_SECONDS)]));
    if (!last && !Object.keys(parts).length) return;
    spent.current = {};
    done.current = last;
    memberApi.formTime({ form: now.current.form, parts, done: last }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const touch = () => { touched.current = Date.now(); };
    const tick = window.setInterval(() => {
      if (!now.current.shown || document.visibilityState !== "visible" || Date.now() - touched.current > STILL_MS) return;
      const k = now.current.part;
      spent.current[k] = (spent.current[k] ?? 0) + 1;
    }, 1000);
    const hide = () => { if (document.visibilityState === "hidden") send(false); };
    const signs = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"] as const;
    for (const s of signs) window.addEventListener(s, touch, { passive: true });
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.clearInterval(tick);
      for (const s of signs) window.removeEventListener(s, touch);
      document.removeEventListener("visibilitychange", hide);
      send(false);
    };
  }, [send]);

  // A page turn: what the last part took goes now.
  const was = useRef(part);
  useEffect(() => {
    if (was.current === part) return;
    was.current = part;
    touched.current = Date.now();
    send(false);
  }, [part, send]);

  return { finish: useCallback(() => send(true), [send]) };
}
