import { useEffect, useId, useState, type FormEvent } from "react";
import { useFirst } from "../components/FirstRows";
import { CONTACT_EMAIL } from "../legal/links";
import { Icon } from "../components/Icon";
import { ApiError } from "../lib/api";
import { monthDay, todayEt } from "../lib/format";
import { NOTE_MAX, type HandlerDog, type HandlerInfo } from "../lib/handler";
import { DogFace, memberDogPhoto } from "../components/DogPhoto";
import {
  BACK_DAYS, MINUTES_MAX, PRACTICE_WEEKS, REMOVE_DAYS, minutesText, pickedProblem, practiceWeeks, recentSkills, type CommandLevel, type PracticeDog, type PracticeLog, type PracticeSession,
  historyFile, type PracticeWeek,
} from "../lib/practice";
import { memberApi, memberError } from "./api";
import { clock } from "../lib/training-weather";
import { CommandPage } from "./CommandPage";
import { CommandRow } from "./CommandRow";
import { Conditions, NO_WHERE, WhereFields, type WhereForm } from "./PracticeWhere";
import { Message, longDay, useAction, useMemberRead } from "./parts";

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
 * Each command opens its lesson and has a slider for how often the dog does it when asked (Seth, Dec 23 2026).
 * Trainers see the same weekly numbers and levels on the staff side. The skills come from Salesforce, so WCF can change them.
 */
export function PracticePage({ info, command, onEnd }: { info: HandlerInfo | null; command?: string; onEnd: (why: string) => void }) {
  if (!info) return <><h1>Practice log</h1><p className="empty">Loading…</p></>;
  if (!info.handler) {
    return (
      <>
        <h1>Practice log</h1>
        <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </>
    );
  }
  return <Practice dogs={info.dogs} command={command} onEnd={onEnd} />;
}

function Practice({ dogs, command, onEnd }: { dogs: HandlerDog[]; command?: string; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.practice, onEnd);
  const [log, setLog] = useState<PracticeLog | null>(null);
  useEffect(() => { if (r.data) setLog(r.data); }, [r.data]);
  const weeks = log ? practiceWeeks(log.sessions, todayEt()) : [];
  const setLevel = (dog: string, skill: string, level: CommandLevel) =>
    setLog((l) => (l ? { ...l, dogs: l.dogs.map((d) => (d.ref === dog ? { ...d, levels: { ...d.levels, [skill]: level } } : d)) } : l));
  return (
    <>
      {command && log && <CommandPage key={command} slug={command} log={log} onLevel={setLevel} onEnd={onEnd} />}
      {/* The log stays on the page, so minutes and ticks are still there after a look at a lesson. */}
      <div hidden={!!command && !!log}>
        <h1>Practice log</h1>
        <ul className="dog-names">{dogs.map((d) => <li key={d.ref}><DogFace src={d.photo ? memberDogPhoto(d.ref) : null} name={d.name} /><span className="lede">{d.name}</span></li>)}</ul>
        <p className="lede-sub">Log each time you practice. Your trainer sees your minutes each week, the skills you worked on and how each command is going.</p>
        {!log && !r.problem && <p className="empty">Loading…</p>}
        {r.problem && (
          <p className="error" role="alert">We can&rsquo;t show your practice log right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
        )}
        {log && (
          <>
            <LogForm log={log} onLevel={setLevel} onAdded={(s) => setLog((l) => (l ? { ...l, sessions: newestFirst([s, ...l.sessions]) } : l))} />
            <Weeks weeks={weeks} />
            <Recent sessions={log.sessions} onRemoved={(ref) => setLog((l) => (l ? { ...l, sessions: l.sessions.filter((s) => s.ref !== ref) } : l))} />
            <History dogs={log.dogs} />
          </>
        )}
      </div>
    </>
  );
}

/** How many commands show before "More commands", and how many sessions before "Show all". */
const FIRST_SKILLS = 6;
const FIRST_SESSIONS = 3;

