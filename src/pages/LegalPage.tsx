import { useEffect, type ReactNode } from "react";
import { titleClass } from "../lib/format";
import { onLink } from "../lib/router";
import { LEGAL, UPDATED, type LegalDoc } from "../legal/content";
import { LegalFooter } from "../components/LegalFooter";
import { BackButton } from "../components/BackButton";
import { JumpTo } from "../components/Section";
import { CrisisLine } from "../components/CrisisLine";
import { ReadingHelp, ReadingHelpButton, useTextSize } from "../member/ReadingHelp";

/**
 * Public notice pages: readable without signing in. The notices a member's pages link to (theirs, cookies and
 * accessibility) carry "Reading help" too: text size and read-aloud, the same as every member screen.
 */
export default function LegalPage({ doc, signedIn }: { doc: LegalDoc; signedIn: boolean }) {
  const d = LEGAL[doc];
  const member = doc === "member-privacy" || doc === "member-terms";
  return (
    <PublicPage title={d.title} member={member} reading={member || doc === "cookies" || doc === "accessibility"} signedIn={signedIn}>
      <p className="fresh">Last updated {UPDATED}</p>
      <div className="legal-body">{d.body}</div>
    </PublicPage>
  );
}

/** The frame of a page anyone can read. member = only for members, so it leads back to their side. reading = has "Reading help". */
export function PublicPage({ title, member = false, reading, signedIn, children }: { title: string; member?: boolean; reading: boolean; signedIn: boolean; children: ReactNode }) {
  const textSize = useTextSize();
  useEffect(() => {
    document.title = `${title} · WCF`;
    return () => { document.title = "WCF"; };
  }, [title]);
  return (
    <div className="legal" data-text={reading ? textSize : undefined}>
      <JumpTo className="skip cut" id="main">Skip to content</JumpTo>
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
      {reading && <ReadingHelp page={title} />}
      <main id="main" tabIndex={-1} className="legal-main">
        <BackButton parent={member ? { href: "/member", label: "member page" } : { href: "/", label: signedIn ? "the app" : "sign-in" }} name={(r) => (r.name === "member" ? "member page" : "the app")} />
        <h1 className={titleClass(title)}>{title}</h1>
        {children}
      </main>
      <LegalFooter member={member} />
    </div>
  );
}
