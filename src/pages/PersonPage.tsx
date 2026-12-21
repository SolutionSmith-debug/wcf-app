import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { addDays, ago, dueDate, shortDate, todayEt } from "../lib/format";
import { OUTREACH_STATUSES, type OutreachEntry, type PersonData, type StaffMember } from "../lib/types";

export function PersonPage({ id }: { id: string }) {
  const [data, setData] = useState<PersonData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [staff, setStaff] = useState<StaffMember[] | null>(null);

  // Who can be given work. If this fails, people can still claim work for themselves.
  useEffect(() => {
    api.staff().then((r) => setStaff(r.staff)).catch(() => setStaff([]));
  }, []);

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

  return (
    <>
      <div className="page-head person-head">
        <h1>{p.name}</h1>
        <p className="contact">
          {p.phone && <a href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>{p.phone}</a>}
          {p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}
          {place && <span>{place}</span>}
        </p>
      </div>

      {data.tracks.length > 0 && (
        <section className="track-banner" aria-label="Program track">
          {data.tracks.map((t) => (
            <div key={t.key} className="track-pill">
              <span className="track-name">{t.label}</span>
              <span className="track-stage">{t.current}</span>
            </div>
          ))}
        </section>
      )}

      <a className="btn-red block sf-link" href={data.salesforceUrl} target="_blank" rel="noopener noreferrer">
        Open full application and documents in Salesforce
      </a>

      {data.tracks.length > 0 && (
        <div className="checklists">
          {data.tracks.map((t) => {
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

      <section className="panel" aria-labelledby="out">
        <div className="panel-head"><h2 id="out">Outreach</h2></div>
        {data.outreach.length === 0 && <p className="empty">No outreach on file.</p>}
        {data.outreach.map((o) => (
          <OutreachCard key={o.id} o={o} staff={staff} onSaved={load} />
        ))}
      </section>
    </>
  );
}

function OutreachCard({ o, staff, onSaved }: { o: OutreachEntry; staff: StaffMember[] | null; onSaved: () => void }) {
  const [status, setStatus] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);

  // The Save button is disabled or gone after saving, so move focus to the result:
  // keyboard users keep their place and screen readers read it out.
  useEffect(() => {
    if (msg) msgRef.current?.focus();
  }, [msg]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.updateOutreach(o.id, status, note);
      setMsg({ ok: true, text: `Saved as ${status}.` });
      setStatus("");
      setNote("");
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`outreach${o.open ? " open" : ""}`}>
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
        <form className="update" onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>Record outreach</legend>
            <div className="radios">
              {OUTREACH_STATUSES.map((s) => (
                <label key={s} className={status === s ? "on" : ""}>
                  <input type="radio" name={`st-${o.id}`} value={s} checked={status === s} onChange={() => setStatus(s)} />
                  {s}
                </label>
              ))}
            </div>
            <label className="note">
              Note (optional)
              <textarea value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="What happened, and what's next" />
            </label>
            <button type="submit" className="btn-red" disabled={!status || busy}>{busy ? "Saving…" : "Save to Salesforce"}</button>
          </fieldset>
        </form>
      )}
      {o.open && <OwnerAndDate o={o} staff={staff} onSaved={onSaved} />}
      {/* Outside the form: a closing status removes the form, but the result must still show. */}
      {msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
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
        {staff && staff.length > 0 && (
          <form className="inline-form" onSubmit={saveOwner}>
            <label htmlFor={ownerId}>Owner</label>
            <select id={ownerId} value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Unassigned</option>
              {staff.map((m) => (
                <option key={m.id} value={m.id}>{m.name}{m.me ? " (you)" : ""}</option>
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
