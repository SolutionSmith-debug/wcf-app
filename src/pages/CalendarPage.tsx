import { useEffect, useMemo, useRef, useState } from "react";
import { BookingsTab } from "../components/calendar/BookingsTab";
import { BookingSetupTab } from "../components/calendar/BookingSetupTab";
import { EventForm } from "../components/calendar/EventForm";
import { GoogleTab } from "../components/calendar/GoogleTab";
import { MeetingsTab } from "../components/calendar/MeetingsTab";
import { MyHoursTab } from "../components/calendar/MyHoursTab";
import { TeamHoursTab } from "../components/calendar/TeamHoursTab";
import { Filter } from "../components/Filter";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { PageTabs } from "../components/PageTabs";
import { Said } from "../components/Said";
import { PersonLink } from "../components/Section";
import {
  BOOKING_HOW_LABEL, BOOKING_TRACK_LABEL, CALENDAR_SOURCES, CALENDAR_TABS, SOURCE_LABEL, STAFF_TABS, daysShown, googleItem, inOrder, onDays, shiftDay, timeOfMoment,
  type CalendarItem, type CalendarSource, type CalendarTab, type CalendarView, type GoogleEvent,
} from "../lib/booking";
import { bookingsApi, calendarError, googleApi, schedulesApi } from "../lib/calendar-api";
import { addDays, fromEtInput, longDay, monthDay, todayEt } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { navigate, onLink, onLinkHere } from "../lib/router";
import { scheduleItems } from "../lib/schedule";
import { offered } from "../lib/tracks";
import { useData } from "../lib/useData";
import "../styles/booking.css";

const LABEL: Record<CalendarTab, string> = { calendar: "Calendar", bookings: "Bookings", meetings: "Meetings", hours: "My hours", team: "Team hours", setup: "What can be booked", google: "Google Calendar" };
const LEAD: Record<CalendarTab, string> = {
  calendar: "Bookings, meetings, classes, WCF events and what staff add. All times are Eastern.",
  bookings: "Who asked to talk with WCF, and the calls that are set. All times are Eastern.",
  meetings: "Your meetings with other staff, and the ones for everyone. All times are Eastern.",
  hours: "When you work, when you’re away and when you take calls with members. All times are Eastern.",
  team: "When everyone in the Team Room works, and who is away. All times are Eastern.",
  setup: "What members can ask for, and days without calls.",
  google: "WCF’s calendar in Google, for your phone and other calendars.",
};

/**
 * Calendar in the Team Room (Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for back office"): what members
 * asked for and booked, class nights, WCF events, training sessions, staff hours and meetings, and what staff put on WCF's Google
 * calendar. Salesforce says whose bookings someone works with. Each source is read apart, so trouble with one never hides the rest. The
 * class facilitator track has the staff tabs alone.
 */
export function CalendarPage({ tab, view, day }: { tab: CalendarTab; view: CalendarView; day: string | null }) {
  const runs = useMyTrack().track === "facilitator", tabs = runs ? STAFF_TABS : CALENDAR_TABS, open = tabs.includes(tab) ? tab : tabs[0];
  return (
    <>
      <div className="page-head">
        <h1>Calendar</h1>
        <p className="fresh">{LEAD[open]}</p>
      </div>
      <PageTabs label="Calendar" tabs={tabs.map((t) => ({ href: t === "calendar" ? "/calendar" : `/calendar?tab=${t}`, label: LABEL[t], on: t === open }))} />
      {open === "calendar" && <Shown view={view} day={day ?? todayEt()} />}
      {open === "bookings" && <BookingsTab />}
      {open === "meetings" && <MeetingsTab />}
      {open === "hours" && <MyHoursTab />}
      {open === "team" && <TeamHoursTab />}
      {open === "setup" && <BookingSetupTab />}
      {open === "google" && <GoogleTab />}
    </>
  );
}

const href = (view: CalendarView, day: string): string => `/calendar?view=${view}&day=${day}`;
const monthName = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
/** How many of a day's lines a month shows before "more". */
const IN_MONTH = 3;

