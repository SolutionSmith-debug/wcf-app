import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { VOLUNTEER_TERMS, type MemberEvent } from "../lib/member-events";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { Check, Message, OutLink, longDay, useAction, useMemberRead } from "./parts";

/** "Saturday, January 9", or "Saturday, January 9 to Sunday, January 10", with the time when staff gave one. */
export function when(e: MemberEvent): string {
  if (!e.start) return "Date to be confirmed";
  const days = e.end && e.end !== e.start ? `${longDay(e.start)} to ${longDay(e.end)}` : longDay(e.start);
  return e.time ? `${days}, ${e.time}` : days;
}

/** The events WCF shows in the app, with one tap to sign up or cancel. Only their own sign-ups: never who else is going. */
export function useEvents(onEnd: (why: string) => void) {
  const r = useMemberRead(memberApi.events, onEnd);
  const [events, setEvents] = useState<MemberEvent[] | null>(null);
  const [agreed, setAgreed] = useState(false);
  // The event whose card asks for the volunteer policies: only the first time someone signs up to help.
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => { if (r.data) { setEvents(r.data.events); setAgreed(r.data.agreed); } }, [r.data]);
  const act = useAction(memberError);
  const send = (e: MemberEvent, going: boolean, agree: boolean) => void act.run(async () => {
    try {
      const { event } = await memberApi.signUp(e.ref, going, agree);
      setEvents((list) => list?.map((x) => (x.ref === e.ref ? event : x)) ?? null);
      if (agree) setAgreed(true);
      setAsking(null);
    } catch (x) {
      if (x instanceof ApiError && x.code === "agree_first") { setAgreed(false); setAsking(e.ref); }
      throw x;
    }
  }, going ? `You're signed up for ${e.name}. If you can't make it, cancel here.` : `Your sign-up for ${e.name} is cancelled.`);
  const tap = (e: MemberEvent, going: boolean) => {
    if (!going || e.kind !== "volunteer" || agreed) return send(e, going, false);
    act.setMsg(null);
    setAsking(e.ref);
  };
  return { events, problem: r.problem, retry: r.retry, tap, busy: act.busy, msg: act.msg, asking, agree: (e: MemberEvent) => send(e, true, true), notNow: () => setAsking(null) };
}
export type Events = ReturnType<typeof useEvents>;

/** The line beside the box, exactly as it's saved on their record, and the page it's about. */
export function PoliciesCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <>
      <Check checked={checked} onChange={onChange}>{VOLUNTEER_TERMS.wording}</Check>
      <p className="hint"><OutLink href={VOLUNTEER_TERMS.url}>Read the policies on WCF&rsquo;s website</OutLink></p>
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

function EventCard({ e, ev }: { e: MemberEvent; ev: Events }) {
  // A picture that has been taken off the website leaves no gap here.
  const [broken, setBroken] = useState(false);
  return (
    <li className={`event-card${e.going ? " going" : ""}${e.featured ? " big" : ""}`}>
      {/* Empty alt: everything a person needs is in the words beside it. */}
      {e.image && !broken && <img src={e.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />}
      <div className="event-words">
        <h3 className="event-name">{e.name}</h3>
        <p className="event-when">{when(e)}</p>
        {e.place && <p className="event-place">{e.place}</p>}
        {e.details && <p className="event-details">{e.details}</p>}
        {e.going && <p className="event-going"><span aria-hidden="true">✓ </span>You&rsquo;re signed up.</p>}
        {ev.asking === e.ref && !e.going && <AgreeFirst e={e} busy={ev.busy} onAgree={() => ev.agree(e)} onNotNow={ev.notNow} />}
        {(e.signUp && ev.asking !== e.ref) || e.link ? <p className="event-do">
          {e.signUp && ev.asking !== e.ref && (
            <button type="button" className={e.going ? "link-btn" : "btn-line"} disabled={ev.busy} onClick={() => ev.tap(e, !e.going)}>
              {e.going ? "Cancel my sign-up" : e.kind === "volunteer" ? "Sign up to help" : "Sign me up"}<span className="sr-only"> for {e.name}, {when(e)}</span>
            </button>
          )}
          {e.link && <OutLink href={e.link.url} className="btn-line" what={`${e.name}, opens in a new tab`}>{e.link.button}</OutLink>}
        </p> : null}
      </div>
    </li>
  );
}

/** A featured event has its picture across the page. */
export const EventCards = ({ events, ev }: { events: MemberEvent[]; ev: Events }) => (
  <ul className="event-cards">{events.map((e) => <EventCard key={e.ref} e={e} ev={ev} />)}</ul>
);

/** Loading, nothing on, or no answer from Salesforce. */
export function EventsState({ ev, none }: { ev: Events; none: string }) {
  if (ev.problem === "off") return <p className="notice-plain">Your account is ready. Events will show here soon.</p>;
  if (ev.problem === "down") return <p className="error" role="alert">We can&rsquo;t show events right now. <button type="button" className="link-btn" onClick={ev.retry}>Try again</button></p>;
  if (!ev.events) return <p className="empty">Loading…</p>;
  return ev.events.length === 0 ? <p className="empty">{none}</p> : null;
}

/** "Events": everything WCF is promoting, the featured ones first, then ways to help, then things to come to. */
export function EventsPage({ onEnd }: { onEnd: (why: string) => void }) {
  const ev = useEvents(onEnd);
  const all = ev.events ?? [];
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
      <EventsState ev={ev} none="No events are open right now. New ones will show here." />
      {groups.filter((g) => g.events.length > 0).map((g) => (
        <section key={g.id} className="panel" aria-labelledby={`ev-${g.id}`}>
          <div className="panel-head"><h2 id={`ev-${g.id}`}>{g.title}</h2></div>
          {g.hint && <p className="hint">{g.hint}</p>}
          <EventCards events={g.events} ev={ev} />
        </section>
      ))}
      {ev.events && <p>Want to do more? <a href="/member/volunteer" onClick={onLink}>Offer to volunteer</a></p>}
    </>
  );
}

/** A few of them on My steps, for people in a program: WCF's events are theirs too. Nothing when there's nothing on. */
export function EventsPeek({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.events, onEnd);
  const events = [...(r.data?.events ?? [])].sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 3);
  if (events.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="peek-h">
      <div className="panel-head"><h2 id="peek-h">WCF events</h2></div>
      <ul className="event-peek">
        {events.map((e) => <li key={e.ref}><strong>{e.name}</strong><span>{when(e)}</span>{e.going && <span className="event-going"><span aria-hidden="true">✓ </span>You&rsquo;re signed up.</span>}</li>)}
      </ul>
      <p><a href="/member/events" onClick={onLink}>See all events</a></p>
    </section>
  );
}
