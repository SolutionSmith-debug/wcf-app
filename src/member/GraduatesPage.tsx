import { onLink } from "../lib/router";
import type { MemberGraduates } from "../lib/types";
import { memberApi, peerPhotoUrl } from "./api";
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
 * "Graduates": once a member has finished the course, everyone else who has, by first name and last initial, with their
 * photo if they added one. Seth, Dec 21 2026: after they are complete, members see everyone else who is complete, with
 * no opt-out, and whoever sees a name sees the photo. community = the member community is switched on here. Events and giving back have pages of their own, for everyone.
 */
export function GraduatesPage({ onEnd, community }: { onEnd: (why: string) => void; community: boolean }) {
  const r = useMemberRead(memberApi.graduates, onEnd);
  const g = r.data;
  return (
    <>
      <h1>Graduates</h1>
      {!g && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "off" && <p className="notice-plain">Your account is ready. Graduates will show here soon.</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show graduates right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {g && !g.graduate && (
        <>
          <p className="notice-plain">Once your class finishes, you&rsquo;ll see everyone who has finished the Resiliency Program here, and they&rsquo;ll see you.</p>
          <p><a className="go" href="/member/class" onClick={onLink}>See your class</a></p>
        </>
      )}
      {g?.graduate && (
        <>
          <p className="lede">Everyone who has finished the Resiliency Program</p>
          <p className="lede-sub">Other graduates see your first name, last initial, photo and when your class started, just as you see theirs. Please keep this list among graduates.</p>
          {community && <p>Talk with them in <a href="/member/community" onClick={onLink}>Community</a>, or send someone a <a href="/member/messages" onClick={onLink}>private message</a>.</p>}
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
            <p>Graduates can help other veterans and lend a hand at WCF events. <a href="/member/events" onClick={onLink}>See WCF events</a> or <a href="/member/volunteer" onClick={onLink}>offer to volunteer</a>.</p>
          </section>
        </>
      )}
    </>
  );
}
