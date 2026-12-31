import "../styles/classes.css";
import "../styles/run-class.css";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { REMINDER_AT, SETUP_PROBLEM, TYPE_LABEL, classOver, clockWords, datesSet, holiday, nameFor, openSeats, reminderLate, setupSteps, tidyName, isDay, type ClassSetup, type SetupClass, type SetupRow } from "../lib/class-setup";
import { setupApi, setupErrorText } from "../lib/class-setup-api";
import { longDay, timeOfDay } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { runApi, runErrorText } from "../lib/run-class-api";
import { useData } from "../lib/useData";
import { LoadError } from "../components/LoadError";
import { PersonFind } from "../components/PersonFind";
import { Said } from "../components/Said";
import { JumpTo, Section } from "../components/Section";
import { AboutFields, TimesFields, aboutWrong, timeWords, timesOf, timesWrong, type AboutTyped, type TimesTyped } from "../components/class-setup/ClassFields";
import { ZoomForClass } from "./RunClassPage";

const people = (n: number): string => `${n} ${n === 1 ? "person" : "people"}`;
const at = (id: string): string => `/resiliency/setup/${encodeURIComponent(id)}`;

/** Set up a class (Seth, Dec 31 2026: "Full cohort set up in app"): the list, a new one, or one class with everything it still needs. */
export function ClassSetupPage({ cohort, fresh }: { cohort: string | null; fresh: boolean }) {
  return fresh ? <NewClass /> : cohort ? <OneClass key={cohort} id={cohort} /> : <Classes />;
}

