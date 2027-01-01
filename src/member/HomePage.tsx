import { useEffect } from "react";
import type { MemberBookings } from "../lib/booking";
import type { MemberFeeding } from "../lib/feeding";
import { shortDate, titleClass, todayEt } from "../lib/format";
import { dogJourney, resiliencyJourney, type DogStage, type Journey, type ResStage, type TrainingCount } from "../lib/journey";
import { askRating } from "../lib/rating";
import { onLink } from "../lib/router";
import { memberSteps, opensWithFinish } from "../lib/steps";
import type { MemberTrainingSessions } from "../lib/training-sessions";
import type { MemberTraining } from "../lib/training-types";
import { lessonHref, type MemberWorkbook } from "../lib/workbook";
import type { HandlerInfo } from "../lib/handler";
import { foldOnce } from "../lib/own-menu";
import { memberMenu } from "../lib/useOwnMenu";
import type { MemberClass, MemberHome } from "../lib/types";
import "../styles/member-home.css";
import { binderNeeded } from "./AfterCourse";
import { nightOf } from "./Attendance";
import { memberApi } from "./api";
import { BookLine } from "./BookPage";
import { CallMe } from "./CallMe";
import { CommunityNews } from "./CommunityNews";
import { OutLink, longDay, useMemberRead } from "./parts";
import { JourneyBar } from "./Journey";
import { needsZoomTest } from "./ZoomTest";
import { EventsPeek } from "./Events";
import type { MyOutreach } from "../lib/volunteer-outreach";
import { Finish } from "./Finish";
import { QuickPractice } from "./QuickPractice";
import type { BoardRead } from "./SupporterHome";
import { ToDo } from "./ToDo";

type Cohort = NonNullable<MemberClass["cohort"]>;

/**
 * "My steps": what's coming up (for a graduate, that they finished), practice for a dog handler, one list of things to do, then where they are in each program.
 * dog: the handler check the menu already makes (null while it loads, or when it couldn't be read: dogDown).
 * applyOpen: the service dog application can be opened here. started: theirs is saved and not sent yet.
 * community: the member community is switched on here, so there may be something new in it.
 * book: the workbook in the lessons is switched on here, so WCF may have answered a question.
 * times: calls with WCF can be booked here.
 * outreach: WCF named them an outreach volunteer, so they may have tasks.
 */
