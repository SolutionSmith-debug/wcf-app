import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import { CONTACT_EMAIL } from "../legal/links";
import { BOOKING_MAX, GOOD_TIMES, PARTS, WEEK, bookingStands, goodText, goodTime, momentText, type MemberBooking, type MemberBookings, type MemberBookingSaved, type MemberKind } from "../lib/booking";
import { onLink } from "../lib/router";
import "../styles/booking.css";
import { bookingCalendarUrl, memberApi, memberError } from "./api";
import { SupportNote } from "./forum-parts";
import { MyPhone } from "./MyPhone";
import { Message, OutLink, Wrong, useAction, useMemberRead } from "./parts";

/**
 * "Book a time": someone asks for a call with WCF and says which parts of the week suit them; WCF sets the day and time, and then they see
 * it with the first name of whoever they talk with (Seth, Dec 31 2026: "Members should be able to request a booking with general times
 * that work best for them"). For everyone with an account. The page never says who else asked, why no time works, or when WCF will
 * answer. It is not crisis care, so the crisis lines stand first.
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
  const [support, setSupport] = useState(0), [changing, setChanging] = useState<string | null>(null);
  const a = useAction(memberError);
  useEffect(() => { if (r.data) setNow(r.data); }, [r.data]);
  /** One change: the answer is the whole page again. */
  const save = useCallback(async (work: () => Promise<MemberBookingSaved>, said: string) => {
    let ok = false;
    await a.run(async () => {
      const s = await work();
      setNow({ kinds: s.kinds, bookings: s.bookings });
      setChanging(null);
      if (s.support) setSupport((n) => n + 1);
      a.setMsg({ ok: true, text: said });
      ok = true;
    });
    return ok;
  }, [a]);
  const mine = (now?.bookings ?? []).filter((b) => bookingStands(b));
  return (
    <>
      <h1>Book a time</h1>
      <p>Ask to talk with WCF, by phone or on Zoom. Pick the times of the week that work best for you, and WCF sets the day and time. Every time here is Eastern time.</p>
      <p className="notice-plain not-crisis">
        <strong>This is not for a crisis.</strong> If you are in crisis or thinking about harming yourself,
        {" "}<a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, right now. If anyone is in immediate danger, <a href="tel:911">call 911</a>.
      </p>
      <Message msg={a.msg} />
      {support > 0 && <SupportNote key={support} />}
      {!now && !r.problem && <p className="empty">Loading…</p>}
      {!now && r.problem === "off" && <p className="notice-plain">Booking isn&rsquo;t ready yet. To talk with someone at WCF, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      {!now && r.problem === "down" && <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {mine.length > 0 && (
        <section className="panel" aria-labelledby="booked-h">
          <div className="panel-head"><h2 id="booked-h">Your calls with WCF</h2></div>
          <ul className="booked">
            {mine.map((b) => (
              <Mine key={`${b.ref}${b.state}${b.startsAt}`} b={b} usual={now?.kinds.find((k) => k.name === b.name)?.usual ?? []} busy={a.busy} changing={changing === b.ref} save={save}
                onChanging={(on) => { a.setMsg(null); setChanging(on ? b.ref : null); }} />
            ))}
          </ul>
        </section>
      )}
      {now && <Ask key={mine.length} kinds={now.kinds} busy={a.busy} save={save} onEnd={onEnd} />}
    </>
  );
}
type Save = (work: () => Promise<MemberBookingSaved>, said: string) => Promise<boolean>;
const ASKED = "WCF has your times. The day and time will show here once WCF picks one.";

function Mine({ b, usual, busy, changing, onChanging, save }: { b: MemberBooking; usual: string[]; busy: boolean; changing: boolean; onChanging: (on: boolean) => void; save: Save }) {
  const [sure, setSure] = useState(false), when = b.startsAt ? momentText(b.startsAt) : null, set = b.state === "set";
  if (b.state === "off") {
    return (
      <li>
        <h3>{b.name}</h3>
        {when ? <p className="booked-off"><strong>WCF cancelled this one.</strong> It was on {when}. You can ask for another time below.</p>
          : <p className="booked-off"><strong>WCF couldn&rsquo;t set a time for this one.</strong> Ask again below with other times, or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      </li>
    );
  }
  return (
    <li>
      <h3>{b.name}{!set && <span className="tag">Waiting for a time</span>}</h3>
      {when ? <p className="booked-when"><Icon name="calendar" size={18} /> <strong>{when}</strong></p> : <p>{ASKED}</p>}
      {set && <p>{b.minutes} minutes{b.how === "zoom" ? " on Zoom" : ""}. {b.how === "phone" ? `${b.who ? `${b.who} from WCF` : "WCF"} will call you.` : `${b.who ? `You’ll talk with ${b.who} from WCF. ` : ""}${b.joinUrl ? "Use the button here when it’s time." : "The link will show here."}`}</p>}
      {!set && <p><span className="hint">What works for you:</span> {goodText(b.good)}</p>}
      {b.note && <p className="booked-note"><span className="hint">Your note:</span> {b.note}</p>}
      {changing ? (
        <TimesForm good={b.good} note={b.note ?? ""} usual={usual} busy={busy} button={set ? "Ask for another time" : "Save my times"} onCancel={() => onChanging(false)} cancel={set ? "Keep the time I have" : "Leave it as it is"}
          onSend={(good, note) => save(() => memberApi.bookAgain(b.ref, { was: b.startsAt, good, note }), set ? `WCF has your new times. The day and time you had are off, and the new ones will show here.` : ASKED)}>
          {set && <p>This gives up {when}. WCF picks a new day and time from what you choose here.</p>}
        </TimesForm>
      ) : sure ? (
        <div className="notice-plain">
          <p>{when ? <>Cancel your call on {when}?</> : "Take back what you asked for?"}</p>
          <p className="row-actions">
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void save(() => memberApi.cancelBooking(b.ref), when ? "It’s cancelled. You can ask for another time whenever you like." : "It’s taken back. You can ask again whenever you like.")}>{when ? "Yes, cancel it" : "Yes, take it back"}</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
          </p>
        </div>
      ) : (
        <p className="row-actions">
          {set && b.how === "zoom" && b.joinUrl && <OutLink href={b.joinUrl} className="btn-red" what="opens Zoom in a new tab">Join on Zoom</OutLink>}
          {set && <a className="go" href={bookingCalendarUrl(b.ref)} download="wcf-booking.ics">Add to my calendar</a>}
          <button type="button" className="btn-line" disabled={busy} onClick={() => onChanging(true)}>{set ? "Ask for another time" : "Change my times"}<span className="sr-only">: {b.name}</span></button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(true)}>{set ? "Cancel it" : "Take it back"}<span className="sr-only">: {b.name}</span></button>
        </p>
      )}
    </li>
  );
}

