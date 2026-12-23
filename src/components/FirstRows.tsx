import { useRef, useState, type ReactNode } from "react";

/**
 * The first rows of a long list, and the button that shows the rest. A list only a little longer is shown whole.
 * Put `more` right after the list. Never for high-risk follow-ups or anything else a person has to act on today:
 * those are always shown in full.
 */
export function useFirst<T>(rows: T[], what: string, first = 20): { shown: T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (rows.length <= first * 1.25) return { shown: rows, more: null };
  const flip = () => {
    setAll(!all);
    requestAnimationFrame(() => {
      // Closing takes away the rows above the button, so bring the button back into view.
      if (all) return button.current?.scrollIntoView({ block: "center" });
      // Opening pushes the button past all the new rows: carry on from the first new one, not from the end.
      const row = button.current?.parentElement?.previousElementSibling?.querySelectorAll<HTMLElement>(":scope > li, :scope > tbody > tr")[first];
      if (!row) return;
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
    });
  };
  return {
    shown: all ? rows : rows.slice(0, first),
    more: (
      <p className="list-more">
        <button ref={button} type="button" className="btn-line" aria-expanded={all} onClick={flip}>
          {all ? `Show the first ${first}` : `Show all ${rows.length.toLocaleString()} ${what}`}
        </button>
      </p>
    ),
  };
}

/** The same, for a list that is only drawn some of the time. */
export function FirstRows<T>({ rows, what, first, children }: { rows: T[]; what: string; first?: number; children: (shown: T[]) => ReactNode }) {
  const { shown, more } = useFirst(rows, what, first);
  return <>{children(shown)}{more}</>;
}
