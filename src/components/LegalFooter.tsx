import { onLink } from "../lib/router";
import { MEMBER_DOCS, ORG, SITE, STAFF_DOCS } from "../legal/links";

/** Business details the notices and "Is it really WCF?", on every page (signed in or not). */
export function LegalFooter({ dark = false, member = false }: { dark?: boolean; member?: boolean }) {
  return (
    <footer className={dark ? "legal-foot dark" : "legal-foot"}>
      <nav aria-label="Policies and help">
        {(member ? MEMBER_DOCS : STAFF_DOCS).map((d) => (
          <a key={d.href} className="link-btn" href={d.href} onClick={onLink}>{d.label}</a>
        ))}
      </nav>
      <p>
        {ORG}, a 501(c)(3) nonprofit based in Jupiter, Florida. <a className="link-btn" href={SITE}>warriorschoice.org</a>
      </p>
    </footer>
  );
}
