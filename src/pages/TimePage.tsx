import { useEffect, useId, useRef, useState } from "react";
import { ApiError, api, timeErrorText } from "../lib/api";
import { dueDate, timeOfDay, todayEt } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import {
  ACTIVITIES, FUNCTIONS, MAX_MINUTES, NOTE_MAX, PROGRAMS, PROGRAM_LABEL, addDays, duration, functionOf, lockedDay, weekStart,
  type Activity, type MyTime, type Program, type TimeEntry,
} from "../lib/time";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { Section } from "../components/Section";
import { Filter } from "../components/Filter";

/** My time: every staff member logs their own time. Saved in Salesforce under their own user. */
export function TimePage({ week }: { week: string | null }) {
  const thisWeek = weekStart(todayEt());
  const from = week ? weekStart(week) : thisWeek;
  const to = addDays(from, 6);
  const { data: d, err, reload, retry } = useData(() => api.myTime(from, to), `time-${from}`, { keep: true });
  const [editing, setEditing] = useState<TimeEntry | null>(null);
  const formRef = useRef<HTMLElement>(null);
  /** What "Save change" just saved. The form that said so is replaced by an empty one, so that one opens with it. */
  const [changed, setChanged] = useState<string | null>(null);

  const edit = (e: TimeEntry) => {
    setChanged(null);
    setEditing(e);
    formRef.current?.scrollIntoView({ block: "start" });
    formRef.current?.querySelector<HTMLElement>("input, select")?.focus();
  };
  const go = (monday: string) => navigate(monday === thisWeek ? "/time" : `/time?week=${monday}`);

  return (
    <>
      <div className="page-head">
        <h1>My time</h1>
        <p className="fresh">
          Log the time you spend on WCF work: calls, classes, training, paperwork, anything. It shows where staff time goes
          and what it costs. Only you and WCF&rsquo;s super admins see your entries.
        </p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <Timer data={d} onChange={reload} />
          <section className="panel" aria-labelledby="add-time" ref={formRef}>
            <div className="panel-head"><h2 id="add-time">{editing ? "Change this entry" : "Add time"}</h2></div>
            <EntryForm key={editing?.id ?? "new"} data={d} editing={editing} said={editing ? null : changed}
              onDone={(text) => { setChanged(editing ? text : null); setEditing(null); reload(); }} onCancel={() => setEditing(null)} />
          </section>
          <Week data={d} from={from} thisWeek={thisWeek} go={go} onEdit={edit} onChange={reload} />
          {d.spendingAdmin && (
            <p><a className="go" href="/finance/staff-time" onClick={onLink}>See what staff time costs (super admins)</a></p>
          )}
        </>
      )}
    </>
  );
}

function Choices({ id, activity, program, setActivity, setProgram }: {
  id: string; activity: Activity | ""; program: Program | ""; setActivity: (a: Activity | "") => void; setProgram: (p: Program | "") => void;
}) {
  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-a`}>Activity</label>
        <select id={`${id}-a`} required value={activity} onChange={(e) => setActivity(e.target.value as Activity | "")}>
          <option value="">Choose what you worked on</option>
          {ACTIVITIES.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-p`}>Program</label>
        <select id={`${id}-p`} required value={program} onChange={(e) => setProgram(e.target.value as Program | "")}>
          <option value="">Choose who it was for</option>
          {PROGRAMS.map((p) => <option key={p} value={p}>{PROGRAM_LABEL[p]}</option>)}
        </select>
      </div>
    </>
  );
}

function Counts({ activity, program }: { activity: Activity | ""; program: Program | "" }) {
  if (!activity || !program) return null;
  return <p className="hint">Counts as <strong>{functionOf(activity, program)}</strong> in WCF&rsquo;s costs.</p>;
}

