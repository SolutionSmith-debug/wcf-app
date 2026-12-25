import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DateTile, EventCardFace, EventPicture, EventTags, when } from "../components/events/EventFace";
import { ApiError } from "../lib/api";
import { CONTACT_EMAIL } from "../legal/links";
import { HEARD_ABOUT, VOLUNTEER_TERMS, directionsUrl, eventKeys, type MemberEvent, type StillToAsk } from "../lib/member-events";
import { onLink } from "../lib/router";
import { US_STATES } from "../lib/us-states";
import { eventCalendarUrl, memberApi, memberError } from "./api";
import { Check, Message, OutLink, useAction, useMemberRead } from "./parts";
import { MyTables } from "./MyTable";

/** The events WCF shows in the app, with one tap to sign up or cancel. Only their own sign-ups: never who else is going. */
export function useEvents(onEnd: (why: string) => void) {
  const r = useMemberRead(memberApi.events, onEnd);
  const [events, setEvents] = useState<MemberEvent[] | null>(null);
  const [agreed, setAgreed] = useState(false);
  // The event whose card asks for the volunteer policies: only the first time someone signs up to help.
  const [asking, setAsking] = useState<string | null>(null);
  // The two questions WCF asks once, after a sign-up: which are left, and the sign-up they'd go on.
  const [ask, setAsk] = useState<StillToAsk>({ askHeard: false, askState: false });
  const [askOn, setAskOn] = useState<MemberEvent | null>(null);
  useEffect(() => { if (r.data) { setEvents(r.data.events); setAgreed(r.data.agreed); setAsk({ askHeard: r.data.askHeard, askState: r.data.askState }); } }, [r.data]);
  const act = useAction(memberError);
  const send = (e: MemberEvent, going: boolean, agree: boolean) => void act.run(async () => {
    try {
      const { event } = await memberApi.signUp(e.ref, going, agree);
      setEvents((list) => list?.map((x) => (x.ref === e.ref ? event : x)) ?? null);
      if (agree) setAgreed(true);
      setAsking(null);
      setAskOn(going ? event : null);
    } catch (x) {
      if (x instanceof ApiError && x.code === "agree_first") { setAgreed(false); setAsking(e.ref); }
      // No answer, or a broken one: it may have gone through all the same, so ask how it stands.
      if (!(x instanceof ApiError) || x.status >= 500) {
        const d = await memberApi.events().catch(() => null);
        if (d) { setEvents(d.events); setAgreed(d.agreed); }
        if (d?.events.find((v) => v.name === e.name && v.start === e.start)?.going === going) return setAsking(null);
      }
      throw x;
    }
  }, going ? `You're signed up for ${e.name}. If you can't make it, cancel here.` : `Your sign-up for ${e.name} is cancelled.`);
  const tap = (e: MemberEvent, going: boolean) => {
    if (!going || e.kind !== "volunteer" || agreed) return send(e, going, false);
    act.setMsg(null);
    setAsking(e.ref);
  };
  const about = (heard: string | null, state: string | null) => void act.run(async () => {
    setAsk(await memberApi.aboutMe(askOn!.ref, heard, state));
    setAskOn(null);
  }, "Thank you. That helps WCF reach more people.");
  const keys = useMemo(() => eventKeys(events ?? []), [events]);
  return { events, pageOf: (e: MemberEvent) => `/member/events/${keys.get(e.ref)}`, problem: r.problem, retry: r.retry, tap, busy: act.busy, msg: act.msg, asking, agree: (e: MemberEvent) => send(e, true, true), notNow: () => setAsking(null), clear: () => { act.setMsg(null); setAskOn(null); }, ask, askOn: ask.askHeard || ask.askState ? askOn : null, about, noAbout: () => setAskOn(null) };
}
export type Events = ReturnType<typeof useEvents>;

/** The line beside the box, exactly as it's saved on their record, and the page it's about. */
export function PoliciesCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <>
      <Check checked={checked} onChange={onChange}>{VOLUNTEER_TERMS.wording}</Check>
      <p className="hint"><OutLink className="go" href={VOLUNTEER_TERMS.url}>Read the policies on WCF&rsquo;s website</OutLink></p>
    </>
  );
}

