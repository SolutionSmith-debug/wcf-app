import { Filter } from "../components/Filter";
import "../styles/run-class.css";
import { useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import type { AttendanceSession } from "../lib/attendance-types";
import { longDay, shortDate } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { canStart, easternTime, meetingNumber, nextNight, type ClassNight, type RunClass, type ZoomNeed } from "../lib/run-class";
import { peopleHref } from "../lib/class-people";
import { useMyTrack } from "../lib/my-track";
import { runApi, runErrorText } from "../lib/run-class-api";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { BattleBuddies } from "../components/BattleBuddies";
import { ClassRecordsDue } from "../components/ClassRecordParts";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { SlideShowButton } from "../components/SlideShowButton";

const NEEDS: Record<ZoomNeed, string> = {
  dates: "all seven class dates", weekday: "the seven dates on the same weekday", time: "a start time", length: "how long each class lasts",
};
const briefHref = (cohort: string, week: number) => `/resiliency/brief?cohort=${encodeURIComponent(cohort)}&week=${week}`;
const slidesHref = (week: number) => `/resiliency/slides?week=${week}`;

/**
 * Run a class (Seth, Dec 23 2026: the instructor who holds the meetings "can quickly and easily set up the Zoom, edit
 * their uploaded slides for each week, all that"). Tonight on top, then Zoom, battle buddies and the seven weeks.
 */
export function RunClassPage({ cohort }: { cohort: string | null }) {
  const { data: d, err, reload, retry } = useData(() => runApi.board(cohort), cohort ?? "", { keep: true, text: runErrorText });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  const c = d?.cohort ?? null, next = d && nextNight(d, now);
  return (
    <>
      <div className="page-head">
        <h1>Run a class</h1>
        <p className="fresh">Zoom, battle buddies, the slides for each week, and what&rsquo;s left to do after class.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && d.classes.length > 1 && (
        <Filter label="Class">
          {d.classes.map((k) => <button key={k.id} type="button" className="chip" aria-pressed={c?.id === k.id} onClick={() => navigate(`/resiliency/run?cohort=${k.id}`)}>{k.name}</button>)}
        </Filter>
      )}
      {d && !c && <div className="panel"><p className="empty">No class is planned or running right now. The slides for each week are below, ready for the next one.</p></div>}
      {d && c && <Tonight key={`t${c.id}`} d={d} id={c.id} night={next} now={now} />}
      {d && c && <ClassRecordsDue key={`r${c.id}`} cohort={c.id} />}
      {d && c && <ZoomForClass key={`z${c.id}`} d={d} id={c.id} reload={reload} />}
      {d && c && <BattleBuddies key={`b${c.id}`} cohort={c.id} />}
      {d && <Weeks key={`w${c?.id}`} d={d} next={next} />}
    </>
  );
}

