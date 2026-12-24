import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../../lib/api";
import { dueDate, fullDay, shortDate } from "../../lib/format";
import { hoursApi, hoursErrorText, toldText, type HoursChanged } from "../../lib/hours-api";
import { ENTRY_TEXT, STAFF_BACK_DAYS, sayHours, type EntryProblem, type EntryToApprove, type HoursToApprove, type VolunteerHoursPerson, type WorkEntry } from "../../lib/volunteer-hours";
import { PersonLink, Section } from "../Section";
import { CertificatePicker } from "./CertificatePicker";
import { PersonPicker, type Picked } from "./PersonPicker";
import { WorkFields, draftOf, emptyWork, readWork, type WorkDraft } from "./WorkFields";
import "../../styles/volunteer-hours.css";

/**
 * Volunteer work outside an event: hours waiting for approval, hours staff add themselves, and a volunteer's own link and
 * certificate. Super admins and community relations only: for anyone else Salesforce says no and none of it shows.
 */
export function WorkHours({ onChanged }: { onChanged: () => void }) {
  const [d, setD] = useState<HoursToApprove | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let live = true;
    hoursApi.waiting().then((x) => live && setD(x)).catch((e) => {
      if (!live) return;
      if (e instanceof ApiError && e.code === "forbidden") setClosed(true); else setErr(hoursErrorText(e));
    });
    return () => { live = false; };
  }, []);
  const changed = useCallback((x: HoursChanged) => { setD(x); onChanged(); }, [onChanged]);
  if (closed) return null;
  if (err) return <p className="error" role="alert">Hours waiting for approval couldn&rsquo;t load. {err}</p>;
  if (!d) return <p className="empty">Loading hours to approve…</p>;
  return (
    <>
      <Waiting d={d} onChanged={changed} />
      <AddWork today={d.today} onChanged={changed} />
      <LinkAndCertificate today={d.today} />
    </>
  );
}

const Tell = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <label className="check"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>Email the volunteer a link to their certificate</span></label>
);

function Waiting({ d, onChanged }: { d: HoursToApprove; onChanged: (x: HoursChanged) => void }) {
  const [tell, setTell] = useState(true);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const act = async (work: () => Promise<HoursChanged>, done: string) => {
    setBusy(true);
    setSaid(null);
    setErr(null);
    try {
      const x = await work();
      onChanged(x);
      setSaid([done, toldText(x.told)].filter(Boolean).join(" "));
    } catch (e) {
      setErr(hoursErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="hours-waiting" title="Hours to approve" count={d.waiting.length} hint="Work volunteers logged outside an event. Nothing counts until it's approved.">
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {err && <p className="error" role="alert">{err}</p>}
      {d.waiting.length === 0 ? <p className="empty">Nothing is waiting.</p> : (
        <>
          <Tell on={tell} onChange={setTell} />
          <ul className="rows work-rows">
            {d.waiting.map((e) => (
              <Entry key={e.id} e={e} today={d.today} busy={busy}
                onApprove={(x) => void act(() => hoursApi.approve(e.id, x, tell), `${sayHours(x.hours)} approved for ${e.name}.`)}
                onDecline={() => void act(() => hoursApi.decline(e.id), `${e.name}'s ${sayHours(e.hours)} won't be counted.`)} />
            ))}
          </ul>
          {d.more && <p className="hint">More are waiting. They show as these are done.</p>}
        </>
      )}
    </Section>
  );
}

function Entry({ e, today, busy, onApprove, onDecline }: { e: EntryToApprove; today: string; busy: boolean; onApprove: (x: WorkEntry) => void; onDecline: () => void }) {
  const [mode, setMode] = useState<"row" | "edit" | "no">("row");
  const [v, setV] = useState<WorkDraft>(() => draftOf(e));
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const save = (ev: FormEvent) => {
    ev.preventDefault();
    const x = readWork(v, STAFF_BACK_DAYS);
    setProblem(typeof x === "string" ? x : null);
    if (typeof x !== "string") onApprove(x);
  };
  const { day, hours, kind, place, details } = e;
  const whose = <span className="sr-only"> {e.name}, {sayHours(e.hours)}</span>;
  return (
    <li>
      <div className="work-head">
        <span className="vol-name"><PersonLink id={e.personId} name={e.name} /></span>
        <strong>{sayHours(hours)}</strong>
      </div>
      <p className="work-what">{kind}: {details}</p>
      <p className="row-meta">{[dueDate(day), place === "My workplace" ? "Their workplace" : place, e.sentOn ? `sent ${shortDate(e.sentOn)}` : null].filter(Boolean).join(" · ")}</p>
      {e.own ? <p className="hint">These are your own hours, so another staff member has to approve them.</p> : mode === "row" ? (
        <div className="work-acts">
          <button type="button" className="btn-red" disabled={busy} onClick={() => onApprove({ day, hours, kind, place, details })}>Approve{whose}</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setMode("edit")}>Change{whose}</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setMode("no")}>Don&rsquo;t count{whose}</button>
        </div>
      ) : mode === "no" ? (
        <div className="work-ask">
          <p>Leave these hours out? {e.name} will see that WCF couldn&rsquo;t count them, and who to email. It can&rsquo;t be undone here, but you can add the hours yourself.</p>
          <div className="work-acts">
            <button type="button" className="btn-red" disabled={busy} onClick={onDecline}>Don&rsquo;t count them</button>
            <button type="button" className="btn-line" onClick={() => setMode("row")}>Go back</button>
          </div>
        </div>
      ) : (
        <form className="work-ask" onSubmit={save} noValidate>
          <WorkFields value={v} today={today} problem={problem} onChange={(x) => { setV(x); setProblem(null); }} />
          {problem && <p className="error" role="alert">{ENTRY_TEXT[problem]}</p>}
          <div className="work-acts">
            <button type="submit" className="btn-red" disabled={busy}>Save and approve</button>
            <button type="button" className="btn-line" onClick={() => { setMode("row"); setV(draftOf(e)); setProblem(null); }}>Go back</button>
          </div>
        </form>
      )}
    </li>
  );
}

