import { useEffect, useState } from "react";
import { BOOKING_HOW_LABEL, BOOKING_TRACK_LABEL, goodText, momentOver, momentText, type BookingSet, type StaffBooking, type StaffBookingSaved } from "../../lib/booking";
import { bookingsApi, calendarError, toldText } from "../../lib/calendar-api";
import { ago } from "../../lib/format";
import { useData } from "../../lib/useData";
import { FirstRows } from "../FirstRows";
import { LinkCaution } from "../LinkCaution";
import { LoadError } from "../LoadError";
import { Said } from "../Said";
import { PersonLink, Section } from "../Section";
import { SetTime } from "./SetTime";

/** What members asked for and what is set: first the ones that wait for a time, then the ones that are over and need an outcome, then what is coming up, then the rest. */
export function BookingsTab() {
  const { data, err, retry } = useData(bookingsApi.list, "bookings", { text: calendarError });
  const [now, setNow] = useState<StaffBooking[]>([]), [said, setSaid] = useState<string | null>(null);
  useEffect(() => { if (data) setNow(data.bookings); }, [data]);
  if (!data) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const by = (a: StaffBooking, b: StaffBooking) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""), over = (b: StaffBooking) => !!b.startsAt && momentOver({ startsAt: b.startsAt, minutes: b.minutes });
  const asked = now.filter((b) => b.status === "Asked").sort((a, b) => (a.askedOn ?? "").localeCompare(b.askedOn ?? "")), open = now.filter((b) => b.status === "Booked").sort(by);
  const late = open.filter(over), ahead = open.filter((b) => !over(b)), rest = now.filter((b) => b.status === "Done" || b.status === "Missed" || b.status === "Cancelled").sort((a, b) => by(b, a));
  const saved = (s: StaffBookingSaved, text: string) => { setNow((all) => all.map((b) => (b.id === s.booking.id ? s.booking : b))); setSaid(text + toldText(s.told)); };
  const rows = (list: StaffBooking[]) => <ul className="booked staff">{list.map((b) => <Row key={b.id + b.rev + b.status} b={b} over={over(b)} onSaved={saved} />)}</ul>;
  return (
    <>
      <Said text={said} />
      <Section id="asked" title="Asked for a time" count={asked.length} hint="Set a day and time, and who takes it. The ones who have waited longest are first.">
        {asked.length === 0 ? <p className="empty">Nobody is waiting for a time.</p> : rows(asked)}
      </Section>
      {late.length > 0 && <Section id="late" title="Say how it went" count={late.length} hint="These are over. The person never sees what you pick.">{rows(late)}</Section>}
      <Section id="ahead" title="Coming up" count={ahead.length}>
        {ahead.length === 0 ? <p className="empty">Nothing is set.</p> : <FirstRows rows={ahead} what="bookings">{rows}</FirstRows>}
      </Section>
      {rest.length > 0 && (
        <Section id="done" title="Done, missed and cancelled" count={rest.length} fold="The last 60 days, newest first.">
          <FirstRows rows={rest} what="of them">{rows}</FirstRows>
        </Section>
      )}
    </>
  );
}

const STATUS = (b: StaffBooking): string => (b.status !== "Cancelled" ? b.status : b.cancelledBy !== "WCF" ? "Cancelled by them" : b.startsAt ? "Cancelled by WCF" : "No time worked");

function Row({ b, over, onSaved }: { b: StaffBooking; over: boolean; onSaved: (s: StaffBookingSaved, text: string) => void }) {
  const [doing, setDoing] = useState<"set" | "cancel" | null>(null), [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  const who = b.person ?? "Someone whose record is gone", asked = b.status === "Asked", first = b.person?.split(" ")[0] ?? "this person";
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
  const open = (x: "set" | "cancel" | null) => { setBad(null); setDoing(x); };
  const set = (v: BookingSet) => void press(() => bookingsApi.set(b.id, v), (s) => `${who} has ${momentText(s.booking.startsAt ?? v.startsAt)}${s.booking.hostName ? `, with ${s.booking.mine ? "you" : s.booking.hostName}` : ""}.`);
  return (
    <li>
      <p className="booked-who"><PersonLink id={b.personId} name={who} />{b.phone && <a className="link-btn" href={`tel:${b.phone.replace(/[^0-9+]/g, "")}`}>{b.phone}</a>}</p>
      <p><strong>{b.kind}</strong>{b.startsAt ? `, ${momentText(b.startsAt)}` : ""}{b.startsAt && b.hostName ? `, with ${b.mine ? "you" : b.hostName}` : ""}</p>
      {asked && <p><span className="hint">What works for them:</span> {goodText(b.good)}</p>}
      <p className="row-meta">{b.minutes} minutes. {BOOKING_HOW_LABEL[b.how]}. {BOOKING_TRACK_LABEL[b.track]}.{b.status !== "Booked" && !asked ? ` ${STATUS(b)}.` : ""}{b.askedOn ? ` Asked ${ago(b.askedOn)}.` : ""}</p>
      {b.note && <><p className="booked-note"><span className="hint">What they wrote:</span> {b.note}</p><LinkCaution text={b.note} staff /></>}
      {bad && doing !== "set" && <p className="error" role="alert">{bad}</p>}
      {(asked || b.status === "Booked") && (doing === "set" ? <SetTime b={b} who={first} busy={busy} bad={bad} onSet={set} onCancel={() => open(null)} /> : doing === "cancel" ? (
        <div className="notice-plain">
          <p>{asked ? `Tell ${first} that WCF couldn’t set a time? Their page says to ask again with other times, and never says why.` : `Cancel this booking? ${first} sees that WCF cancelled it, never why.`}</p>
          <p className="row-actions"><button type="button" className="btn-stop" disabled={busy} onClick={() => void press(() => bookingsApi.cancel(b.id, b.rev), asked ? `${who} reads that no time worked.` : `The booking with ${who} is cancelled.`)}>{asked ? "Yes, no time works" : "Yes, cancel it"}</button><button type="button" className="btn-line" disabled={busy} onClick={() => open(null)}>{asked ? "Keep it here" : "Keep it"}</button></p>
        </div>
      ) : (
        <p className="row-actions">
          {asked ? (
            <>
              <button type="button" className="btn-red" disabled={busy} onClick={() => open("set")}>Set a time<span className="sr-only"> for {who}</span></button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => void press(() => bookingsApi.settle(b.id, b.status, "Done"), `Marked done: ${who}.`)}>We talked already<span className="sr-only">: {who}</span></button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => open("cancel")}>No time works<span className="sr-only">: {who}</span></button>
            </>
          ) : over ? (
            <>
              <button type="button" className="btn-line" disabled={busy} onClick={() => void press(() => bookingsApi.settle(b.id, b.status, "Done"), `Marked done: ${who}.`)}>It happened<span className="sr-only">: {who}</span></button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => void press(() => bookingsApi.settle(b.id, b.status, "Missed"), `Marked missed: ${who}.`)}>They missed it<span className="sr-only">: {who}</span></button>
            </>
          ) : b.link && <a className="go" href={b.link} target="_blank" rel="noopener noreferrer">Join on Zoom<span className="sr-only"> (opens in a new tab)</span></a>}
          {!asked && <button type="button" className="btn-line" disabled={busy} onClick={() => open("set")}>{over ? "Set a new time" : "Change it"}<span className="sr-only">: {who}</span></button>}
          {!asked && !over && <button type="button" className="btn-line" disabled={busy} onClick={() => open("cancel")}>Cancel it<span className="sr-only">: {who}</span></button>}
        </p>
      ))}
    </li>
  );
}
