import { onLink } from "../lib/router";
import { BOOK_HREF } from "../lib/workbook";
import type { MemberGraduates } from "../lib/types";
import { memberApi, peerPhotoUrl } from "./api";
import { OpenContacts } from "./OpenContacts";
import { Avatar, useMemberRead } from "./parts";

/** "March 2026" from "2026-03". */
function monthYear(ym: string): string {
  const d = new Date(`${ym}-15T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
}

/** Graduates grouped by the month their class started, newest first (Salesforce sends them in that order). */
type Graduate = MemberGraduates["graduates"][number];
function byClass(list: Graduate[]): [string | null, Graduate[]][] {
  const groups = new Map<string | null, Graduate[]>();
  for (const g of list) {
    const people = groups.get(g.classOf) ?? [];
    people.push(g);
    groups.set(g.classOf, people);
  }
  return [...groups.entries()];
}

/**
 * "Alumni" (A.J., Dec 24 2026; the code still says graduates): once a member has finished the course, everyone else who has, by first name and last initial, with their
 * photo if they added one. Seth, Dec 21 2026: after they are complete, members see everyone else who is complete, with
 * no opt-out, and whoever sees a name sees the photo. Coaches and alumni who chose to be open to contact come first (OpenContacts). community = the member community is switched on here. Events and giving back have pages of their own, for everyone.
 */
export function GraduatesPage({ onEnd, community, book }: { onEnd: (why: string) => void; community: boolean; book: boolean }) {
  const r = useMemberRead(memberApi.graduates, onEnd);
  const g = r.data;
  return (
    <>
      <h1>Alumni</h1>
      {!g && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "off" && <p className="notice-plain">Your account is ready. Alumni will show here soon.</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show alumni right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {g && !g.graduate && (
        <>
          <p className="notice-plain">Once your class finishes, you&rsquo;ll see everyone who has finished the Resiliency Program here, and they&rsquo;ll see you.</p>
          <p><a className="go" href="/member/class" onClick={onLink}>See your class</a></p>
          {community && <OpenContacts onEnd={onEnd} />}
        </>
      )}
      {g?.graduate && (
        <>
          <p className="lede">Everyone who has finished the Resiliency Program</p>
          <p className="lede-sub">Other alumni see your first name, last initial, photo and when your class started, just as you see theirs. Please keep this list among alumni.</p>
          {community && <p className="row-actions"><a className="go" href="/member/community" onClick={onLink}>Talk with them in Community</a> <a className="go" href="/member/messages" onClick={onLink}>Send a private message</a></p>}
          {book && (
            <section className="panel" aria-labelledby="keep-h">
              <div className="panel-head"><h2 id="keep-h">Go back over it</h2></div>
              <p>Everything the class taught is still in your workbook, with what you wrote.</p>
              <p><a className="go" href={BOOK_HREF} onClick={onLink}>Open your workbook</a></p>
            </section>
          )}
          {community && <OpenContacts onEnd={onEnd} />}
          {g.graduates.length === 0 && <p className="empty">No one else yet. Others will show here as their classes finish.</p>}
          {byClass(g.graduates).map(([classOf, people], i) => (
            <section className="panel" key={classOf ?? "none"} aria-labelledby={`grad-${i}`}>
              <div className="panel-head">
                <h2 id={`grad-${i}`}>{classOf ? `Started ${monthYear(classOf)}` : "Other classes"}</h2>
                <span className="progress">{people.length} {people.length === 1 ? "person" : "people"}</span>
              </div>
              <ul className="names">{people.map((p, j) => <li key={j}><Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} /><span>{p.name}</span></li>)}</ul>
            </section>
          ))}
          <section className="panel" aria-labelledby="back-h">
            <div className="panel-head"><h2 id="back-h">Give back</h2></div>
            <p>Alumni can help other veterans and lend a hand at WCF events.</p>
            <p className="row-actions"><a className="go" href="/member/events" onClick={onLink}>See WCF events</a> <a className="go" href="/member/volunteer" onClick={onLink}>Offer to volunteer</a></p>
          </section>
        </>
      )}
    </>
  );
}
