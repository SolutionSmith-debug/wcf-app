import { onLink } from "../lib/router";
import { memberApi, peerPhotoUrl } from "./api";
import { Avatar, useMemberRead } from "./parts";

/**
 * The rest of the member's class, by first name and last initial only, with their photo if they added one, their own
 * team first. Seth, Dec 21 2026: people in a class see each other, with no opt-out, and whoever sees a name sees the
 * photo. The privacy notice says so.
 */
export function Classmates({ team, finished, onEnd }: { team: string | null; finished: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.classmates, onEnd);
  const all = r.data?.classmates ?? [];
  const mine = team ? all.filter((p) => p.team === team) : [];
  const rest = team ? all.filter((p) => p.team !== team) : all;
  return (
    <section className="panel" aria-labelledby="mates-h">
      <div className="panel-head"><h2 id="mates-h">People in your class</h2></div>
      {!r.data && !r.problem && <p className="empty">Loading…</p>}
      {r.problem && (
        <p className="error" role="alert">We can&rsquo;t show your classmates right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {r.data && all.length === 0 && <p className="empty">Your classmates will show here as they join.</p>}
      {mine.length > 0 && (
        <>
          <h3 className="names-h">Your team</h3>
          <ul className="names">{mine.map((p, i) => <li key={i}><Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} /><span>{p.name}</span></li>)}</ul>
        </>
      )}
      {rest.length > 0 && (
        <>
          {mine.length > 0 && <h3 className="names-h">The rest of your class</h3>}
          <ul className="names">
            {rest.map((p, i) => (
              <li key={i}><Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} /><span>{p.name}{p.team && <span className="row-meta"> Team {p.team}</span>}</span></li>
            ))}
          </ul>
        </>
      )}
      <p className="hint after">Your classmates see your first name, last initial, team and photo, just as you see theirs. Please keep who&rsquo;s in your class between you. <a className="link-btn" href="/member/photo" onClick={onLink}>Your photo</a></p>
      {finished && <p><a className="go" href="/member/alumni" onClick={onLink}>See everyone who has finished the course</a></p>}
    </section>
  );
}
