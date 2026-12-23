import { onLink } from "../lib/router";
import { useMyTrack } from "../lib/my-track";
import { COMING, menuFor } from "../components/Shell";

/** Phone menu: every page, in the same groups as the menu beside the page on a computer, since the bottom bar only fits four. */
export function MenuPage() {
  const mine = useMyTrack();
  return (
    <>
      <div className="page-head"><h1>Menu</h1></div>
      <nav className="menu-groups" aria-label="All sections">
        {menuFor(mine).map((g) => (
          <div key={g.id} className="menu-group" role={g.label ? "group" : undefined} aria-labelledby={g.label ? `menu-${g.id}` : undefined}>
            {g.label && <h2 id={`menu-${g.id}`}>{g.label}</h2>}
            <div className="panel menu-list">
              {g.items.map((x) => <a key={x.href} href={x.href} onClick={onLink}>{x.label}</a>)}
            </div>
          </div>
        ))}
      </nav>
      {!mine.track && <p className="hint">Coming next: {COMING.join(", ")}.</p>}
    </>
  );
}
