import { useEffect, useRef } from "react";

/**
 * Keeps someone's place in a list they work through. Call `used(i)` when row i's button has done its job and the list is
 * loading again: once the new `rows` are drawn, the row now standing there takes the focus, so the next one is at hand
 * and nobody using a keyboard or a screen reader starts again from the top.
 */
export function useKeepPlace<T extends HTMLElement>(rows: unknown) {
  const list = useRef<T>(null), at = useRef<number | null>(null);
  useEffect(() => {
    if (at.current === null) return;
    const all = list.current?.children;
    const row = (all?.[Math.min(at.current, all.length - 1)] ?? document.getElementById("main")) as HTMLElement | null;
    at.current = null;
    if (!row) return;
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
  }, [rows]);
  return { list, used: (i: number) => { at.current = i; } };
}