export function HomePage({ onEnd, dog, dogDown, onDogRetry, applyOpen, started, community, book, board, times, outreach }: {
  onEnd: (why: string) => void; dog: HandlerInfo | null; dogDown: boolean; onDogRetry: () => void; applyOpen: boolean; started: boolean; community: boolean; book: boolean; /** What waits on them as a member of WCF’s board. */ board: BoardRead; times: boolean; outreach: boolean;
}) {
  const home = useMemberRead(memberApi.home, onEnd);
  const mine = useMemberRead(memberApi.myClass, onEnd);
  const cert = useMemberRead(memberApi.certificate, onEnd);
  const att = useMemberRead(memberApi.attendance, onEnd);
  const checks = useMemberRead(memberApi.checks, onEnd);
  const photo = useMemberRead(memberApi.photoStatus, onEnd);
  const wrote = useMemberRead(memberApi.fromWcf, onEnd);
  const news = useMemberRead(community ? memberApi.forumNew : noNews, onEnd);
  const asked = useMemberRead(book ? memberApi.workbook : noWorkbook, onEnd);
  const dates = useMemberRead(memberApi.classDates, onEnd);
  const buddies = useMemberRead(memberApi.buddies, onEnd);
  const lessons = dog?.handler === true || dog?.approved === true;
  const training = useMemberRead(lessons ? memberApi.training : noTraining, onEnd);
  const feeding = useMemberRead(dog?.handler ? memberApi.dogFeeding : noFeeding, onEnd);
  const oneOnOne = useMemberRead(dog?.handler ? memberApi.trainingSessions : noSessions, onEnd);
  const calls = useMemberRead(times ? memberApi.booking : noBookings, onEnd);
  const reach = useMemberRead<Pick<MyOutreach, "named" | "agreed" | "tasks">>(outreach ? memberApi.outreach : noOutreach, onEnd);
  const modules = training.data?.handler ? training.data.modules : [];
  const count = modules.length ? { done: modules.filter((m) => m.state === "done").length, total: modules.length } : null;
  const data = home.data, k = mine.data?.cohort ?? null;

  const sessions = k?.sessions ?? [];
  // Someone who missed a session isn't asked about it, so this waits until attendance has been read.
  const rate = att.data || att.problem === "off" ? sessions.filter((s) => s.rating === null && askRating(s, nightOf(att.data, s))).at(-1) : undefined;
  const steps = memberSteps({
    unread: wrote.data?.unread,
    dates: dates.data ?? undefined,
    aboutYou: news.data?.asks,
    workbook: asked.data?.places,
    buddy: buddies.data?.buddy,
    reminders: dog?.reminders,
    feeding: feeding.data ?? undefined,
    // Only make-ups for the class My class is showing, while it is still going.
    nights: k && k.state !== "finished" ? sessions.flatMap((s) => nightOf(att.data, s) ?? []) : [],
    intakeOpen: data?.tracks.some((t) => t.intakeOpen),
    checkins: mine.data?.checkins,
    checks: checks.data,
    modules,
    sessions: oneOnOne.data?.sessions,
    bookings: calls.data?.bookings,
    needsZoom: mine.data ? needsZoomTest(mine.data) : false,
    rate,
    board: board.data?.mine,
    outreach: reach.data ?? undefined,
    needsPhoto: photo.data?.photo === false,
  }, todayEt());
  const reads = [home, mine, att, checks, photo, training, oneOnOne, feeding, wrote, news, asked, dates, buddies, board, calls, reach];
  // The day someone finishes, the menu folds Resiliency for them, once (Seth, Dec 23 2026). Only when Salesforce says where they are.
  const stage = data?.tracks.find((t) => t.key === "resiliency")?.stage;
  useEffect(() => { if (stage) memberMenu.change((m) => foldOnce(m, "resiliency", stage === "finished")); }, [stage]);
  // Which box is on top waits for what decides it, so one never swaps for the other.
  const settled = [home, mine, cert].every((r) => r.data || r.problem) && (dog !== null || dogDown);
  const k9 = data?.tracks.find((t) => t.key === "k9");
  const finish = settled && opensWithFinish({
    finished: data?.tracks.some((t) => t.key === "resiliency" && t.stage === "finished") ?? false,
    inClass: k !== null && k.state !== "finished", handler: dog?.handler === true,
  });

  return (
    <>
      <h1 className={titleClass(data?.firstName)}>{data?.firstName ? `Hello, ${data.firstName}` : "Hello"}</h1>
      {finish ? <Finish cert={cert.data} community={community} book={book} onEnd={onEnd} /> : <ComingUp k={k} book={book} binder={settled && binderNeeded(cert.data)} />}
      {dog?.handler && <QuickPractice info={dog} onEnd={onEnd} />}
      {home.problem !== "off" && (
        <ToDo steps={steps} rate={rate} loading={reads.some((r) => !r.data && !r.problem) || (!dog && !dogDown) || (lessons && training.data === NOT_A_HANDLER && !training.problem) || (dog?.handler === true && ((feeding.data === NO_FEEDING && !feeding.problem) || (oneOnOne.data === NO_SESSIONS && !oneOnOne.problem)))}
          unsure={dogDown || reads.some((r) => r.problem === "down")}
          onRetry={() => { for (const r of reads) if (r.problem === "down") r.retry(); if (dogDown) onDogRetry(); }} />
      )}
      {applyOpen && data && !dog?.handler && (!k9 || k9.stage === "applying") && (
        <p className="apply-line"><a className="btn-line" href="/member/apply" onClick={onLink}>{k9 || started ? "Go to your application" : "Apply for a service dog"}</a> <span className="hint">Fill it in a little at a time. We save your answers as you go.</span></p>
      )}
      <CommunityNews n={news.data} />
      {!data && !home.problem && <p className="empty">Loading…</p>}
      {home.problem === "off" && <p className="notice-plain">Your account is ready. Your program steps will show here soon.</p>}
      {home.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your steps right now. <button type="button" className="link-btn" onClick={home.retry}>Try again</button></p>
      )}
      {data && data.tracks.length === 0 && <p className="notice-plain">There&rsquo;s nothing to show here yet. WCF will be in touch with your next step.</p>}
      {data && data.tracks.length > 0 && <WhereYouAre tracks={data.tracks} training={count} />}
      <BookLine kinds={calls.data?.kinds} />
      {(data || home.problem === "down") && <CallMe onEnd={onEnd} folded />}
      <EventsPeek onEnd={onEnd} />
    </>
  );
}

type Track = MemberHome["tracks"][number];
const journeyOf = (t: Track, training: TrainingCount | null): Journey | null =>
  t.key === "resiliency" ? resiliencyJourney(t.stage as ResStage | null, t.followUps, t.intakeOpen) : dogJourney(t.stage as DogStage | null, training);

