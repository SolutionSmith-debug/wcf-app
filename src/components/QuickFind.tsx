import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { dueDate } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { onLink } from "../lib/router";
import type { FindData } from "../lib/tools-types";
import { offered } from "../lib/tracks";
import { useLiveSearch } from "../lib/useLiveSearch";
import { Icon } from "./Icon";
import { Hit, whyFound } from "./PersonFind";

/** "/" opens search unless this is "off" (WCAG 2.1.4: a one-key shortcut can be turned off). Ctrl+K and Cmd+K always work. */
const SLASH_KEY = "wcf.quickfind.slash";
/** The key name printed on the search button: Command on a Mac, Ctrl elsewhere. Both always work. */
const KEY_LABEL = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "\u2318 K" : "Ctrl K";

/** The most people the quick search lists (cleanFind). */
const PEOPLE_MAX = 8;

function slashAllowed(): boolean {
  try { return localStorage.getItem(SLASH_KEY) !== "off"; } catch { return true; }
}

/** Typing somewhere already: "/" is a character there, not a shortcut. */
function typingIn(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
}

/**
 * The quick search key: Ctrl+K (Cmd+K on a Mac) or "/" from any staff page, or the Search button in the header.
 * People, cohorts, dogs and events by name from Salesforce, and the app's own pages. The search text is sent in a POST body,
 * never in an address.
 */
