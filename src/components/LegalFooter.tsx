import { onLink } from "../lib/router";
import { LEGAL_DOCS, ORG, SITE } from "../legal/content";

/** Business details and the four notices, on every page (signed in or not). */
export function LegalFooter({ dark = false }: { dark?: boolean }) {
  return (
    <footer className={dark ? "legal-foot dark" : "legal-foot"}>
      <nav aria-label="Policies">
        {LEGAL_DOCS.map((d) => (
          <a key={d.key} href={`/${d.key}`} onClick={onLink}>{d.label}</a>
        ))}
      </nav>
      <p>
        {ORG}, a 501(c)(3) nonprofit based in Jupiter, Florida. <a href={SITE}>warriorschoice.org</a>
      </p>
    </footer>
  );
}
