import { useEffect, useState } from "react";
import { shortDate, titleClass } from "../lib/format";
import { dogJourney, resiliencyJourney, type DogStage, type ResStage, type TrainingCount } from "../lib/journey";
import { askRating } from "../lib/rating";
import { onLink } from "../lib/router";
import { foldOnce } from "../lib/own-menu";
import { memberMenu } from "../lib/useOwnMenu";
import type { DueReminder } from "../lib/handler";
import type { MemberClass, MemberHome } from "../lib/types";
import { binderNeeded } from "./AfterCourse";
import { dueText, nightOf, openMakeup } from "./Attendance";
import type { MyNight } from "../lib/attendance-types";
import { memberApi } from "./api";
import { CallMe } from "./CallMe";
import { CommunityNews } from "./CommunityNews";
import { OutLink, longDay, useMemberRead } from "./parts";
import { JourneyBar } from "./Journey";
import { ChecksNote } from "./knowledge/ChecksPage";
import { RateSession } from "./RateSession";
import { needsZoomTest } from "./ZoomTest";
import { DueReminders } from "./Reminders";
import { EventsPeek } from "./Events";
import { PhotoReminder } from "./PhotoReminder";

/**
 * "My steps": where they are in each program, and what's coming up next.
 * reminders: a dog handler's records coming due (from the handler check the menu already makes).
 * applyOpen: the service dog application can be opened here.
 * community: the member community is switched on here, so there may be something new in it.
 */
export function HomePage({ onEnd, handler, reminders, applyOpen, community }: { onEnd: (why: string) => void; handler: boolean; reminders?: DueReminder[]; applyOpen: boolean; community: boolean }) {
  const home = useMemberRead(memberApi.home, onEnd);
  const mine = useMemberRead(memberApi.myClass, onEnd);
  const cert = useMemberRead(memberApi.certificate, onEnd);
  const att = useMemberRead(memberApi.attendance, onEnd);
  const training = useTrainingCount(handler);
  const data = home.data;
  // The day someone finishes, the menu folds Resiliency for them, once (Seth, Dec 23 2026). Only when Salesforce says where they are.
  const stage = data?.tracks.find((t) => t.key === "resiliency")?.stage;
  useEffect(() => { if (stage) memberMenu.change((m) => foldOnce(m, "resiliency", stage === "finished")); }, [stage]);
  return (
    <>
      <h1 className={titleClass(data?.firstName)}>{data?.firstName ? `Hello, ${data.firstName}` : "Hello"}</h1>
      {mine.data && <ComingUp c={mine.data} binder={binderNeeded(cert.data)} makeup={openMakeup(att.data, mine.data.cohort?.state === "finished" ? [] : mine.data.cohort?.sessions ?? [])}
        rate={att.data || att.problem ? mine.data.cohort?.sessions.filter((s) => s.rating === null && askRating(s, nightOf(att.data, s))).at(-1) : undefined} />}
      <DueReminders items={reminders} link />
      {community && <CommunityNews onEnd={onEnd} />}
      <PhotoReminder onEnd={onEnd} />
      <ChecksNote onEnd={onEnd} />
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
          </div>
          <TrackJourney t={t} training={training} />
          <ol className="steps" aria-label="Your steps">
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
      <EventsPeek onEnd={onEnd} />
      {applyOpen && data && !data.tracks.some((t) => t.key === "k9") && (
        <section className="panel" aria-labelledby="apply">
          <div className="panel-head"><h2 id="apply">Apply for a service dog</h2></div>
          <p>Fill it in a little at a time. We save your answers as you go.</p>
          <a className="btn-red" href="/member/apply" onClick={onLink}>Start or continue</a>
        </section>
      )}
      {(data || home.problem === "down") && <CallMe onEnd={onEnd} />}
    </>
  );
}

/** The bar for one program. Nothing when Salesforce didn't say where they are (the steps below still show). */
function TrackJourney({ t, training }: { t: MemberHome["tracks"][number]; training: TrainingCount | null }) {
  const j = t.key === "resiliency" ? resiliencyJourney(t.stage as ResStage | null, t.followUps) : dogJourney(t.stage as DogStage | null, training);
  return j ? <JourneyBar j={j} /> : null;
}

/** A handler's modules done of all, for the bar's Training stop. Asked only for handlers; trouble just leaves the stop out. */
function useTrainingCount(handler: boolean): TrainingCount | null {
  const [count, setCount] = useState<TrainingCount | null>(null);
  useEffect(() => {
    if (!handler) return setCount(null);
    let live = true;
    memberApi.training().then((t) => {
      if (live && t.handler) setCount({ done: t.modules.filter((m) => m.state === "done").length, total: t.modules.length });
    }).catch(() => { /* the bar ends at Decision */ });
    return () => { live = false; };
  }, [handler]);
  return count;
}

/**
 * One box: a class today, else the next class, a make-up that's open, a check-in that's open, the latest session still
 * waiting for their rating, and the binder address when WCF needs it. Nothing when there's nothing soon.
 */
function ComingUp({ c, binder, makeup, rate }: { c: MemberClass; binder: boolean; makeup?: MyNight; rate?: NonNullable<MemberClass["cohort"]>["sessions"][number] }) {
  const k = c.cohort;
  const today = k && k.state !== "finished" ? k.sessions.find((s) => s.when === "today" && !s.canRate) : undefined;
  const next = k && k.state !== "finished" ? k.sessions.find((s) => s.when === "next") : undefined;
  const open = c.checkins.find((x) => x.state === "open");
  const zoom = needsZoomTest(c);
  const due = dueText(makeup?.makeup?.due ?? null);
  if (!today && !next && !open && !rate && !binder && !zoom && !makeup) return null;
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
      {makeup && (
        <p className={today || next ? "coming-also" : "coming-what"}>
          Your Week {makeup.week} make-up is open{due ? ` until ${due}` : ""}. Use the link WCF emailed you. <a href="/member/class" onClick={onLink}>See your class</a>
        </p>
      )}
      {zoom && (
        <p className={today || next || makeup ? "coming-also" : "coming-what"}>
          Before your first class, test Zoom on the device you&rsquo;ll use. It takes about two minutes. <a href="/member/class" onClick={onLink}>Test your Zoom</a>
        </p>
      )}
      {open && (
        <p className={today || next || makeup || zoom ? "coming-also" : "coming-what"}>
          Your {open.label.toLowerCase()} is open. <a href="/member/checkin" onClick={onLink}>Fill it in now</a>
        </p>
      )}
      {rate && (
        <div className={today || next || makeup || zoom || open ? "coming-also" : undefined}>
          <p className={today || next || makeup || zoom || open ? undefined : "coming-what"}>How was week {rate.week}{rate.title ? `, ${rate.title}` : ""}?</p>
          <p>One tap. Your rating doesn&rsquo;t carry your name.</p>
          <RateSession s={rate} dark />
        </div>
      )}
      {binder && (
        <>
          <p className={today || next || makeup || zoom || open || rate ? "coming-also" : "coming-what"}>Your certificate is ready. We need your mailing address to send your printed binder.</p>
          <p><a href="/member/certificate" onClick={onLink}>Confirm your address</a></p>
        </>
      )}
    </section>
  );
}
