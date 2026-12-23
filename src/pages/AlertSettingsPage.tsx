import { useEffect, useId, useState } from "react";
import { CHAT_LABEL, SETTING_ERRORS, type AlertSave, type AlertSettingRow, type AlertSettings, type ChatChoice, type ReportSettingRow } from "../lib/alerts";
import { alertsApi } from "../lib/alerts-api";
import { ApiError, errorText } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { onLink } from "../lib/router";
import { Section } from "../components/Section";

function saveError(e: unknown): string {
  if (e instanceof ApiError && e.status === 400) return typeof e.body.message === "string" ? e.body.message : SETTING_ERRORS[e.code] ?? SETTING_ERRORS.bad_request;
  if (e instanceof ApiError && e.status === 403) return "Only super admins for alerts and reports can change these. A Salesforce admin can give you the WCF Alerts Admin permission set.";
  return errorText(e);
}

const changed = (by: string | null, on: string | null) => (on ? `Changed ${shortDate(on)}${by ? ` by ${by}` : ""}.` : "Not changed yet: works as it always has.");

/**
 * Alerts and reports (super admins only): which alerts the app shows and to whom, and which report emails go out, with
 * which sections, to whom. Seth, Dec 21 2026: "From the dashboard, we should be able to adjust the daily reports. And
 * who sees them." Settings only narrow: an alert never shows a record someone can't read in Salesforce.
 */
export function AlertSettingsPage() {
  const [d, setD] = useState<AlertSettings | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    alertsApi.settings().then((s) => live && setD(s)).catch((e) => live && setErr(saveError(e)));
    return () => { live = false; };
  }, []);

  const head = (
    <div className="page-head">
      <p><a href="/alerts" onClick={onLink}>&larr; Alerts</a></p>
      <h1>Alerts and reports settings</h1>
      <p className="fresh">Who gets which alerts in the app, and which report emails go out, with what, to whom.{d?.asOf && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err && !d) return <>{head}<p className="error" role="alert">{err}</p></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;

  const save = async (change: AlertSave) => setD(await alertsApi.save(change));
  return (
    <>
      {head}
      <div className="notice-plain">
        <p>These settings only narrow who is told. Nobody ever sees a record their own Salesforce access doesn&rsquo;t allow, and no alert
          or setting shows a score, answer, note or reason. Some rules are fixed: high-risk results always reach every safety responder,
          and WCF Admin stays on every summary email, with info@ on every daily one.</p>
      </div>

      <Section id="set-alerts" title="Alerts in the app" hint="Each alert is one thing the daily report emails list. Everyone with access means every staff member whose Salesforce access lets them read it.">
        <ul className="rows act-end">
          {d.alerts.map((a) => <AlertRow key={a.key} row={a} staff={d.staff} onSave={save} />)}
        </ul>
      </Section>

      <Section id="set-reports" title="Report emails" hint="Emails go only to people in the staff address book they already use. Send times are shown for reference; changing them isn't in the app yet.">
        <ul className="rows act-end">
          {d.reports.map((r) => <ReportCard key={r.key} row={r} book={d.addressBook} onSave={save} />)}
        </ul>
      </Section>
    </>
  );
}

function summary(a: AlertSettingRow): string {
  const parts: string[] = [];
  if (a.inApp) {
    parts.push(a.locked ? "Always on, for every safety responder" : !a.active ? "Off" : a.audience === "everyone" ? "On for everyone with access" : `On for ${a.people.length} chosen ${a.people.length === 1 ? "person" : "people"}`);
  }
  parts.push(`Google Chat: ${a.chat ? CHAT_LABEL[a.chat] : "Off"}`);
  return parts.join(" · ");
}

