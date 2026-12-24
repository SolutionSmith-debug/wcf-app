import { useEffect, useRef, type ReactNode } from "react";
import { onLink } from "../lib/router";

export interface PageTab { href: string; label: ReactNode; on: boolean }

/**
 * The tabs under a page's title: links to its other views, with a red bar under the one that is open. On a phone a long row
 * slides sideways, so the open one is brought into view.
 */
export function PageTabs({ label, tabs, className }: { label: string; tabs: PageTab[]; className?: string }) {
  const row = useRef<HTMLElement>(null);
  const open = tabs.findIndex((t) => t.on);
  useEffect(() => {
    const nav = row.current, tab = nav?.children[open] as HTMLElement | undefined;
    if (nav && tab && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  }, [open]);
  return (
    <nav ref={row} className={className ? `vtabs ${className}` : "vtabs"} aria-label={label}>
      {tabs.map((t) => <a key={t.href} href={t.href} onClick={onLink} aria-current={t.on ? "page" : undefined}>{t.label}</a>)}
    </nav>
  );
}
