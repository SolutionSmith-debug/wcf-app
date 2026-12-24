import { useEffect, useId, useState, type FormEvent, type SyntheticEvent } from "react";
import { ApiError } from "../lib/api";
import type { HandlerInfo } from "../lib/handler";
import {
  ASK_MAX, PART_KEYS, SESSION_DAYS, SESSION_TIMES, TOPICS_MAX, nextSession, practiceItems, sessionOver, suitsText,
  type MemberTrainingSession, type MemberTrainingSessions, type PartKey,
} from "../lib/training-sessions";
import "../styles/member-home.css";
import "../styles/training-sessions.css";
import { memberApi, memberError } from "./api";
import { Message, OutLink, useAction, useMemberRead } from "./parts";
import { TrainingTabs, whenEt } from "./TrainingPage";

type Props = { info: HandlerInfo | null; drafts: boolean; onEnd: (why: string) => void };
type Act = ReturnType<typeof useAction> & { save: (work: () => Promise<MemberTrainingSessions>, done: string) => Promise<void> };

function oneError(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "already_asked": return "You already have a session open for this dog. Reload the page to see it.";
    case "bad_ask": return "Pick something to work on, or tell us what’s going on.";
    case "session_changed": return "This session has changed since the page opened. Reload the page to see where it stands.";
    case "not_found": return "That session isn’t there any more. Reload the page.";
    default: return memberError(e);
  }
}

/** Training's One-on-one tab: ask for a Zoom session about their own dog, see when it is, and read the trainer's notes. */
export function OneOnOnePage({ info, drafts, onEnd }: Props) {
  return (
    <>
      <h1>Training</h1>
      {info?.handler && <TrainingTabs on="one" drafts={drafts} />}
      {!info ? <p className="empty">Loading…</p>
        : !info.handler ? <p className="notice-plain">One-on-one training opens once you&rsquo;re matched with a service dog.</p>
        : <Sessions onEnd={onEnd} />}
    </>
  );
}

function Sessions({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.trainingSessions, onEnd);
  const [now, setNow] = useState<MemberTrainingSessions | null>(null);
  const a = useAction(oneError);
  const act: Act = { ...a, save: (work, done) => a.run(async () => {
    try {
      setNow(await work());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      throw e;
    }
  }, done) };
  const d = now ?? r.data, here = d !== null;
  // My steps links to the notes, which are drawn once the answer is in.
  useEffect(() => { if (here && location.hash === "#notes-h") document.getElementById("notes-h")?.scrollIntoView({ block: "start" }); }, [here]);
  if (!d) {
    return r.problem === "off" ? <p className="notice-plain">Your account is ready. One-on-one training will show here soon.</p>
      : r.problem ? <p className="error" role="alert">We can&rsquo;t show your sessions right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      : <p className="empty">Loading…</p>;
  }
  const next = nextSession(d.sessions), notes = d.sessions.filter((s) => s.notes);
  const later = d.sessions.filter((s) => s.state === "set" && s !== next && !sessionOver(s));
  const over = d.sessions.filter((s) => s.state === "set" && sessionOver(s)), asked = d.sessions.filter((s) => s.state === "asked");
  // Only the newest one for a dog that nothing has come after.
  const off = d.sessions.filter((s, i) => s.state === "off" && !d.sessions.slice(0, i).some((x) => x.dog === s.dog));
  const can = d.dogs.filter((x) => x.canAsk);
  return (
    <>
      <p>Meet with a WCF trainer on Zoom, with your dog there. Afterward your trainer writes up notes made for your dog, and they stay here.</p>
      <Message msg={act.msg} />
      {next && <Upcoming key={next.startsAt} s={next} act={act} black />}
      {later.map((s) => <Upcoming key={`${s.dog}-${s.startsAt}`} s={s} act={act} />)}
      {asked.map((s) => <Asked key={`${s.dog}-${s.askedOn}`} s={s} act={act} />)}
      {over.map((s) => <p key={`${s.dog}-${s.startsAt}`} className="notice-plain">Your trainer is writing up the notes from your session with {s.dog} on {whenEt(s.startsAt).split(" at ")[0]}. They&rsquo;ll show here.</p>)}
      {off.map((s) => <p key={`${s.dog}-${s.askedOn}`} className="notice-plain">The session you asked for with {s.dog} isn&rsquo;t going ahead. You can ask for another one.</p>)}
      {notes.length > 0 && (
        <section className="panel" aria-labelledby="notes-h">
          <div className="panel-head"><h2 id="notes-h">Notes from your trainer</h2></div>
          {notes.map((s, i) => <NotesRead key={`${s.dog}-${s.startsAt}`} s={s} first={i === 0} />)}
        </section>
      )}
      {can.length > 0 && <Ask key={can.map((x) => x.name).join()} dogs={can} topics={d.topics} act={act} folded={d.sessions.length > 0} />}
      <p className="hint after">If your dog is hurt or sick, call your vet. Don&rsquo;t wait for a session.</p>
    </>
  );
}

