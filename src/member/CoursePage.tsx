import { CONTACT_EMAIL } from "../legal/content";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { OutLink, useMemberRead } from "./parts";

/**
 * "The course": what the Resiliency Program is and what the seven weeks cover. The wording follows WCF's approved
 * program overview; the week titles and workbook come from Salesforce, the same ones the reminder emails use.
 */
export function CoursePage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.course, onEnd);
  const c = r.data;
  return (
    <>
      <h1>The course</h1>
      <p className="lede">The Resiliency Program</p>
      <p>A seven-week course for combat veterans and first responders, developed by Warriors Choice Foundation. Small groups meet live on Zoom, led by people who have served. It&rsquo;s peer support and education. It&rsquo;s free, and it isn&rsquo;t medical treatment or crisis care.</p>

      <section className="panel" aria-labelledby="weeks-h">
        <div className="panel-head"><h2 id="weeks-h">The seven weeks</h2></div>
        {!c && !r.problem && <p className="empty">Loading…</p>}
        {r.problem && (
          <p className="error" role="alert">We can&rsquo;t show the weeks right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
        )}
        {c && (
          <ol className="sessions weeks">
            {c.weeks.map((w) => (
              <li key={w.week}>
                <span className="s-week">Week {w.week}</span>
                <span className="s-title">{w.title}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="panel" aria-labelledby="how-h">
        <div className="panel-head"><h2 id="how-h">How it works</h2></div>
        <ul className="plain-list">
          <li>One live session a week for seven weeks, on Zoom. <a href="/member/class" onClick={onLink}>My class</a> shows your dates and time.</li>
          <li>Zoom emails you a personal link to join, and WCF emails you a reminder two hours before each session.</li>
          <li>After the first week, you&rsquo;ll be placed on a small team.</li>
          <li>Short check-ins at the end of the course, 30 and 60 days later, and at 3, 6, 12, 18 and 24 months show how you&rsquo;re doing over time. WCF emails you when each one opens, and you fill it in here on your Check-in page.</li>
          <li>Can&rsquo;t make a session? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> ahead of time.</li>
        </ul>
      </section>

      {c?.workbookUrl && (
        <section className="panel" aria-labelledby="book-h">
          <div className="panel-head"><h2 id="book-h">Your workbook</h2></div>
          <p>The workbook goes with each week&rsquo;s session. Download it, or print it if you like paper.</p>
          <p><OutLink href={c.workbookUrl} what="PDF, opens in a new tab">Download the workbook</OutLink></p>
        </section>
      )}
    </>
  );
}