/** Start a timer, or show the one running with a Stop button. */
function Timer({ data, onChange }: { data: MyTime; onChange: () => void }) {
  const id = useId();
  const run = data.running;
  const [activity, setActivity] = useState<Activity | "">("");
  const [program, setProgram] = useState<Program | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [, tick] = useState(0);
  const msgRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!run) return;
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, [run]);
  useEffect(() => { if (msg) msgRef.current?.focus(); }, [msg]);

  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await work() });
      onChange();
    } catch (e) {
      setMsg({ ok: false, text: timeErrorText(e) });
      // Started or stopped somewhere else (another tab or device): show it as it is now.
      if (e instanceof ApiError && (e.code === "running" || e.code === "not_running")) onChange();
    } finally {
      setBusy(false);
    }
  };
  const start = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activity || !program) return;
    void act(async () => {
      await api.startTimer(activity, program, note);
      setNote("");
      return "Timer started. It keeps running if you sign out or close this page.";
    });
  };
  const stop = () => {
    if (!run) return;
    void act(async () => {
      const r = await api.stopTimer(run.id);
      const m = r.entry.minutes ?? 0;
      return r.capped
        ? `Stopped at the 16-hour limit. If it was left running, change the time below.`
        : `Stopped: ${duration(m)} added to ${dueDate(r.entry.workedOn)}. You can change it below.`;
    });
  };

  const sofar = run?.startedAt ? Math.max(0, Math.round((Date.now() - Date.parse(run.startedAt)) / 60_000)) : 0;
  const result = msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>;
  return (
    <Section id="timer" title="Timer" hint="Start it when you begin, stop it when you finish. The time goes into your log.">
      {run ? (
        <div className="stack">
          <p>
            <strong>Running since {run.startedAt ? timeOfDay(run.startedAt) : "earlier"}</strong> ({duration(sofar)} so far):{" "}
            {run.activity}, {PROGRAM_LABEL[run.program]}{run.note && <> · {run.note}</>}
          </p>
          {sofar > 12 * 60 && <p className="notice-plain">This timer has been running a long time. If you forgot it, stop it and change the time below.</p>}
          <div><button type="button" className="btn-red" disabled={busy} onClick={stop}>{busy ? "Stopping…" : "Stop timer"}</button></div>
        </div>
      ) : data.othersTimer ? (
        <p className="notice-plain">Someone else on this login has a timer running, and a login can have one at a time. Add your time below instead.</p>
      ) : (
        <form className="stack" onSubmit={start} aria-label="Start a timer">
          <div className="time-grid">
            <Choices id={id} activity={activity} program={program} setActivity={setActivity} setProgram={setProgram} />
            <div className="field">
              <label htmlFor={`${id}-n`}>Note <span className="muted">(optional)</span></label>
              <input id={`${id}-n`} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <Counts activity={activity} program={program} />
          <div><button type="submit" className="btn-line" disabled={busy || !activity || !program}>{busy ? "Starting…" : "Start timer"}</button></div>
        </form>
      )}
      {result}
    </Section>
  );
}

