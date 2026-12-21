import { shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import type { MemberClass } from "../lib/types";
import { memberApi } from "./api";
import { OutLink, longDay, useMemberRead } from "./parts";

/** "My steps": where they are in each program, and what's coming up next. */
export function HomePage({ onEnd }: { onEnd: (why: string) => void }) {
  const home = useMemberRead(memberApi.home, onEnd);
  const mine = useMemberRead(memberApi.myClass, onEnd);
  const data = home.data;
  return (
    <>
      <h1>{data?.firstName ? `Hello, ${data.firstName}` : "Hello"}</h1>
      {mine.data && <ComingUp c={mine.data} />}
      {!data && !home.problem && <p className="empty">Loading…</p>}
      {home.problem === "off" && <p className="notice-plain">Your account is ready. Your program steps will show here soon.</p>}
      {home.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your steps right now. <button type="button" className="link-btn" onClick={home.retry}>Try again</button></p>
      )}
      {data && data.tracks.length === 0 && <p className="notice-plain">There&rsquo;s nothing to show here yet. WCF will be in touch with your next step.</p>}
      {data?.tracks.map((t) => (
        <section key={t.key} className="panel" aria-labelledby={`t-${t.key}`}>
          <div className="panel-head">
            <h2 id={`t-${t.key}`}>{t.label}</h2>
            <span className="progress">{t.steps.filter((s) => s.done).length} of {t.steps.length} done</span>
          </div>
          <ol className="steps">
            {t.steps.map((s, k) => (
              <li key={k} className={s.done ? "done" : "todo"}>
                <span className="mark" aria-hidden="true">{s.done ? "✓" : ""}</span>
                <span className="step-label">{s.label}<span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span></span>
                <span className="step-note">{shortDate(s.date)}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {data && !data.tracks.some((t) => t.key === "k9") && (
        <section className="panel" aria-labelledby="apply">
          <div className="panel-head"><h2 id="apply">Apply for a service dog</h2></div>
          <p>Fill it in a little at a time. We save your answers as you go.</p>
          <a className="btn-red" href="/member/apply" onClick={onLink}>Start or continue</a>
        </section>
      )}
    </>
  );
}

/** One box: a class today, else the next class, else a check-in that's open. Nothing when there's nothing soon. */
function ComingUp({ c }: { c: MemberClass }) {
  const k = c.cohort;
  const today = k && k.state !== "finished" ? k.sessions.find((s) => s.when === "today") : undefined;
  const next = k && k.state !== "finished" ? k.sessions.find((s) => s.when === "next") : undefined;
  const open = c.checkins.find((x) => x.state === "open");
  if (!today && !next && !open) return null;
  return (
    <section className="coming" aria-labelledby="coming-h">
      <h2 id="coming-h">Coming up</h2>
      {today && k && (
        <>
          <p className="coming-what">Class today: Week {today.week}{today.title ? `, ${today.title}` : ""}</p>
          {k.time && <p>{k.time}, on Zoom.</p>}
          {k.joinUrl ? <OutLink href={k.joinUrl} className="btn-red" what="opens Zoom in a new tab">Join on Zoom</OutLink>
            : <p>Use the personal link Zoom emailed you.</p>}
        </>
      )}
      {!today && next && k && (
        <>
          <p className="coming-what">Next class: {longDay(next.date)}</p>
          <p>Week {next.week}{next.title ? `, ${next.title}` : ""}{k.time ? `. ${k.time}, on Zoom.` : "."}</p>
          <p><a href="/member/class" onClick={onLink}>See your class</a></p>
        </>
      )}
      {open && (
        <p className={today || next ? "coming-also" : "coming-what"}>
          Your {open.label.toLowerCase()} is open. Look for the email from WCF with your link.
        </p>
      )}
    </section>
  );
}
