import { onLink } from "../lib/router";
import { SECTIONS } from "../components/Shell";

/** Phone menu: every section, since the bottom bar only fits four. */
export function MenuPage() {
  return (
    <>
      <div className="page-head"><h1>Menu</h1></div>
      <nav className="panel menu-list" aria-label="All sections">
        <a href="/" onClick={onLink}>Home</a>
        <a href="/work" onClick={onLink}>My work</a>
        {SECTIONS.map((x) => <a key={x.href} href={x.href} onClick={onLink}>{x.label}</a>)}
        <a href="/agents" onClick={onLink}>AI agents</a>
      </nav>
      <p className="hint">Coming next: Development, Donor Geography, Community &amp; Events, Finance.</p>
    </>
  );
}
