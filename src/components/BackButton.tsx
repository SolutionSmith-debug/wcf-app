import type { MouseEvent } from "react";
import { navigate, readCameFrom } from "../lib/router";
import { asLeft, type Parent } from "../lib/back";

/**
 * The red Back button at the top of a page. It goes up one level, to the page this one belongs to, wherever it was opened
 * from (Seth, Dec 29 2026). When that is also the page it was opened from, it opens as it was left: same filter, same place.
 * The frames (Shell, MemberFrame, LegalPage) draw it, so a page never adds its own.
 */
export function BackButton({ parent }: { parent: Parent | null }) {
  if (!parent) return null;
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // Read again: a page can add a step of its own (an open conversation) after this was drawn.
    const now = asLeft(parent, readCameFrom());
    if (now) history.go(-now.steps); else navigate(parent.href, true);
  };
  return <p className="back"><a className="btn-back" href={asLeft(parent, readCameFrom())?.from ?? parent.href} onClick={go}>Back to {parent.label}</a></p>;
}
