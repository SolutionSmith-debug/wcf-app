import type { ReactNode } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { AboutCourse } from "./AboutCourse";
import { askRating } from "../lib/rating";
import { onLink } from "../lib/router";
import type { MemberClass } from "../lib/types";
import { useAtHash } from "../lib/useAtHash";
import { CALENDAR_URL, memberApi } from "./api";
import { BuddyPanel } from "./Buddies";
import { CallMe } from "./CallMe";
import { CertificateNote } from "./AfterCourse";
import { nightOf } from "./Attendance";
import { ClassDatesPanel } from "./ClassDates";
import { Classmates } from "./Classmates";
import { OutLink, longDay, useMemberRead } from "./parts";
import { SessionRow } from "./SessionRow";
import { lessonHref } from "../lib/workbook";
import { callHref } from "./WeekParts";
import { WorkbookPanel } from "./Workbook";
import { ZoomTest } from "./ZoomTest";

type Cohort = NonNullable<MemberClass["cohort"]>;

/**
 * "My class": their own dates, meeting time, Zoom link, team, classmates (first name and last initial), check-ins, and
 * their own attendance and make-ups under each session that has happened (held until Zoom attendance worked again,
 * which it has since Dec 22 2026). A night with no record is never shown as missed. Never the facilitator (a staff name).
 * book: the workbook in the app is switched on here (worker/workbook.ts).
 */
