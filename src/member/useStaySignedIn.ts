import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { memberApi } from "./api";

const WARN_S = 5 * 60;
const PING_EVERY_MS = 4 * 60 * 1000;
/** Fired by a page that is busy sending files. */
export const BUSY_EVENT = "wcf:busy";

/**
 * Keeps an active member signed in and warns a quiet one five minutes before sign-out.
 * The server decides when a session ends. This tells it about typing and scrolling (at most every
 * four minutes), so nobody is signed out in the middle of a long form.
 */
export function useStaySignedIn(idleSeconds: number, onEnd: (why: string) => void): { minutesLeft: number | null; stay: () => void } {
  const [minutesLeft, setLeft] = useState<number | null>(null);
  const input = useRef(Date.now()), contact = useRef(Date.now()), asking = useRef(false);
  // How many quiet seconds the server said were left when it last answered. It can be up to a minute under the whole 30 (the
  // server notes the time once a minute), so each answer's own number is counted down, never the first one again.
  const idle = useRef(idleSeconds);

  const ping = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      idle.current = (await memberApi.session()).idleSeconds;
      contact.current = Date.now();
      setLeft(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onEnd(e.code);
    } finally {
      asking.current = false;
    }
  }, [onEnd]);

  useEffect(() => {
    const bump = () => { input.current = Date.now(); };
    const evs = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    // A long upload counts as being here (the upload itself keeps the server's session going).
    window.addEventListener(BUSY_EVENT, bump);
    const tick = () => {
      const quiet = Date.now() - contact.current, left = idle.current - quiet / 1000;
      if (left <= 0) return onEnd("idle");
      if (left <= WARN_S) return setLeft(Math.max(1, Math.ceil(left / 60)));
      if (input.current > contact.current && quiet > PING_EVERY_MS) void ping();
    };
    const t = window.setInterval(tick, 5000);
    // A phone or laptop waking up checks straight away, before anything private is shown.
    document.addEventListener("visibilitychange", tick);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      window.removeEventListener(BUSY_EVENT, bump);
      document.removeEventListener("visibilitychange", tick);
      window.clearInterval(t);
    };
  }, [onEnd, ping]);

  return { minutesLeft, stay: () => void ping() };
}
