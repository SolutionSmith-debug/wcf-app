import { useEffect } from "react";
import { onLink } from "../lib/router";
import { LEGAL, UPDATED, type LegalDoc } from "../legal/content";
import { LegalFooter } from "../components/LegalFooter";

/** Public notice pages: readable without signing in. */
export function LegalPage({ doc, signedIn }: { doc: LegalDoc; signedIn: boolean }) {
  const d = LEGAL[doc];
  useEffect(() => {
    document.title = `${d.title} · WCF`;
    return () => { document.title = "WCF"; };
  }, [d.title]);
  return (
    <div className="legal">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a href="/" onClick={onLink} className="brand">
          <img src="/wordmark-white.png" alt="Warriors Choice Foundation home" width="240" height="21" />
        </a>
        <a href="/" onClick={onLink} className="top-link">{signedIn ? "Back to the app" : "Staff sign-in"}</a>
      </header>
      <div className="redbar" aria-hidden="true" />
      <main id="main" tabIndex={-1} className="legal-main">
        <h1>{d.title}</h1>
        <p className="fresh">Last updated {UPDATED}</p>
        <div className="legal-body">{d.body}</div>
      </main>
      <LegalFooter />
    </div>
  );
}
