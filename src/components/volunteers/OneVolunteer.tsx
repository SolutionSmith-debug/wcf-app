import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { eventErrorText, eventsApi } from "../../lib/events-api";
import type { HoursLog } from "../../lib/events-types";
import { addDays, fullDay, shortDate, todayEt } from "../../lib/format";
import { hoursApi, hoursErrorText, toldText, type HoursChanged } from "../../lib/hours-api";
import { ENTRY_TEXT, STAFF_BACK_DAYS, sayHours, type EntryProblem, type VolunteerHoursPerson } from "../../lib/volunteer-hours";
import { HoursForm, hoursText } from "../../pages/CheckInPage";
import { Section } from "../Section";
import { CertificatePicker } from "./CertificatePicker";
import { PersonPicker, type Picked } from "./PersonPicker";
import { Tell } from "./ToApprove";
import { WorkFields, emptyWork, readWork, type WorkDraft } from "./WorkFields";
import "../../styles/volunteer-hours.css";

const JOBS = [["event", "Add event hours"], ["work", "Add other work"], ["link", "Send their link"], ["certificate", "Make a certificate"]] as const;
type Job = (typeof JOBS)[number][0];

interface Props { log: HoursLog; approves: boolean; onLog: (l: HoursLog) => void; onChanged: (x: HoursChanged) => void }

/**
 * Everything staff do for one volunteer, after finding them once. Event hours are for all volunteer staff; work outside an
 * event, the link and the certificate are for super admins and community relations (`approves`).
 */
export function OneVolunteer({ log, approves, onLog, onChanged }: Props) {
  const [who, setWho] = useState<Picked | null>(null);
  const [job, setJob] = useState<Job>("event");
  const [added, setAdded] = useState(0);
  const picked = useRef<HTMLDivElement>(null);
  useEffect(() => { if (who) picked.current?.focus(); }, [who]);
  return (
    <Section id="one-volunteer" title={approves ? "For one volunteer" : "Add hours for an event"}
      hint={approves ? "Find someone once, then add their hours, send their link or make their certificate." : "For someone who helped at an event but wasn\u2019t checked in at the door."}>
      <PersonPicker who={who} forWhat="to add hours" onPick={setWho} />
      <div ref={picked} tabIndex={-1} className="one-vol" role="group" aria-label={who ? `For ${who.name}` : "For the volunteer"} hidden={!who}>
        {approves && (
          <div className="chips wrap" role="group" aria-label="What to do">
            {JOBS.map(([k, label]) => <button key={k} type="button" className="chip" aria-pressed={job === k} onClick={() => setJob(k)}>{label}</button>)}
          </div>
        )}
        {/* Stays in place between volunteers, so a whole crew can be added to the same event and day. */}
        <div hidden={approves && job !== "event"}><EventHours who={who} log={log} onSaved={(l) => { onLog(l); setAdded((n) => n + 1); }} /></div>
        {approves && who && <ForApprovers key={who.id} who={who} job={job} today={log.today ?? todayEt()} eventsAdded={added} onChanged={onChanged} />}
      </div>
    </Section>
  );
}