export function ClassPage({ book, onEnd }: { book: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.myClass, onEnd);
  const c = r.data;
  // Read here, not in the panel, so a link to it from My steps lands once it is on the page.
  const buddies = useMemberRead(memberApi.buddies, onEnd);
  useAtHash(c !== null && (buddies.data !== null || buddies.problem !== null));
  return (
    <>
      <h1>My class</h1>
      {!c && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "off" && <p className="notice-plain">Your account is ready. Your class will show here soon.</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your class right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {c && !c.cohort && (
        <p className="notice-plain">You&rsquo;re not in a class yet. Once you are, your class dates, your Zoom link and your classmates will show here.</p>
      )}
      {c && c.cohort?.state !== "finished" && <ClassDatesPanel onEnd={onEnd} onMoved={r.retry} />}
      {c?.cohort && <CohortParts k={c.cohort} here={c.callOpen === true} workbook={c.workbookUrl} book={book} buddy={<BuddyPanel read={buddies} book={book} />} onEnd={onEnd} />}
      {c && <AboutCourse open={!c.cohort} scheduled={(c.cohort?.sessions.length ?? 0) > 0} onEnd={onEnd} />}
      {c && c.checkins.length > 0 && <Checkins list={c.checkins} />}
      {c && <CallMe onEnd={onEnd} />}
      {c && <p className="hint after">{c.cohort ? "Can’t make a session, or something here looks wrong?" : "Something here looks wrong?"} Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
    </>
  );
}

function statusLine(k: Cohort): string {
  if (k.state === "finished") return k.endDate ? `Finished ${longDay(k.endDate, true)}` : "Finished";
  if (k.state === "active") return "In progress";
  return k.startDate ? `Starts ${longDay(k.startDate)}` : "Starting soon";
}

function CohortParts({ k, here, workbook, book, buddy, onEnd }: { k: Cohort; here: boolean; workbook: string | null; book: boolean; buddy: ReactNode; onEnd: (why: string) => void }) {
  // Weekly checks only add a link per session; if they can't be read, My class shows without them.
  const checks = useMemberRead(memberApi.checks, onEnd).data;
  const checkOf = (week: number) => (checks?.inClass ? checks.weeks.find((w) => w.week === week) : undefined);
  // Attendance adds a line under each past session; if it can't be read, My class shows without it.
  const read = useMemberRead(memberApi.attendance, onEnd), att = read.data;
  // "How was it?" waits for attendance: someone who missed a session isn't asked about it.
  const ask = (s: Cohort["sessions"][number]) => !!(att || read.problem === "off") && askRating(s, nightOf(att, s));
  const shown = k.sessions.some((s) => nightOf(att, s));
  const done = k.state === "finished";
  const ahead = k.sessions.some((s) => s.when !== "past");
  const rateable = k.sessions.some(ask);
  // The week they are in or about to start: the instructor says "write this down", and its workbook is right beside Zoom.
  const now = k.sessions.find((s) => s.when === "today") ?? k.sessions.find((s) => s.when === "next");
  const bookLink = book && now && <a className="btn-line" href={lessonHref("class", now.week)} onClick={onLink}>Open the Week {now.week} workbook</a>;
  return (
    <>
      <p className="lede">{k.name}</p>
      <p className="lede-sub">{statusLine(k)}</p>
      <CertificateNote onEnd={onEnd} />

      {!done && (
        <section className="panel" aria-labelledby="join-h">
          <div className="panel-head"><h2 id="join-h">Joining</h2></div>
          {k.time && <p>Sessions run <strong>{k.time}</strong>, once a week, on Zoom.</p>}
          {k.joinUrl ? (
            <>
              <p>Your Zoom link is yours alone. Please don&rsquo;t share it.</p>
              <p className="form-actions">
                {here && book && now?.when === "today" && <a className="btn-red" href={callHref(now.week)} onClick={onLink}>Join here, with your workbook</a>}
                <OutLink href={k.joinUrl} className={here && book && now?.when === "today" ? "btn-line" : "btn-red"} what="opens Zoom in a new tab">Join on Zoom</OutLink>
                {bookLink}
              </p>
            </>
          ) : (
            <>
              <p>Zoom emails you a personal link before your first session. It will show here too.</p>
              {bookLink && <p>{bookLink}</p>}
            </>
          )}
          <p className="hint after">WCF also emails you a reminder two hours before each session.</p>
        </section>
      )}

      <ZoomTest k={k} />

      {!done && buddy}

      <section className="panel" aria-labelledby="sched-h">
        <div className="panel-head">
          <h2 id="sched-h">Schedule</h2>
          {k.sessions.length > 0 && <span className="progress">{k.sessions.length} sessions</span>}
        </div>
        {k.sessions.length === 0 ? (
          <p className="empty">Your dates aren&rsquo;t set yet. They&rsquo;ll show here once they are.</p>
        ) : (
          <>
            {rateable && <p className="hint">After each session, tap how it went. Your rating doesn&rsquo;t carry your name.</p>}
            <ol className="sessions">
              {k.sessions.map((s) => <SessionRow key={`${s.week}-${s.date}`} s={s} check={checkOf(s.week)} night={nightOf(att, s)} ask={ask(s)} book={book} />)}
            </ol>
            {shown && <p className="hint att-hint">Attendance comes from Zoom. If a session here looks wrong, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
          </>
        )}
        {!done && ahead && k.time && (
          <p className="cal">
            <a className="btn-line" href={CALENDAR_URL} download="wcf-class.ics">Add dates to my calendar</a>
            <span className="hint">A calendar file with your remaining dates and times. It has no Zoom link: join from this page.</span>
          </p>
        )}
      </section>

      {k.team && (
        <section className="panel" aria-labelledby="team-h">
          <div className="panel-head"><h2 id="team-h">Your team</h2></div>
          <p>You&rsquo;re on team <strong>{k.team}</strong>.</p>
          {k.teamChatUrl && <p><OutLink className="go" href={k.teamChatUrl} what="Google Chat, opens in a new tab">Open your team chat</OutLink></p>}
        </section>
      )}

      <Classmates team={k.team} finished={done} onEnd={onEnd} />

      {book ? (
        <WorkbookPanel onEnd={onEnd} pdf={workbook && <p><OutLink className="go" href={workbook} what="PDF, opens in a new tab">Download the paper workbook</OutLink></p>} />
      ) : workbook && (
        <section className="panel" aria-labelledby="book-h">
          <div className="panel-head"><h2 id="book-h">Workbook</h2></div>
          <p>Have your workbook handy for each session.</p>
          <p><OutLink className="go" href={workbook} what="PDF, opens in a new tab">Download the workbook</OutLink></p>
        </section>
      )}
    </>
  );
}

function checkinText(x: MemberClass["checkins"][number]): string {
  switch (x.state) {
    case "done": return "Done";
    case "open": return "Open now";
    case "closed": return "Closed";
    default: return x.due ? `Around ${longDay(x.due)}` : "Later";
  }
}

function Checkins({ list }: { list: MemberClass["checkins"] }) {
  return (
    <section className="panel" aria-labelledby="checkins-h">
      <div className="panel-head"><h2 id="checkins-h">Check-ins</h2></div>
      <p className="hint">Short check-ins show how you&rsquo;re doing over time. WCF emails you when each one opens. <a className="link-btn" href="/member/checkin" onClick={onLink}>Check-ins and past results</a></p>
      <ul className="rows">
        {list.map((x, i) => (
          <li key={i}>
            <span className="step-label">{x.label}</span>
            <span className="row-meta">{checkinText(x)}{x.state === "open" && <> <a className="link-btn" href="/member/checkin" onClick={onLink}>Fill it in<span className="sr-only">: {x.label}</span></a></>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