function Ask({ kinds, busy, save, onEnd }: { kinds: MemberKind[]; busy: boolean; save: Save; onEnd: (why: string) => void }) {
  const free = kinds.filter((k) => !k.asked);
  const [ref, setRef] = useState<string | null>(free.length === 1 && kinds.length === 1 ? free[0].ref : null);
  const id = useId(), kind = free.find((k) => k.ref === ref) ?? null;
  const phone = useMemberRead(memberApi.phone, onEnd);
  const [ending, setEnding] = useState<string | null>(null);
  useEffect(() => { if (phone.data) setEnding(phone.data.phoneEnding); }, [phone.data]);
  if (kinds.length === 0) {
    return <p className="notice-plain">There is nothing to book right now. To talk with someone at WCF, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>;
  }
  const needsPhone = kind?.how === "phone" && phone.data !== null && !ending;
  return (
    <section className="panel" aria-labelledby="new-h">
      <div className="panel-head"><h2 id="new-h">Ask for a time</h2></div>
      <div className="stack">
        <fieldset className="choose" disabled={busy}>
          <legend>What would you like to talk about?</legend>
          <div className="kinds">
            {kinds.map((k) => (
              <label key={k.ref} className={`answer${ref === k.ref ? " on" : ""}`}>
                <input type="radio" name={`${id}-kind`} value={k.ref} checked={ref === k.ref} disabled={k.asked} onChange={() => setRef(k.ref)} />
                <span>
                  <strong>{k.name}</strong><br />
                  <small>{k.minutes} minutes, {k.how === "phone" ? "by phone" : "on Zoom"}.{k.about ? ` ${k.about}` : ""}{k.asked ? " You have one of these already: change it above." : ""}</small>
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
          <TimesForm good={[]} note="" usual={kind.usual} busy={busy} button="Ask for a time" onSend={(good, note) => save(() => memberApi.book({ kind: kind.ref, good, note }), ASKED)} />
        )}
      </div>
    </section>
  );
}

/** The parts of a week that suit someone, a row for each day, and a note. usual: when WCF usually has someone, only as a hint. */
function TimesForm({ good, note: was, usual, busy, button, onSend, onCancel, cancel, children }: {
  good: string[]; note: string; usual: string[]; busy: boolean; button: string; onSend: (good: string[], note: string) => Promise<boolean>; onCancel?: () => void; cancel?: string; children?: ReactNode;
}) {
  const [on, setOn] = useState<readonly string[]>(good), [note, setNote] = useState(was), [missed, setMissed] = useState(false);
  const id = useId(), some = usual.length > 0;
  const flip = (t: string) => { setMissed(false); setOn((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t])); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (on.length === 0) return setMissed(true);
    void onSend(GOOD_TIMES.filter((t) => on.includes(t)), note.trim());
  };
  return (
    <form className="stack pick-parts" onSubmit={submit} noValidate>
      {children}
      <div role="group" aria-labelledby={`${id}-g`} aria-describedby={`${id}-gh`}>
        <p className="book-label" id={`${id}-g`}>Which times work best for you?</p>
        <p className="hint" id={`${id}-gh`}>Pick as many as you can. {PARTS.map((p) => `${p.label} is ${p.hours.replace(/^Noon/, "noon")}`).join(", ")}, Eastern time.{some ? " A check mark is when WCF usually has someone. Other times are fine to ask for too." : ""}</p>
        <Wrong id={`${id}-g`} text={missed ? "Pick at least one time that works for you." : undefined} alert />
        <div className="parts-week">
          {WEEK.map((d, i) => (
            <div key={d} className="parts-day" role="group" aria-label={d}>
              <span className="parts-name" aria-hidden="true">{d}</span>
              {PARTS.map((p) => {
                const t = goodTime(i + 1, p.key), has = usual.includes(t);
                return (
                  <button key={t} type="button" className="chip" aria-pressed={on.includes(t)} disabled={busy} onClick={() => flip(t)}>
                    <span className="sr-only">{d} </span>{p.label}{has && <><Icon name="tick" size={16} /><span className="sr-only">, WCF usually has someone</span></>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="row-actions">
          <button type="button" className="link-btn" disabled={busy || on.length === GOOD_TIMES.length} onClick={() => { setMissed(false); setOn(GOOD_TIMES); }}>Any time works</button>
          {on.length > 0 && <button type="button" className="link-btn" disabled={busy} onClick={() => setOn([])}>Clear</button>}
        </p>
        <p className="pick-sum" role="status">{on.length > 0 ? <>You picked: <strong>{goodText(on)}</strong></> : null}</p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-n`}>Anything WCF should know before the call? <span className="opt">(optional)</span></label>
        <p className="hint" id={`${id}-nh`}>WCF staff read this before the call, not right away.</p>
        <textarea id={`${id}-n`} rows={3} maxLength={BOOKING_MAX.note} value={note} disabled={busy} aria-describedby={`${id}-nh`} onChange={(e) => setNote(e.target.value)} />
        {note.length > BOOKING_MAX.note - 100 && <p className="hint" role="status">{BOOKING_MAX.note - note.length} characters left.</p>}
      </div>
      <p className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Sending…" : button}</button>
        {onCancel && <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>{cancel}</button>}
      </p>
    </form>
  );
}

/** One line on My steps and Home that leads here, when WCF has something to book. */
export function BookLine({ kinds }: { kinds: MemberKind[] | undefined }) {
  if (!kinds?.some((k) => !k.asked)) return null;
  return <p className="ask"><a className="go" href="/member/book" onClick={onLink}>Book a time with WCF</a> <span className="hint">Say which times work for you, and WCF sets the call.</span></p>;
}
