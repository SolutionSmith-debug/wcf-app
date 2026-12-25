import type { MouseEvent } from "react";
import { navigate, readCameFrom, routeAt, type Route } from "../lib/router";
import type { Parent } from "../lib/back";

/**
 * The red Back button at the top of a page. It returns to the page this one was opened from, where that page was left.
 * Opened from a link or a bookmark, it goes to the page this one belongs to instead. The frames (Shell, MemberFrame,
 * LegalPage) draw it, so a page never adds its own.
 */
export function BackButton({ parent, name }: { parent: Parent | null; name: (r: Route) => string }) {
  if (!parent) return null;
  const came = readCameFrom();
  const href = came?.from ?? parent.href;
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // Read again: a page can add a step of its own (an open conversation) after this was drawn.
    const now = readCameFrom();
    if (now) history.go(-now.steps); else navigate(href, true);
  };
  return <p className="back"><a className="btn-back" href={href} onClick={go}>Back to {came ? name(routeAt(came.from)) : parent.label}</a></p>;
}
