import { CONTACT_EMAIL } from "../legal/links";
import { bookingStands, momentText } from "../lib/booking";
import type { MemberEvent, MemberMe } from "../lib/member-events";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { DateTile, when } from "../components/events/EventFace";
import { AboutYou, EventCards, EventsState, useEvents, type Events } from "./Events";
import { GivingPanel } from "./GivingPanel";
import type { BoardMe } from "../lib/board-meetings";
import { memberSteps } from "../lib/steps";
import { todayEt } from "../lib/format";
import { Item, outreachWords } from "./ToDo";
import { PhotoReminder } from "./PhotoReminder";
import { Message, OutLink, useMemberRead } from "./parts";
import { sayHours } from "../lib/volunteer-hours";

const RESILIENCY = "https://warriorschoice.org/resiliency-program/";

/** What the menu already asked: on the board or not, and what waits on them there. */
export interface BoardRead { data: BoardMe | null; problem: "off" | "down" | null; retry: () => void }

/**
 * Home for a volunteer, donor or friend of WCF who isn't in a program (Seth, Dec 23 2026: "a volunteer and donor user
 * experience that isn't necessarily resiliency program focused"): what they've said yes to, what's coming up, and ways
 * to help and give. Nothing here comes from a program or a health record.
 */
export function SupporterHome({ firstName, outreach, onEnd, applyOpen, application, board, times }: { firstName: string | null; outreach: boolean; onEnd: (why: string) => void; applyOpen: boolean; /** Theirs is started, or WCF asked them for it. */ application: MemberMe["application"]; /** What waits on them as a member of WCF’s board. */ board: BoardRead; times: boolean }) {
  const ev = useEvents(onEnd);
  const next = ev.events?.find((e) => e.going);
  // The featured ones first, then the soonest.
  const show = [...(ev.events ?? [])].sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 3);
  return (
    <>
      <h1>{firstName ? `Hello, ${firstName}` : "Hello"}</h1>
      <NewMessage onEnd={onEnd} />
      {applyOpen && application && <Application started={application === "started"} />}
      <FromBoard read={board} />
      {times && <Calls onEnd={onEnd} />}
      {outreach && <Outreach onEnd={onEnd} />}
      {next && <Next e={next} page={ev.pageOf(next)} />}
      <PhotoReminder onEnd={onEnd} />
      <Promoted ev={ev} show={show} />
      <Helping onEnd={onEnd} />
      <GivingPanel onEnd={onEnd} />
      <section className="panel" aria-labelledby="programs-h">
        <div className="panel-head"><h2 id="programs-h">WCF&rsquo;s programs</h2></div>
        <p>Are you a veteran or first responder? WCF&rsquo;s programs start with the seven-week Resiliency Program. <OutLink className="go" href={RESILIENCY}>Read about it on WCF&rsquo;s website</OutLink></p>
        {applyOpen && !application && <p>Applying for a service dog? <a className="go" href="/member/apply" onClick={onLink}>Start or continue your application</a></p>}
      </section>
      <p className="hint">Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}

/** Someone WCF asked to apply for a service dog, or who started to. Anyone else finds it under WCF's programs, below. */
function Application({ started }: { started: boolean }) {
  return (
    <section className="panel" aria-labelledby="apply-h">
      <div className="panel-head"><h2 id="apply-h">Your service dog application</h2></div>
      <p>Fill it in a little at a time. We save your answers as you go.</p>
      <p><a className="btn-red" href="/member/apply" onClick={onLink}>{started ? "Go on with your application" : "Start your application"}</a></p>
    </section>
  );
}

/** Only when WCF wrote to them and they haven't read it. Otherwise their messages are on Account. */
function NewMessage({ onEnd }: { onEnd: (why: string) => void }) {
  const { data } = useMemberRead(memberApi.fromWcf, onEnd);
  if (!data?.unread) return null;
  return (
    <section className="panel" aria-labelledby="wrote-h">
      <div className="panel-head"><h2 id="wrote-h">WCF wrote to you</h2></div>
      <p><a className="btn-red" href="/member/from-wcf" onClick={onLink}>{data.unread === 1 ? "Read your message" : `Read your ${data.unread} messages`}</a></p>
    </section>
  );
}

/** A board member who isn't in a program: what the board waits for from them. */
function FromBoard({ read }: { read: BoardRead }) {
  const mine = read.data?.mine ?? [];
  // It may not concern them, so it doesn't say what couldn't be checked.
  if (read.problem === "down" && !read.data) return <p className="error" role="alert">We couldn&rsquo;t check everything just now. <button type="button" className="link-btn" onClick={read.retry}>Try again</button></p>;
  if (!mine.length) return null;
  return (
    <section className="panel" aria-labelledby="board-h">
      <div className="panel-head"><h2 id="board-h">For the board</h2></div>
      <ul className="to-do">{memberSteps({ board: mine }, todayEt()).map((s, n) => <Item key={n} s={s} />)}</ul>
    </section>
  );
}

