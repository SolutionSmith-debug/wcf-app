import { useEffect, useId, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError } from "../lib/api";
import { NOTE_MAX, type HandlerDog, type HandlerInfo } from "../lib/handler";
import {
  BACK_DAYS, MINUTES_MAX, PRACTICE_WEEKS, REMOVE_DAYS, minutesText, practiceWeeks, type PracticeLog, type PracticeSession, type PracticeWeek,
} from "../lib/practice";
import { memberApi, memberError } from "./api";
import { Message, longDay, useAction, useMemberRead } from "./parts";

const todayEt = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const daysAgo = (n: number) => new Date(Date.parse(`${todayEt()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
export const QUICK_MINUTES = [10, 15, 20, 30, 45, 60];
const newestFirst = (list: PracticeSession[]) => [...list].sort((x, y) => y.date.localeCompare(x.date) || y.loggedAt.localeCompare(x.loggedAt));

/** What to say when a session can't be logged. */
export function practiceError(e: unknown): string {
  if (e instanceof ApiError && e.code === "bad_details") return `Check the details: a day in the last ${BACK_DAYS} days, minutes from 1 to ${MINUTES_MAX}, and at least one skill.`;
  if (e instanceof ApiError && e.code === "too_old") return `Sessions can be taken back for ${REMOVE_DAYS} days after you log them. Email WCF if this one needs to go.`;
  return memberError(e);
}

/**
 * "Practice log": dog handlers log each practice with their dog (the day, minutes, skills, a note) and see their weeks.
 * Trainers see the same weekly numbers on the staff side. The skills come from Salesforce, so WCF can change them.
 */
export function PracticePage({ info, onEnd }: { info: HandlerInfo | null; onEnd: (why: string) => void }) {
  if (!info) return <><h1>Practice log</h1><p className="empty">Loading…</p></>;
  if (!info.handler) {
    return (
      <>
        <h1>Practice log</h1>
        <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </>
    );
  }
  return <Practice dogs={info.dogs} onEnd={onEnd} />;
}

function Practice({ dogs, onEnd }: { dogs: HandlerDog[]; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.practice, onEnd);
  const [log, setLog] = useState<PracticeLog | null>(null);
  useEffect(() => { if (r.data) setLog(r.data); }, [r.data]);
  const weeks = log ? practiceWeeks(log.sessions, todayEt()) : [];
  const names = dogs.map((d) => d.name).join(" and ");
  return (
    <>
      <h1>Practice log</h1>
      <p className="lede">{names}</p>
      <p className="lede-sub">Log each time you practice. Your trainer sees your minutes each week and the skills you worked on.</p>
      {!log && !r.problem && <p className="empty">Loading…</p>}
      {r.problem && (
        <p className="error" role="alert">We can&rsquo;t show your practice log right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {log && (
        <>
          <LogForm dogs={dogs} skills={log.skills} onAdded={(s) => setLog((l) => (l ? { ...l, sessions: newestFirst([s, ...l.sessions]) } : l))} />
          <Weeks weeks={weeks} />
          <Recent sessions={log.sessions} onRemoved={(ref) => setLog((l) => (l ? { ...l, sessions: l.sessions.filter((s) => s.ref !== ref) } : l))} />
        </>
      )}
    </>
  );
}

function LogForm({ dogs, skills, onAdded }: { dogs: HandlerDog[]; skills: string[]; onAdded: (s: PracticeSession) => void }) {
  const [dog, setDog] = useState(dogs[0]?.ref ?? "");
  const [date, setDate] = useState(todayEt());
  const [minutes, setMinutes] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const a = useAction(practiceError);
  const dogId = useId(), dateId = useId(), minId = useId(), noteId = useId(), skillsId = useId();
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(minutes.trim());
    if (!Number.isInteger(n) || n < 1 || n > MINUTES_MAX) return a.setMsg({ ok: false, text: `Type how many minutes you practiced, from 1 to ${MINUTES_MAX}.` });
    if (!picked.length) return a.setMsg({ ok: false, text: "Pick at least one skill you worked on." });
    void a.run(async () => {
      // In the order Salesforce lists them, so the log reads the same every time.
      const { session } = await memberApi.logPractice({ dog, date, minutes: n, skills: skills.filter((k) => picked.includes(k)), note });
      onAdded(session);
      setMinutes("");
      setPicked([]);
      setNote("");
    }, `Logged ${minutesText(n)}. Nice work!`);
  };

  return (
    <section className="panel" aria-labelledby="log-h">
      <div className="panel-head"><h2 id="log-h">Log a practice</h2></div>
      <form className="stack" onSubmit={save} noValidate>
        <Message msg={a.msg} />
        {dogs.length > 1 && (
          <div className="field">
            <label htmlFor={dogId}>Which dog</label>
            <select id={dogId} value={dog} onChange={(e) => setDog(e.target.value)}>
              {dogs.map((d) => <option key={d.ref} value={d.ref}>{d.name}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={dateId}>Day</label>
          <p className="hint" id={`${dateId}-h`}>Up to {BACK_DAYS} days back.</p>
          <input id={dateId} type="date" required min={daysAgo(BACK_DAYS)} max={todayEt()} aria-describedby={`${dateId}-h`} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={minId}>Minutes</label>
          <input id={minId} type="text" inputMode="numeric" pattern="[0-9]*" required autoComplete="off" className="short" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          <div className="quick" role="group" aria-label="Quick minutes">
            {QUICK_MINUTES.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={minutes === String(m)} onClick={() => setMinutes(String(m))}>{m}<span className="sr-only"> minutes</span></button>
            ))}
          </div>
        </div>
        <fieldset className="field skills" aria-describedby={`${skillsId}-h`}>
          <legend>What you worked on</legend>
          <p className="hint" id={`${skillsId}-h`}>Pick all that apply.</p>
          <div className="skill-grid">
            {skills.map((k) => (
              <label key={k} className={`choice${picked.includes(k) ? " on" : ""}`}>
                <input type="checkbox" checked={picked.includes(k)} onChange={() => toggle(k)} />
                <span>{k}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor={noteId}>How it went</label>
          <p className="hint" id={`${noteId}-h`}>Optional. Your trainer reads this. Up to {NOTE_MAX} characters.</p>
          <textarea id={noteId} rows={3} maxLength={NOTE_MAX} aria-describedby={`${noteId}-h`} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <button type="submit" className="btn-red" disabled={a.busy}>Log practice</button>
      </form>
    </section>
  );
}

function Weeks({ weeks }: { weeks: PracticeWeek[] }) {
  const [now, last] = weeks;
  const most = Math.max(60, ...weeks.map((w) => w.minutes));
  return (
    <section className="panel" aria-labelledby="weeks-h">
      <div className="panel-head"><h2 id="weeks-h">Your weeks</h2></div>
      <dl className="totals">
        <div><dt>This week</dt><dd>{minutesText(now?.minutes ?? 0)}</dd></div>
        <div><dt>Sessions this week</dt><dd>{now?.sessions ?? 0}</dd></div>
        <div><dt>Last week</dt><dd>{minutesText(last?.minutes ?? 0)}</dd></div>
      </dl>
      <table className="dtable weeks">
        <caption className="sr-only">Minutes practiced in each of the last {PRACTICE_WEEKS} weeks</caption>
        <thead><tr><th scope="col">Week of</th><th scope="col">Minutes</th><th scope="col">Sessions</th></tr></thead>
        <tbody>
          {weeks.map((w, i) => (
            <tr key={w.start}>
              <td data-label="Week of">{i === 0 ? "This week" : longDay(w.start)}</td>
              <td data-label="Minutes">
                <span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.minutes / most) * 100)}%` }} /></span>
                {minutesText(w.minutes)}
              </td>
              <td data-label="Sessions">{w.sessions}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Weeks start on Monday.</p>
    </section>
  );
}

