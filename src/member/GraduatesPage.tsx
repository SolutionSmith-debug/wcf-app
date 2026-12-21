import { onLink } from "../lib/router";
import type { MemberGraduates } from "../lib/types";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

/** "March 2026" from "2026-03". */
function monthYear(ym: string): string {
  const d = new Date(`${ym}-15T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
}

/** Graduates grouped by the month their class started, newest first (Salesforce sends them in that order). */
function byClass(list: MemberGraduates["graduates"]): [string | null, string[]][] {
  const groups = new Map<string | null, string[]>();
  for (const g of list) {
    const names = groups.get(g.classOf) ?? [];
    names.push(g.name);
    groups.set(g.classOf, names);
  }
  return [...groups.entries()];
}

/**
 * "Graduates": once a member has finished the course, everyone else who has, by first name and last initial.
 * Seth, Dec 21 2026: after they are complete, members see everyone else who is complete, with no opt-out.
 */
export function GraduatesPage({ onEnd }: { onEnd: (why: string) => void }) {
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
          <p><a href="/member/class" onClick={onLink}>See your class</a></p>
        </>
      )}
      {g?.graduate && (
        <>
          <p className="lede">Everyone who has finished the Resiliency Program</p>
          <p className="lede-sub">Other graduates see your first name, last initial and when your class started, just as you see theirs. Please keep this list among graduates.</p>
          {g.graduates.length === 0 && <p className="empty">No one else yet. Others will show here as their classes finish.</p>}
          {byClass(g.graduates).map(([classOf, names], i) => (
            <section className="panel" key={classOf ?? "none"} aria-labelledby={`grad-${i}`}>
              <div className="panel-head">
                <h2 id={`grad-${i}`}>{classOf ? `Started ${monthYear(classOf)}` : "Other classes"}</h2>
                <span className="progress">{names.length} {names.length === 1 ? "person" : "people"}</span>
              </div>
              <ul className="names">{names.map((n, j) => <li key={j}>{n}</li>)}</ul>
            </section>
          ))}
        </>
      )}
    </>
  );
}
