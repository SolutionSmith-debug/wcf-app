import { useEffect, useRef } from "react";

/**
 * Runs when Back brings this page out of the browser's memory, just as it was left. Use it wherever a button sends
 * someone to another site (Stripe, Intuit): without it, that button is still waiting and stays switched off.
 */
export function useCameBack(again: () => void) {
  const latest = useRef(again);
  latest.current = again;
  useEffect(() => {
    const on = (e: PageTransitionEvent) => { if (e.persisted) latest.current(); };
    window.addEventListener("pageshow", on);
    return () => window.removeEventListener("pageshow", on);
  }, []);
}
