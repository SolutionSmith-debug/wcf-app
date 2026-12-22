import { useEffect, useId, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/content";
import { SKILL_GROUPS, type MemberEvent, type MemberGiveBack } from "../lib/community";
import { memberApi, memberError } from "./api";
import { Check, Message, longDay, useAction, useMemberRead } from "./parts";

/** "Saturday, January 9", or "Saturday, January 9 to Sunday, January 10". */
function when(e: MemberEvent): string {
  if (!e.start) return "Date to be confirmed";
  return e.end && e.end !== e.start ? `${longDay(e.start)} to ${longDay(e.end)}` : longDay(e.start);
}

/**
 * Upcoming WCF volunteer events (the same ones the website's event sign-up form offers), with one tap to sign up or cancel.
 * Only their own sign-ups show: never who else is going.
 */
export function UpcomingEvents({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.events, onEnd);
  const [events, setEvents] = useState<MemberEvent[] | null>(null);
  useEffect(() => { if (r.data) setEvents(r.data.events); }, [r.data]);
  const act = useAction(memberError);
  if (r.problem === "off" || (r.data && !r.data.graduate)) return null;
  const tap = (e: MemberEvent, going: boolean) => act.run(async () => {
    const { event } = await memberApi.signUp(e.ref, going);
    setEvents((list) => list?.map((x) => (x.ref === e.ref ? event : x)) ?? null);
  }, going ? `You're signed up for ${e.name}. WCF will be in touch with the details.` : `Your sign-up for ${e.name} is cancelled.`);
  return (
    <section className="panel" aria-labelledby="events-h">
      <div className="panel-head"><h2 id="events-h">Upcoming WCF events</h2></div>
      {!events && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "down" && <p className="error" role="alert">We can&rsquo;t show events right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {events && events.length === 0 && <p className="empty">No events are open for sign-up right now. New ones will show here.</p>}
      {events && events.length > 0 && (
        <>
          <p className="hint">Volunteer at a WCF event. One tap signs you up, and you can cancel here too.</p>
          <ul className="events">
            {events.map((e) => (
              <li key={e.ref} className={e.going ? "going" : undefined}>
                <p className="event-name">{e.name}</p>
                <p className="event-when">{when(e)}</p>
                {e.details && <p className="event-details">{e.details}</p>}
                {e.going && <p className="event-going"><span aria-hidden="true">✓ </span>You&rsquo;re signed up.</p>}
                <button type="button" className={e.going ? "link-btn" : "btn-line"} disabled={act.busy} onClick={() => tap(e, !e.going)}>
                  {e.going ? "Cancel my sign-up" : "Sign me up"}<span className="sr-only"> for {e.name}, {when(e)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <Message msg={act.msg} />
    </section>
  );
}

/**
 * "Give back": a graduate offers to volunteer, picking from the volunteer form's own skills. Saved on their Salesforce
 * record, where staff follow up as they do for the website's volunteer form.
 */
export function GiveBack({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.giveBack, onEnd);
  const [state, setState] = useState<MemberGiveBack | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!r.data) return;
    setState(r.data);
    setPicked(new Set(r.data.skills));
  }, [r.data]);
  const act = useAction(memberError);
  const id = useId();
  if (r.problem === "off" || (r.data && !r.data.graduate)) return null;
  const toggle = (v: string, on: boolean) => setPicked((p) => {
    const n = new Set(p);
    if (on) n.add(v); else n.delete(v);
    return n;
  });
  const send = (ev: FormEvent) => {
    ev.preventDefault();
    if (picked.size === 0) return act.setMsg({ ok: false, text: "Pick at least one way you'd like to help." });
    const again = state?.offered === true;
    void act.run(async () => {
      const s = await memberApi.offer([...picked]);
      setState(s);
      setPicked(new Set(s.skills));
      setEditing(false);
    }, again ? "Thank you. Your skills are updated." : "Thank you. WCF's volunteer team will be in touch about ways to help.");
  };
  const showForm = state && (!state.offered || editing);
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Give back</h2></div>
      {!state && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "down" && <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {state?.offered && !editing && (
        <>
          <p>You&rsquo;ve offered to volunteer. Thank you. You said you can help with:</p>
          <ul className="skill-list">{SKILL_GROUPS.flatMap((g) => g.skills).filter((s) => state.skills.includes(s.value)).map((s) => <li key={s.value}>{s.label ?? s.value}</li>)}</ul>
          <p><button type="button" className="btn-line" onClick={() => { setEditing(true); act.setMsg(null); }}>Change my skills</button></p>
          <p className="hint">To stop volunteering, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </>
      )}
      {showForm && (
        <form onSubmit={send} noValidate>
          {!state.offered && <p>Graduates can help other veterans and lend a hand at WCF events. Pick what you&rsquo;d like to help with, and WCF&rsquo;s volunteer team will be in touch.</p>}
          {SKILL_GROUPS.map((g) => (
            <fieldset key={g.group} className="skills">
              <legend>{g.group}</legend>
              {g.skills.map((s) => (
                <Check key={s.value} checked={picked.has(s.value)} onChange={(on) => toggle(s.value, on)}>{s.label ?? s.value}</Check>
              ))}
            </fieldset>
          ))}
          <p className="form-actions">
            <button type="submit" className="btn-red" disabled={act.busy}>{act.busy ? "Sending…" : state.offered ? "Save my skills" : "Send to WCF"}</button>
            {state.offered && <button type="button" className="link-btn" onClick={() => { setEditing(false); setPicked(new Set(state.skills)); act.setMsg(null); }}>Keep them as they were</button>}
          </p>
        </form>
      )}
      <Message msg={act.msg} />
    </section>
  );
}
