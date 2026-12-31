import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import { CONTACT_EMAIL } from "../legal/links";
import { BOOKING_MAX, byDay, momentOver, momentText, timeOfMoment, type MemberBooking, type MemberBookings, type MemberBookingSaved, type MemberKind } from "../lib/booking";
import { longDay } from "../lib/format";
import { onLink } from "../lib/router";
import "../styles/booking.css";
import { bookingCalendarUrl, memberApi, memberError } from "./api";
import { SupportNote } from "./forum-parts";
import { MyPhone } from "./MyPhone";
import { Message, OutLink, useAction, useMemberRead } from "./parts";

/**
 * "Book a time": a phone or Zoom call with WCF at a time WCF has open (Seth, Dec 31 2026: "Add scheduler function for users"), for
 * everyone with an account. Salesforce says which times are open. The page never says why one isn't, who else booked or who at WCF will
 * be there. It is not crisis care, so the crisis lines stand first.
 */
export function BookPage({ open, onEnd }: { open: boolean; onEnd: (why: string) => void }) {
  if (!open) {
    return (
      <>
        <h1>Book a time</h1>
        <p className="notice-plain">Booking isn&rsquo;t open in the app right now. To talk with someone at WCF, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </>
    );
  }
  return <Open onEnd={onEnd} />;
}

function Open({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.booking, onEnd);
  const [now, setNow] = useState<MemberBookings | null>(null);
  const [support, setSupport] = useState(0), [moving, setMoving] = useState<string | null>(null);
  const a = useAction(memberError);
  useEffect(() => { if (r.data) setNow(r.data); }, [r.data]);
  /** One change: the answer is the whole page again, and says whether an email went out. */
  const save = useCallback(async (work: () => Promise<MemberBookingSaved>, said: (s: MemberBookingSaved) => string) => {
    let ok = false;
    await a.run(async () => {
      const s = await work();
      setNow(s);
      setMoving(null);
      if (s.support) setSupport((n) => n + 1);
      a.setMsg({ ok: true, text: said(s) });
      ok = true;
    });
    return ok;
  }, [a]);
  const mine = (now?.bookings ?? []).filter((b) => !momentOver(b)).sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  return (
    <>
      <h1>Book a time</h1>
      <p>Pick a time to talk with WCF, by phone or on Zoom. Every time here is Eastern time.</p>
      <p className="notice-plain not-crisis">
        <strong>This is not for a crisis.</strong> If you are in crisis or thinking about harming yourself,
        {" "}<a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, right now. If anyone is in immediate danger, <a href="tel:911">call 911</a>.
      </p>
      <Message msg={a.msg} />
      {support > 0 && <SupportNote key={support} />}
      {!now && !r.problem && <p className="empty">Loading…</p>}
      {!now && r.problem === "off" && <p className="notice-plain">Booking isn&rsquo;t ready yet. To talk with someone at WCF, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      {!now && r.problem === "down" && <p className="error" role="alert">We can&rsquo;t show the open times right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {mine.length > 0 && (
        <section className="panel" aria-labelledby="booked-h">
          <div className="panel-head"><h2 id="booked-h">What you have booked</h2></div>
          <ul className="booked">
            {mine.map((b) => <Booked key={b.ref} b={b} busy={a.busy} moving={moving === b.ref} onMoving={(on) => { a.setMsg(null); setMoving(on ? b.ref : null); }} save={save} onEnd={onEnd} />)}
          </ul>
        </section>
      )}
      {now && <NewBooking key={mine.length} kinds={now.kinds} busy={a.busy} save={save} onEnd={onEnd} />}
    </>
  );
}
type Save = (work: () => Promise<MemberBookingSaved>, said: (s: MemberBookingSaved) => string) => Promise<boolean>;
const saved = (what: string, at: string, s: MemberBookingSaved) => `${what} ${momentText(at)}.${s.mailed ? " We emailed you the day and time." : ""}`;

function Booked({ b, busy, moving, onMoving, save, onEnd }: { b: MemberBooking; busy: boolean; moving: boolean; onMoving: (on: boolean) => void; save: Save; onEnd: (why: string) => void }) {
  const [sure, setSure] = useState(false);
  const load = useCallback(() => memberApi.bookingTimes({ booking: b.ref }), [b.ref]);
  const when = momentText(b.startsAt);
  if (b.off) {
    return (
      <li>
        <h3>{b.name}</h3>
        <p className="booked-off"><strong>WCF cancelled this one.</strong> It was on {when}. Pick another time below.</p>
      </li>
    );
  }
  return (
    <li>
      <h3>{b.name}</h3>
      <p className="booked-when"><Icon name="calendar" size={18} /> <strong>{when}</strong></p>
      <p>{b.minutes} minutes. {b.how === "phone" ? "WCF will call you." : b.joinUrl ? "It’s on Zoom. Use the button here when it’s time." : "It’s on Zoom. The link will show here."}</p>
      {b.note && <p className="booked-note"><span className="hint">Your note:</span> {b.note}</p>}
      {moving ? (
        <PickTime key={b.startsAt} load={load} busy={busy} button="Move it to this time" onEnd={onEnd} onCancel={() => onMoving(false)}
          onPick={(at) => save(() => memberApi.moveBooking(b.ref, at), (s) => saved("Moved. Your new time is", at, s))} />
      ) : sure ? (
        <div className="notice-plain">
          <p>Cancel your {b.name.toLowerCase().includes("call") ? "call" : "time"} on {when}?</p>
          <p className="row-actions">
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void save(() => memberApi.cancelBooking(b.ref), () => "It’s cancelled. You can book another time whenever you like.")}>{busy ? "Cancelling…" : "Yes, cancel it"}</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
          </p>
        </div>
      ) : (
        <p className="row-actions">
          {b.how === "zoom" && b.joinUrl && <OutLink href={b.joinUrl} className="btn-red" what="opens Zoom in a new tab">Join on Zoom</OutLink>}
          <a className="go" href={bookingCalendarUrl(b.ref)} download="wcf-booking.ics">Add to my calendar</a>
          <button type="button" className="btn-line" disabled={busy} onClick={() => onMoving(true)}>Move it<span className="sr-only">: {b.name}</span></button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(true)}>Cancel it<span className="sr-only">: {b.name}</span></button>
        </p>
      )}
    </li>
  );
}