function Recent({ sessions, onRemoved }: { sessions: PracticeSession[]; onRemoved: (ref: string) => void }) {
  const shown = sessions.slice(0, 30);
  return (
    <section className="panel" aria-labelledby="recent-h">
      <div className="panel-head"><h2 id="recent-h">What you&rsquo;ve logged</h2></div>
      {shown.length === 0 ? <p>Nothing yet. Each practice you log shows here.</p> : (
        <ul className="sent">
          {shown.map((s) => <SessionItem key={s.ref} s={s} onRemoved={onRemoved} />)}
        </ul>
      )}
      <p className="hint">You can take a session back for {REMOVE_DAYS} days after you log it.</p>
    </section>
  );
}

function SessionItem({ s, onRemoved }: { s: PracticeSession; onRemoved: (ref: string) => void }) {
  const [sure, setSure] = useState(false);
  const a = useAction(practiceError);
  const headId = useId();
  const title = `${longDay(s.date)}, ${minutesText(s.minutes)}`;
  return (
    <li aria-labelledby={headId}>
      <p className="sent-head" id={headId}><strong>{title}</strong>{s.dog && <> · {s.dog}</>}</p>
      <p className="sent-meta">{s.skills.join(", ")}</p>
      {s.note && <p className="sent-note">{s.note}</p>}
      <Message msg={a.msg} />
      {s.canRemove && (
        <div className="row-actions">
          {!sure && <button type="button" className="btn-line" onClick={() => setSure(true)}>Take back<span className="sr-only"> {title}</span></button>}
          {sure && (
            <>
              <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.removePractice(s.ref); onRemoved(s.ref); })}>Yes, take it back</button>
              <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