/** A bar for each program, one line for a program that's finished, and every step with its date one press away. */
function WhereYouAre({ tracks, training }: { tracks: Track[]; training: TrainingCount | null }) {
  // What is still going comes first; a finished program is one line under it.
  const all = tracks.map((t) => ({ t, j: journeyOf(t, training) })), over = (x: (typeof all)[number]) => (x.j && x.j.now === null ? 1 : 0);
  all.sort((a, b) => over(a) - over(b));
  const several = tracks.length > 1;
  return (
    <section className="panel" aria-labelledby="where-h">
      <div className="panel-head"><h2 id="where-h">Where you are</h2></div>
      {all.map(({ t, j }) => (j && j.now === null ? (
        <div key={t.key} className="track track-done">
          <div><h3>{t.label}</h3><p>Every step is done.</p></div>
          {j.link && <a className="go" href={j.link.href} onClick={onLink}>{j.link.text}</a>}
        </div>
      ) : (
        <div key={t.key} className="track">
          <h3>{t.label}</h3>
          {j && <JourneyBar j={j} />}
        </div>
      )))}
      <details className="every-step">
        <summary>See every step</summary>
        {tracks.map((t) => (
          <div key={t.key}>
            {several && <h3>{t.label}</h3>}
            <ol className="steps" aria-label={`${t.label}: every step`}>
              {t.steps.map((s, n) => (
                <li key={n} className={s.done ? "done" : "todo"}>
                  <span className="mark" aria-hidden="true">{s.done ? "✓" : ""}</span>
                  <span className="step-label">{s.label}<span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span></span>
                  <span className="step-note">{shortDate(s.date)}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </details>
    </section>
  );
}

/** Asked only where the workbook and one-on-one sessions are switched on, and training only for dog handlers. */
const NOT_A_HANDLER: MemberTraining = { handler: false, modules: [], packet: null };
const NO_WORKBOOK: MemberWorkbook = { places: [] };
const noWorkbook = () => Promise.resolve(NO_WORKBOOK);
const noTraining = () => Promise.resolve(NOT_A_HANDLER);
const NO_SESSIONS: MemberTrainingSessions = { topics: [], dogs: [], sessions: [] };
const noSessions = () => Promise.resolve(NO_SESSIONS);
const noOutreach = () => Promise.resolve({ named: false, agreed: false, tasks: [] });
const NO_FEEDING: MemberFeeding = { dogs: [], foods: [] };
const noFeeding = () => Promise.resolve(NO_FEEDING);
const noBookings = (): Promise<MemberBookings> => Promise.resolve({ kinds: [], bookings: [] });
const noNews = () => Promise.resolve({ replies: 0, messages: 0, asks: 0 });

/** The one black box: class today with its Zoom button, else the next class, and the binder address when WCF needs it. */
function ComingUp({ k, book, binder }: { k: Cohort | null; book: boolean; binder: boolean }) {
  const on = k && k.state !== "finished" ? k.sessions : [];
  const today = on.find((s) => s.when === "today" && !s.canRate), next = on.find((s) => s.when === "next");
  const s = today ?? next;
  if (!s && !binder) return null;
  return (
    <section className="coming" aria-labelledby="coming-h">
      <h2 id="coming-h">Coming up</h2>
      {k && s && (
        <>
          <p className="coming-what">{today ? "Class today" : `Next class: ${longDay(s.date)}`}</p>
          <p>Week {s.week}{s.title ? `, ${s.title}` : ""}.{k.time ? ` ${k.time}, on Zoom.` : ""}</p>
          {!today ? <p><a className="go" href="/member/class" onClick={onLink}>See your class</a></p>
            : k.joinUrl ? (
              <>
                <p className="row-actions">
                  <OutLink href={k.joinUrl} className="btn-red" what="opens Zoom in a new tab">Join on Zoom</OutLink>
                  {book && <a className="go" href={lessonHref("class", s.week)} onClick={onLink}>Open the Week {s.week} workbook</a>}
                </p>
                <p className="coming-small">Your Zoom link is yours alone. Please don&rsquo;t share it.</p>
              </>
            ) : <p>Use the personal link Zoom emailed you.</p>}
        </>
      )}
      {binder && (
        <>
          <p className={s ? "coming-also" : "coming-what"}>Your certificate is ready. We need your mailing address to send your printed binder.</p>
          <p><a className="go" href="/member/certificate" onClick={onLink}>Confirm your address</a></p>
        </>
      )}
    </section>
  );
}