/** Hours someone gave at an event on a past day: pick the event and day, give the hours. */
function EventHours({ who, log, onSaved }: { who: Picked | null; log: HoursLog; onSaved: (l: HoursLog) => void }) {
  const today = log.today ?? todayEt();
  const [eventId, setEventId] = useState("");
  const [day, setDay] = useState(today);
  const [times, setTimes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setSaid(null); setErr(null); }, [who]);

  const pickEvent = (id: string) => {
    setEventId(id);
    const ev = log.events.find((x) => x.id === id);
    if (ev?.start && ev.start <= today) setDay(ev.start);
  };
  const save = async (hours: number) => {
    setErr(null);
    setSaid(null);
    if (!who) return;
    if (!eventId) return setErr("Pick the event the hours were for.");
    if (!day || day > today || day < addDays(today, -365)) return setErr("Pick a day in the last 12 months, not in the future.");
    setBusy(true);
    try {
      onSaved(await eventsApi.addHours(who.id, eventId, day, hours));
      setSaid(`${hoursText(hours)} added for ${who.name} on ${shortDate(day)}.`);
      setTimes((n) => n + 1);
    } catch (e) {
      setErr(eventErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="walkin-grid">
        <div className="field">
          <label htmlFor="hours-event">Event</label>
          <select id="hours-event" value={eventId} onChange={(x) => pickEvent(x.target.value)}>
            <option value="">Pick an event</option>
            {log.events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}{ev.start ? ` (${shortDate(ev.start)})` : ""}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="hours-day">Day</label>
          <input id="hours-day" type="date" value={day} min={addDays(today, -365)} max={today} onChange={(x) => setDay(x.target.value)} />
        </div>
      </div>
      {/* Empty again after each save, so a second press can't add the same hours twice. */}
      <HoursForm key={`${who?.id}-${times}`} id="hours-add" label="Hours" start={null} max={24} busy={busy} button="Add hours" onSave={(h) => void save(h)} />
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

/** Work outside an event, their link and their certificate. What's typed stays while staff look at another of the three. */
function ForApprovers({ who, job, today, eventsAdded, onChanged }: { who: Picked; job: Job; today: string; eventsAdded: number; onChanged: (x: HoursChanged) => void }) {
  const [p, setP] = useState<VolunteerHoursPerson | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  const load = useCallback(() => {
    setErr(null);
    hoursApi.person(who.id).then((x) => { if (live.current) setP(x); }).catch((e) => { if (live.current) setErr(hoursErrorText(e)); });
  }, [who.id]);
  useEffect(() => {
    live.current = true;
    load();
    return () => { live.current = false; };
  }, [load, eventsAdded]); // event hours added above count on the certificate too
  const added = (x: HoursChanged) => {
    onChanged(x);
    load(); // hours added here count on the certificate right away
  };
  return (
    <>
      <div hidden={job !== "work"}><OtherWork who={who} today={today} onAdded={added} /></div>
      {(job === "link" || job === "certificate") && (err ? <p className="error" role="alert">{err}</p> : !p && <p className="empty">Loading…</p>)}
      {p && <div hidden={job !== "link"}><TheirLink p={p} /></div>}
      {p && !err && job === "certificate" && (p.approved.length === 0 ? <p className="empty">No approved hours yet.</p> : <CertificatePicker approved={p.approved} today={today} href={hoursApi.certificate(p.personId)} />)}
    </>
  );
}

function OtherWork({ who, today, onAdded }: { who: Picked; today: string; onAdded: (x: HoursChanged) => void }) {
  const [v, setV] = useState<WorkDraft>(() => emptyWork(today));
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const [tell, setTell] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = async (ev: FormEvent) => {
    ev.preventDefault();
    setSaid(null);
    setErr(null);
    const e = readWork(v, STAFF_BACK_DAYS);
    setProblem(typeof e === "string" ? e : null);
    if (typeof e === "string") return setErr(ENTRY_TEXT[e]);
    setBusy(true);
    try {
      const x = await hoursApi.add(who.id, e, tell);
      onAdded(x);
      setSaid([`${sayHours(e.hours)} added for ${who.name}.`, toldText(x.told)].filter(Boolean).join(" "));
      setV(emptyWork(today));
    } catch (x) {
      setErr(hoursErrorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="hint">Work outside an event. Hours you enter here count right away.</p>
      <form onSubmit={(e) => void save(e)} noValidate>
        <WorkFields value={v} today={today} problem={problem} onChange={(x) => { setV(x); setProblem(null); }} />
        <Tell on={tell} onChange={setTell} />
        <p className="form-actions"><button type="submit" className="btn-line" disabled={busy}>{busy ? "Adding…" : "Add hours"}</button></p>
      </form>
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

/** Their link for logging hours, to copy or email. */
function TheirLink({ p }: { p: VolunteerHoursPerson }) {
  const [link, setLink] = useState<{ url: string; until: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setSaid(null);
    setErr(null);
    try {
      setSaid(await work());
    } catch (e) {
      setErr(hoursErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = () => run(async () => {
    const l = link ?? await hoursApi.makeLink(p.personId);
    setLink(l);
    try {
      await navigator.clipboard.writeText(l.url);
      return "Link copied.";
    } catch {
      return "Copy the link below.";
    }
  });
  return (
    <>
      <p className="hint">The link lets {p.name} log hours and download their certificate without an account. It works for 90 days. Anyone who has it can see and add to their hours, so send it only to them.</p>
      <div className="work-acts">
        {p.hasEmail && <button type="button" className="btn-red" disabled={busy} onClick={() => void run(async () => toldText((await hoursApi.emailLink(p.personId)).told))}>Email it to them</button>}
        <button type="button" className="btn-line" disabled={busy} onClick={() => void copy()}>Copy the link</button>
      </div>
      {!p.hasEmail && <p className="hint">There&rsquo;s no email address on their record.</p>}
      {link && <div className="field work-link"><label htmlFor="work-link">Works until {fullDay(link.until)}</label><input id="work-link" readOnly value={link.url} onFocus={(e) => e.target.select()} /></div>}
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}