/** A session that is set: when, the Zoom button, and what to do if the time doesn't work. */
function Upcoming({ s, act, black = false }: { s: MemberTrainingSession; act: Act; black?: boolean }) {
  const [change, setChange] = useState(false);
  const id = useId();
  const started = Date.parse(s.startsAt!) <= Date.now();
  return (
    <>
      <section className={black ? "coming" : "panel"} aria-labelledby={id}>
        <h2 id={id}>{black ? "Coming up" : `Also set, with ${s.dog}`}</h2>
        <p className={black ? "coming-what" : undefined}>{whenEt(s.startsAt)}</p>
        <p>{s.minutes ? `${s.minutes} minutes ` : ""}on Zoom with a WCF trainer. Have {s.dog}, a leash and some treats with you.</p>
        {s.joinUrl && <OutLink href={s.joinUrl} className={black ? "btn-red" : "btn-line"} what="opens Zoom in a new tab">Join on Zoom</OutLink>}
        {!started && !change && <p><button type="button" className="link-btn" onClick={() => setChange(true)}>This time doesn&rsquo;t work</button></p>}
      </section>
      {change && !started && <OtherTime s={s} act={act} onKeep={() => setChange(false)} />}
    </>
  );
}

function OtherTime({ s, act, onKeep }: { s: MemberTrainingSession; act: Act; onKeep: () => void }) {
  const [days, setDays] = useState(s.days), [times, setTimes] = useState(s.times);
  return (
    <section className="panel" aria-labelledby="other-h">
      <div className="panel-head"><h2 id="other-h">Ask for another time</h2></div>
      <div className="stack">
        <When days={days} times={times} onDays={setDays} onTimes={setTimes} />
        <p className="hint">Your trainer picks a new time. The one you have now is given up.</p>
        <p className="os-acts">
          <button type="button" className="btn-red" disabled={act.busy} onClick={() => void act.save(() => memberApi.sessionTime(s.ref, { days, times }), "Sent. We’ll email you when there’s a new time.")}>Ask for another time</button>
          <button type="button" className="btn-line" onClick={onKeep}>Keep this time</button>
          <button type="button" className="link-btn" disabled={act.busy} onClick={() => void act.save(() => memberApi.cancelSession(s.ref), "Your session is called off. You can ask for another one any time.")}>I don&rsquo;t need the session</button>
        </p>
      </div>
    </section>
  );
}

function Asked({ s, act }: { s: MemberTrainingSession; act: Act }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head"><h2 id={id}>You asked for a session with {s.dog}</h2></div>
      <p>{s.newTime ? "We’re finding a new time." : "A trainer will pick a time."} We&rsquo;ll email you when it&rsquo;s set, and it will show here.</p>
      {s.topics.length > 0 && <p><b>To work on:</b> {s.topics.join(", ")}</p>}
      {s.ask && <p className="details-text">{s.ask}</p>}
      <p className="hint">Suits you: {suitsText(s.days, s.times)}.</p>
      <button type="button" className="btn-line" disabled={act.busy} onClick={() => void act.save(() => memberApi.cancelSession(s.ref), "Your request is taken back.")}>Take it back<span className="sr-only">: the session with {s.dog}</span></button>
    </section>
  );
}

const PART: Record<PartKey, string> = { workedOn: "What you worked on", howItWent: "How it went", practiceNext: "What to practice next", watchFor: "What to watch for" };

