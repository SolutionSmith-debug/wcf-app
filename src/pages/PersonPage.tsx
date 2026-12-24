import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { addDays, ago, dueDate, shortDate, todayEt } from "../lib/format";
import { mayTake } from "../lib/tracks";
import { FLAG_REASONS, type OutreachEntry, type PersonData, type StaffMember } from "../lib/types";
import { AfterCoursePanel } from "../components/AfterCourse";
import { AppAccount } from "../components/AppAccount";
import { Duplicates } from "../components/Duplicates";
import { EventNotesPanel } from "../components/EventNotes";
import { ScoresPanel } from "../components/ScoresPanel";
import { Timeline } from "../components/Timeline";
import { OutreachForm, useRecordOutreach } from "../components/RecordOutreach";

/** What Salesforce calls the Resiliency Program for someone with nothing on file in it (WCF_TrackChecklist.RES_NONE). */
const NOT_STARTED = "Not started";

/** The end of a link to one follow-up on this page. */
const FOLLOW_UP = /^#follow-up-[A-Za-z0-9]{15,18}$/;

export function PersonPage({ id }: { id: string }) {
  const [data, setData] = useState<PersonData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [staff, setStaff] = useState<StaffMember[] | null>(null);

  // Who can be given work. If this fails, people can still claim work for themselves.
  useEffect(() => {
    api.staff().then((r) => setStaff(r.staff)).catch(() => setStaff([]));
  }, []);

  // Opened from Home's list (#<follow-up>): the follow-up comes first, ready to record. It stays there after saving.
  const [first, setFirst] = useState(false);
  useEffect(() => setFirst(FOLLOW_UP.test(location.hash)), [id]);

  const load = () => {
    setErr(null);
    api.person(id).then(setData).catch((e) => setErr(errorText(e)));
  };
  useEffect(() => {
    setData(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (err) return <p className="error" role="alert">{err}</p>;
  if (!data) return <p className="empty">Loading…</p>;
  const p = data.person;
  const place = [p.city, p.state].filter(Boolean).join(", ");
  // Volunteers and donors have records too: with nothing on file in a program they get one line, not an empty checklist.
  // The line names the program, because staff on another track aren't told about a service dog application.
  const tracks = data.tracks.filter((t) => t.key !== "resiliency" || data.tracks.length > 1 || t.current !== NOT_STARTED || t.steps.some((s) => s.done));
  const noProgram = data.tracks.length > 0 && tracks.length === 0;
  // An account waiting for approval comes first; otherwise the app account is the last thing on the page.
  const account = data.account && <AppAccount personId={p.id} name={p.name} email={p.email} account={data.account} />;
  const approve = data.account?.state === "review";

  const outreach = (
    <section className="panel" aria-labelledby="out">
      <div className="panel-head"><h2 id="out">Outreach</h2></div>
      {data.outreach.length === 0 && <p className="empty">No outreach on file.</p>}
      {data.outreach.map((o) => (
        <OutreachCard key={o.id} o={o} staff={staff} onSaved={load} />
      ))}
    </section>
  );

  return (
    <>
      <div className="page-head person-head">
        <h1 className="as-written">{p.name}</h1>
        <p className="contact">
          {p.phone && <a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>{p.phone}</a>}
          {p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}
          {place && <span>{place}</span>}
        </p>
      </div>

      {tracks.length > 0 && (
        <section className="track-banner" aria-label="Program track">
          {tracks.map((t) => (
            <div key={t.key} className="track-pill">
              <span className="track-name">{t.label}</span>
              <span className="track-stage">{t.current}</span>
            </div>
          ))}
        </section>
      )}

      <a className="btn-line sf-link" href={data.salesforceUrl} target="_blank" rel="noopener noreferrer">
        {tracks.length === 0 ? "Open their record in Salesforce" : "Open full application and documents in Salesforce"}
      </a>
      {noProgram && <p>Nothing on file in the Resiliency Program.</p>}

      {approve && account}

      {first && outreach}

      {tracks.length > 0 && (
        <div className="checklists">
          {tracks.map((t) => {
            const done = t.steps.filter((s) => s.done).length;
            return (
              <section key={t.key} className="panel" aria-labelledby={`ck-${t.key}`}>
                <div className="panel-head">
                  <h2 id={`ck-${t.key}`}>{t.label} checklist</h2>
                  <span className="progress">{done} of {t.steps.length} done</span>
                </div>
                <ol className="steps">
                  {t.steps.map((s, k) => (
                    <li key={k} className={s.done ? "done" : "todo"}>
                      <span className="mark" aria-hidden="true">{s.done ? "✓" : ""}</span>
                      <span className="step-label">{s.label}<span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span></span>
                      <span className="step-note">{[shortDate(s.date), s.note].filter(Boolean).join(" · ")}</span>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      )}

      <Timeline personId={p.id} />

      <Duplicates personId={p.id} />

      <AfterCoursePanel personId={p.id} />

      <EventNotesPanel personId={p.id} />

      {data.canViewScores && <ScoresPanel personId={p.id} />}

      {!first && outreach}

      {!approve && account}
    </>
  );
}

function OutreachCard({ o, staff, onSaved }: { o: OutreachEntry; staff: StaffMember[] | null; onSaved: () => void }) {
  const { busy, save, result } = useRecordOutreach(o.id, onSaved);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (location.hash !== `#follow-up-${o.id}`) return;
    card.current?.scrollIntoView({ block: "start" });
    card.current?.focus({ preventScroll: true });
  }, [o.id]);

  return (
    <article ref={card} id={`follow-up-${o.id}`} tabIndex={-1} aria-label={`${o.reason}, ${o.ref}`} className={`outreach${o.open ? " open" : ""}`}>
      <header>
        <strong>{o.reason}</strong> <span className="muted">{o.ref}</span>
        <span className={`status${o.open ? " is-open" : ""}`}>{o.status}</span>
      </header>
      <p className="muted small">
        {o.assignedToName ? `Owner: ${o.assignedToName}` : "Unassigned"}
        {o.followUpOn && <> · follow up {dueDate(o.followUpOn)}</>}
      </p>
      <p className="muted small">
        Opened {ago(o.openedOn)}{o.lastUpdateBy && <> · last update by {o.lastUpdateBy}, {ago(o.lastUpdateOn)}</>}
      </p>
      {o.log.length > 0 && (
        <details>
          <summary>History ({o.log.length})</summary>
          <ul className="log">
            {o.log.map((l, k) => <li key={k}>{l}</li>)}
          </ul>
        </details>
      )}
      {o.open && (
        <OutreachForm id={o.id} busy={busy} onSave={save} />
      )}
      {o.open && <OwnerAndDate o={o} staff={staff} onSaved={onSaved} />}
      {/* Outside the form: a closing status removes the form, but the result must still show. */}
      {result}
    </article>
  );
}

/** Owner (claim / assign) and follow-up date for one open outreach record. */
function OwnerAndDate({ o, staff, onSaved }: { o: OutreachEntry; staff: StaffMember[] | null; onSaved: () => void }) {
  const me = staff?.find((m) => m.me) ?? null;
  const isMine = me !== null && o.assignedToId === me.id;
  const [owner, setOwner] = useState<string>(o.assignedToId ?? "");
  const [date, setDate] = useState<string>(o.followUpOn ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);
  const today = todayEt();

  useEffect(() => setOwner(o.assignedToId ?? ""), [o.assignedToId]);
  useEffect(() => setDate(o.followUpOn ?? ""), [o.followUpOn]);
  useEffect(() => {
    if (msg) msgRef.current?.focus();
  }, [msg]);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
      setMsg({ ok: true, text: done });
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const ownerName = (id: string) => staff?.find((m) => m.id === id)?.name ?? "them";
  // A high-risk or check-in follow-up goes only to someone with a safety role (Salesforce refuses anyone else too).
  const flag = FLAG_REASONS.has(o.reason);
  const choices = (staff ?? []).filter((m) => (flag ? m.responder : mayTake(m.track, o.reason)));
  const roleNote = (m: StaffMember) => (m.role === "lead" ? ", safety lead" : m.role === "deputy" ? ", safety deputy" : "");
  const saveOwner = (e: React.FormEvent) => {
    e.preventDefault();
    const id = owner === "" ? null : owner;
    run(() => api.assign(o.id, id), id === null ? "Saved: no owner." : id === me?.id ? "Saved: it's yours." : `Saved: assigned to ${ownerName(id)}.`);
  };
  const saveDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    run(() => api.followUp(o.id, date), `Saved: follow up ${dueDate(date)}.`);
  };

  const ownerId = `own-${o.id}`;
  const dateId = `due-${o.id}`;
  const ownerChanged = owner !== (o.assignedToId ?? "");
  const dateChanged = date !== "" && date !== (o.followUpOn ?? "");

  return (
    <div className="owner-date">
      <fieldset disabled={busy}>
        <legend>Owner and follow-up date</legend>
        {!isMine && me && (
          <button type="button" className="btn-line" onClick={() => run(() => api.assign(o.id, me.id), "Saved: it's yours.")}>
            Claim it
          </button>
        )}
        {choices.length > 0 && (
          <form className="inline-form" onSubmit={saveOwner}>
            <label htmlFor={ownerId}>Owner</label>
            <select id={ownerId} value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Unassigned</option>
              {choices.map((m) => (
                <option key={m.id} value={m.id}>{m.name}{m.me ? " (you)" : ""}{flag ? roleNote(m) : ""}</option>
              ))}
            </select>
            <button type="submit" className="btn-line" disabled={!ownerChanged || busy}>Save owner</button>
          </form>
        )}
        <form className="inline-form" onSubmit={saveDate}>
          <label htmlFor={dateId}>Follow-up date</label>
          <input id={dateId} type="date" value={date} min={today} max={addDays(today, 366)} onChange={(e) => setDate(e.target.value)} />
          <button type="submit" className="btn-line" disabled={!dateChanged || busy}>Save date</button>
          {o.followUpOn && (
            <button type="button" className="btn-line" onClick={() => run(() => api.followUp(o.id, null), "Saved: follow-up date cleared.")}>
              Clear date
            </button>
          )}
        </form>
      </fieldset>
      {msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
    </div>
  );
}
