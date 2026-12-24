import { useEffect, useId, useState, type FormEvent } from "react";
import { useFirst } from "../components/FirstRows";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError } from "../lib/api";
import { monthDay, todayEt } from "../lib/format";
import { NOTE_MAX, type HandlerDog, type HandlerInfo } from "../lib/handler";
import {
  BACK_DAYS, MINUTES_MAX, PRACTICE_WEEKS, REMOVE_DAYS, minutesText, practiceWeeks, type PracticeLog, type PracticeSession, type PracticeWeek,
} from "../lib/practice";
import { memberApi, memberError } from "./api";
import { Message, longDay, useAction, useMemberRead } from "./parts";
import { SkillPills } from "./SkillPills";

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
          <LogForm dogs={dogs} skills={log.skills} sessions={log.sessions} onAdded={(s) => setLog((l) => (l ? { ...l, sessions: newestFirst([s, ...l.sessions]) } : l))} />
          <Weeks weeks={weeks} />
          <Recent sessions={log.sessions} onRemoved={(ref) => setLog((l) => (l ? { ...l, sessions: l.sessions.filter((s) => s.ref !== ref) } : l))} />
        </>
      )}
    </>
  );
}

/** How many skills show before "More skills", and how many sessions before "Show all". */
const FIRST_SKILLS = 6;
const FIRST_SESSIONS = 3;

function LogForm({ dogs, skills, sessions, onAdded }: { dogs: HandlerDog[]; skills: string[]; sessions: PracticeSession[]; onAdded: (s: PracticeSession) => void }) {
  const [dog, setDog] = useState(dogs[0]?.ref ?? "");
  // null = today, also when the page was left open past midnight.
  const [other, setOther] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [minutes, setMinutes] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const a = useAction(practiceError);
  const dogId = useId(), dateId = useId(), minId = useId(), noteId = useId(), skillsId = useId();
  const date = other ?? todayEt();

  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(minutes.trim());
    if (!Number.isInteger(n) || n < 1 || n > MINUTES_MAX) return a.setMsg({ ok: false, text: `Type how many minutes you practiced, from 1 to ${MINUTES_MAX}.` });
    if (!picked.length) return a.setMsg({ ok: false, text: "Pick at least one skill you worked on." });
    void a.run(async () => {
      // In the order Salesforce lists them, so the log reads the same every time.
      const { session } = await memberApi.logPractice({ dog, date, minutes: n, skills: skills.filter((k) => picked.includes(k)), note: note ?? "" });
      onAdded(session);
      setOther(null);
      setChanging(false);
      setMinutes("");
      setPicked([]);
      setNote(null);
    }, `Logged ${minutesText(n)}${date === todayEt() ? "" : ` for ${longDay(date)}`}. Nice work!`);
  };

  return (
    <section className="panel" aria-labelledby="log-h">
      <div className="panel-head"><h2 id="log-h">Log a practice</h2></div>
      <form className="stack" onSubmit={save} noValidate>
        {dogs.length > 1 && (
          <div className="field">
            <label htmlFor={dogId}>Which dog</label>
            <select id={dogId} value={dog} onChange={(e) => setDog(e.target.value)}>
              {dogs.map((d) => <option key={d.ref} value={d.ref}>{d.name}</option>)}
            </select>
          </div>
        )}
        {changing ? (
          <div className="field">
            <label htmlFor={dateId}>Day</label>
            <p className="hint" id={`${dateId}-h`}>Up to {BACK_DAYS} days back.</p>
            <input id={dateId} type="date" required autoFocus min={daysAgo(BACK_DAYS)} max={todayEt()} aria-describedby={`${dateId}-h`} value={date} onChange={(e) => setOther(e.target.value)} />
          </div>
        ) : (
          <p className="day-line">Today, {longDay(date)} <button type="button" className="link-btn" onClick={() => setChanging(true)}>Change<span className="sr-only"> the day</span></button></p>
        )}
        <div className="field">
          <label htmlFor={minId}>Minutes</label>
          <div className="quick" role="group" aria-label="Quick minutes">
            {QUICK_MINUTES.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={minutes === String(m)} onClick={() => setMinutes(String(m))}>{m}<span className="sr-only"> minutes</span></button>
            ))}
            <input id={minId} type="text" inputMode="numeric" pattern="[0-9]*" required autoComplete="off" className="short" placeholder="Other" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <p className="pick-label" id={skillsId}>What you worked on</p>
          <SkillPills key={sessions.length} skills={skills} sessions={sessions} first={FIRST_SKILLS} picked={picked} onChange={setPicked} labelledBy={skillsId} />
        </div>
        {note === null ? (
          <p className="day-line"><button type="button" className="link-btn" onClick={() => setNote("")}>Add a note for your trainer</button></p>
        ) : (
          <div className="field">
            <label htmlFor={noteId}>Note for your trainer</label>
            <p className="hint" id={`${noteId}-h`}>How it went. Optional, up to {NOTE_MAX} characters.</p>
            <textarea id={noteId} rows={3} autoFocus maxLength={NOTE_MAX} aria-describedby={`${noteId}-h`} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : "Log practice"}</button>
        <Message msg={a.msg} near />
      </form>
    </section>
  );
}

const sessionsText = (n: number) => `${n} session${n === 1 ? "" : "s"}`;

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
      <ul className="week-lines" aria-label={`Each of the last ${PRACTICE_WEEKS} weeks`}>
        {weeks.map((w, i) => (
          <li key={w.start}>
            <span>{i === 0 ? "This week" : monthDay(w.start)}</span>
            <span className="wbar" aria-hidden="true"><span style={{ width: `${Math.round((w.minutes / most) * 100)}%` }} /></span>
            <span>{w.sessions === 0 ? "Nothing logged" : `${minutesText(w.minutes)} · ${sessionsText(w.sessions)}`}</span>
          </li>
        ))}
      </ul>
      <p className="hint">Each week starts on the Monday shown.</p>
    </section>
  );
}

function Recent({ sessions, onRemoved }: { sessions: PracticeSession[]; onRemoved: (ref: string) => void }) {
  const { shown, more } = useFirst(sessions, "sessions", FIRST_SESSIONS);
  return (
    <section className="panel" aria-labelledby="recent-h">
      <div className="panel-head"><h2 id="recent-h">What you&rsquo;ve logged</h2></div>
      {shown.length === 0 ? <p>Nothing yet. Each practice you log shows here.</p> : (
        <ul className="sent">
          {shown.map((s) => <SessionItem key={s.ref} s={s} onRemoved={onRemoved} />)}
        </ul>
      )}
      {more}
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
