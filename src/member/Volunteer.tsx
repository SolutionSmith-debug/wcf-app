import { useEffect, useId, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/content";
import { SKILL_GROUPS, VOLUNTEER_TERMS, skillLabel, type MemberVolunteering } from "../lib/member-events";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { EventCards, EventsState, PoliciesCheck, useEvents } from "./Events";
import { Check, Message, OutLink, fullDate, useAction, useMemberRead } from "./parts";

/** "3 hours", "1 hour", "2.5 hours". */
export const hoursText = (n: number): string => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${n === 1 ? "hour" : "hours"}`;

/** "Volunteer": what they've signed up to help with, their pass, their hours, and how they'd like to help. */
export function VolunteerPage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.volunteering, onEnd);
  const [v, setV] = useState<MemberVolunteering | null>(null);
  useEffect(() => { if (r.data) setV(r.data); }, [r.data]);
  return (
    <>
      <h1>Volunteer</h1>
      <Shifts onEnd={onEnd} />
      {!v && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "down" && <p className="error" role="alert">We can&rsquo;t show your volunteering right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {v && v.hours > 0 && <Hours v={v} />}
      {v && <Offer v={v} onSaved={setV} />}
    </>
  );
}

/** The volunteer events they said yes to, and the pass that checks them in. */
function Shifts({ onEnd }: { onEnd: (why: string) => void }) {
  const ev = useEvents(onEnd);
  // One they cancel here stays in view, so it can be put back.
  const [kept, setKept] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (ev.events) setKept((k) => new Set([...k, ...ev.events!.filter((e) => e.going && e.kind === "volunteer").map((e) => e.ref)]));
  }, [ev.events]);
  const mine = (ev.events ?? []).filter((e) => kept.has(e.ref) || (e.going && e.kind === "volunteer"));
  const open = (ev.events ?? []).filter((e) => e.kind === "volunteer" && !e.going).length;
  return (
    <section className="panel" aria-labelledby="shifts-h">
      <div className="panel-head"><h2 id="shifts-h">Your next events</h2></div>
      <Message msg={ev.msg} />
      <EventsState ev={ev} none="No volunteer events are open right now. New ones will show on the Events page." />
      {ev.events && ev.events.length > 0 && mine.length === 0 && (
        <p>You haven&rsquo;t signed up to help at an event yet. {open > 0 ? <a href="/member/events" onClick={onLink}>See what&rsquo;s coming up</a> : "New ones will show on the Events page."}</p>
      )}
      {mine.length > 0 && <EventCards events={mine} ev={ev} />}
      <p>At the event, show your pass and staff scan it to check you in. <a href="/member/pass" onClick={onLink}>Open your volunteer pass</a></p>
    </section>
  );
}

/** Their own hours, as WCF counted them. */
function Hours({ v }: { v: MemberVolunteering }) {
  return (
    <section className="panel" aria-labelledby="hours-h">
      <div className="panel-head"><h2 id="hours-h">Your hours</h2></div>
      <p className="lede">{hoursText(v.hours)}</p>
      <p className="lede-sub">Thank you.{v.hoursThisYear !== v.hours && ` ${hoursText(v.hoursThisYear)} this year.`}</p>
      <ul className="hours-list">
        {v.past.map((p, i) => <li key={i}><span>{p.name ?? "Volunteering"}{p.day && <span className="row-meta"> {fullDate(p.day)}</span>}</span><span>{hoursText(p.hours)}</span></li>)}
      </ul>
      <p className="hint">Something missing? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </section>
  );
}

/**
 * Offering to volunteer, picking from the volunteer form's own skills. Saved on their Salesforce record, where staff
 * follow up as they do for the website's volunteer form.
 */
function Offer({ v, onSaved }: { v: MemberVolunteering; onSaved: (v: MemberVolunteering) => void }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(v.skills));
  const [zip, setZip] = useState("");
  const [agree, setAgree] = useState(false);
  const [editing, setEditing] = useState(false);
  const act = useAction(memberError);
  const id = useId();
  const toggle = (s: string, on: boolean) => setPicked((p) => {
    const n = new Set(p);
    if (on) n.add(s); else n.delete(s);
    return n;
  });
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (picked.size === 0) return act.setMsg({ ok: false, text: "Pick at least one way you'd like to help." });
    if (zip.trim() && !/^\d{5}$/.test(zip.trim())) return act.setMsg({ ok: false, text: "Type a 5-digit ZIP code, like 33458, or leave it empty." });
    if (!v.agreedOn && !agree) return act.setMsg({ ok: false, text: "Please read WCF's volunteer policies and check the box first." });
    void act.run(async () => {
      const s = await memberApi.offer([...picked], zip.trim() || null, !v.agreedOn);
      onSaved(s);
      setPicked(new Set(s.skills));
      setEditing(false);
    }, v.offered ? "Thank you. Your skills are updated." : "Thank you. WCF's volunteer team will be in touch about ways to help.");
  };
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>How you&rsquo;d like to help</h2></div>
      {v.offered && !editing && (
        <>
          <p>You&rsquo;ve offered to volunteer. Thank you. {v.skills.length > 0 && "You said you can help with:"}</p>
          {v.skills.length > 0 && <ul className="skill-list">{v.skills.map((s) => <li key={s}>{skillLabel(s)}</li>)}</ul>}
          <p><button type="button" className="btn-line" onClick={() => { setEditing(true); act.setMsg(null); }}>Change my skills</button></p>
          <p className="hint">To stop volunteering, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </>
      )}
      {(!v.offered || editing) && (
        <form onSubmit={send} noValidate>
          {!v.offered && <p>You don&rsquo;t have to wait for an event. Pick what you&rsquo;d like to help with, and WCF&rsquo;s volunteer team will be in touch.</p>}
          {SKILL_GROUPS.map((g) => (
            <fieldset key={g.group} className="skills">
              <legend>{g.group}</legend>
              {g.skills.map((s) => <Check key={s.value} checked={picked.has(s.value)} onChange={(on) => toggle(s.value, on)}>{s.label ?? s.value}</Check>)}
            </fieldset>
          ))}
          {v.needZip && (
            <div className="field zip-field">
              <label htmlFor={`${id}-zip`}>Your ZIP code <span className="hint-inline">(optional)</span></label>
              <input id={`${id}-zip`} name="postal-code" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={zip} aria-describedby={`${id}-zip-h`} onChange={(e) => setZip(e.target.value)} />
              <span className="hint" id={`${id}-zip-h`}>So WCF knows which events are near you.</span>
            </div>
          )}
          {!v.agreedOn && <div className="policies"><PoliciesCheck checked={agree} onChange={setAgree} /></div>}
          <p className="form-actions">
            <button type="submit" className="btn-red" disabled={act.busy}>{act.busy ? "Sending…" : v.offered ? "Save my skills" : "Send to WCF"}</button>
            {v.offered && <button type="button" className="link-btn" onClick={() => { setEditing(false); setPicked(new Set(v.skills)); act.setMsg(null); }}>Keep them as they were</button>}
          </p>
        </form>
      )}
      {v.agreedOn && <p className="hint">You agreed to WCF&rsquo;s volunteer policies on {fullDate(v.agreedOn)}. <OutLink href={VOLUNTEER_TERMS.url}>Read them again</OutLink></p>}
      <Message msg={act.msg} />
    </section>
  );
}
