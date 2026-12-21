import { useEffect, useRef } from "react";

/** Sign out locally after `idleSeconds` without input. The server enforces the same
 *  window; this just takes the screen down instead of leaving data showing. */
export function useIdleLogout(idleSeconds: number, onIdle: () => void): void {
  const last = useRef(Date.now());
  useEffect(() => {
    if (!idleSeconds) return;
    const bump = () => (last.current = Date.now());
    const evs = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = window.setInterval(() => {
      if (Date.now() - last.current > idleSeconds * 1000) onIdle();
    }, 15_000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(t);
    };
  }, [idleSeconds, onIdle]);
}
