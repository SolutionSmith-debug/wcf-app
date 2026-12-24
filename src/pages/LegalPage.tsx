import { useEffect } from "react";
import { onLink } from "../lib/router";
import { LEGAL, UPDATED, type LegalDoc } from "../legal/content";
import { LegalFooter } from "../components/LegalFooter";
import { BackButton } from "../components/BackButton";
import { CrisisLine } from "../components/CrisisLine";
import { ReadingHelp, ReadingHelpButton, useTextSize } from "../member/ReadingHelp";

/**
 * Public notice pages: readable without signing in. The notices a member's pages link to (theirs, cookies and
 * accessibility) carry "Reading help" too: text size and read-aloud, the same as every member screen.
 */
export default function LegalPage({ doc, signedIn }: { doc: LegalDoc; signedIn: boolean }) {
  const d = LEGAL[doc];
  const member = doc === "member-privacy" || doc === "member-terms";
  const reading = member || doc === "cookies" || doc === "accessibility";
  const textSize = useTextSize();
  useEffect(() => {
    document.title = `${d.title} · WCF`;
    return () => { document.title = "WCF"; };
  }, [d.title]);
  return (
    <div className="legal" data-text={reading ? textSize : undefined}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a href={member ? "/member" : "/"} onClick={onLink} className="brand">
          <img src="/brand-white.png" alt="Warriors Choice Foundation home" width="292" height="38" />
        </a>
        <div className="top-links">
          {reading && <ReadingHelpButton />}
          {/* On a phone the links keep their first word, so the header stays on one line beside "Reading help". */}
          {(member || !signedIn) && <a href="/member" onClick={onLink} className="link-btn top-link">Member<span className="top-link-more"> page</span></a>}
          {!member && !signedIn && <a href="/" onClick={onLink} className="link-btn top-link">Staff<span className="top-link-more"> sign-in</span></a>}
        </div>
      </header>
      <div className="redbar" aria-hidden="true" />
      {member && <CrisisLine />}
      {reading && <ReadingHelp page={d.title} />}
      <main id="main" tabIndex={-1} className="legal-main">
        <BackButton parent={member ? { href: "/member", label: "member page" } : { href: "/", label: signedIn ? "the app" : "sign-in" }} name={(r) => (r.name === "member" ? "member page" : "the app")} />
        <h1>{d.title}</h1>
        <p className="fresh">Last updated {UPDATED}</p>
        <div className="legal-body">{d.body}</div>
      </main>
      <LegalFooter member={member} />
    </div>
  );
}
