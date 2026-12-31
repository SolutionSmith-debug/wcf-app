import { useEffect, useState, type FormEvent } from "react";
import { BOOKING_HOW_LABEL, BOOKING_TRACK_LABEL, momentOver, momentText, type StaffBooking, type StaffBookingSaved } from "../../lib/booking";
import { bookingsApi, calendarError, momentIn, toldText } from "../../lib/calendar-api";
import { ago, etInput } from "../../lib/format";
import { useData } from "../../lib/useData";
import { FirstRows } from "../FirstRows";
import { LinkCaution } from "../LinkCaution";
import { LoadError } from "../LoadError";
import { Said } from "../Said";
import { PersonLink, Section } from "../Section";

/** What members booked: first the ones that are over and need an outcome, then what is coming up, then the rest. */
export function BookingsTab() {
  const { data, err, retry } = useData(bookingsApi.list, "bookings", { text: calendarError });
  const [now, setNow] = useState<StaffBooking[]>([]), [said, setSaid] = useState<string | null>(null);
  useEffect(() => { if (data) setNow(data.bookings); }, [data]);
  if (!data) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const by = (a: StaffBooking, b: StaffBooking) => a.startsAt.localeCompare(b.startsAt), open = now.filter((b) => b.status === "Booked").sort(by);
  const late = open.filter((b) => momentOver(b)), ahead = open.filter((b) => !momentOver(b)), rest = now.filter((b) => b.status !== "Booked").sort((a, b) => by(b, a));
  const saved = (s: StaffBookingSaved, text: string) => { setNow((all) => all.map((b) => (b.id === s.booking.id ? s.booking : b))); setSaid(text + toldText(s.told)); };
  const rows = (list: StaffBooking[]) => <ul className="booked staff">{list.map((b) => <Row key={b.id + b.startsAt + b.status} b={b} onSaved={saved} />)}</ul>;
  return (
    <>
      <Said text={said} />
      {late.length > 0 && <Section id="late" title="Say how it went" count={late.length} hint="These are over. The person never sees what you pick.">{rows(late)}</Section>}
      <Section id="ahead" title="Coming up" count={ahead.length}>
        {ahead.length === 0 ? <p className="empty">Nothing is booked.</p> : <FirstRows rows={ahead} what="bookings">{rows}</FirstRows>}
      </Section>
      {rest.length > 0 && (
        <Section id="done" title="Done, missed and cancelled" count={rest.length} fold="The last 60 days, newest first.">
          <FirstRows rows={rest} what="of them">{rows}</FirstRows>
        </Section>
      )}
    </>
  );
}

const STATUS = (b: StaffBooking): string => (b.status === "Cancelled" ? (b.cancelledBy === "WCF" ? "Cancelled by WCF" : "Cancelled by them") : b.status);

function Row({ b, onSaved }: { b: StaffBooking; onSaved: (s: StaffBookingSaved, text: string) => void }) {
  const [doing, setDoing] = useState<"move" | "cancel" | null>(null), [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null), [to, setTo] = useState(etInput(b.startsAt));
  const over = momentOver(b), who = b.person ?? "Someone whose record is gone";
  const press = async (work: () => Promise<StaffBookingSaved>, text: string | ((s: StaffBookingSaved) => string)) => {
    setBusy(true);
    setBad(null);
    try {
      const s = await work();
      onSaved(s, typeof text === "string" ? text : text(s));
    } catch (x) {
      setBad(calendarError(x));
      setBusy(false);
    }
  };
  const move = (e: FormEvent) => {
    e.preventDefault();
    const at = momentIn(to);
    if (!at) return setBad("Fill in the new day and time.");
    if (at === b.startsAt) return setBad("That’s the time it has now.");
    void press(() => bookingsApi.move(b.id, b.startsAt, at), (s) => `${who} now has ${momentText(s.booking.startsAt)}.`);
  };
  return (
    <li>
      <p className="booked-who"><PersonLink id={b.personId} name={who} />{b.phone && <a className="link-btn" href={`tel:${b.phone.replace(/[^0-9+]/g, "")}`}>{b.phone}</a>}</p>
      <p><strong>{b.kind}</strong>, {momentText(b.startsAt)}</p>
      <p className="row-meta">{b.minutes} minutes. {BOOKING_HOW_LABEL[b.how]}. {BOOKING_TRACK_LABEL[b.track]}.{b.status !== "Booked" ? ` ${STATUS(b)}.` : ""}{b.bookedOn ? ` Booked ${ago(b.bookedOn)}.` : ""}</p>
      {b.note && <><p className="booked-note"><span className="hint">What they wrote:</span> {b.note}</p><LinkCaution text={b.note} staff /></>}
      {bad && <p className="error" role="alert">{bad}</p>}
      {b.status === "Booked" && (doing === "move" ? (
        <form className="booked-move" onSubmit={move} noValidate>
          <div className="field"><label htmlFor={`mv-${b.id}`}>New day and time <span className="opt">(Eastern time)</span></label><input id={`mv-${b.id}`} type="datetime-local" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} /></div>
          <p className="row-actions"><button type="submit" className="btn-line" disabled={busy}>{busy ? "Moving…" : "Move it"}</button><button type="button" className="link-btn" disabled={busy} onClick={() => setDoing(null)}>Leave it</button></p>
        </form>
      ) : doing === "cancel" ? (
        <div className="notice-plain">
          <p>Cancel this booking? {who} sees on their page that WCF cancelled it, never why.</p>
          <p className="row-actions"><button type="button" className="btn-stop" disabled={busy} onClick={() => void press(() => bookingsApi.cancel(b.id), `The booking with ${who} is cancelled.`)}>Yes, cancel it</button><button type="button" className="btn-line" disabled={busy} onClick={() => setDoing(null)}>Keep it</button></p>
        </div>
      ) : (
        <p className="row-actions">
          {over ? (
            <>
              <button type="button" className="btn-line" disabled={busy} onClick={() => void press(() => bookingsApi.settle(b.id, b.status, "Done"), `Marked done: ${who}.`)}>It happened<span className="sr-only">: {who}</span></button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => void press(() => bookingsApi.settle(b.id, b.status, "Missed"), `Marked missed: ${who}.`)}>They missed it<span className="sr-only">: {who}</span></button>
            </>
          ) : b.link && <a className="go" href={b.link} target="_blank" rel="noopener noreferrer">Join on Zoom<span className="sr-only"> (opens in a new tab)</span></a>}
          <button type="button" className="btn-line" disabled={busy} onClick={() => setDoing("move")}>Move it<span className="sr-only">: {who}</span></button>
          {!over && <button type="button" className="btn-line" disabled={busy} onClick={() => setDoing("cancel")}>Cancel it<span className="sr-only">: {who}</span></button>}
        </p>
      ))}
    </li>
  );
}
