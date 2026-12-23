import { onLink } from "../lib/router";
import { useMyTrack } from "../lib/my-track";
import { offered, pageLabel } from "../lib/tracks";
import { COMING, SECTIONS } from "../components/Shell";

/** Phone menu: every section, since the bottom bar only fits four. */
export function MenuPage() {
  const mine = useMyTrack();
  return (
    <>
      <div className="page-head"><h1>Menu</h1></div>
      <nav className="panel menu-list" aria-label="All sections">
        <a href="/" onClick={onLink}>Home</a>
        <a href="/work" onClick={onLink}>My work</a>
        <a href="/time" onClick={onLink}>My time</a>
        {SECTIONS.filter((x) => offered(mine, x.route)).map((x) => <a key={x.href} href={x.href} onClick={onLink}>{pageLabel(mine, x.route, x.label)}</a>)}
        <a href="/agents" onClick={onLink}>AI agents</a>
      </nav>
      {!mine.track && <p className="hint">Coming next: {COMING.join(", ")}.</p>}
    </>
  );
}