function Classes() {
  const { data: d, err, retry } = useData(() => setupApi.board(null), "", { text: setupErrorText });
  return (
    <>
      <div className="page-head">
        <h1>Set up a class</h1>
        <p className="fresh">Dates, teacher, seats, Zoom and class emails, all in one place.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <p className="row-actions"><a className="btn-red" href="/resiliency/setup/new" onClick={onLink}>Set up a new class</a></p>
          <Section id="cs-list" title="Planned and running" count={d.classes.length}>
            {d.classes.length === 0 ? <p className="empty">No class is planned or running right now.</p> : (
              <ul className="rows">
                {d.classes.map((c) => (
                  <li key={c.id} className="nc-row">
                    <a className="go" href={at(c.id)} onClick={onLink}>{c.name}</a>
                    <span className="row-meta">{rowWords(c, d.today)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </>
  );
}
const starts = (c: SetupRow, today: string): string => (c.dates[0] ? `${c.dates[0] < today ? "Started" : "Starts"} ${longDay(c.dates[0])}` : "No dates yet");
const rowWords = (c: SetupRow, today: string): string =>
  [c.status === "Planned" ? "Planned" : "In progress", starts(c, today), `${c.people} in the class`, c.status === "Planned" && `${openSeats(c)} of ${c.capacity} seats open`, `emails ${c.emails ? "on" : "off"}`].filter(Boolean).join(" · ");

// ── a new class ──────────────────────────────────────────────────────────────

function NewClass() {
  const { data: d, err, retry } = useData(() => setupApi.board(null), "new", { text: setupErrorText });
  return (
    <>
      <div className="page-head">
        <h1>Set up a new class</h1>
        <p className="fresh">Nobody is offered a seat or emailed when you make it. Those are steps of their own, on the next page.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && <NewForm d={d} />}
    </>
  );
}

function NewForm({ d }: { d: ClassSetup }) {
  const u = d.usual;
  const [t, setT] = useState<TimesTyped>({ dates: Array<string>(7).fill(""), time: u.time ?? "19:00", minutes: String(u.minutes ?? 90) });
  const [a, setA] = useState<AboutTyped>({ name: "", type: "Veteran", seats: u.capacity ? String(u.capacity) : "" });
  // The name follows the first date until someone types their own.
  const [named, setNamed] = useState(false);
  const [teacher, setTeacher] = useState(d.teachers.some((x) => x.id === u.teacher) ? u.teacher! : "");
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null);
  const times = (v: TimesTyped) => {
    setT(v);
    setWrong(null);
    if (!named && isDay(v.dates[0])) setA((x) => ({ ...x, name: nameFor(v.dates[0], d.classes.map((c) => c.name)) }));
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const no = timesWrong(t, d.today), why = no ? SETUP_PROBLEM[no] : aboutWrong(a);
    if (why) return setWrong(why);
    setBusy(true);
    setWrong(null);
    try {
      const made = await setupApi.create({ ...timesOf(t), name: tidyName(a.name), type: a.type!, capacity: Number(a.seats), teacher: teacher || null });
      navigate(`${at(made.cohort!.id)}?made=1`);
    } catch (x) {
      setWrong(setupErrorText(x));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} noValidate>
      <section className="panel" aria-labelledby="cs-when">
        <div className="panel-head"><h2 id="cs-when">When it meets</h2></div>
        <TimesFields v={t} set={times} today={d.today} others={d.classes} me={null} />
      </section>
      <section className="panel" aria-labelledby="cs-what">
        <div className="panel-head"><h2 id="cs-what">The class</h2></div>
        <AboutFields v={a} set={(v) => { if (v.name !== a.name) setNamed(true); setA(v); setWrong(null); }} />
        <div className="field cs-teach">
          <label htmlFor="cs-teacher">Teacher</label>
          <select id="cs-teacher" value={teacher} aria-describedby="cs-teacher-h" onChange={(e) => setTeacher(e.target.value)}>
            <option value="">Nobody named yet</option>
            {d.teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <span className="hint" id="cs-teacher-h">Someone who hasn&rsquo;t taught before? Make the class first, then name them on its page.</span>
        </div>
      </section>
      {wrong && <p className="error" role="alert">{wrong}</p>}
      <p className="form-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Make the class"}</button>
        <a className="btn-line" href="/resiliency/setup" onClick={onLink}>Cancel</a>
      </p>
    </form>
  );
}

// ── one class ────────────────────────────────────────────────────────────────

type Run = (work: () => Promise<ClassSetup>, done: string) => Promise<boolean>;
interface Panel { d: ClassSetup; c: SetupClass; busy: boolean; run: Run }

function OneClass({ id }: { id: string }) {
  const { data, err, reload, retry } = useData(() => setupApi.board(id), id, { keep: true, text: setupErrorText });
  // Zoom and the slides are what Run a class shows, read the same way.
  const { data: r, err: runErr, reload: reloadRun } = useData(() => runApi.board(id), id, { keep: true, text: runErrorText });
  const [d, setD] = useState<ClassSetup | null>(null);
  const [said, setSaid] = useState<string | null>(() => (new URLSearchParams(location.search).get("made") ? "The class is made. Nobody has been offered a seat or emailed yet." : null));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [gone, setGone] = useState<string | null>(null);
  useEffect(() => { if (data) setD(data); }, [data]);
  const again = useCallback(() => { reload(); reloadRun(); }, [reload, reloadRun]);

  /** One change. The answer is the class as it is now, so what's on screen is never a guess. */
  const run: Run = async (work, done) => {
    setBusy(true);
    setSaid(null);
    setProblem(null);
    try {
      const next = await work();
      if (next.cohort) setD(next); else setGone(done);
      setSaid(done);
      reloadRun();
      return true;
    } catch (e) {
      setProblem(setupErrorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const c = d?.cohort ?? null;
  if (gone) return <><div className="page-head"><h1>Set up a class</h1></div><Said text={gone} /><p className="row-actions"><a className="go" href="/resiliency/setup" onClick={onLink}>All classes</a></p></>;
  const over = !!c && classOver(c, d!.today), weeks = r ? r.decks.filter((x) => x.slides > 0).length : null;
  const p: Panel | null = d && c ? { d, c, busy, run } : null;
  return (
    <>
      <div className="page-head">
        <h1>{c?.name ?? "Set up a class"}</h1>
        {c && <p className="fresh">{c.status === "Planned" ? "Planned" : c.status === "Active" ? "In progress" : c.status}. {starts(c, d!.today)}. Updated {timeOfDay(d!.asOf)}.</p>}
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      <Said text={said} />
      {problem && <p className="error" role="alert">{problem}</p>}
      {p && over && <p className="notice-plain">This class is over, so there is nothing left to set up.</p>}
      {p && !over && (
        <>
          <Steps c={p.c} weeks={weeks} />
          <When {...p} reload={reload} />
          <About {...p} />
          <TeacherPanel {...p} />
          {r ? <ZoomForClass d={r} id={id} reload={again} here /> : <Section id="zoom" title="Zoom for this class"><p className="empty">{runErr ?? "Loading…"}</p></Section>}
          <Seats {...p} />
          <Emails {...p} />
          {p.c.status === "Planned" && p.c.dates[0] && p.c.dates[0] <= p.d.today && <Start {...p} />}
          <Next c={p.c} weeks={weeks} />
          {p.c.canRemove && <Remove {...p} />}
        </>
      )}
    </>
  );
}

const PLACE = { dates: "cs-when", teacher: "cs-teacher", seats: "cs-seats", zoom: "zoom", slides: "cs-next", emails: "cs-emails" } as const;
function Steps({ c, weeks }: { c: SetupClass; weeks: number | null }) {
  const steps = setupSteps(c, weeks), done = steps.filter((s) => s.done).length;
  return (
    <section className="panel" aria-labelledby="cs-steps">
      <div className="panel-head"><h2 id="cs-steps">What it needs</h2><span className="progress">{done === steps.length ? "All set" : `${done} of ${steps.length} done`}</span></div>
      <ul className="rows cs-steps">
        {steps.map((s) => (
          <li key={s.key}>
            <span className={s.done ? "cs-mark on" : "cs-mark"} aria-hidden="true">{s.done ? "✓" : ""}</span>
            <JumpTo id={PLACE[s.key]} className="link-btn">{s.label}</JumpTo>
            <span className="row-meta"><span className="sr-only">{s.done ? "Done. " : "Not done. "}</span>{s.says}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a step will do, said before it is done. */
function Ask({ label, yes, busy, onYes, onNo, stop, children }: { label: string; yes: string; busy: boolean; onYes: () => void; onNo: () => void; stop?: boolean; children: ReactNode }) {
  return (
    <div className="run-ask" role="group" aria-label={label}>
      {children}
      <p className="form-actions">
        <button type="button" className={stop ? "btn-stop" : "btn-red"} disabled={busy} onClick={onYes}>{busy ? "Working…" : yes}</button>
        <button type="button" className="btn-line" onClick={onNo}>Not now</button>
      </p>
    </div>
  );
}

function When({ d, c, busy, run, reload }: Panel & { reload: () => void }) {
  const start = (): TimesTyped => ({ dates: c.dates.map((x) => x ?? ""), time: c.time ?? d.usual.time ?? "19:00", minutes: String(c.minutes ?? d.usual.minutes ?? 90) });
  const [t, setT] = useState<TimesTyped | null>(null), [ask, setAsk] = useState(false), [wrong, setWrong] = useState<string | null>(null);
  // Salesforce sets the time of that email in the background, so look again a few times.
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (!wait || c.notice) return;
    const timer = window.setTimeout(() => { reload(); setWait((n) => (n >= 8 ? 0 : n + 1)); }, 6_000);
    return () => window.clearTimeout(timer);
  }, [wait, c.notice, reload]);
  const save = async (tell: boolean) => {
    const ok = await run(() => setupApi.schedule(c, timesOf(t!), tell), `${tell ? "The new schedule is saved." : "The dates and time are saved."}${c.zoom ? " Zoom is changed too, and that takes a minute or two." : ""}`);
    if (ok) { setT(null); setAsk(false); if (tell) setWait(1); }
  };
  const check = (e: FormEvent) => {
    e.preventDefault();
    const no = timesWrong(t!, d.today, c.dates, c.zoom);
    setWrong(no && SETUP_PROBLEM[no]);
    if (no) return;
    const now = timesOf(t!), changed = now.time !== c.time || now.minutes !== c.minutes || now.dates.some((x, i) => x !== c.dates[i]);
    if (!changed) setT(null); else if (c.people > 0) setAsk(true); else void save(false);
  };
  return (
    <Section id="cs-when" title="Dates and time">
      {c.notice && (
        <div className="notice-plain cs-notice">
          <p>An email with the new schedule goes to everyone in the class at about {timeOfDay(c.notice)}.</p>
          <p className="row-actions"><button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => setupApi.quiet(c), "That email won’t go out. Let people know about the change another way.")}>Don&rsquo;t send that email</button></p>
        </div>
      )}
      {wait > 0 && !c.notice && <p role="status">Checking when the email about the new schedule goes out…</p>}
      {!t ? (
        <>
          <dl className="facts dates"><div><dt>Starts at</dt><dd>{timeWords(c.time, c.minutes)}</dd></div></dl>
          <ol className="cs-nights">
            {c.dates.map((x, i) => <li key={i}><span>Week {i + 1}</span>{x ? <>{longDay(x)}{holiday(x) && <span className="tag">{holiday(x)}</span>}</> : <span className="muted">No date yet</span>}</li>)}
          </ol>
          <p className="row-actions"><button type="button" className="btn-line" onClick={() => { setT(start()); setWrong(null); }}>{datesSet(c) ? "Change dates or time" : "Set dates and time"}</button></p>
        </>
      ) : (
        <form onSubmit={check} noValidate>
          <TimesFields v={t} set={(v) => { setT(v); setWrong(null); setAsk(false); }} today={d.today} was={c.dates} others={d.classes} me={c.id} />
          {wrong && <p className="error" role="alert">{wrong}</p>}
          {ask ? (
            <Ask label="Before you change the schedule" yes="Save and email them" busy={busy} onYes={() => void save(true)} onNo={() => setAsk(false)}>
              <p>{people(c.people)} already {c.people === 1 ? "has" : "have"} a place in this class. {c.zoom ? "Zoom changes right away, and WCF" : "WCF"} <strong>emails {c.people === 1 ? "them" : "all of them"} the new schedule</strong> 30 minutes later. You can stop that email on this page until it goes out.</p>
            </Ask>
          ) : (
            <p className="form-actions">
              <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save dates and time"}</button>
              <button type="button" className="btn-line" onClick={() => setT(null)}>Cancel</button>
            </p>
          )}
        </form>
      )}
    </Section>
  );
}

function About({ c, busy, run }: Panel) {
  const [a, setA] = useState<AboutTyped | null>(null), [wrong, setWrong] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const why = aboutWrong(a!);
    setWrong(why);
    if (!why && await run(() => setupApi.details(c, { name: tidyName(a!.name), type: a!.type!, capacity: Number(a!.seats), teacher: c.teacher?.id ?? null }), "Saved.")) setA(null);
  };
  return (
    <Section id="cs-about" title="Name and seats">
      {!a ? (
        <>
          <dl className="facts dates">
            <div><dt>Name</dt><dd>{c.name}</dd></div>
            <div><dt>Who it&rsquo;s for</dt><dd>{c.type ? TYPE_LABEL[c.type] : "Not set"}</dd></div>
            <div><dt>Seats</dt><dd>{c.capacity}</dd></div>
          </dl>
          <p className="row-actions"><button type="button" className="btn-line" onClick={() => { setA({ name: c.name, type: c.type, seats: String(c.capacity) }); setWrong(null); }}>Change name or seats</button></p>
        </>
      ) : (
        <form onSubmit={save} noValidate>
          <AboutFields v={a} set={(v) => { setA(v); setWrong(null); }} />
          {c.zoom && tidyName(a.name) !== c.name && <p className="hint">Zoom keeps showing the old name for this class&rsquo;s meeting.</p>}
          {wrong && <p className="error" role="alert">{wrong}</p>}
          <p className="form-actions">
            <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" className="btn-line" onClick={() => setA(null)}>Cancel</button>
          </p>
        </form>
      )}
    </Section>
  );
}

function TeacherPanel({ d, c, busy, run }: Panel) {
  const [open, setOpen] = useState(false);
  // Older classes may have no type yet: the usual one goes with the save.
  const pick = async (id: string | null, name: string) => {
    if (await run(() => setupApi.details(c, { name: c.name, type: c.type ?? "Veteran", capacity: c.capacity, teacher: id }), id ? `${name} teaches this class.` : "Nobody is named as the teacher now.")) setOpen(false);
  };
  return (
    <Section id="cs-teacher" title="Teacher">
      <dl className="facts dates"><div><dt>Teaches this class</dt><dd>{c.teacher?.name ?? "Nobody named yet"}</dd></div></dl>
      {!open ? <p className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>{c.teacher ? "Change teacher" : "Name a teacher"}</button></p> : (
        <>
          {d.teachers.some((x) => x.id !== c.teacher?.id) && (
            <div className="field" role="group" aria-label="Taught before">
              <span className="cs-label">Taught before</span>
              <span className="row-actions">{d.teachers.filter((x) => x.id !== c.teacher?.id).map((x) => <button key={x.id} type="button" className="chip" disabled={busy} onClick={() => void pick(x.id, x.name)}>{x.name}</button>)}</span>
            </div>
          )}
          <PersonFind id="cs-find" label="Someone else" named="Find a teacher" none="They need a record in Salesforce first.">
            {(p, name) => <><span>{name}</span><button type="button" className="btn-line" disabled={busy} onClick={() => void pick(p.id, p.name)}>Pick<span className="sr-only"> {p.name}</span></button></>}
          </PersonFind>
          <p className="form-actions">
            {c.teacher && !c.emails && <button type="button" className="btn-line" disabled={busy} onClick={() => void pick(null, "")}>Nobody for now</button>}
            <button type="button" className="btn-line" onClick={() => setOpen(false)}>Cancel</button>
          </p>
        </>
      )}
    </Section>
  );
}

function Seats({ c, busy, run }: Panel) {
  const [ask, setAsk] = useState(false), open = openSeats(c), n = Math.min(open, c.waiting);
  const go = async (offer: boolean, done: string) => { if (await run(() => setupApi.seats(c, offer), done)) setAsk(false); };
  return (
    <Section id="cs-seats" title="Offer seats">
      <dl className="facts">
        <div><dt>In the class</dt><dd>{c.people}</dd></div>
        <div><dt>Place held, no answer yet</dt><dd>{c.held - c.people}</dd></div>
        <div><dt>Open seats</dt><dd>{open}</dd></div>
        {c.status === "Planned" && <div><dt>Waiting, and the dates fit</dt><dd>{c.waiting}</dd></div>}
      </dl>
      {c.status !== "Planned" ? <p>This class has started, so it no longer offers seats.</p>
        : !datesSet(c) ? <p>The class needs its dates and time before anyone can be offered a seat.</p>
        : c.seats === "offer" ? <p>Open seats go to whoever has waited longest and can make these dates.</p>
        : c.seats === "auto" ? <p><strong>This class fills itself the old way:</strong> people who finish their intake are put in it without being asked first. Offering seats instead asks each person.</p>
        : <p>Nobody is offered a seat until you turn this on.</p>}
      {ask && (
        <Ask label="Before you offer seats" yes="Offer seats" busy={busy} onYes={() => void go(true, "This class is offering seats.")} onNo={() => setAsk(false)}>
          <p>{n > 0 ? <>{people(n)} {n === 1 ? "is" : "are"} held a place now, longest wait first. </> : "Nobody waiting fits an open seat right now. The next person who does is held a place. "}They see it in the app on My class and can say yes there, or you can call them. No email goes out about the offer.</p>
          <p>Once someone says yes, <strong>WCF emails them a welcome</strong> with the dates, even while class emails are off.{!c.zoom && " Set up Zoom first, and they get their Zoom link then too."}</p>
        </Ask>
      )}
      {!ask && (
        <p className="row-actions">
          {c.status === "Planned" && datesSet(c) && c.seats !== "offer" && <button type="button" className="btn-line" onClick={() => setAsk(true)}>Offer seats</button>}
          {c.status === "Planned" && c.seats === "offer" && <button type="button" className="btn-line" disabled={busy} onClick={() => void go(false, "No more seats are offered. Everyone who has a place keeps it.")}>Stop offering seats</button>}
          {c.status === "Planned" && <a className="go" href={`/resiliency/next?cohort=${encodeURIComponent(c.id)}`} onClick={onLink}>See who is expected</a>}
        </p>
      )}
    </Section>
  );
}

function Emails({ c, d: { firstNotices }, busy, run }: Panel) {
  const [ask, setAsk] = useState(false), ready = !!c.teacher && datesSet(c);
  const go = async (on: boolean, done: string) => { if (await run(() => setupApi.emails(c, on), done)) setAsk(false); };
  const list = (
    <ul className="cs-what">
      {firstNotices && <li>a notice 15 days before, 7 days before and on the morning of the first class</li>}
      <li>a reminder at {clockWords(REMINDER_AT)} on each class day, with their own Zoom link</li>
      <li>a short feedback email each week</li>
      <li>their team in Week 1, and their check-ins after the class ends</li>
    </ul>
  );
  return (
    <Section id="cs-emails" title="Class emails">
      <p>{c.emails ? <><strong>On.</strong> Everyone in this class gets:</> : <><strong>Off.</strong> Once these are on, everyone in the class gets:</>}</p>
      {list}
      {!firstNotices && <p>The notices before a first class (15 days before, 7 days before and that morning) aren’t switched on for WCF yet, so nobody gets those.</p>}
      {reminderLate(c) && <p className="notice-plain">This class starts at {clockWords(c.time)}, and the reminder goes out at {clockWords(REMINDER_AT)} for every class. It comes too late for this one, so remind people another way.</p>}
      {!c.list && <p className="hint">Mailchimp has no list for this class yet, and the reminders go out through it. That is made by itself a minute or two after the class is; if it still says this later, tell whoever looks after Salesforce.</p>}
      {!c.emails && !ready && <p>Before they can be turned on, the class needs {[!datesSet(c) && "its dates and time", !c.teacher && "a teacher"].filter(Boolean).join(" and ")}.</p>}
      {ask && (
        <Ask label="Before you turn class emails on" yes="Turn class emails on" busy={busy} onYes={() => void go(true, "Class emails are on.")} onNo={() => setAsk(false)}>
          <p>These go to real people. {c.people ? `${people(c.people)} ${c.people === 1 ? "is" : "are"} in the class now, and anyone who joins later gets them too.` : "Nobody is in the class yet. Whoever joins gets them."}</p>
          {(!c.zoom || c.linked < c.people) && <p>{c.zoom ? "" : "This also sets up the class’s Zoom meeting. "}{c.people > c.linked && <><strong>Zoom emails {people(c.people - c.linked)}</strong> their own link right away.</>}</p>}
        </Ask>
      )}
      {!ask && (c.emails || ready) && (
        <p className="row-actions">
          {c.emails ? <button type="button" className="btn-line" disabled={busy} onClick={() => void go(false, "Class emails are off. Nobody gets another notice or reminder until you turn them on again.")}>Turn class emails off</button>
            : <button type="button" className="btn-line" onClick={() => setAsk(true)}>Turn class emails on</button>}
        </p>
      )}
    </Section>
  );
}

function Start({ c, busy, run }: Panel) {
  return (
    <Section id="cs-start" title="Start the class">
      <p>{c.emails ? "This happens by itself at 5 PM on the first class day. You can also do it now." : "The first class day is here and this class still says Planned. With class emails off, someone has to start it, or it never finishes and nobody gets a certificate."} Anyone holding a place who hasn’t said yes goes back to waiting.</p>
      <p className="row-actions"><button type="button" className="btn-red" disabled={busy} onClick={() => void run(() => setupApi.start(c), "The class is in progress.")}>{busy ? "Working…" : "Start the class"}</button></p>
    </Section>
  );
}

function Next({ c, weeks }: { c: SetupClass; weeks: number | null }) {
  const q = `?cohort=${encodeURIComponent(c.id)}`;
  return (
    <Section id="cs-next" title="Slides, teams and what comes after">
      <p>{weeks === null ? "Every class uses the same slides." : weeks === 7 ? "All seven weeks have slides." : `${weeks} of the seven weeks have slides.`} Slides, battle buddies and starting each class are on Run a class.</p>
      <p className="row-actions">
        <a className="go" href={`/resiliency/run${q}`} onClick={onLink}>Run a class</a>
        <a className="go" href={`/resiliency/teams${q}`} onClick={onLink}>Teams</a>
      </p>
      <h3>What happens by itself</h3>
      <ul className="cs-what">
        <li>On the first class day the class moves to In progress, if class emails are on. If they are off, this page has a button for it that day.</li>
        <li>Halfway through Week 1, everyone who came is put on a team, if class emails are on. The rest are placed as they catch up.</li>
        <li>The morning after the last class, the class is finished and certificates go out to whoever has done everything.</li>
      </ul>
    </Section>
  );
}

function Remove({ c, busy, run }: Panel) {
  const [ask, setAsk] = useState(false);
  return (
    <Section id="cs-remove" title="Made by mistake?">
      {ask ? (
        <Ask label="Before you take this class away" yes="Take this class away" stop busy={busy} onYes={() => void run(() => setupApi.remove(c), `${c.name} is taken away.`)} onNo={() => setAsk(false)}>
          <p>{c.name} goes away for good, with its dates. Nobody has had a place in it, so nobody is told.</p>
        </Ask>
      ) : (
        <>
          <p>You made this class and nobody has had a place in it, so you can still take it away.</p>
          <p className="row-actions"><button type="button" className="btn-line" onClick={() => setAsk(true)}>Take this class away</button></p>
        </>
      )}
    </Section>
  );
}
