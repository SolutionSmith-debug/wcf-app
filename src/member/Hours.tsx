import { useEffect, useId, useState, type FormEvent } from "react";
import { FirstRows } from "../components/FirstRows";
import { CertificatePicker } from "../components/volunteers/CertificatePicker";
import { WorkFields, emptyWork, readWork, type WorkDraft } from "../components/volunteers/WorkFields";
import { ApiError } from "../lib/api";
import { CONTACT_EMAIL } from "../legal/links";
import { ENTRY_TEXT, WAITING_MAX, hoursWereSent, sayHours, totalHours, type EntryProblem, type MyHours } from "../lib/volunteer-hours";
import { memberError } from "./api";
import { PoliciesCheck } from "./Events";
import type { HoursSource } from "./hours-api";
import { Message, fullDate, useAction, useMemberRead } from "./parts";
import "../styles/volunteer-hours.css";

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export function hoursError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code in ENTRY_TEXT) return ENTRY_TEXT[e.code as EntryProblem];
    switch (e.code) {
      case "duplicate": return "You already sent these same hours. If you did the same work twice that day, add the hours together.";
      case "too_many": return `You have ${WAITING_MAX} entries waiting. Send more once WCF has looked at those.`;
      case "gone": return "WCF has already looked at those hours, so they can't be taken back here. Reload the page to see them.";
      case "no_hours": return "There are no approved hours in those dates.";
      case "bad_link": case "link_ended": return "This link doesn't work any more. Ask WCF for a new one.";
    }
  }
  return memberError(e);
}

/** A volunteer's hours: tell WCF about work outside an event, see what's approved, and download the certificate. */
export function HoursBook({ from, onEnd }: { from: HoursSource; onEnd: (why: string) => void }) {
  const r = useMemberRead(from.read, onEnd);
  const [h, setH] = useState<MyHours | null>(null);
  useEffect(() => { if (r.data) setH(r.data); }, [r.data]);
  if (r.problem) return <p className="error" role="alert">We can&rsquo;t show your hours right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>;
  if (!h) return <p className="empty">Loading your hours…</p>;
  return (
    <>
      <LogWork h={h} from={from} onSaved={setH} />
      <Approved h={h} from={from} />
    </>
  );
}

function LogWork({ h, from, onSaved }: { h: MyHours; from: HoursSource; onSaved: (h: MyHours) => void }) {
  const [v, setV] = useState<WorkDraft>(() => emptyWork(h.today));
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const [agree, setAgree] = useState(false);
  const act = useAction(hoursError), undo = useAction(hoursError);
  const id = useId();
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const e = readWork(v);
    setProblem(typeof e === "string" ? e : null);
    if (typeof e === "string") return act.setMsg({ ok: false, text: ENTRY_TEXT[e] });
    if (!h.agreed && !agree) return act.setMsg({ ok: false, text: "Please read WCF's volunteer policies and check the box first." });
    undo.setMsg(null);
    void act.run(async () => {
      onSaved(await from.send(e, !h.agreed).catch(async (x: unknown) => {
        // No answer, or a broken one: Salesforce may have kept the hours all the same. So they are read again, and hours
        // that are waiting now were sent.
        const now = !(x instanceof ApiError) || x.status >= 500 ? await from.read().catch(() => null) : null;
        if (now && hoursWereSent(h, now, e)) return now;
        throw x;
      }));
      setV(emptyWork(h.today));
    }, `Thank you. ${sayHours(e.hours)} sent to WCF for approval.`);
  };
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Log your hours</h2></div>
      <p>For help you gave outside an event, like marketing from home or a project at your office. WCF looks at each entry before it counts. Hours at an event are added by WCF.</p>
      <form onSubmit={submit} noValidate>
        <WorkFields value={v} today={h.today} problem={problem} onChange={(x) => { setV(x); setProblem(null); }} you />
        {!h.agreed && <div className="policies"><PoliciesCheck checked={agree} onChange={setAgree} /></div>}
        <p className="form-actions"><button type="submit" className="btn-red" disabled={act.busy}>{act.busy ? "Sending…" : "Send to WCF"}</button></p>
      </form>
      <Message msg={act.msg} />
      {h.waiting.length > 0 && (
        <>
          <h3>Waiting for WCF</h3>
          <ul className="hours-list">
            {h.waiting.map((w) => (
              <li key={w.ref}>
                <span>{w.kind}<span className="row-meta">{fullDate(w.day)}. {w.details}</span>
                  <button type="button" className="link-btn" disabled={undo.busy} onClick={() => { act.setMsg(null); void undo.run(async () => onSaved(await from.undo(w.ref)), "Those hours are taken back."); }}>Take back<span className="sr-only"> {sayHours(w.hours)} on {fullDate(w.day)}</span></button>
                </span>
                <span>{sayHours(w.hours)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Message msg={undo.msg} />
      {h.declined.length > 0 && (
        <>
          <h3>Not counted</h3>
          <p>WCF couldn&rsquo;t count these hours. Questions? Email <Mail />.</p>
          <ul className="hours-list">
            {h.declined.map((w, i) => <li key={i}><span>{w.kind}<span className="row-meta">{fullDate(w.day)}. {w.details}</span></span><span>{sayHours(w.hours)}</span></li>)}
          </ul>
        </>
      )}
    </section>
  );
}

function Approved({ h, from }: { h: MyHours; from: HoursSource }) {
  const act = useAction(hoursError);
  const id = useId();
  const year = h.today.slice(0, 4), total = totalHours(h.approved), now = totalHours(h.approved.filter((a) => a.day?.startsWith(year)));
  const newest = [...h.approved].sort((a, b) => (b.day ?? "").localeCompare(a.day ?? ""));
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Your approved hours</h2></div>
      {total === 0 ? <p>None yet. Once WCF approves your hours they show here, with a certificate you can give to your employer.</p> : (
        <>
          <p className="lede">{sayHours(total)}</p>
          <p className="lede-sub">Thank you.{now !== total && ` ${sayHours(now)} this year.`}</p>
          <FirstRows rows={newest} what="entries">
            {(shown) => (
              <ul className="hours-list">
                {shown.map((a, i) => <li key={i}><span>{a.kind ?? a.event ?? "Volunteering"}{(a.day || a.details) && <span className="row-meta">{[fullDate(a.day), a.details].filter(Boolean).join(". ")}</span>}</span><span>{sayHours(a.hours)}</span></li>)}
              </ul>
            )}
          </FirstRows>
          <h3>Certificate of service hours</h3>
          <p>A PDF with your name, your total hours and what you did, for you or your employer.</p>
          <CertificatePicker approved={h.approved} today={h.today} href={from.href} busy={act.busy} onGet={from.save && ((p) => void act.run(() => from.save!(p)))} />
          <Message msg={act.msg} />
        </>
      )}
      <p className="hint">Something missing or wrong? Email <Mail />.</p>
    </section>
  );
}
