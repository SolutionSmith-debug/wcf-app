import { useEffect, useState } from "react";

export type Route =
  | { name: "home" }
  | { name: "work"; filter: string }
  | { name: "person"; id: string }
  | { name: "login"; error: string | null }
  | { name: "notfound" };

export function parse(loc: Location): Route {
  const p = loc.pathname.replace(/\/+$/, "") || "/";
  const q = new URLSearchParams(loc.search);
  if (p === "/") return { name: "home" };
  if (p === "/work") return { name: "work", filter: q.get("filter") ?? "all" };
  if (p === "/login") return { name: "login", error: q.get("error") };
  const m = /^\/person\/([A-Za-z0-9]{15,18})$/.exec(p);
  if (m) return { name: "person", id: m[1] };
  return { name: "notfound" };
}

export function navigate(to: string): void {
  if (to === location.pathname + location.search) return;
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(() => parse(location));
  useEffect(() => {
    const on = () => setR(parse(location));
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return r;
}

/** Same-origin link that navigates without a reload. Modifier-clicks open normally. */
export function onLink(e: React.MouseEvent<HTMLAnchorElement>): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = e.currentTarget.getAttribute("href");
  if (!href || !href.startsWith("/")) return;
  e.preventDefault();
  navigate(href);
}
