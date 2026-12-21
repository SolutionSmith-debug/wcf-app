import { useEffect } from "react";
import { onLink } from "../lib/router";
import { LEGAL, UPDATED, type LegalDoc } from "../legal/content";
import { LegalFooter } from "../components/LegalFooter";
import { CrisisLine } from "../components/CrisisLine";

/** Public notice pages: readable without signing in. */
export function LegalPage({ doc, signedIn }: { doc: LegalDoc; signedIn: boolean }) {
  const d = LEGAL[doc];
  const member = doc === "member-privacy" || doc === "member-terms";
  useEffect(() => {
    document.title = `${d.title} · WCF`;
    return () => { document.title = "WCF"; };
  }, [d.title]);
  return (
    <div className="legal">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a href={member ? "/member" : "/"} onClick={onLink} className="brand">
          <img src="/wordmark-white.png" alt="Warriors Choice Foundation home" width="240" height="21" />
        </a>
        <div className="top-links">
          {(member || !signedIn) && <a href="/member" onClick={onLink} className="top-link">Member page</a>}
          {!member && <a href="/" onClick={onLink} className="top-link">{signedIn ? "Back to the app" : "Staff sign-in"}</a>}
        </div>
      </header>
      <div className="redbar" aria-hidden="true" />
      {member && <CrisisLine />}
      <main id="main" tabIndex={-1} className="legal-main">
        <h1>{d.title}</h1>
        <p className="fresh">Last updated {UPDATED}</p>
        <div className="legal-body">{d.body}</div>
      </main>
      <LegalFooter member={member} />
    </div>
  );
}
