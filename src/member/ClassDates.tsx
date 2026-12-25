import "../styles/classes.css";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { MAX_MONTHS_AHEAD, datesPanel, datesProblem, monthsOn, type ClassDates } from "../lib/class-dates";
import { missWords } from "../lib/class-plan";
import { ApiError } from "../lib/api";
import { fullDays, longDay, todayEt } from "../lib/format";
import { CONTACT_EMAIL } from "../legal/links";
import { useAtHash } from "../lib/useAtHash";
import { memberApi, memberError } from "./api";
import { Message, useMemberRead } from "./parts";

/**
 * On My class (Seth and A.J., Dec 23 2026: "they can opt in for a date range to begin the resiliency program"): the dates a
 * member can start, the place held for them, and giving up a place before class starts. Nothing at all when there is
 * nothing to pick, and never why. onMoved: their class changed, so the page reads it again.
 */
export function ClassDatesPanel({ onEnd, onMoved }: { onEnd: (why: string) => void; onMoved: () => void }) {
  const r = useMemberRead(memberApi.classDates, onEnd);
  const [d, setD] = useState<ClassDates | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(r.data), [r.data]);
  useAtHash(d !== null && location.hash === "#dates-h");
  const run = useCallback(async (work: () => Promise<ClassDates>, done: string, moved = false) => {
    setBusy(true);
    setMsg(null);
    try {
      setD(await work());
      setMsg({ ok: true, text: done });
      if (moved) onMoved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      if (e instanceof ApiError && e.code === "class_changed") r.retry();
      setMsg({ ok: false, text: memberError(e) });
    } finally {
      setBusy(false);
    }
  }, [onEnd, onMoved, r]);
  if (!d || d.state === "none") return null;
  const rule = d.rule && <p className="hint after">If you miss {missWords(d.rule)} and don&rsquo;t make them up, your place moves to the next class, so you can take the whole course.</p>;
  if (!datesPanel(d)) return rule || null;
  return (
    <section className="panel" aria-labelledby="dates-h">
      <div className="panel-head"><h2 id="dates-h">{d.state === "offered" ? "A place is held for you" : d.state === "booked" ? "Your place" : "When can you start?"}</h2></div>
      <Message msg={msg} />
      {d.state === "offered" && d.start && <Held key={d.start} d={d} start={d.start} busy={busy} run={run} />}
      {d.state === "booked" && d.start && <Booked key={d.start} d={d} start={d.start} busy={busy} run={run} />}
      {d.state !== "booked" && <Picker key={`${d.from}${d.to}`} d={d} busy={busy} run={run} />}
      {rule}
    </section>
  );
}

type Run = (work: () => Promise<ClassDates>, done: string, moved?: boolean) => Promise<void>;
const Class = ({ start, dayTime }: { start: string; dayTime: string | null }) => <p>The class starts <strong>{longDay(start, true)}</strong>{dayTime ? <> and meets once a week, <strong>{dayTime}</strong>, on Zoom.</> : "."}</p>;

function Held({ d, start, busy, run }: { d: ClassDates; start: string; busy: boolean; run: Run }) {
  return (
    <>
      <Class start={start} dayTime={d.dayTime} />
      <p>Can you make it each week?</p>
      <div className="cd-acts">
        <button type="button" className="btn-red" disabled={busy} onClick={() => void run(() => memberApi.answerClass(start, true), "You're in. We'll email you what to expect next.", true)}>Yes, I&rsquo;ll be there</button>
        <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => memberApi.answerClass(start, false), "Thanks for telling us. You keep your place in line for a later class. Pick the dates that work for you below.")}>No, a later class</button>
      </div>
    </>
  );
}

function Booked({ d, start, busy, run }: { d: ClassDates; start: string; busy: boolean; run: Run }) {
  const [sure, setSure] = useState(false);
  return (
    <>
      <Class start={start} dayTime={d.dayTime} />
      {sure ? (
        <div role="group" aria-label="Give up your place">
          <p role="alert">Give up your place in this class? You keep your place in line, and we&rsquo;ll hold a place for you in a later one.</p>
          <div className="cd-acts">
            <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => memberApi.leaveClass(start), "Done. You keep your place in line for a later class.", true)}>Yes, move me to a later class</button>
            <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep my place</button>
          </div>
        </div>
      ) : <p><button type="button" className="link-btn" onClick={() => setSure(true)}>I can&rsquo;t make this class</button></p>}
    </>
  );
}

function Picker({ d, busy, run }: { d: ClassDates; busy: boolean; run: Run }) {
  const id = useId(), today = todayEt(), max = monthsOn(today, MAX_MONTHS_AHEAD);
  const offered = d.state === "offered";
  const [open, setOpen] = useState(!offered && !d.from);
  const [from, setFrom] = useState(d.from ?? ""), [to, setTo] = useState(d.to ?? "");
  const [gap, setGap] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const p = datesProblem(from, to, today);
    setGap(p);
    if (!p) void run(() => memberApi.pickDates(from, to), "Saved. We'll hold a place for you in a class that starts between those days.");
  };
  if (offered) return null;
  return (
    <>
      {!open ? (
        <p>You can start a class <strong>{fullDays(d.from!, d.to)}</strong>. <button type="button" className="link-btn" onClick={() => setOpen(true)}>Change my dates</button></p>
      ) : (
        <>
          <p>{d.from ? "Pick new dates below." : "Right now you're down for any class. If only some dates work, tell us here."} We&rsquo;ll hold a place for you in a class that starts between them.</p>
          {d.classes.length > 0 && <><p id={`${id}-c`}>Classes being planned:</p><ul className="cd-starts" aria-labelledby={`${id}-c`}>{d.classes.map((c) => <li key={c.start}>{longDay(c.start, true)}{c.dayTime ? `, ${c.dayTime}` : ""}</li>)}</ul></>}
          <form noValidate onSubmit={save}>
            <div className="cd-dates">
              <div className="field"><label htmlFor={`${id}-f`}>First day you can start</label><input id={`${id}-f`} type="date" value={from} min={today} max={max} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="field"><label htmlFor={`${id}-t`}>Last day you can start</label><input id={`${id}-t`} type="date" value={to} min={from || today} max={max} onChange={(e) => setTo(e.target.value)} /></div>
            </div>
            {gap && <p className="error" role="alert">{gap}</p>}
            <div className="cd-acts">
              <button type="submit" className="btn-red" disabled={busy}>Save my dates</button>
              {d.from && <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => memberApi.pickDates(null, null), "Saved. Any class works for you.")}>Any time works</button>}
            </div>
          </form>
        </>
      )}
      {d.state === "early" && <p className="hint after">Your starting check-in comes first. Your dates are kept until then.</p>}
      <p className="hint after">A date you pick isn&rsquo;t a booking. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
