import { useEffect, useState, type ReactNode } from "react";
import { eventErrorText, eventsApi, type WalkIn } from "../lib/events-api";
import { checkedInText, needsAgreement, type EventDetail, type EventPerson, type EventSummary } from "../lib/events-types";
import { dueDate, timeOfDay, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { EventTabs, Face, useEventPhotos } from "../components/events/EventTabs";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { FoundEmail, PersonFind, whyFound } from "../components/PersonFind";
import { PersonLink, Section } from "../components/Section";
import "../styles/events.css";
import { Filter } from "../components/Filter";

/** "2.5 hours", "1 hour". */
export function hoursText(n: number): string {
  const v = Math.round(n * 100) / 100;
  return `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${v === 1 ? "hour" : "hours"}`;
}

/** The event's day, or "Any day" for open-ended volunteering. */
export function eventDay(start: string | null, end: string | null = null): string {
  if (!start) return "Any day";
  return end && end !== start ? `${dueDate(start)} to ${dueDate(end)}` : dueDate(start);
}

function counts(e: EventSummary): string {
  const bits = [`${e.signedUp} signed up`, `${e.checkedIn} checked in`];
  if (e.hours > 0) bits.push(hoursText(e.hours));
  if (e.hoursToFill > 0) bits.push(`${e.hoursToFill} without hours`);
  return bits.join(" · ");
}

/** Volunteer events from two weeks ago to two months ahead. */
export function CheckInListPage() {
  const { data, err, retry } = useData(() => eventsApi.list(), "events");
  const today = data?.today ?? todayEt();
  const evs = data?.events ?? [];
  const open = evs.filter((e) => e.open);
  const later = evs.filter((e) => !e.open && e.start && e.start > today);
  const past = evs.filter((e) => !e.open && !(e.start && e.start > today)).reverse();

  const list = (xs: EventSummary[]) => (
    <ul className="rows">
      {xs.map((e) => (
        <li key={e.id}>
          <a href={`/check-in/${e.id}`} onClick={onLink} className="go">{e.name}</a>
          <span className="row-meta">{eventDay(e.start, e.end)} · {counts(e)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <div className="page-head">
        <h1>Event check-in</h1>
        <p className="fresh">Check volunteers in at the door from your phone, then fill in their hours.{data?.asOf && <> Updated {timeOfDay(data.asOf)}.</>}</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!data && !err && <p className="empty">Loading events…</p>}
      {data && (
        <>
          <Section id="open-now" title="Check-in open now" count={open.length} hint="Check-in opens the day before an event and closes the day after it.">
            {open.length ? list(open) : <p className="empty">No event has check-in open today.</p>}
          </Section>
          <Section id="coming-up" title="Coming up" count={later.length}>
            {later.length ? list(later) : <p className="empty">No volunteer events in the next two months.</p>}
          </Section>
          <Section id="recent" title="Last two weeks" count={past.length} hint="Fill in hours for anyone who was checked in without them.">
            {past.length ? list(past) : <p className="empty">No volunteer events in the last two weeks.</p>}
          </Section>
          <p className="hint">Events are Salesforce campaigns of the Volunteers type. <a className="link-btn" href="/volunteers?tab=hours" onClick={onLink}>Add hours for other days</a> <a className="link-btn" href="/volunteers" onClick={onLink}>Find people to ask</a></p>
        </>
      )}
    </>
  );
}

type Show = "all" | "waiting" | "here";

/** One event: everyone signed up, tap to check in, walk-ins, hours. */
export function CheckInEventPage({ id }: { id: string }) {
  const [d, setD] = useState<EventDetail | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; undo?: EventPerson } | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  // The answer about someone new shows beside their form, at the bottom of a long list. Every other one is at the top.
  const [atForm, setAtForm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const photos = useEventPhotos(id);

  useEffect(() => {
    let live = true;
    setD(null);
    setLoadErr(null);
    eventsApi.event(id).then((x) => live && setD(x)).catch((e) => live && setLoadErr(eventErrorText(e)));
    return () => { live = false; };
  }, [id]);

  /** Run one change; the answer is the whole event again, so the list is always what Salesforce now holds. */
  const act = async (key: string, work: () => Promise<EventDetail>, done: (x: EventDetail) => { text: string; undo?: EventPerson }) => {
    setBusy(key);
    setAtForm(key === "walkin");
    setSaid(null);
    setActErr(null);
    try {
      const x = await work();
      setD(x);
      setSaid(done(x));
      return true;
    } catch (e) {
      setActErr(eventErrorText(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (loadErr) return <><p className="error" role="alert">{loadErr}</p></>;
  if (!d) return <><p className="empty">Loading the list…</p></>;

  const e = d.event;
  const t = find.trim().toLowerCase();
  const people = d.people.filter((p) => (show === "all" || (show === "here") === p.came) && (!t || p.name.toLowerCase().includes(t)));
  const noAgreement = d.people.filter(needsAgreement).length;
  const name = (x: EventDetail, fallback: string) => x.last?.name ?? fallback;

  const checkIn = (p: EventPerson) => act(p.contactId, () => eventsApi.checkIn(id, p.contactId), (x) => ({ text: checkedInText(x.last ?? p, `${name(x, p.name)} is checked in.`), undo: x.last ?? undefined }));
  const undo = (p: EventPerson) => act(p.contactId, () => eventsApi.undo(id, p.contactId), (x) => ({ text: `Check-in undone for ${name(x, p.name)}.` }));
  const checkOut = (p: EventPerson) => act(p.contactId, () => eventsApi.checkOut(id, p.contactId), (x) => ({ text: `${name(x, p.name)} is checked out${x.last?.hours ? ` with ${hoursText(x.last.hours)}` : ""}.` }));
  const setHours = (p: EventPerson, h: number) => act(p.contactId, () => eventsApi.setHours(id, p.contactId, h), (x) => ({ text: `${hoursText(h)} saved for ${name(x, p.name)}.` }));
  const answer = (byForm: boolean) => (
    <>
      <div role="status" aria-live="polite" className="said">
        {said && atForm === byForm && (
          <p className="ok">
            {said.text}{" "}
            {said.undo && said.undo.came && (
              <button type="button" className="link-btn" disabled={busy !== null} onClick={() => { const u = said.undo!; void undo(u); }}>Undo</button>
            )}
          </p>
        )}
      </div>
      {actErr && atForm === byForm && <p className="error" role="alert">{actErr}</p>}
    </>
  );

  return (
    <>
      <div className="page-head">
        <h1 className="as-written">{e.name}</h1>
        <p className="fresh">{eventDay(e.start, e.end)}{e.about && <> · {e.about}</>}</p>
      </div>
      <EventTabs id={e.id} kind="volunteer" at="door" />

      <div className="ev-stats" role="group" aria-label="This event so far">
        <Stat n={e.signedUp} label="signed up" />
        <Stat n={e.checkedIn} label="checked in" />
        <Stat n={e.hours} label="hours given" hours />
        {e.hoursToFill > 0 && <Stat n={e.hoursToFill} label="without hours" />}
        {noAgreement > 0 && <Stat n={noAgreement} label="no agreement yet" />}
      </div>
      {noAgreement > 0 && <p className="hint">No agreement yet: they haven&rsquo;t agreed to WCF&rsquo;s volunteer policies and waiver. Hand them the app or a paper form. You can still check them in.</p>}

      {e.open ? (
        <div className="scan-cta">
          {/* A full page load on purpose: the camera is only allowed on pages first opened under /check-in/. */}
          <a className="btn-red block" href={`/check-in/${e.id}/scan`}>Scan volunteer passes</a>
          <p className="hint">Opens the camera. Or tap a name below.</p>
        </div>
      ) : (
        <p className="hint">Check-in for this event is closed. It opens the day before and closes the day after. You can still fill in hours.</p>
      )}

      {answer(false)}

      {e.hoursToFill > 0 && <HoursForAll d={d} busy={busy} onSave={(h) => act("all", () => eventsApi.hoursAll(id, h), (x) => ({ text: `${hoursText(h)} filled in for ${x.updated ?? 0} ${x.updated === 1 ? "person" : "people"}.` }))} />}

      <Section id="the-list" title="Volunteers" count={d.people.length}>
        <div className="search">
          <label htmlFor="find-on-list">Find on this list</label>
          <div className="search-row find-row">
            <input id="find-on-list" type="search" value={find} maxLength={60} autoComplete="off" onChange={(x) => setFind(x.target.value)} />
          </div>
        </div>
        <Filter label="Show">
          {([["all", "Everyone"], ["waiting", "Not here yet"], ["here", "Checked in"]] as const).map(([k, l]) => (
            <button key={k} type="button" className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>
          ))}
        </Filter>
        {people.length === 0 && <p className="empty">{d.people.length ? "Nobody on the list matches." : "Nobody has signed up yet. Add people below as they arrive."}</p>}
        <ul className="rows vol-list">
          {people.map((p) => (
            <li key={p.contactId} className="vol-row with-face">
              <Face eventId={id} personId={p.contactId} name={p.name} has={photos.has(p.contactId)} size="row" />
              <div className="vol-who">
                {p.own ? <span className="vol-name">{p.name}</span> : <span className="vol-name"><PersonLink id={p.contactId} name={p.name} /></span>}
                <span className="row-meta">{statusLine(p)}</span>
                {needsAgreement(p) && <span className="tag">No agreement yet</span>}
              </div>
              <div className="vol-acts">
                {p.own ? (
                  <span className="row-meta">Your own record: another staff member checks you in.</span>
                ) : !p.came ? (
                  e.open && <button type="button" className="btn-red" disabled={busy !== null} aria-label={`Check in ${p.name}`} onClick={() => void checkIn(p)}>Check in</button>
                ) : (
                  <>
                    {p.checkedInAt && !p.checkedOutAt && (
                      <button type="button" className="btn-line" disabled={busy !== null} aria-label={`Check out ${p.name}`} onClick={() => void checkOut(p)}>Check out</button>
                    )}
                    <button type="button" className="btn-line" aria-expanded={editing === p.contactId} aria-label={`${p.hours === null ? "Add" : "Change"} hours for ${p.name}`}
                      onClick={() => setEditing(editing === p.contactId ? null : p.contactId)}>{p.hours === null ? "Add hours" : "Change hours"}</button>
                    {canUndo(p) && (
                      <button type="button" className="link-btn" disabled={busy !== null} aria-label={`Undo check-in for ${p.name}`} onClick={() => void undo(p)}>Undo</button>
                    )}
                  </>
                )}
              </div>
              {editing === p.contactId && !p.own && p.came && (
                <HoursForm id={`h-${p.contactId}`} label={`Hours for ${p.name}`} start={p.hours ?? e.shiftHours} max={24} busy={busy !== null}
                  onSave={async (h) => { if (await setHours(p, h)) setEditing(null); }} />
              )}
            </li>
          ))}
        </ul>
      </Section>

      {e.open && <WalkIns d={d} busy={busy} act={act}>{answer(true)}</WalkIns>}
    </>
  );
}

function Stat({ n, label, hours }: { n: number; label: string; hours?: boolean }) {
  const v = hours ? Math.round(n * 100) / 100 : n;
  return <div className="ev-stat"><span className="ev-n">{v.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span><span className="ev-l">{label}</span></div>;
}

function statusLine(p: EventPerson): string {
  if (!p.came) return p.signup === "Canceled" ? "Canceled their sign-up" : p.signup === "Sent" || p.signup === "Prospect" ? "Invited, not signed up" : p.signup ? "Signed up" : "";
  const bits: string[] = [];
  if (p.checkedInAt) bits.push(`Checked in ${timeOfDay(p.checkedInAt)}${p.method === "Scan" ? " (pass)" : p.method === "Walk-in" ? " (walk-in)" : ""}`);
  else bits.push(p.method === "Entered" ? "Hours added afterwards" : "Came");
  if (p.checkedOutAt) bits.push(`out ${timeOfDay(p.checkedOutAt)}`);
  bits.push(p.hours === null ? "no hours yet" : hoursText(p.hours));
  return bits.join(" · ");
}

/** A check-in can be undone for 12 hours (a tap on the wrong name). After that, change the hours instead. */
function canUndo(p: EventPerson): boolean {
  if (!p.came || !p.checkedInAt) return false;
  const t = Date.parse(p.checkedInAt);
  return !Number.isNaN(t) && Date.now() - t < 12 * 3600_000;
}

/** Hours in quarter steps. */
export function HoursForm(props: { id: string; label: string; start: number | null; max: number; busy: boolean; button?: string; onSave: (h: number) => void }) {
  const [v, setV] = useState(props.start === null ? "" : String(props.start));
  const [bad, setBad] = useState(false);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const h = Number(v);
    const ok = Number.isFinite(h) && h >= 0.25 && h <= props.max && Math.round(h * 4) === h * 4;
    setBad(!ok);
    if (ok) props.onSave(h);
  };
  return (
    <form className="hours-form" onSubmit={save} noValidate>
      <div className="field">
        <label htmlFor={props.id}>{props.label}</label>
        <div className="field-row">
          <input id={props.id} type="number" inputMode="decimal" min={0.25} max={props.max} step={0.25} value={v} onChange={(x) => setV(x.target.value)}
            aria-invalid={bad || undefined} aria-describedby={bad ? `${props.id}-bad` : undefined} />
          <button type="submit" className="btn-line" disabled={props.busy}>{props.button ?? "Save"}</button>
        </div>
        {bad && <p id={`${props.id}-bad`} className="hint">Use quarter hours from 0.25 to {props.max}, like 2.5 or 3.75.</p>}
      </div>
    </form>
  );
}

function HoursForAll({ d, busy, onSave }: { d: EventDetail; busy: string | null; onSave: (h: number) => void }) {
  const n = d.event.hoursToFill;
  return (
    <Section id="hours-all" title="Hours for everyone" hint={`${n} ${n === 1 ? "person is" : "people are"} checked in without hours. Fill in the same hours for all of them (a set shift). Anyone you've already given hours keeps them.`}>
      <HoursForm id="hours-all-input" label="Hours each" start={d.event.shiftHours} max={16} busy={busy !== null} button={`Fill in for ${n}`} onSave={onSave} />
    </Section>
  );
}

type Act = (key: string, work: () => Promise<EventDetail>, done: (x: EventDetail) => { text: string; undo?: EventPerson }) => Promise<boolean>;

/** People who didn't sign up: find them in Salesforce first, and only add someone new when they aren't there. */
function WalkIns({ d, busy, act, children }: { d: EventDetail; busy: string | null; act: Act; children: ReactNode }) {
  const [w, setW] = useState<WalkIn>({ firstName: "", lastName: "", email: "", phone: "" });
  const onList = new Set(d.people.filter((p) => p.came).map((p) => p.contactId));
  const id = d.event.id;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await act("walkin", () => eventsApi.walkIn(id, w), (x) => {
      const what = `${x.last?.name ?? `${w.firstName} ${w.lastName}`} is added and checked in.`;
      return { text: x.last ? checkedInText(x.last, what) : what, undo: x.last ?? undefined };
    });
    if (ok) setW({ firstName: "", lastName: "", email: "", phone: "" });
  };
  const field = (k: keyof WalkIn, label: string, type: string, auto: string, max: number) => (
    <div className="field">
      <label htmlFor={`walkin-${k}`}>{label}</label>
      <input id={`walkin-${k}`} type={type} autoComplete={auto} maxLength={max} value={w[k]} onChange={(x) => setW({ ...w, [k]: x.target.value })} />
    </div>
  );

  return (
    <Section id="walk-ins" title="Someone not on the list" hint="Search first, so nobody gets a second Salesforce record.">
      <PersonFind id="walkin-q" label="Find a person" none="Add them below." rowClass="vol-row">
        {(p, name, q) => (
          <>
            <div className="vol-who">
              <span className="vol-name">{name}</span>
              <FoundEmail p={p} q={q} />
              <span className="row-meta">{[whyFound(p), p.place, p.status].filter(Boolean).join(" · ")}</span>
            </div>
            <div className="vol-acts">
              {onList.has(p.id)
                ? <span className="row-meta">Checked in</span>
                : <button type="button" className="btn-red" disabled={busy !== null} aria-label={`Check in ${p.name}`}
                    onClick={() => void act(p.id, () => eventsApi.checkIn(id, p.id, "Walk-in"), (x) => {
                      const what = `${x.last?.name ?? p.name} is checked in.`;
                      return { text: x.last ? checkedInText(x.last, what) : what, undo: x.last ?? undefined };
                    })}>Check in</button>}
            </div>
          </>
        )}
      </PersonFind>

      <form className="walkin-form" onSubmit={add} noValidate>
        <h3>New to WCF</h3>
        <p className="hint">Adds them to Salesforce and checks them in. An email or a mobile number is needed, so we can find them next time.</p>
        <div className="walkin-grid">
          {field("firstName", "First name", "text", "off", 40)}
          {field("lastName", "Last name", "text", "off", 80)}
          {field("email", "Email (optional if mobile given)", "email", "off", 80)}
          {field("phone", "Mobile (optional if email given)", "tel", "off", 20)}
        </div>
        <button type="submit" className="btn-red" disabled={busy !== null}>Add and check in</button>
        {children}
      </form>
    </Section>
  );
}
