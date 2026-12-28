import { useEffect, useRef, type ReactNode } from "react";
import { onLink, onLinkHere } from "../lib/router";

export interface PageTab { href: string; label: ReactNode; on: boolean }

/**
 * The tabs under a page's title: links to its other views, with a red bar under the one that is open. On a phone a long row
 * slides sideways, so the open one is brought into view. here: tabs partway down a page, which stays where it is when one is pressed.
 */
export function PageTabs({ label, tabs, className, here }: { label: string; tabs: PageTab[]; className?: string; here?: boolean }) {
  const row = useRef<HTMLElement>(null);
  const open = tabs.findIndex((t) => t.on);
  useEffect(() => {
    const nav = row.current, tab = nav?.children[open] as HTMLElement | undefined;
    if (nav && tab && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  }, [open]);
  return (
    <nav ref={row} className={className ? `vtabs ${className}` : "vtabs"} aria-label={label}>
      {tabs.map((t) => <a key={t.href} href={t.href} onClick={here ? onLinkHere : onLink} aria-current={t.on ? "page" : undefined}>{t.label}</a>)}
    </nav>
  );
}