function LogForm({ log, onLevel, onAdded }: { log: PracticeLog; onLevel: (dog: string, skill: string, level: CommandLevel) => void; onAdded: (s: PracticeSession) => void }) {
  const { dogs, skills } = log;
  const [dog, setDog] = useState(dogs[0]?.ref ?? "");
  // null = today, also when the page was left open past midnight.
  const [other, setOther] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [minutes, setMinutes] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [where, setWhere] = useState<WhereForm | null>(null);
  // The weather is for one day, so another day needs a new look.
  const pickDay = (d: string) => { setOther(d); setWhere((w) => w && { ...w, got: null }); };
  const a = useAction(practiceError);
  const dogId = useId(), dateId = useId(), minId = useId(), noteId = useId(), skillsId = useId();
  const date = other ?? todayEt();

  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(minutes.trim());
    if (!Number.isInteger(n) || n < 1 || n > MINUTES_MAX) return a.setMsg({ ok: false, text: `Type how many minutes you practiced, from 1 to ${MINUTES_MAX}.` });
    const wrong = pickedProblem(picked);
    if (wrong) return a.setMsg({ ok: false, text: wrong });
    if (where && !where.got && (where.time || where.typed)) return a.setMsg({ ok: false, text: "Press Get the weather first, or leave the place out." });
    void a.run(async () => {
      // In the order Salesforce lists them, so the log reads the same every time.
      const { session } = await memberApi.logPractice({ dog, date, minutes: n, skills: skills.filter((k) => picked.includes(k)), note: note ?? "", ...(where?.got && { where: where.got.token, placeName: where.name }) });
      onAdded(session);
      setOther(null);
      setChanging(false);
      setMinutes("");
      setPicked([]);
      setNote(null);
      setWhere(null);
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
            <input id={dateId} type="date" required autoFocus min={daysAgo(BACK_DAYS)} max={todayEt()} aria-describedby={`${dateId}-h`} value={date} onChange={(e) => pickDay(e.target.value)} />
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
          <p className="hint">Tick what you practiced. Press a name for its lesson. Slide to how often {dogs.find((d) => d.ref === dog)?.name ?? "your dog"} does it when you ask: that saves by itself, and 100% ticks Proficient.</p>
          <Commands log={log} dog={dogs.find((d) => d.ref === dog)} picked={picked} onChange={setPicked} onLevel={onLevel} labelledBy={skillsId} />
        </div>
        {where === null ? (
          <p className="day-line"><button type="button" className="link-btn" onClick={() => setWhere(NO_WHERE)}>Add where you trained and the weather</button></p>
        ) : <WhereFields date={date} form={where} onChange={setWhere} onClose={() => setWhere(null)} />}
        {note === null ? (
          <p className="day-line"><button type="button" className="link-btn" onClick={() => setNote("")}>Add a note for your trainer</button></p>
        ) : (
          <div className="field">
            <label htmlFor={noteId}>Note for your trainer</label>
            <p className="hint" id={`${noteId}-h`}>How it went. Optional, up to {NOTE_MAX} characters.</p>
            <textarea id={noteId} rows={3} autoFocus maxLength={NOTE_MAX} aria-describedby={`${noteId}-h`} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
        <button type="submit" className="btn-red" disabled={a.busy}><Icon name="malinois" />{a.busy ? "Saving…" : "Log practice"}</button>
        <Message msg={a.msg} near />
      </form>
    </section>
  );
}

/** The commands practiced last, and "More commands" for the rest. The order holds while they are on the page, so no row moves under a finger. */
function Commands({ log, dog, picked, onChange, onLevel, labelledBy }: {
  log: PracticeLog; dog: PracticeDog | undefined; picked: string[]; onChange: (p: string[]) => void; onLevel: (dog: string, skill: string, level: CommandLevel) => void; labelledBy: string;
}) {
  const [all, setAll] = useState(false);
  const [top] = useState(() => recentSkills(log.skills, log.sessions, FIRST_SKILLS));
  if (!dog) return null;
  const shown = all ? [...top, ...log.skills.filter((k) => !top.includes(k))] : top;
  return (
    <>
      <ul className="cmds" aria-labelledby={labelledBy}>
        {shown.map((k) => (
          <CommandRow key={k} dog={dog} skill={k} picked={picked.includes(k)} onSaved={(l) => onLevel(dog.ref, k, l)}
            onPick={(on) => onChange(on ? [...picked, k] : picked.filter((x) => x !== k))} />
        ))}
      </ul>
      {shown.length < log.skills.length && <button type="button" className="link-btn" onClick={() => setAll(true)}>More commands ({log.skills.length - shown.length})</button>}
    </>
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

/** The training history: a PDF for the days they pick, for a court, a department or a lawyer (Seth and A.J., Dec 28 2026). */
function History({ dogs }: { dogs: PracticeDog[] }) {
  const today = todayEt();
  const [dog, setDog] = useState(dogs[0]?.ref ?? "");
  const [from, setFrom] = useState(daysAgo(365));
  const [to, setTo] = useState(today);
  const [notes, setNotes] = useState(true);
  const dogId = useId(), fromId = useId(), toId = useId();
  const ok = !!from && !!to && from >= "2000-01-01" && from <= to && to <= today;
  const name = dogs.find((d) => d.ref === dog)?.name;
  if (!name) return null;
  return (
    <section className="panel" aria-labelledby="history-h">
      <div className="panel-head"><h2 id="history-h">Training history</h2></div>
      <p>A PDF to print or send if a court, a police department or a lawyer asks for {name}&rsquo;s training record: every practice you logged with its place and weather, evaluations passed, training and sign-offs. It has your full name on it, and a line for you to sign.</p>
      <div className="stack">
        {dogs.length > 1 && (
          <div className="field">
            <label htmlFor={dogId}>Which dog</label>
            <select id={dogId} value={dog} onChange={(e) => setDog(e.target.value)}>{dogs.map((d) => <option key={d.ref} value={d.ref}>{d.name}</option>)}</select>
          </div>
        )}
        <div className="field-row">
          <div className="field"><label htmlFor={fromId}>From</label><input id={fromId} type="date" max={today} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label htmlFor={toId}>To</label><input id={toId} type="date" max={today} value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <label className="check"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /><span>Include my notes. Without them, the PDF says you left them out.</span></label>
        {ok
          ? <p className="day-line"><a className="btn-line" href={`/api/member/handler/practice/history/${encodeURIComponent(dog)}/${historyFile({ from, to, notes })}`} download="WCF-dog-training-history.pdf">Download {name}&rsquo;s training history</a></p>
          : <p className="field-error" role="alert">Pick a first day that comes before the last day, and a last day no later than today.</p>}
      </div>
      <p className="hint">Ask whoever wants it what they need, and think about asking a lawyer before you hand it over.</p>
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
      <p className="sent-meta">{s.skills.join(", ")}{s.where && <> · started {clock(s.where.time)}</>}</p>
      {s.where && <Conditions w={s.where} />}
      {s.note && <p className="sent-note">{s.note}</p>}
      <Message msg={a.msg} />
      {s.canRemove && (
        <div className="row-actions">
          {!sure && <button type="button" className="btn-line" onClick={() => setSure(true)}>Take back<span className="sr-only"> {title}</span></button>}
          {sure && (
            <>
              <button type="button" className="btn-stop" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.removePractice(s.ref); onRemoved(s.ref); })}>Yes, take it back</button>
              <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