/** Add time by hand, or change an entry from the list. */
function EntryForm({ data, editing, said, onDone, onCancel }: {
  data: MyTime; editing: TimeEntry | null; said: string | null; onDone: (text: string) => void; onCancel: () => void;
}) {
  const id = useId();
  const earliest = data.spendingAdmin ? addDays(data.today, -3 * 365) : addDays(data.today, -data.lockDays);
  const [day, setDay] = useState(editing?.workedOn ?? data.today);
  const [h, setH] = useState(editing?.minutes ? String(Math.floor(editing.minutes / 60)) : "");
  const [m, setM] = useState(editing?.minutes ? String(editing.minutes % 60) : "");
  const [activity, setActivity] = useState<Activity | "">(editing?.activity ?? "");
  const [program, setProgram] = useState<Program | "">(editing?.program ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [busy, setBusy] = useState(false);
  // After "Save change" this form takes the place of the one that was saved, and says what that one saved.
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(said ? { ok: true, text: said } : null);
  const msgRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) msgRef.current?.focus(); }, [msg]);

  const minutes = (Number(h) || 0) * 60 + (Number(m) || 0);
  const okTime = /^\d{0,2}$/.test(h) && /^\d{0,2}$/.test(m) && Number(m || 0) < 60 && minutes >= 1 && minutes <= MAX_MINUTES;
  const okDay = /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= data.today && day >= earliest;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activity || !program) return;
    if (!okDay) return setMsg({ ok: false, text: data.spendingAdmin ? "Pick a day that isn't after today." : `Pick a day from the last ${data.lockDays} days. Older time can only be added by a super admin.` });
    if (!okTime) return setMsg({ ok: false, text: "Enter how long, from 1 minute to 16 hours." });
    setBusy(true);
    setMsg(null);
    try {
      await api.saveTime({ ...(editing ? { id: editing.id } : {}), workedOn: day, minutes, activity, program, note });
      const text = `${editing ? "Changed" : "Added"}: ${duration(minutes)} on ${dueDate(day)}.`;
      setMsg({ ok: true, text });
      if (!editing) { setH(""); setM(""); setNote(""); }
      onDone(text);
    } catch (err) {
      setMsg({ ok: false, text: timeErrorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={(e) => void submit(e)} aria-label={editing ? "Change this time entry" : "Add time"}>
      <div className="time-grid">
        <div className="field">
          <label htmlFor={`${id}-d`}>Day</label>
          <input id={`${id}-d`} type="date" required min={earliest} max={data.today} value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        <fieldset className="field time-len">
          <legend className="sr-only">How long</legend>
          <div className="field-row">
            <label className="small-field">
              <span>Hours</span>
              <input type="number" inputMode="numeric" min={0} max={16} step={1} value={h} onChange={(e) => setH(e.target.value)} />
            </label>
            <label className="small-field">
              <span>Minutes</span>
              <input type="number" inputMode="numeric" min={0} max={59} step={1} value={m} onChange={(e) => setM(e.target.value)} />
            </label>
          </div>
        </fieldset>
        <Choices id={id} activity={activity} program={program} setActivity={setActivity} setProgram={setProgram} />
        <div className="field wide">
          <label htmlFor={`${id}-n`}>Note <span className="muted">(optional)</span></label>
          <p className="hint" id={`${id}-nh`}>A few words on what you did. Don&rsquo;t write health details or anyone&rsquo;s answers here.</p>
          <input id={`${id}-n`} aria-describedby={`${id}-nh`} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <Counts activity={activity} program={program} />
      <div className="after">
        <button type="submit" className="btn-red" disabled={busy || !activity || !program}>{busy ? "Saving…" : editing ? "Save change" : "Add time"}</button>
        {editing && <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>}
      </div>
      {msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
    </form>
  );
}

/** One week of your time, Monday to Sunday, with totals by group. */
function Week({ data, from, thisWeek, go, onEdit, onChange }: {
  data: MyTime; from: string; thisWeek: string; go: (monday: string) => void; onEdit: (e: TimeEntry) => void; onChange: () => void;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const total = data.entries.reduce((a, e) => a + (e.minutes ?? 0), 0);
  const byFn = FUNCTIONS.map((f) => ({ f, m: data.entries.filter((e) => e.fn === f).reduce((a, e) => a + (e.minutes ?? 0), 0) })).filter((x) => x.m > 0);

  const remove = async (e: TimeEntry) => {
    setConfirming(null);
    setBusy(e.id);
    setMsg(null);
    try {
      await api.deleteTime(e.id);
      onChange();
    } catch (err) {
      setMsg(timeErrorText(err));
    } finally {
      setBusy(null);
    }
  };

  const title = from === thisWeek ? "This week" : `Week of ${dueDate(from)}`;
  return (
    <Section id="week" title={title} hint={`${dueDate(from)} to ${dueDate(addDays(from, 6))}. You can change or delete your time for ${data.lockDays} days.`}>
      <Filter label="Week">
        <button type="button" className="chip" onClick={() => go(addDays(from, -7))}>Earlier week</button>
        <button type="button" className="chip" aria-pressed={from === thisWeek} onClick={() => go(thisWeek)}>This week</button>
        {from < thisWeek && <button type="button" className="chip" onClick={() => go(addDays(from, 7))}>Later week</button>}
      </Filter>
      {msg && <p className="error" role="alert">{msg}</p>}
      {data.entries.length === 0 ? <p className="empty">No time logged this week.</p> : (
        <>
          <p><strong>{duration(total)}</strong> in all{byFn.length > 0 && <>: {byFn.map((x) => `${x.f} ${duration(x.m)}`).join(", ")}</>}.</p>
          <table className="dtable">
            <thead><tr><th scope="col">Day</th><th scope="col">Activity</th><th scope="col">Program</th><th scope="col">Time</th><th scope="col">Note</th><th scope="col"><span className="sr-only">Change</span></th></tr></thead>
            <tbody>
              {data.entries.map((e) => {
                const locked = e.locked || (!data.spendingAdmin && lockedDay(e.workedOn, data.today, data.lockDays));
                const what = `${duration(e.minutes ?? 0)} of ${e.activity} on ${dueDate(e.workedOn)}`;
                return (
                  <tr key={e.id}>
                    <td data-label="Day">{dueDate(e.workedOn)}</td>
                    <td data-label="Activity">{e.activity}{e.personName && <span className="muted small"> · {e.personName}</span>}</td>
                    <td data-label="Program">{PROGRAM_LABEL[e.program]}</td>
                    <td data-label="Time">{duration(e.minutes ?? 0)}</td>
                    <td data-label="Note">{e.note || <span className="muted">None</span>}</td>
                    <td data-label="Change">
                      {locked ? <span className="muted small">Locked</span> : confirming === e.id ? (
                        <span className="row-actions">
                          <button type="button" className="btn-stop" disabled={busy === e.id} onClick={() => void remove(e)}>Yes, delete<span className="sr-only"> {what}</span></button>
                          <button type="button" className="link-btn" onClick={() => setConfirming(null)}>Keep it</button>
                        </span>
                      ) : (
                        <span className="row-actions">
                          <button type="button" className="link-btn" disabled={busy === e.id} onClick={() => onEdit(e)}>Change<span className="sr-only"> {what}</span></button>
                          <button type="button" className="link-btn" disabled={busy === e.id} onClick={() => setConfirming(e.id)}>Delete<span className="sr-only"> {what}</span></button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </Section>
  );
}
