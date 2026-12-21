import { useEffect, useRef, type ReactNode } from "react";
import { onLink, type Route } from "../lib/router";
import type { SessionInfo } from "../lib/types";
import { LegalFooter } from "./LegalFooter";

const COMING = ["People & Intake", "Resiliency", "Service Dog", "Development", "Donor Geography", "Community & Events", "Finance", "Systems & Governance"];

// No names in the title: it ends up in browser history on shared devices.
const TITLES: Partial<Record<Route["name"], string>> = { home: "Home", work: "My work", person: "Person", notfound: "Page not found" };

export function Shell(props: { session: SessionInfo; route: Route; onSignOut: () => void; children: ReactNode }) {
  const { session, route } = props;
  const page = route.name === "person" ? `person/${route.id}` : route.name;
  const shown = useRef(page);

  useEffect(() => {
    document.title = `${TITLES[route.name] ?? "Staff app"} · WCF`;
    return () => { document.title = "WCF"; };
  }, [route.name]);

  // Links here don't reload the page, so move focus to the new page's content ourselves.
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [page]);

  const at = (n: Route["name"]) => (route.name === n ? "page" : undefined);
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a href="/" onClick={onLink} className="brand" aria-label="WCF Home">
          <img src="/wordmark-white.png" alt="Warriors Choice Foundation" width="240" height="21" />
        </a>
        <div className="top-right">
          <span className="org" title="Which Salesforce org this app is reading">{session.org}</span>
          <span className="who">{session.user.name}</span>
          <button type="button" className="link-btn" onClick={props.onSignOut}>Sign out</button>
        </div>
      </header>
      <div className="redbar" aria-hidden="true" />
      {session.sampleData && (
        <div className="sample" role="region" aria-label="Sample data notice">Sample data. These people are made up and nothing here is saved to Salesforce.</div>
      )}
      <div className="body">
        <nav className="side" aria-label="Main">
          <a href="/" onClick={onLink} aria-current={at("home")}>Home</a>
          <a href="/work" onClick={onLink} aria-current={at("work")}>My work</a>
          <div className="soon-head">Coming next</div>
          {COMING.map((c) => (
            <span key={c} className="soon">{c}<span className="sr-only"> (not available yet)</span></span>
          ))}
        </nav>
        <main id="main" tabIndex={-1}>
          {props.children}
          <LegalFooter />
        </main>
      </div>
      <nav className="tabs" aria-label="Main">
        <a href="/" onClick={onLink} aria-current={at("home")}>Home</a>
        <a href="/work" onClick={onLink} aria-current={at("work")}>My work</a>
      </nav>
    </div>
  );
}