/** One session's notes. Opening new ones tells WCF they were read; if that doesn't get through, they stay marked as new next time. */
function NotesRead({ s, first }: { s: MemberTrainingSession; first: boolean }) {
  const n = s.notes!;
  const [seen, setSeen] = useState(n.seen);
  const [fresh] = useState(!n.seen);
  const opened = (e: SyntheticEvent<HTMLDetailsElement>) => {
    if (!e.currentTarget.open || seen) return;
    setSeen(true);
    memberApi.sessionSeen(s.ref).catch(() => setSeen(false));
  };
  return (
    <details className="os-notes" open={first && !fresh ? true : undefined} onToggle={opened}>
      <summary>{s.dog}, {whenEt(s.startsAt).split(" at ")[0]}{fresh && <span className="os-new">New</span>}</summary>
      <dl className="os-parts">
        {PART_KEYS.filter((k) => n[k]).map((k) => (
          <div key={k}><dt>{PART[k]}</dt><dd>{k === "practiceNext" ? <ul>{practiceItems(n[k]).map((x, i) => <li key={i}>{x}</li>)}</ul> : n[k]}</dd></div>
        ))}
      </dl>
    </details>
  );
}

const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function Chips({ legend, hint, all, picked, max = all.length, onChange }: { legend: string; hint?: string; all: readonly string[]; picked: string[]; max?: number; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="os-picks">
      <legend>{legend} {hint && <span className="opt">{hint}</span>}</legend>
      <div className="quick">
        {all.map((x) => <button key={x} type="button" className="chip" aria-pressed={picked.includes(x)} disabled={!picked.includes(x) && picked.length >= max} onClick={() => onChange(flip(picked, x))}>{x}</button>)}
      </div>
    </fieldset>
  );
}
function When({ days, times, onDays, onTimes }: { days: string[]; times: string[]; onDays: (v: string[]) => void; onTimes: (v: string[]) => void }) {
  return (
    <>
      <Chips legend="Days that suit you" hint="(none picked means any day)" all={SESSION_DAYS} picked={days} onChange={onDays} />
      <Chips legend="Time of day, Eastern" hint="(none picked means any time)" all={SESSION_TIMES} picked={times} onChange={onTimes} />
    </>
  );
}

function Ask({ dogs, topics, act, folded }: { dogs: MemberTrainingSessions["dogs"]; topics: string[]; act: Act; folded: boolean }) {
  const [open, setOpen] = useState(!folded);
  const [dog, setDog] = useState(dogs[0].name), [picked, setPicked] = useState<string[]>([]), [ask, setAsk] = useState("");
  const [days, setDays] = useState<string[]>([]), [times, setTimes] = useState<string[]>([]);
  const id = useId();
  if (!open) return <p className="ask"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Ask for {dogs.length === 1 ? "a" : "another"} session</button></p>;
  const go = (e: FormEvent) => {
    e.preventDefault();
    const about = dogs.find((x) => x.name === dog) ?? dogs[0];
    if (picked.length === 0 && !ask.trim()) return act.setMsg({ ok: false, text: "Pick something to work on, or tell us what’s going on." });
    void act.save(() => memberApi.askSession({ dog: about.ref, topics: picked, ask, days, times }), "Sent. A trainer will pick a time, and we’ll email you when it’s set.");
  };
  return (
    <section className="panel" aria-labelledby="ask-h">
      <div className="panel-head"><h2 id="ask-h">Ask for a session</h2></div>
      <form className="stack" onSubmit={go}>
        {dogs.length > 1 && (
          <fieldset className="os-picks"><legend>Which dog?</legend>
            <div className="quick">{dogs.map((x) => <button key={x.name} type="button" className="chip" aria-pressed={dog === x.name} onClick={() => setDog(x.name)}>{x.name}</button>)}</div>
          </fieldset>
        )}
        <Chips legend="What do you want to work on?" hint={`(up to ${TOPICS_MAX})`} all={topics} picked={picked} max={TOPICS_MAX} onChange={setPicked} />
        <div className="field">
          <label htmlFor={id}>What&rsquo;s going on? <span className="opt">(optional)</span></label>
          <textarea id={id} rows={4} maxLength={ASK_MAX} value={ask} aria-describedby={`${id}-h`} onChange={(e) => setAsk(e.target.value)} />
          <p id={`${id}-h`} className="hint">What {dogs.length === 1 ? dogs[0].name : "your dog"} does, when it happens, and what you&rsquo;ve tried.</p>
        </div>
        <When days={days} times={times} onDays={setDays} onTimes={setTimes} />
        <button className="btn-red" disabled={act.busy}>{act.busy ? "Sending…" : "Ask for a session"}</button>
      </form>
    </section>
  );
}