function AlertRow({ row, staff, onSave }: { row: AlertSettingRow; staff: AlertSettings["staff"]; onSave: (c: AlertSave) => Promise<void> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(row.active);
  const [audience, setAudience] = useState(row.audience);
  const [people, setPeople] = useState<string[]>(row.people.map((p) => p.id));
  const [chat, setChat] = useState<ChatChoice>(row.chat ?? "off");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function reset() {
    setActive(row.active); setAudience(row.audience); setPeople(row.people.map((p) => p.id)); setChat(row.chat ?? "off");
  }

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      await onSave({ kind: "alert", key: row.key, active: row.locked ? true : active, audience: row.locked ? "everyone" : audience,
        people: !row.locked && audience === "chosen" ? people : [], chat });
      setMsg({ ok: true, text: "Saved." });
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: saveError(e) });
    } finally {
      setBusy(false);
    }
  }

  const gate = row.gate === "responder" ? " Safety responders only." : row.gate === "admin" ? " Salesforce admins only." : "";
  const chooseable = staff.concat(row.people.filter((p) => !staff.some((s) => s.id === p.id)).map((p) => ({ id: p.id, name: p.name ?? "Someone without the app" })));
  return (
    <li>
      <strong>{row.label}</strong>
      <span className="row-meta">{row.area}</span>
      <span className="row-note">{row.about}{gate}</span>
      <span className="row-note">{summary(row)}. <span className="muted">{changed(row.changedBy, row.changedOn)}</span></span>
      {!open && (
        <button type="button" className="btn-line rec" onClick={() => { reset(); setMsg(null); setOpen(true); }} aria-label={`Change: ${row.label}`}>Change</button>
      )}
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {open && (
        <form className="row-form stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {row.inApp && !row.locked && (
            <>
              <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Show this alert in the app</label>
              {active && (
                <fieldset className="set-people">
                  <legend>Who gets it</legend>
                  <label className="check"><input type="radio" name={`${id}-aud`} checked={audience === "everyone"} onChange={() => setAudience("everyone")} /> Everyone with access</label>
                  <label className="check"><input type="radio" name={`${id}-aud`} checked={audience === "chosen"} onChange={() => setAudience("chosen")} /> Only the people I choose</label>
                  {audience === "chosen" && (
                    <fieldset className="set-people">
                      <legend>Choose people</legend>
                      {chooseable.length === 0 && <p className="hint">Nobody can use the app yet.</p>}
                      {chooseable.map((s) => (
                        <label key={s.id} className="check">
                          <input type="checkbox" checked={people.includes(s.id)}
                            onChange={(e) => setPeople((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} /> {s.name}
                        </label>
                      ))}
                    </fieldset>
                  )}
                </fieldset>
              )}
            </>
          )}
          {row.locked && <p className="hint">Always on, for every safety responder. Only the Google Chat notice can change.</p>}
          <div className="field">
            <label htmlFor={`${id}-chat`}>Google Chat notice</label>
            <select id={`${id}-chat`} className="set-select" value={chat} onChange={(e) => setChat(e.target.value as ChatChoice)}>
              {row.chatChoices.map((c) => <option key={c} value={c}>{CHAT_LABEL[c]}{c === (row.chatDefault ?? "off") ? " (as built)" : ""}</option>)}
            </select>
            <p className="hint">A notice says only that something needs a look, with a link to the app: no name, score or reason.</p>
          </div>
          <div className="set-actions">
            <button type="submit" className="btn-red" disabled={busy}>Save</button>
            <button type="button" className="btn-line" onClick={() => { setOpen(false); setMsg(null); }} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}

function ReportCard({ row, book, onSave }: { row: ReportSettingRow; book: AlertSettings["addressBook"]; onSave: (c: AlertSave) => Promise<void> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(row.active);
  const [hidden, setHidden] = useState<string[]>([]);
  const [to, setTo] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const savedHidden = row.sections.filter((s) => !s.on).map((s) => s.key);
  const locked = new Set(row.recipients.filter((r) => r.locked).map((r) => r.key));
  function start() {
    setActive(row.active); setHidden(savedHidden); setTo(row.recipients.map((r) => r.key)); setMsg(null); setOpen(true);
  }

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      await onSave({ kind: "report", key: row.key, active, hidden, recipients: [...new Set([...to, ...locked])] });
      setMsg({ ok: true, text: "Saved. The next email follows this." });
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: saveError(e) });
    } finally {
      setBusy(false);
    }
  }

  const on = row.sections.length - savedHidden.length;
  return (
    <li>
      <strong>{row.label}</strong>
      <span className="row-meta">{row.schedule}</span>
      <span className="row-note">
        {row.active ? "Sends" : "Stopped"}
        {row.sections.length > 0 && <> · {on === row.sections.length ? "every section" : `${on} of ${row.sections.length} sections`}</>}
        {" · "}to {row.recipients.map((r) => r.name).join(", ") || "nobody"}. <span className="muted">{changed(row.changedBy, row.changedOn)}</span>
      </span>
      {!open && <button type="button" className="btn-line rec" onClick={start} aria-label={`Change: ${row.label}`}>Change</button>}
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {open && (
        <form className="row-form report-card" aria-labelledby={`${id}-h`} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <h3 id={`${id}-h`} className="sr-only">Change {row.label}</h3>
          <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Send this email</label>
          {!active && row.active && <p className="hint">Saving stops this email for everyone on it. The same items still show as alerts in the app.</p>}
          {row.sections.length > 0 && (
            <fieldset>
              <legend>What it includes</legend>
              {row.sections.map((s) => (
                <label key={s.key} className="check">
                  <input type="checkbox" checked={!hidden.includes(s.key)}
                    onChange={(e) => setHidden((h) => (e.target.checked ? h.filter((x) => x !== s.key) : [...h, s.key]))} /> {s.label}
                </label>
              ))}
            </fieldset>
          )}
          <fieldset>
            <legend>Who gets it</legend>
            {book.map((p) => (
              <label key={p.key} className="check">
                <input type="checkbox" checked={locked.has(p.key) || to.includes(p.key)} disabled={locked.has(p.key)}
                  onChange={(e) => setTo((t) => (e.target.checked ? [...t, p.key] : t.filter((x) => x !== p.key)))} />
                <span>{p.name} <span className="muted">({p.email}){locked.has(p.key) ? ", always" : ""}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="set-actions">
            <button type="submit" className="btn-red" disabled={busy}>Save</button>
            <button type="button" className="btn-line" onClick={() => { setOpen(false); setMsg(null); }} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}