function AddWork({ today, onChanged }: { today: string; onChanged: (x: HoursChanged) => void }) {
  const [who, setWho] = useState<Picked | null>(null);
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
    if (!who) return setErr("Find and pick the volunteer first.");
    const e = readWork(v, STAFF_BACK_DAYS);
    setProblem(typeof e === "string" ? e : null);
    if (typeof e === "string") return setErr(ENTRY_TEXT[e]);
    setBusy(true);
    try {
      const x = await hoursApi.add(who.id, e, tell);
      onChanged(x);
      setSaid([`${sayHours(e.hours)} added for ${who.name}.`, toldText(x.told)].filter(Boolean).join(" "));
      setWho(null);
      setV(emptyWork(today));
    } catch (x) {
      setErr(hoursErrorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="add-work" title="Add work outside an event" hint="Hours you enter for a volunteer yourself. They count right away.">
      <PersonPicker who={who} forWhat="to add work" onPick={setWho} />
      <form onSubmit={(e) => void save(e)} noValidate>
        <WorkFields value={v} today={today} problem={problem} onChange={(x) => { setV(x); setProblem(null); }} />
        <Tell on={tell} onChange={setTell} />
        <p className="form-actions"><button type="submit" className="btn-line" disabled={busy}>{busy ? "Adding…" : "Add hours"}</button></p>
      </form>
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {err && <p className="error" role="alert">{err}</p>}
    </Section>
  );
}

/** One volunteer's link for logging hours, to copy or email, and their certificate. */
function LinkAndCertificate({ today }: { today: string }) {
  const [who, setWho] = useState<Picked | null>(null);
  const [p, setP] = useState<VolunteerHoursPerson | null>(null);
  const [link, setLink] = useState<{ url: string; until: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const pick = (w: Picked | null) => {
    setWho(w);
    setP(null);
    setLink(null);
    setSaid(null);
    setErr(null);
  };
  useEffect(() => {
    if (!who) return;
    let live = true;
    hoursApi.person(who.id).then((x) => live && setP(x)).catch((e) => live && setErr(hoursErrorText(e)));
    return () => { live = false; };
  }, [who]);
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
    const l = link ?? await hoursApi.makeLink(who!.id);
    setLink(l);
    try {
      await navigator.clipboard.writeText(l.url);
      return "Link copied.";
    } catch {
      return "Copy the link below.";
    }
  });
  return (
    <Section id="hours-link" title="Send a link or a certificate" hint="The link lets a volunteer log hours and download their certificate without an account.">
      <PersonPicker who={who} forWhat="for a link or certificate" onPick={pick} />
      {who && !p && !err && <p className="empty">Loading…</p>}
      {p && (
        <>
          <h3>Their link</h3>
          <p className="hint">It works for 90 days and is only for {p.name}. Anyone who has it can see and add to their hours, so send it only to them.</p>
          <div className="work-acts">
            {p.hasEmail && <button type="button" className="btn-red" disabled={busy} onClick={() => void run(async () => toldText((await hoursApi.emailLink(p.personId)).told))}>Email it to them</button>}
            <button type="button" className="btn-line" disabled={busy} onClick={() => void copy()}>Copy the link</button>
          </div>
          {!p.hasEmail && <p className="hint">There&rsquo;s no email address on their record.</p>}
          {link && <div className="field work-link"><label htmlFor="work-link">Works until {fullDay(link.until)}</label><input id="work-link" readOnly value={link.url} onFocus={(e) => e.target.select()} /></div>}
          <h3>Their certificate</h3>
          {p.approved.length === 0 ? <p className="empty">No approved hours yet.</p> : <CertificatePicker key={p.personId} approved={p.approved} today={today} href={hoursApi.certificate(p.personId)} />}
        </>
      )}
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {err && <p className="error" role="alert">{err}</p>}
    </Section>
  );
}