function NewBooking({ kinds, busy, save, onEnd }: { kinds: MemberKind[]; busy: boolean; save: Save; onEnd: (why: string) => void }) {
  const free = kinds.filter((k) => !k.booked);
  const [ref, setRef] = useState<string | null>(free.length === 1 && kinds.length === 1 ? free[0].ref : null);
  const [note, setNote] = useState("");
  const id = useId();
  const kind = free.find((k) => k.ref === ref) ?? null;
  const phone = useMemberRead(memberApi.phone, onEnd);
  const [ending, setEnding] = useState<string | null>(null);
  useEffect(() => { if (phone.data) setEnding(phone.data.phoneEnding); }, [phone.data]);
  const load = useCallback(() => memberApi.bookingTimes({ kind: ref ?? "" }), [ref]);
  if (kinds.length === 0) {
    return <p className="notice-plain">There is nothing to book right now. To talk with someone at WCF, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>;
  }
  const needsPhone = kind?.how === "phone" && phone.data !== null && !ending;
  return (
    <section className="panel" aria-labelledby="new-h">
      <div className="panel-head"><h2 id="new-h">Book a new time</h2></div>
      <div className="stack">
        <fieldset className="choose" disabled={busy}>
          <legend>What would you like to book?</legend>
          <div className="kinds">
            {kinds.map((k) => (
              <label key={k.ref} className={`answer${ref === k.ref ? " on" : ""}`}>
                <input type="radio" name={`${id}-kind`} value={k.ref} checked={ref === k.ref} disabled={k.booked} onChange={() => setRef(k.ref)} />
                <span>
                  <strong>{k.name}</strong><br />
                  <small>{k.minutes} minutes, {k.how === "phone" ? "by phone" : "on Zoom"}.{k.about ? ` ${k.about}` : ""}{k.booked ? " You have one booked: move it or cancel it above." : ""}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {kind?.how === "phone" && phone.data && (
          <div>
            <p>{ending ? <>WCF will call the number on file ending in <strong>{ending}</strong>.</> : "WCF doesn’t have a phone number for you. Add one first, so we can call you."}</p>
            <MyPhone ending={ending} onSaved={setEnding} />
          </div>
        )}
        {kind && !needsPhone && (
          <PickTime key={kind.ref} load={load} busy={busy} button="Book this time" onEnd={onEnd}
            onPick={(at) => save(() => memberApi.book({ kind: kind.ref, startsAt: at, note: note.trim() }), (s) => saved("You’re booked for", at, s))}>
            <div className="field">
              <label htmlFor={`${id}-n`}>What would you like to talk about? <span className="opt">(optional)</span></label>
              <p className="hint" id={`${id}-nh`}>WCF staff read this before the call, not right away.</p>
              <textarea id={`${id}-n`} rows={3} maxLength={BOOKING_MAX.note} value={note} disabled={busy} aria-describedby={`${id}-nh`} onChange={(e) => setNote(e.target.value)} />
              {note.length > BOOKING_MAX.note - 100 && <p className="hint" role="status">{BOOKING_MAX.note - note.length} characters left.</p>}
            </div>
          </PickTime>
        )}
      </div>
    </section>
  );
}

/** The open times, a day at a time. A time that was taken meanwhile is said, and the list is read again. */
function PickTime({ load, busy, button, onPick, onCancel, onEnd, children }: {
  load: () => Promise<{ times: string[] }>; busy: boolean; button: string; onPick: (at: string) => Promise<boolean>; onCancel?: () => void; onEnd: (why: string) => void; children?: ReactNode;
}) {
  const r = useMemberRead(load, onEnd);
  const [day, setDay] = useState<string | null>(null), [at, setAt] = useState<string | null>(null), [missed, setMissed] = useState(false);
  const id = useId(), first = useRef<HTMLSelectElement>(null);
  const days = byDay(r.data?.times ?? []), open = days.find((d) => d.day === day) ?? days[0];
  useEffect(() => { if (onCancel) first.current?.focus(); }, [onCancel, r.data]);
  if (r.problem) return <p className="error" role="alert">We can&rsquo;t show the open times right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>;
  if (!r.data) return <p className="empty">Looking for open times…</p>;
  if (!open) {
    return (
      <div className="notice-plain">
        <p>No times are open right now. Look again in a day or two, or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        {onCancel && <p className="row-actions"><button type="button" className="btn-line" onClick={onCancel}>Keep the time I have</button></p>}
      </div>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!at) return setMissed(true);
    void onPick(at).then((ok) => { if (!ok) { setAt(null); r.retry(); } });
  };
  return (
    <form className="stack pick-time" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={`${id}-d`}>Day</label>
        <select ref={first} id={`${id}-d`} value={open.day} disabled={busy} onChange={(e) => { setDay(e.target.value); setAt(null); setMissed(false); }}>
          {days.map((d) => <option key={d.day} value={d.day}>{longDay(d.day).replace(/, \d{4}$/, "")} ({d.times.length} open)</option>)}
        </select>
      </div>
      <div role="group" aria-labelledby={`${id}-t`}>
        <p className="book-label" id={`${id}-t`}>Time, Eastern</p>
        {missed && !at && <p className="field-error" role="alert">Pick a time.</p>}
        <div className="quick times">
          {open.times.map((t) => <button key={t} type="button" className="chip" aria-pressed={at === t} disabled={busy} onClick={() => { setAt(t); setMissed(false); }}>{timeOfMoment(t)}</button>)}
        </div>
      </div>
      {children}
      <p className="pick-sum" role="status">{at ? <>You picked <strong>{momentText(at)}</strong>.</> : null}</p>
      <p className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : button}</button>
        {onCancel && <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Keep the time I have</button>}
      </p>
    </form>
  );
}

/** One line on My steps and Home that leads here, when WCF has something to book. */
export function BookLine({ kinds }: { kinds: MemberKind[] | undefined }) {
  if (!kinds?.some((k) => !k.booked)) return null;
  return <p className="ask"><a className="go" href="/member/book" onClick={onLink}>Book a time with WCF</a> <span className="hint">Pick a day and time for a call.</span></p>;
}