function Tonight({ d, id, night, now }: { d: RunClass; id: string; night: ClassNight | null; now: number }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [link, setLink] = useState<string | null>(null);
  if (!night) return <section className="panel run-tonight" aria-labelledby="rc-next"><h2 id="rc-next">{d.cohort!.name}</h2><p>{d.nights.some((n) => n.date) ? "All seven classes are over. What's left to do after class is below." : "This class has no dates yet. Whoever plans classes adds them under Set up a class."}</p></section>;
  const deck = d.decks[night.week - 1], open = canStart(night, now), tonight = night.date === d.today, inApp = !!d.callOpen && open && !!d.zoom.meeting;
  const start = async () => {
    // The window has to open on the click itself, or the browser blocks it; its address comes a moment later.
    const w = window.open("", "_blank");
    setBusy(true);
    setErr(null);
    setLink(null);
    try {
      const { url } = await runApi.start(id);
      if (w) { w.opener = null; w.location.replace(url); } else setLink(url);
    } catch (e) {
      w?.close();
      setErr(runErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel run-tonight" aria-labelledby="rc-next">
      <p className="run-when">{tonight ? "Tonight" : "Next class"}</p>
      <h2 id="rc-next">Week {night.week}{deck.title && `: ${deck.title}`}</h2>
      <p>{[longDay(night.date), easternTime(night.at)].filter(Boolean).join(", ")}{d.cohort!.minutes && night.at ? ` (${d.cohort!.minutes} minutes)` : ""}</p>
      <p className="form-actions">
        {inApp && <a className="btn-red" href={`/resiliency/present?week=${night.week}&call=${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">Start the class here, beside the slides<span className="sr-only"> (opens a new tab)</span></a>}
        <button type="button" className={inApp ? "btn-line" : "btn-red"} disabled={!open || !d.zoom.meeting || busy} aria-describedby="rc-start-h" onClick={() => void start()}>{busy ? "Opening Zoom…" : inApp ? "Start it in the Zoom app instead" : "Start the class on Zoom"}</button>
        {deck.slides > 0 ? <SlideShowButton week={night.week} label={`Present the Week ${night.week} slides`} /> : <a className="btn-line" href={slidesHref(night.week)} onClick={onLink}>Add the Week {night.week} slides</a>}
        <a className="btn-line" href={briefHref(id, night.week)} onClick={onLink}>Time the Mission Brief</a>
        <a className="btn-line" href={peopleHref(id)} onClick={onLink}>See who&rsquo;s in the class</a>
        <a className="btn-line" href={`/workbook?tab=prompts&side=class&n=${night.week}`} onClick={onLink}>See the Week {night.week} workbook</a>
      </p>
      <p className="hint" id="rc-start-h">
        {!d.zoom.meeting ? "Zoom isn't set up for this class yet. See the next section."
          : !night.opens ? "This class has no start time yet."
          : inApp ? "Both open the same meeting with you as the host. Use one of them, not both."
          : open ? "Opens the meeting with you as the host. If Zoom asks you to sign in instead, use WCF's class host account or call the office."
          : `Opens at ${easternTime(night.opens)}${tonight ? "" : ` on ${longDay(night.date)}`}, two hours before class.`}
      </p>
      {link && <p role="status">Your browser blocked the new window. <a className="go" href={link} target="_blank" rel="noreferrer">Open the meeting here</a></p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

/** Where a class's Zoom stands. Set up a class shows it too (here), above what it needs. */
export function ZoomForClass({ d, id, reload, here }: { d: RunClass; id: string; reload: () => void; here?: boolean }) {
  const z = d.zoom, left = Math.max(0, z.people - z.linked), finished = d.cohort!.status === "Completed";
  const [asked, setAsked] = useState(false), [waiting, setWaiting] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const done = !!z.meeting && left === 0;
  // Salesforce does this in the background, so look again a few times.
  useEffect(() => {
    if (!waiting || done) return;
    const t = window.setTimeout(() => { reload(); setWaiting((n) => (n >= 8 ? 0 : n + 1)); }, 8_000);
    return () => window.clearTimeout(t);
  }, [waiting, done, reload]);
  const go = async () => {
    setBusy(true);
    setErr(null);
    // "busy" is an earlier press that hasn't finished, theirs or a colleague's: the same wait, not something that went wrong.
    try { await runApi.zoom(id).catch((e: unknown) => { if (!(e instanceof ApiError && e.code === "busy")) throw e; }); setAsked(false); setWaiting(1); reload(); }
    catch (e) { setErr(runErrorText(e)); } finally { setBusy(false); }
  };
  const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
  return (
    <Section id="zoom" title="Zoom for this class">
      <dl className="facts">
        <div><dt>Meeting</dt><dd>{z.meeting ? meetingNumber(z.meeting) : "Not set up yet"}</dd></div>
        <div><dt>When</dt><dd>{d.cohort!.dayTime ?? (easternTime(d.nights[0].at) || "No time set")}</dd></div>
        <div><dt>Have their own link</dt><dd>{z.people ? `${z.linked} of ${z.people}` : "Nobody enrolled yet"}</dd></div>
      </dl>
      {done && <p className="hint">One meeting covers all seven weeks. Anyone added to the class later gets a link of their own.</p>}
      {z.needs.length > 0 && !z.meeting && <p>Before Zoom can be set up, the class needs {z.needs.map((n) => NEEDS[n]).join(", ").replace(/, ([^,]*)$/, " and $1")}. {here ? "" : "Whoever plans classes adds that under Set up a class."}</p>}
      {waiting > 0 && !done && <p role="status">Setting it up. This usually takes a minute or two, and this page updates by itself.</p>}
      {!done && !finished && !waiting && (z.meeting || z.needs.length === 0) && !asked && (
        <button type="button" className="btn-line" onClick={() => setAsked(true)}>{z.meeting ? `Send ${people(left)} a Zoom link` : "Set up Zoom"}</button>
      )}
      {asked && !done && (
        <div className="run-ask" role="group" aria-label="Before you set up Zoom">
          <p>{z.meeting ? "" : "This makes one Zoom meeting for all seven weeks. "}{left ? <>Zoom then <strong>emails {people(left)}</strong> in this class their own link right away.</> : "Nobody is enrolled yet, so nobody is emailed."}</p>
          <p className="form-actions">
            <button type="button" className="btn-red" disabled={busy} onClick={() => void go()}>{busy ? "Working…" : z.meeting ? "Send the links" : "Set it up"}</button>
            <button type="button" className="btn-line" onClick={() => setAsked(false)}>Not now</button>
          </p>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <Said text={waiting > 0 && done ? (z.people ? "Zoom is ready, and everyone in the class has their own link." : "Zoom is ready.") : null} />
    </Section>
  );
}

const RECORDING: Record<string, string> = { waiting: "Recording waiting to be approved", approved: "Recording approved", sent: "Make-up links sent" };

function Weeks({ d, next }: { d: RunClass; next: ClassNight | null }) {
  // Approving recordings and the weekly checks are other roles' work: someone who only runs classes gets no link to them.
  const others = useMyTrack().track !== "facilitator";
  const [nights, setNights] = useState<AttendanceSession[]>([]);
  const id = d.cohort?.id ?? null, over = d.nights.some((n) => n.date && n.date < d.today);
  useEffect(() => {
    if (!id || !over) return;
    let live = true;
    // Attendance has its own access rule: without it, the weeks simply don't show who came.
    api.attendance(id).then((a) => live && setNights(a.sessions)).catch(() => undefined);
    return () => { live = false; };
  }, [id, over]);
  const at = id && encodeURIComponent(id);
  return (
    <Section id="weeks" title="The seven weeks" hint="Every class uses the same slides, so a change to a week shows up for all of them.">
      <ul className="rows run-weeks">
        {d.nights.map((n) => {
          const deck = d.decks[n.week - 1], a = nights.find((x) => x.week === n.week), past = !!n.date && n.date < d.today, now = next?.week === n.week;
          return (
            <li key={n.week} className={now ? "run-now" : undefined}>
              <div className="run-week">
                <h3>Week {n.week}{now && <span className="tag">{n.date === d.today ? "Tonight" : "Next"}</span>}</h3>
                <p>{deck.title || <span className="muted">No slides yet</span>}</p>
                <p className="row-meta">{[n.date && `${past ? "Held " : ""}${shortDate(n.date)}`, deck.slides > 0 && `${deck.slides} ${deck.slides === 1 ? "slide" : "slides"}`, deck.savedOn && `changed ${shortDate(deck.savedOn)}`].filter(Boolean).join(" · ")}</p>
                {past && at && (
                  <p className="run-after">
                    {a?.recorded && <span>{a.present + a.partial} came, {a.absent} missed</span>}
                    {others && a?.recording && RECORDING[a.recording] && <a className="link-btn" href={`/resiliency?cohort=${at}#attendance`} onClick={onLink}>{RECORDING[a.recording]}</a>}
                    <a className="link-btn" href={`/resiliency/notes?cohort=${at}`} onClick={onLink}>Class notes<span className="sr-only"> for week {n.week}</span></a>
                    {others && <a className="link-btn" href={`/weekly-checks?tab=scores&cohort=${at}&week=${n.week}`} onClick={onLink}>Weekly check<span className="sr-only"> for week {n.week}</span></a>}
                    <a className="link-btn" href={`/workbook?tab=notes&side=class&n=${n.week}`} onClick={onLink}>Workbook answers<span className="sr-only"> for week {n.week}</span></a>
                  </p>
                )}
              </div>
              <span className="run-acts">
                <a className="btn-line" href={slidesHref(n.week)} onClick={onLink}>{deck.slides ? "Edit slides" : "Add slides"}<span className="sr-only"> for week {n.week}</span></a>
                {deck.slides > 0 && <SlideShowButton week={n.week} />}
                {id && <a className="btn-line" href={briefHref(id, n.week)} onClick={onLink}>Mission Brief<span className="sr-only"> for week {n.week}</span></a>}
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
