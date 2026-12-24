import { useId, type ReactNode } from "react";

/** A row of choices that narrows down what is on the page, with a word saying what it filters. The tabs that change the page are PageTabs. */
export function Filter({ label, wrap, className, children }: { label: string; wrap?: boolean; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className={className ? `filter ${className}` : "filter"} role="group" aria-labelledby={id}>
      <span className="filter-label" id={id}>{label}</span>
      <div className={wrap ? "chips wrap" : "chips"}>{children}</div>
    </div>
  );
}