export function QuickFind({ pages }: { pages: { href: string; label: string }[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [q, setQ] = useState("");
  const { term, answer, busy, now } = useLiveSearch<FindData>(q, api.find);
  const data = answer?.data ?? null, err = answer?.err ?? null, shown = answer?.q ?? "";
  const [slash, setSlash] = useState(slashAllowed);
  const ids = useId();
  // A dog has its own page for whoever looks after dogs. Other staff open the person it is with.
  const dogPages = offered(useMyTrack(), "dogs");

  const show = useCallback(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    back.current = document.activeElement as HTMLElement | null;
    d.showModal();
    input.current?.focus();
    input.current?.select();
  }, []);
  const hide = () => dialog.current?.close();

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (dialog.current?.open) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      } else if (slash && e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !typingIn(e.target)) {
        e.preventDefault();
        show();
      }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [slash, show]);

  const onClose = () => {
    setQ("");
    const b = back.current;
    back.current = null;
    if (b && document.contains(b)) b.focus();
  };

  // A link inside the app: go there and close. (Ctrl-click and the like open a new tab as usual.)
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onLink(e);
    if (e.defaultPrevented) {
      back.current = null;
      hide();
    }
  };

  // Up and down arrows move between the search box and the results.
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const stops = [input.current, ...Array.from(results.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [])].filter(Boolean) as HTMLElement[];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    if (at < 0 || stops.length < 2) return;
    e.preventDefault();
    stops[(at + (e.key === "ArrowDown" ? 1 : stops.length - 1)) % stops.length].focus();
  };

  const toggleSlash = (on: boolean) => {
    setSlash(on);
    try { localStorage.setItem(SLASH_KEY, on ? "on" : "off"); } catch { /* private mode: this visit only */ }
  };

  const lower = term.toLowerCase();
  // One letter finds pages with a word that starts with it; more find any part.
  const pageHits = !term ? [] : pages.filter((p) => { const l = p.label.toLowerCase(); return lower.length === 1 ? l.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(lower)) : l.includes(lower); });
  const total = data ? data.people.length + data.cohorts.length + data.dogs.length + data.events.length : 0;
  const said = !term
    ? ""
    : busy ? "Searching…"
    : err ? ""
    : data ? (total + pageHits.length === 0 ? "No matches." : [
      plural(data.people.length, "person", "people"), plural(data.cohorts.length, "cohort"), plural(data.dogs.length, "dog"), plural(data.events.length, "event"), plural(pageHits.length, "page"),
    ].join(", ") + ".") : "";

  return (
    <>
      <button type="button" className="find-btn cut" onClick={show} aria-keyshortcuts={slash ? "Control+K Meta+K /" : "Control+K Meta+K"}>
        <Icon name="search" size={18} /><span className="find-word">Search</span><span className="find-keys" aria-hidden="true">{KEY_LABEL}</span>
      </button>
      {/* Outside the dark header, so it takes the page's own colors. */}
      {createPortal(<dialog ref={dialog} className="find" aria-labelledby={`${ids}-h`} onClose={onClose}>
        <div className="find-in" onKeyDown={onKey}>
          <div className="find-head">
            <h2 id={`${ids}-h`}>Search</h2>
            <button type="button" className="link-btn" onClick={hide}>Close</button>
          </div>
          <form role="search" onSubmit={(e) => { e.preventDefault(); if (err) now(); else results.current?.querySelector<HTMLAnchorElement>("a[href]")?.focus(); }}>
            <label htmlFor={`${ids}-q`} className="find-label">Name, email or phone, a cohort, a dog, an event, or a page</label>
            <input
              ref={input} id={`${ids}-q`} type="search" value={q} maxLength={80} autoComplete="off" spellCheck={false}
              onChange={(e) => setQ(e.target.value)} aria-describedby={`${ids}-hint`}
            />
            <p id={`${ids}-hint`} className="hint">Results show as you type. Email and phone start at two letters or numbers. The down arrow moves to the results.</p>
          </form>
          <p className="find-count" role="status">{said}</p>
          {err && <p className="error" role="alert">{err}</p>}
          <div ref={results} className="find-results">
            {pageHits.length > 0 && (
              <Group title="Pages">
                {pageHits.map((p) => <li key={p.href}><a className="link-btn" href={p.href} onClick={go}>{p.label}</a></li>)}
              </Group>
            )}
            {data && data.people.length > 0 && (
              <Group title="People">
                {data.people.map((p) => (
                  <li key={p.id}>
                    <a className="link-btn" href={`/person/${p.id}`} onClick={go}><Hit text={p.name} q={shown} /></a>
                    {(p.by !== "name" || p.place || p.status) && <span className="find-meta">{[whyFound(p), p.place, p.status].filter(Boolean).join(" · ")}</span>}
                  </li>
                ))}
                {data.people.length === PEOPLE_MAX && <li className="find-meta">The first {PEOPLE_MAX} people. Keep typing to narrow it down.</li>}
              </Group>
            )}
            {data && data.cohorts.length > 0 && (
              <Group title="Cohorts">
                {data.cohorts.map((c) => (
                  <li key={c.id}>
                    <a className="link-btn" href={`/resiliency?cohort=${encodeURIComponent(c.id)}`} onClick={go}><Hit text={c.name} q={shown} /></a>
                    {c.status && <span className="find-meta">{c.status}</span>}
                  </li>
                ))}
              </Group>
            )}
            {data && data.dogs.length > 0 && (
              <Group title="Dogs">
                {data.dogs.map((d) => (
                  <li key={d.id}>
                    {dogPages
                      ? <><a className="link-btn" href={`/service-dog/dogs/${d.id}`} onClick={go}>{d.name}</a>{d.handlerId
                        ? <><span className="find-meta">with</span> <a className="link-btn" href={`/person/${d.handlerId}`} onClick={go}>{d.handlerName}</a></>
                        : <span className="find-meta">not placed</span>}</>
                      : d.handlerId
                      ? <><a className="link-btn" href={`/person/${d.handlerId}`} onClick={go}>{d.name}</a><span className="find-meta">with {d.handlerName}</span></>
                      : d.salesforceUrl
                        ? <><a className="link-btn" href={d.salesforceUrl} target="_blank" rel="noopener noreferrer">{d.name}<span className="sr-only"> (opens Salesforce in a new tab)</span></a><span className="find-meta">not placed · Salesforce</span></>
                        : <span>{d.name}</span>}
                  </li>
                ))}
              </Group>
            )}
            {data && data.events.length > 0 && (
              <Group title="Events">
                {data.events.map((e) => (
                  <li key={e.id}>
                    <a className="link-btn" href={`/event-signups/${e.id}`} onClick={go}><Hit text={e.name} q={shown} /></a>
                    {e.start && <span className="find-meta">{dueDate(e.start)}</span>}
                  </li>
                ))}
              </Group>
            )}
            {data && data.hidden.length > 0 && <p className="hint">Some results are left out: your Salesforce access doesn&rsquo;t include {data.hidden.join(" or ")}.</p>}
          </div>
          <label className="find-slash">
            <input type="checkbox" checked={slash} onChange={(e) => toggleSlash(e.target.checked)} />
            Open search with the / key (Ctrl+K or Cmd+K always works)
          </label>
        </div>
      </dialog>, document.body)}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="find-group">
      <h3 id={id}>{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function plural(n: number, one: string, many = one + "s"): string {
  return `${n} ${n === 1 ? one : many}`;
}