function Shown({ view, day }: { view: CalendarView; day: string }) {
  const days = useMemo(() => daysShown(view, day), [view, day]), from = days[0], to = days[days.length - 1];
  const wcf = useData(() => bookingsApi.calendar(from, to), `calendar-${from}-${to}`, { text: calendarError });
  const google = useData(() => googleApi.events(from, to), `google-${from}-${to}`, { text: calendarError });
  const staff = useData(() => schedulesApi.all(from, to), `staff-${from}-${to}`, { text: calendarError });
  const [events, setEvents] = useState<GoogleEvent[]>([]);
  useEffect(() => setEvents(google.data?.events ?? []), [google.data]);
  const [off, setOff] = useState<CalendarSource[]>([]);
  const [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false), [said, setSaid] = useState<string | null>(null);
  useEffect(() => { setOpen(null); setAdding(false); }, [from, to]);
  const today = todayEt(), state = google.data?.state ?? null;
  const items = useMemo(() => [...(wcf.data?.items ?? []), ...(staff.data ? scheduleItems(staff.data, from, to) : []), ...events.map(googleItem)].sort(inOrder), [wcf.data, staff.data, events, from, to]);
  const there = CALENDAR_SOURCES.filter((s) => items.some((i) => i.source === s)), shown = items.filter((i) => !off.includes(i.source)), picked = shown.find((i) => i.key === open) ?? null;
  const title = view === "month" ? monthName(day) : `${monthDay(from)} to ${monthDay(to)}, ${to.slice(0, 4)}`;
  const word = view === "month" ? "month" : "week";
  const saved = (e: GoogleEvent | null, was: string | null, text: string) => {
    setEvents((all) => [...all.filter((x) => x.id !== was), ...(e ? [e] : [])]);
    setOpen(null);
    setAdding(false);
    setSaid(text);
  };
  return (
    <>
      <div className="cal-bar">
        <h2 id="cal-h">{title}</h2>
        <p className="row-actions">
          <a className="link-btn" href={href(view, shiftDay(view, day, -1))} onClick={onLinkHere}>Earlier<span className="sr-only">: a {word} back</span></a>
          <a className="link-btn" href={href(view, today)} onClick={onLinkHere}>Today</a>
          <a className="link-btn" href={href(view, shiftDay(view, day, 1))} onClick={onLinkHere}>Later<span className="sr-only">: a {word} on</span></a>
        </p>
        <Filter label="View">
          {(["week", "month"] as const).map((v) => <button key={v} type="button" className="chip" aria-pressed={view === v} onClick={() => navigate(href(v, day), true)}>{v === "week" ? "Week" : "Month"}</button>)}
        </Filter>
      </div>
      {there.length > 1 && (
        <Filter label="Showing" wrap className="cal-key">
          {there.map((s) => (
            <button key={s} type="button" className="chip" aria-pressed={!off.includes(s)} onClick={() => setOff((o) => (o.includes(s) ? o.filter((x) => x !== s) : [...o, s]))}>
              <span className={`cal-dot k-${s}`} aria-hidden="true" />{SOURCE_LABEL[s]}
            </button>
          ))}
        </Filter>
      )}
      <Said text={said} />
      <GoogleLine state={state} err={google.err} retry={google.reload} admin={wcf.data?.admin === true} />
      {state === "ok" && (adding ? <EventForm start={days.includes(today) ? today : from} onDone={(e, text) => saved(e, null, text)} onCancel={() => setAdding(false)} />
        : <p><button type="button" className="btn-line" onClick={() => { setSaid(null); setOpen(null); setAdding(true); }}>Add to the calendar</button></p>)}
      {wcf.err && <LoadError err={wcf.err} retry={wcf.retry} />}
      {staff.err && <p className="error" role="alert">Meetings and time away are missing here. {staff.retry && <button type="button" className="link-btn" onClick={staff.retry}>Try again</button>}</p>}
      {picked && <Detail key={picked.key} i={picked} link={staff.data?.meetings.find((m) => picked.source === "meeting" && m.id === picked.id)?.link ?? null} e={events.find((x) => `google.${x.id}` === picked.key) ?? null} onClose={() => setOpen(null)} onSaved={saved} onSaid={setSaid} />}
      {!wcf.data && !wcf.err ? <p className="empty">Loading…</p> : (
        <>
          <ol className={`wcal by-${view}`} aria-labelledby="cal-h">
            {days.map((d) => {
              const on = shown.filter((i) => onDays(i, [d]).length > 0), some = view === "month" ? on.slice(0, on.length > IN_MONTH + 1 ? IN_MONTH : IN_MONTH + 1) : on;
              return (
                <li key={d} className={["cal-day", d === today && "is-today", on.length === 0 && "is-empty", view === "month" && d.slice(0, 7) !== day.slice(0, 7) && "is-out"].filter(Boolean).join(" ")}>
                  <h3><span className="sr-only">{longDay(d)}{d === today ? ", today" : ""}</span><span className="cal-date" aria-hidden="true"><span>{longDay(d).slice(0, 3)}</span> {monthDay(d)}</span></h3>
                  {on.length === 0 ? <p className="cal-none">Nothing</p> : (
                    <ul>
                      {some.map((i) => (
                        <li key={i.key}>
                          <button type="button" className={`cut cal-item k-${i.source}${i.status === "Missed" ? " was-missed" : ""}`} aria-expanded={open === i.key} onClick={() => { setSaid(null); setAdding(false); setOpen(open === i.key ? null : i.key); }}>
                            <span className="cal-time">{i.startsAt ? (i.day === d ? timeOfMoment(i.startsAt) : "Goes on") : "All day"}</span>
                            <span className="cal-title">{i.title}{i.person ? `, ${i.person}` : ""}</span>
                            <span className="sr-only"> ({SOURCE_LABEL[i.source]})</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {on.length > some.length && <p className="cal-more"><a className="link-btn" href={href("week", d)} onClick={onLinkHere}>{on.length - some.length} more<span className="sr-only"> on {longDay(d)}</span></a></p>}
                </li>
              );
            })}
          </ol>
          {wcf.data && shown.length === 0 && <p className="empty">Nothing is on the calendar for this {word}{off.length ? " with what you’re showing" : ""}.</p>}
        </>
      )}
    </>
  );
}

/** Where WCF's Google calendar stands, when what staff added there can't be shown. */
function GoogleLine({ state, err, retry, admin }: { state: string | null; err: string | null; retry: () => void; admin: boolean }) {
  if (err || state === "down") return <p className="error" role="alert">Google Calendar didn&rsquo;t answer, so what staff added there is missing here. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  if (state === "lapsed") return <p className="notice-plain">The connection to Google Calendar ended, so what staff added there is missing here. {admin ? <a className="link-btn" href="/calendar?tab=google" onClick={onLink}>Connect it again</a> : "An admin can connect it again."}</p>;
  if (state === "off" || state === "ready") return <p className="notice-plain">WCF&rsquo;s Google calendar isn&rsquo;t connected yet. {admin ? <a className="link-btn" href="/calendar?tab=google" onClick={onLink}>Connect it</a> : "Once an admin connects it, staff can add to this calendar."}</p>;
  return null;
}

function whenText(i: CalendarItem): string {
  if (!i.startsAt) return `${longDay(i.day)}${i.lastDay ? ` to ${longDay(i.lastDay)}` : ""}${i.time ? `, ${i.time}` : ""}`;
  const end = i.endsAt && onDays({ ...i, lastDay: null }, daysOf(i)).length > 1 ? `${longDay(daysOf(i).at(-1)!)}, ${timeOfMoment(i.endsAt)}` : i.endsAt ? timeOfMoment(i.endsAt) : "";
  return `${longDay(i.day)}, ${timeOfMoment(i.startsAt)}${end ? ` to ${end}` : ""}`;
}
/** Every day a timed line touches. Closed times can run for months, so this looks no further than that. */
const daysOf = (i: CalendarItem): string[] => onDays(i, Array.from({ length: 125 }, (_, n) => addDays(i.day, n)));

function Detail({ i, e, link, onClose, onSaved, onSaid }: {
  i: CalendarItem; e: GoogleEvent | null; /** A meeting's Zoom link. */ link: string | null; onClose: () => void; onSaved: (e: GoogleEvent | null, was: string | null, text: string) => void; onSaid: (text: string) => void;
}) {
  const head = useRef<HTMLHeadingElement>(null), mine = useMyTrack();
  useEffect(() => { head.current?.focus({ preventScroll: true }); head.current?.scrollIntoView({ block: "nearest" }); }, []);
  const [edit, setEdit] = useState(false), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  const press = async (work: () => Promise<void>) => {
    setBusy(true);
    setBad(null);
    try { await work(); } catch (x) { setBad(calendarError(x)); } finally { setBusy(false); }
  };
  const closeDuring = () => press(async () => {
    const startsAt = i.startsAt ?? midnight(i.day), endsAt = i.startsAt ? i.endsAt ?? i.startsAt : midnight(addDays(i.lastDay ?? i.day, 1));
    const { booked } = await bookingsApi.close({ startsAt, endsAt, track: mine.track === "resiliency" || mine.track === "k9" || mine.track === "community" ? mine.track : null, reason: i.title.slice(0, 80) });
    onClose();
    onSaid(`No calls are offered during it now.${booked ? ` ${booked === 1 ? "One is" : `${booked} are`} already set in that time: look under Bookings.` : ""}`);
  });
  if (edit && e) return <EventForm event={e} onDone={(n, text) => onSaved(n, e.id, text)} onCancel={() => setEdit(false)} start={e.day} />;
  return (
    <section className="panel cal-detail" aria-labelledby="cal-d">
      <div className="panel-head"><h2 id="cal-d" ref={head} tabIndex={-1}>{i.title}</h2><span className="hint">{SOURCE_LABEL[i.source]}</span></div>
      <p><strong>{whenText(i)}</strong></p>
      {(i.source === "booking" || i.source === "session") && <p><PersonLink id={i.personId} name={i.person ?? "Their record is gone"} />{i.how ? ` ${BOOKING_HOW_LABEL[i.how]}.` : ""}{i.hostName ? ` With ${i.hostName}.` : ""}{i.status && i.status !== "Booked" ? ` ${i.status}.` : ""}</p>}
      {i.place && <p>{i.place}</p>}
      {i.source === "closed" && <p>{i.track ? `No ${BOOKING_TRACK_LABEL[i.track]} calls.` : "No calls with members."}{i.reason ? ` ${i.reason}.` : ""}</p>}
      {e?.notes && <><p className="cal-notes">{e.notes}</p><LinkCaution text={e.notes} staff /></>}
      {bad && <p className="error" role="alert">{bad}</p>}
      <p className="row-actions">
        {i.source === "booking" && <a className="go" href="/calendar?tab=bookings" onClick={onLink}>See your bookings</a>}
        {i.source === "meeting" && link && <a className="go" href={link} target="_blank" rel="noopener noreferrer">Join on Zoom<span className="sr-only"> (opens in a new tab)</span></a>}
        {i.source === "meeting" && <a className="go" href="/calendar?tab=meetings" onClick={onLink}>See your meetings</a>}
        {i.source === "away" && <a className="go" href="/calendar?tab=team" onClick={onLink}>See the team&rsquo;s hours</a>}
        {i.source === "class" && offered(mine, "resiliency") && <a className="go" href={`/resiliency/run?cohort=${i.id}`} onClick={onLink}>Run this class</a>}
        {i.source === "event" && offered(mine, "eventSignups") && <a className="go" href={`/event-signups/${i.id}`} onClick={onLink}>See who signed up</a>}
        {i.source === "session" && <a className="go" href={`/training/one-on-one/${i.id}`} onClick={onLink}>Open the session</a>}
        {i.source === "closed" && <a className="go" href="/calendar?tab=setup" onClick={onLink}>See closed times</a>}
        {e && !e.repeats && !sure && <button type="button" className="btn-line" disabled={busy} onClick={() => setEdit(true)}>Change it</button>}
        {e && !sure && <button type="button" className="btn-line" disabled={busy} onClick={() => void closeDuring()}>No calls during this</button>}
        {e && !e.repeats && (sure ? (
          <>
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void press(async () => { await googleApi.remove(e); onSaved(null, e.id, "It’s off the calendar."); })}>Yes, take it off</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
          </>
        ) : <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(true)}>Take it off</button>)}
        {e?.repeats && e.url && <a className="go" href={e.url} target="_blank" rel="noopener noreferrer">Change it in Google Calendar<span className="sr-only"> (opens in a new tab)</span></a>}
        <button type="button" className="link-btn" onClick={onClose}>Close</button>
      </p>
      {e?.repeats && <p className="hint">This one repeats, so it&rsquo;s changed in Google Calendar.</p>}
      {e && <p className="hint">Something here doesn&rsquo;t keep a call from being set at that time, unless you press No calls during this.</p>}
    </section>
  );
}
const midnight = (d: string): string => (fromEtInput(`${d}T00:00`) ?? "").replace(/\.000Z$/, "Z");