/** Before the first event they help at. After this, signing up to help is one tap. */
function AgreeFirst({ e, busy, onAgree, onNotNow }: { e: MemberEvent; busy: boolean; onAgree: () => void; onNotNow: () => void }) {
  const [on, setOn] = useState(false);
  const [missed, setMissed] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); }, []);
  const send = (ev: FormEvent) => {
    ev.preventDefault();
    if (on) onAgree(); else setMissed(true);
  };
  return (
    <form className="agree-first" onSubmit={send} noValidate>
      <h4 ref={head} tabIndex={-1}>Before you help at your first event</h4>
      <PoliciesCheck checked={on} onChange={(v) => { setOn(v); setMissed(false); }} />
      {missed && <p className="error" role="alert">Check the box to say you agree, then sign up.</p>}
      <p className="event-do">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Signing up…" : "Agree and sign up"}<span className="sr-only"> for {e.name}</span></button>
        <button type="button" className="link-btn" onClick={onNotNow}>Not now</button>
      </p>
    </form>
  );
}

/** After a sign-up, once: how they heard about WCF, and their state. Nothing here is required. */
export function AboutYou({ ev }: { ev: Events }) {
  const [heard, setHeard] = useState(""), [state, setState] = useState(""), id = useId();
  if (!ev.askOn) return null;
  return (
    <form className="panel about-you" aria-labelledby={`${id}-h`} onSubmit={(x) => { x.preventDefault(); if (heard || state) ev.about(heard || null, state || null); }}>
      <div className="panel-head"><h2 id={`${id}-h`}>{ev.ask.askHeard && ev.ask.askState ? "Two quick questions" : "One quick question"}</h2></div>
      <p>You&rsquo;re signed up either way. Your answer helps WCF know how people find us.</p>
      {ev.ask.askHeard && (
        <div className="field">
          <label htmlFor={`${id}-heard`}>How did you hear about WCF?</label>
          <select id={`${id}-heard`} value={heard} onChange={(x) => setHeard(x.target.value)}><option value="">Choose one</option>{HEARD_ABOUT.map((x) => <option key={x}>{x}</option>)}</select>
        </div>
      )}
      {ev.ask.askState && (
        <div className="field">
          <label htmlFor={`${id}-state`}>What state do you live in?</label>
          <select id={`${id}-state`} value={state} autoComplete="address-level1" onChange={(x) => setState(x.target.value)}><option value="">Choose one</option>{US_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
        </div>
      )}
      <p className="event-do"><button type="submit" className="btn-line" disabled={ev.busy || !(heard || state)}>Send</button><button type="button" className="link-btn" onClick={ev.noAbout}>Skip</button></p>
    </form>
  );
}

/**
 * What to press for an event: sign up (or cancel), or its own ticket page, then anything else (children). main = it's the
 * one thing to do here (the featured event, or the event's own page), so it gets the red button.
 */
function EventActions({ e, ev, main = false, children }: { e: MemberEvent; ev: Events; main?: boolean; children?: ReactNode }) {
  const asking = ev.asking === e.ref && !e.going, style = main ? "btn-red" : "btn-line";
  return (
    <>
      {e.going && <p className="event-going"><span aria-hidden="true">✓ </span>You&rsquo;re signed up.</p>}
      {asking && <AgreeFirst e={e} busy={ev.busy} onAgree={() => ev.agree(e)} onNotNow={ev.notNow} />}
      <p className="event-do">
        {e.signUp && !asking && (
          <button type="button" className={e.going ? "link-btn" : style} disabled={ev.busy} onClick={() => ev.tap(e, !e.going)}>
            {e.going ? "Cancel my sign-up" : e.kind === "volunteer" ? "Sign up to help" : "Sign me up"}<span className="sr-only"> for {e.name}, {when(e)}</span>
          </button>
        )}
        {e.link && <OutLink href={e.link.url} className={e.signUp ? "btn-line" : style} what={`${e.name}, opens in a new tab`}>{e.link.button}</OutLink>}
        {children}
      </p>
    </>
  );
}

/** The whole card opens the event's page; its buttons still work on their own. */
const More = ({ e, ev }: { e: MemberEvent; ev: Events }) => <a className="event-more" href={ev.pageOf(e)} onClick={onLink}><span className="go">Details<span className="sr-only"> of {e.name}</span></span></a>;

/** Cards with a picture, two across where there is room. A featured event is one wide card in black. */
export const EventCards = ({ events, ev }: { events: MemberEvent[]; ev: Events }) => (
  <div className="event-wrap">
    <ul className="event-cards">
      {events.map((e) => (
        <li key={e.ref} className={["event-card", e.featured && "big", ev.asking === e.ref && !e.going && "asking"].filter(Boolean).join(" ")}>
          <EventCardFace e={e}><EventActions e={e} ev={ev} main={e.featured}><More e={e} ev={ev} /></EventActions></EventCardFace>
        </li>
      ))}
    </ul>
  </div>
);

/** One line for each event, with its day as a tile: where events are only part of the page. */
export function EventRows({ events, pageOf, children }: { events: MemberEvent[]; pageOf: (e: MemberEvent) => string; children?: (e: MemberEvent) => ReactNode }) {
  return (
    <ul className="event-rows">
      {events.map((e) => (
        <li key={e.ref}>
          <DateTile e={e} />
          <div className="event-words">
            <p className="event-row-name"><a className="go" href={pageOf(e)} onClick={onLink}>{e.name}</a></p>
            <p>{when(e)}</p>
            {e.place && <p>{e.place}</p>}
            {children ? children(e) : e.going && <p className="event-going"><span aria-hidden="true">✓ </span>You&rsquo;re signed up.</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Rows for the events someone said yes to, with the way to cancel. */
export const MyEvents = ({ events, ev }: { events: MemberEvent[]; ev: Events }) => <EventRows events={events} pageOf={ev.pageOf}>{(e) => <EventActions e={e} ev={ev} />}</EventRows>;

/** Loading, nothing on, or no answer from Salesforce. */
export function EventsState({ ev, none }: { ev: Events; none: string }) {
  if (ev.problem === "off") return <p className="notice-plain">Your account is ready. Events will show here soon.</p>;
  if (ev.problem === "down") return <p className="error" role="alert">We can&rsquo;t show events right now. <button type="button" className="link-btn" onClick={ev.retry}>Try again</button></p>;
  if (!ev.events) return <p className="empty">Loading…</p>;
  return ev.events.length === 0 ? <p className="empty">{none}</p> : null;
}

/** "Events": everything WCF is promoting, the featured ones first, then ways to help, then things to come to. show = one event's own page. */
export function EventsPage({ show, onEnd }: { show?: string; onEnd: (why: string) => void }) {
  const ev = useEvents(onEnd);
  const all = ev.events ?? [];
  // What was said about one event ("You're signed up for…") doesn't follow someone to the next page.
  const [at, setAt] = useState(show);
  if (at !== show) {
    setAt(show);
    ev.clear();
  }
  // Back from an event, its card takes the focus: the person carries on where they were in the list, not from the top.
  const from = useRef(show);
  useEffect(() => {
    const was = from.current;
    from.current = show;
    if (was && !show) (document.querySelector<HTMLElement>(`.event-more[href="/member/events/${was}"]`) ?? document.getElementById("main"))?.focus();
  }, [show]);
  if (show) return <EventPage path={`/member/events/${show}`} ev={ev} onEnd={onEnd} />;
  const groups: { id: string; title: string; hint?: string; events: MemberEvent[] }[] = [
    { id: "featured", title: "Featured", events: all.filter((e) => e.featured) },
    { id: "help", title: "Volunteer with us", hint: "One tap signs you up, and you can cancel here too.", events: all.filter((e) => !e.featured && e.kind === "volunteer") },
    { id: "come", title: "Come to an event", events: all.filter((e) => !e.featured && e.kind !== "volunteer") },
  ];
  return (
    <>
      <h1>Events</h1>
      <p className="lede-sub">What&rsquo;s coming up at Warriors Choice Foundation. Come along, or lend a hand.</p>
      <Message msg={ev.msg} />
      <AboutYou ev={ev} />
      <MyTables onEnd={onEnd} />
      <EventsState ev={ev} none="No events are open right now. New ones will show here." />
      {groups.filter((g) => g.events.length > 0).map((g) => (
        <section key={g.id} className="event-group" aria-labelledby={`ev-${g.id}`}>
          <h2 id={`ev-${g.id}`}>{g.title}</h2>
          {g.hint && <p className="hint">{g.hint}</p>}
          <EventCards events={g.events} ev={ev} />
        </section>
      ))}
      {ev.events && <p>Want to do more? <a className="go" href="/member/volunteer" onClick={onLink}>Offer to volunteer</a></p>}
    </>
  );
}

/** Everything about one event. Only what staff filled in shows: nothing here is made up to fill a gap. */
function EventPage({ path, ev, onEnd }: { path: string; ev: Events; onEnd: (why: string) => void }) {
  const e = ev.events?.find((x) => ev.pageOf(x) === path);
  const head = useRef<HTMLHeadingElement>(null);
  // The list and this page share a menu entry, so nothing else tells a screen reader that the page changed.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [path, e === undefined]);
  if (!e) return (
    <>
      <h1 ref={head} tabIndex={-1}>Events</h1>
      <EventsState ev={ev} none="No events are open right now. New ones will show here." />
      {ev.events && ev.events.length > 0 && <p className="notice-plain">This event isn&rsquo;t open any more. See what else is coming up under <a href="/member/events" onClick={onLink}>All events</a>.</p>}
    </>
  );
  const others = ev.events!.filter((x) => x.ref !== e.ref).slice(0, 3);
  const facts: [string, ReactNode][] = [
    ["When", <><span className="event-line">{when(e)}</span><a className="go" href={eventCalendarUrl(e.ref)} download="wcf-event.ics">Add to my calendar</a></>],
    ["Where", (e.place || e.address) && <>{[e.place, e.address].filter(Boolean).map((x) => <span key={x} className="event-line">{x}</span>)}{e.address && <OutLink className="go" href={directionsUrl(e.address)} what="Google Maps, opens in a new tab">Get directions</OutLink>}</>],
    ["Cost", e.cost], ["Who it’s for", e.who], ["What to bring or wear", e.bring], ["Good to know", e.know],
  ];
  return (
    <>
      <article className="event-page" aria-labelledby="event-h">
        <EventPicture e={e} />
        <div className="event-top">
          <EventTags e={e} />
          <h1 id="event-h" className="as-written" ref={head} tabIndex={-1}>{e.name}</h1>
          <Message msg={ev.msg} />
          <EventActions e={e} ev={ev} main />
        </div>
        <AboutYou ev={ev} />
        {e.going && <MyTables onEnd={onEnd} only={e} />}
        <dl className="event-facts">
          {facts.filter(([, x]) => x).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}
        </dl>
        {e.details && <section className="event-about" aria-labelledby="about-h"><h2 id="about-h">About this event</h2><p>{e.details}</p></section>}
        {e.kind === "volunteer" && <p>When you arrive, show your pass and staff scan it to check you in. <a className="go" href="/member/pass" onClick={onLink}>Open your volunteer pass</a></p>}
        <p className="hint">Questions about this event? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </article>
      {others.length > 0 && (
        <section className="panel" aria-labelledby="others-h">
          <div className="panel-head"><h2 id="others-h">Also coming up</h2></div>
          <EventRows events={others} pageOf={ev.pageOf} />
        </section>
      )}
    </>
  );
}

/** A few of them on My steps, one short line each: WCF's events are for people in a program too. Nothing when there's nothing on. */
export function EventsPeek({ onEnd }: { onEnd: (why: string) => void }) {
  const all = useMemberRead(memberApi.events, onEnd).data?.events ?? [], keys = eventKeys(all);
  // The featured ones get a line first, then the soonest. They read in the order of their days.
  const show = new Set([...all].sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 3));
  if (show.size === 0) return null;
  return (
    <section className="panel" aria-labelledby="peek-h">
      <div className="panel-head"><h2 id="peek-h">WCF events</h2><a className="go see-all" href="/member/events" onClick={onLink}>See all<span className="sr-only"> events</span></a></div>
      <ul className="event-lines">
        {all.filter((e) => show.has(e)).map((e) => (
          <li key={e.ref}>
            <span>{e.start ? monthDay(e.start) : ""}</span>
            <span><a className="go" href={`/member/events/${keys.get(e.ref)}`} onClick={onLink}>{e.name}</a>{e.going && <span className="going"> <span aria-hidden="true">✓ </span>You&rsquo;re signed up</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Jan 10" */
const monthDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
