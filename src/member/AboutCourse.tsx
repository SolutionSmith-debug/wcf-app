import { CONTACT_EMAIL } from "../legal/links";
import { memberApi } from "./api";
import { OutLink, useMemberRead } from "./parts";

/**
 * "About the course", on My class (Seth, Dec 23 2026: it had a page of its own before): what the Resiliency Program is
 * and what the seven weeks cover. Open for someone still waiting for a class, folded for everyone else. The wording
 * follows WCF's approved program overview; the week titles and workbook come from Salesforce, the same ones the
 * reminder emails use. scheduled = their class dates are on the page above, with the week titles and the workbook.
 * book: the workbook is the one in the app (Seth, Dec 31 2026), so the July 2026 PDF is offered only where that is switched off.
 */
export function AboutCourse({ open, scheduled, book, onEnd }: { open: boolean; scheduled: boolean; book: boolean; onEnd: (why: string) => void }) {
  return (
    <section className="panel" aria-labelledby="about-h">
      <details open={open}>
        <summary><h2 id="about-h">About the course</h2></summary>
        <p>The Resiliency Program is a seven-week course for combat veterans and first responders, developed by Warriors Choice Foundation. Small groups meet live on Zoom, led by people who have served. It&rsquo;s peer support and education. It&rsquo;s free, and it isn&rsquo;t medical treatment or crisis care.</p>
        {!scheduled && <Weeks book={book} onEnd={onEnd} />}
        <h3>How it works</h3>
        <ul className="plain-list">
          <li>One live session a week for seven weeks, on Zoom. This page shows your dates and time once you&rsquo;re in a class.</li>
          <li>Zoom emails you a personal link to join, and WCF emails you a reminder two hours before each session.</li>
          <li>After the first week, you&rsquo;ll be placed on a small team.</li>
          <li>Short check-ins at the end of the course, 30 and 60 days later, and at 3, 6, 12, 18 and 24 months show how you&rsquo;re doing over time. WCF emails you when each one opens, and you fill it in here on your Check-in page.</li>
          <li>Can&rsquo;t make a session? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> ahead of time.</li>
        </ul>
      </details>
    </section>
  );
}

/** The week titles and the workbook, for someone whose dates aren't on the page yet. */
function Weeks({ book, onEnd }: { book: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.course, onEnd);
  const c = r.data;
  return (
    <>
      <h3>The seven weeks</h3>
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
      {book && <p>Each week has a workbook, here in the app. It opens once you&rsquo;re in a class.</p>}
      {!book && c?.workbookUrl && <p>The workbook goes with each week&rsquo;s session. <OutLink className="go" href={c.workbookUrl} what="PDF, opens in a new tab">Download the workbook</OutLink></p>}
    </>
  );
}