/** Their calls with WCF, or the way to ask for one. Nothing when WCF has nothing to book. */
function Calls({ onEnd }: { onEnd: (why: string) => void }) {
  const { data } = useMemberRead(memberApi.booking, onEnd);
  const b = (data?.bookings ?? []).filter((x) => bookingStands(x));
  if (!data || (b.length === 0 && data.kinds.length === 0)) return null;
  return (
    <section className="panel" aria-labelledby="calls-h">
      <div className="panel-head"><h2 id="calls-h">Talk with WCF</h2></div>
      {b.map((x) => (
        <p key={x.ref}><strong>{x.name}</strong>: {x.state === "asked" ? "waiting for WCF to set a day and time." : !x.startsAt ? "WCF couldn’t set a time. Ask again with other times."
          : x.state === "off" ? `WCF called this off. It was on ${momentText(x.startsAt)}.` : `${momentText(x.startsAt)}${x.who ? `, with ${x.who} from WCF` : ""}.`}</p>
      ))}
      <p><a className="go" href="/member/book" onClick={onLink}>{b.length ? "See or change your calls" : "Book a time with WCF"}</a></p>
    </section>
  );
}

/** An outreach volunteer's work comes before what's coming up at WCF. */
function Outreach({ onEnd }: { onEnd: (why: string) => void }) {
  const { data: d, problem, retry } = useMemberRead(memberApi.outreach, onEnd);
  const step = d ? memberSteps({ outreach: d }, d.today || todayEt()).find((s) => s.kind === "outreach") : undefined;
  return (
    <section className="panel" aria-labelledby="outreach-h">
      <div className="panel-head"><h2 id="outreach-h">Your outreach for WCF</h2></div>
      {problem ? <p className="error" role="alert">We can&rsquo;t show your tasks right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>
        : !d ? <p className="empty">Loading…</p>
          : <p>{!step ? "No open tasks right now." : step.agreed ? <><strong>{step.count === 1 ? "1 task" : `${step.count} tasks`}</strong> to do. {outreachWords(step)}</> : outreachWords(step)}</p>}
      <p><a className="btn-red" href="/member/outreach" onClick={onLink}>{d && !d.agreed ? "Get started" : "Open your outreach"}</a></p>
    </section>
  );
}

function Next({ e, page }: { e: MemberEvent; page: string }) {
  return (
    <section className="coming" aria-labelledby="coming-h">
      <h2 id="coming-h">You&rsquo;re signed up</h2>
      <div className="coming-event">
        <DateTile e={e} />
        <div>
          <p className="coming-what"><a className="go" href={page} onClick={onLink}>{e.name}</a></p>
          <p>{when(e)}{e.place && <><br />{e.place}</>}</p>
        </div>
      </div>
      {e.kind === "volunteer" && <p>Show your pass when you arrive. <a className="go" href="/member/pass" onClick={onLink}>Open your volunteer pass</a></p>}
    </section>
  );
}

function Promoted({ ev, show }: { ev: Events; show: MemberEvent[] }) {
  return (
    <section className="event-group" aria-labelledby="soon-h">
      <h2 id="soon-h">Coming up at WCF</h2>
      <Message msg={ev.msg} />
      <AboutYou ev={ev} />
      <EventsState ev={ev} none="No events are open right now. New ones will show here." />
      {show.length > 0 && <EventCards events={show} ev={ev} />}
      {ev.events && ev.events.length > show.length && <p><a className="go" href="/member/events" onClick={onLink}>See all {ev.events.length} events</a></p>}
    </section>
  );
}

function Helping({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.volunteering, onEnd);
  const v = r.data;
  return (
    <section className="panel" aria-labelledby="help-h">
      <div className="panel-head"><h2 id="help-h">Volunteer</h2></div>
      {v && v.hours > 0 && <p>You&rsquo;ve given <strong>{sayHours(v.hours)}</strong>. Thank you.</p>}
      {v?.offered ? <p>You&rsquo;ve offered to help, and WCF has your skills. <a className="go" href="/member/volunteer" onClick={onLink}>See or change them</a></p>
        : <p>Tell WCF what you&rsquo;re good at, and the volunteer team will be in touch. <a className="go" href="/member/volunteer" onClick={onLink}>Offer to help</a></p>}
    </section>
  );
}
