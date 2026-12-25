import { useEffect, useRef } from "react";

/** How often a tab in use tells the app's other tabs that someone is here. */
const TELL_EVERY_MS = 10_000;

/** Sign out locally after `idleSeconds` without input. The server enforces the same
 *  window; this just takes the screen down instead of leaving data showing.
 *  Signing out ends the sign-in in every tab. So input in another tab of the app counts as being here: a tab left open
 *  behind the one someone is working in doesn't sign them out of both. The tabs only tell each other "someone is
 *  here", in this browser, and nothing is kept. */
export function useIdleLogout(idleSeconds: number, onIdle: () => void): void {
  const last = useRef(Date.now());
  useEffect(() => {
    if (!idleSeconds) return;
    const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("wcf-staff-here");
    let told = 0;
    const bump = () => {
      last.current = Date.now();
      if (tabs && last.current - told >= TELL_EVERY_MS) {
        told = last.current;
        tabs.postMessage("here");
      }
    };
    if (tabs) tabs.onmessage = () => { last.current = Date.now(); };
    const evs = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = window.setInterval(() => {
      if (Date.now() - last.current > idleSeconds * 1000) onIdle();
    }, 15_000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(t);
      tabs?.close();
    };
  }, [idleSeconds, onIdle]);
}
