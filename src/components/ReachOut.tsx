import "../styles/reach.css";
import { useEffect, useId, useRef, useState } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError, api, errorText } from "../lib/api";
import { CALL_NOTE_MAX, CALL_RESULTS, REACH_MAX, REACH_STARTER, privateWords, type CallResult, type ReachSent, type ReachStop, type ReachWay, type ReachWays } from "../lib/reach";
import type { Trying } from "../lib/trying";
import type { WorkItem } from "../lib/types";
import { useReachWays } from "../lib/useReach";
import { OutreachForm, TimeAfterOutreach, useRecordOutreach } from "./RecordOutreach";
import { TryingLine } from "./TryingLine";
import { HandToVolunteer } from "./HandToVolunteer";
import { useMyTrack } from "../lib/my-track";
import { namesOutreach } from "../lib/tracks";
import { canHand } from "../lib/volunteer-outreach";

/** One open follow-up, as every list has it. */
export interface ReachTo { id: string; reason: string; name: string; phone: string | null; email: string | null; trying?: Trying | null;
  /** The outreach volunteer who has it now, by name. */
  withVolunteer?: string | null }

/**
 * Reaching someone from where staff see them (Seth, Dec 23 2026): their number and address, a message sent from here, and one tap for how
 * a call went. Sending or a missed call is logged as a try and leaves the follow-up open. "Reached them" opens the usual form, which can close it.
 * onReached: the page already has that form, so it opens there. onTried: something was logged; it gets the follow-up as it now stands, when Salesforce said. contact = false where the page shows the number and address itself.
 */
export function ReachOut({ to, contact = true, onReached, onTried }: { to: ReachTo; contact?: boolean; onReached?: () => void; onTried?: (item: WorkItem | null) => void }) {
  const [step, setStep] = useState<"message" | "call" | "record" | "hand" | null>(null);
  const [done, setDone] = useState<{ text: string; time: boolean } | null>(null);
  // Handed over or taken back from here: a list keeps the row it was given, so this row says who has it now.
  const [moved, setMoved] = useState<{ was: string | null; now: string | null } | null>(null);
  const has = to.withVolunteer ?? null, holder = moved && moved.was === has ? moved.now : has;
  const msg = useRef<HTMLParagraphElement>(null);
  const rec = useRecordOutreach(to.id, () => { setStep(null); onTried?.(null); });
  // The box that had the focus is gone once it's sent, so the focus goes to what happened.
  useEffect(() => { if (done) msg.current?.focus(); }, [done]);
  const mayHand = namesOutreach(useMyTrack()) && canHand(to.reason);
  const flip = (s: "message" | "call" | "hand") => { setDone(null); setStep(step === s ? null : s); };
  const tried = (said: string, item: WorkItem | null) => { setStep(null); setDone({ text: said, time: true }); onTried?.(item); };
  const reached = () => { if (onReached) { setStep(null); onReached(); } else setStep("record"); };

  return (
    <div className="reach">
      {to.trying && !rec.saved && <TryingLine id={to.id} name={to.name} trying={to.trying} onChanged={onTried} />}
      {holder && !rec.saved && <p className="reach-with"><strong>{holder}</strong>, an outreach volunteer, has this one.</p>}
      <div className="reach-line">
        {contact && !to.phone && !to.email && <span className="row-meta">No phone or email on file</span>}
        {/* Tapping the number starts the call on their phone, so the question about it is ready when they come back. */}
        {contact && to.phone && <a className="link-btn" href={`tel:${to.phone.replace(/[^\d+]/g, "")}`} onClick={() => { setDone(null); setStep("call"); }}><span className="sr-only">Call {to.name}, </span>{to.phone}</a>}
        {contact && to.email && <a className="link-btn" href={`mailto:${to.email}`} onClick={(e) => { e.preventDefault(); setDone(null); setStep("message"); }}><span className="sr-only">Write to {to.name}, </span>{to.email}</a>}
        {!rec.saved && (
          <span className="reach-do">
            <button type="button" className="btn-line" aria-expanded={step === "message"} onClick={() => flip("message")}>{step === "message" ? "Close" : "Message"}<span className="sr-only"> {to.name}</span></button>
            {to.phone && <button type="button" className="btn-line" aria-expanded={step === "call"} onClick={() => flip("call")}>{step === "call" ? "Close" : "Log a call"}<span className="sr-only"> with {to.name}</span></button>}
            {mayHand && <button type="button" className="btn-line" aria-expanded={step === "hand"} onClick={() => flip("hand")}>{step === "hand" ? "Close" : holder ? "Who has it" : "Hand to a volunteer"}<span className="sr-only">: {to.name}</span></button>}
          </span>
        )}
      </div>
      {step === "message" && <MessageBox to={to} onSent={(s) => tried(sentWords(s, to.name), s.item)} />}
      {step === "call" && <CallBox to={to} onReached={reached} onLogged={tried} />}
      {step === "hand" && <HandToVolunteer id={to.id} name={to.name} onDone={(said, now) => { setMoved({ was: has, now }); setStep(null); setDone({ text: said, time: false }); onTried?.(null); }} />}
      {step === "record" && <OutreachForm id={to.id} reason={to.reason} busy={rec.busy} onSave={rec.save} start="Contacted" />}
      {done && <><p ref={msg} tabIndex={-1} className="ok" role="status">{done.text}</p>{done.time && <TimeAfterOutreach outreachId={to.id} />}</>}
      {rec.result}
    </div>
  );
}

const STAYS = "This follow-up stays open until you record that you reached them.";
function sentWords(s: ReachSent, name: string): string {
  const log = s.logged ? "It's logged." : "It couldn't be added to the history, so please note it yourself.";
  if (s.way === "app") {
    const n = s.notice === "sent" ? " An email tells them it's there." : s.notice === "held" ? " Real email is switched off here, so they get no email about it." : s.notice === "none" ? " No email about it went out, so they see it when they next sign in." : "";
    return `Sent to ${name} in the app.${n} ${log} ${STAYS}`;
  }
  return s.state === "held" ? `Not delivered: real email is switched off here. ${log} ${STAYS}` : `Email sent to ${name}. ${log} ${STAYS}`;
}

const STOPS: Record<ReachStop, string> = {
  do_not_contact: "They're marked do not contact in Salesforce.",
  email_opt_out: "They asked not to get email from WCF.",
  no_email: "There's no email address on file.",
  no_account: "They don't have an app account.",
};

function MessageBox({ to, onSent }: { to: ReachTo; onSent: (s: ReachSent) => void }) {
  const { ways, err, retry } = useReachWays(to.id, true);
  if (err) return <p className="error" role="alert">{errorText(err)} <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  if (!ways) return <p className="empty" role="status">Loading…</p>;
  if (ways.stop) return <p className="notice-plain">{STOPS.do_not_contact} Nothing can be sent to them from here.</p>;
  if (ways.emailStop && ways.appStop) return <p className="notice-plain">{STOPS[ways.emailStop]} {STOPS[ways.appStop]} {to.phone && !ways.doNotCall ? "Try calling them." : ""}</p>;
  return <Compose to={to} ways={ways} onSent={onSent} />;
}

function Compose({ to, ways, onSent }: { to: ReachTo; ways: ReachWays; onSent: (s: ReachSent) => void }) {
  const uid = useId();
  const [way, setWay] = useState<ReachWay>(ways.emailStop ? "app" : "email");
  const [text, setText] = useState(REACH_STARTER);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  const hidden = way === "email" && ways.sensitive ? privateWords(text) : [];
  const change = (work: () => void) => { work(); setErr(null); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !text.trim() || hidden.length > 0) return;
    setBusy(true);
    setErr(null);
    try {
      onSent(await api.reachMessage(to.id, way, text));
    } catch (x) {
      setErr(x instanceof ApiError && x.code === "email_failed" ? "The email didn't go out, and nothing was logged. Try again in a few minutes. If it fails again, check the address or call them." : errorText(x));
      setBusy(false);
    }
  };
  const choice = (w: ReachWay, label: string, stop: ReachStop | null) => (
    <label className={way === w ? "on" : stop ? "off" : ""}>
      <input type="radio" name={`${uid}-way`} checked={way === w} disabled={stop !== null} onChange={() => change(() => setWay(w))} />{label}
    </label>
  );
  return (
    <form className="update reach-form" onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy}>
        <legend>Message {to.name}</legend>
        <div className="radios" role="radiogroup" aria-label="How to send it">
          {choice("email", "Email", ways.emailStop)}
          {choice("app", "In the WCF app", ways.appStop)}
        </div>
        {(ways.emailStop ?? ways.appStop) && <p className="hint">{STOPS[(ways.emailStop ?? ways.appStop)!]}</p>}
        <label className="note">
          Message
          <textarea ref={box} value={text} maxLength={REACH_MAX} rows={5} aria-describedby={`${uid}-h`} aria-invalid={hidden.length > 0} onChange={(e) => change(() => setText(e.target.value))} />
        </label>
        <p className="hint" id={`${uid}-h`}>
          {way === "email"
            ? <>It opens with &ldquo;Hello{ways.firstName ? ` ${ways.firstName}` : ""},&rdquo; and is signed Warriors Choice Foundation. Answers go to {CONTACT_EMAIL}.{ways.sensitive && " Someone else may see their email, so leave out results, scores and the program's name."}</>
            : "They read it after signing in. It comes from Warriors Choice Foundation, without your name. They also get an email that says only that there's a message."}
        </p>
        {hidden.length > 0 && <p className="field-error" role="alert">Take this out before sending by email: {hidden.join(", ")}.</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <button type="submit" className="btn-red" disabled={busy || !text.trim() || hidden.length > 0}>{busy ? "Sending…" : "Send and log it"}</button>
      </fieldset>
    </form>
  );
}

/** "How did the call go?" One tap for each answer. A note first, if there's something to say. */
function CallBox({ to, onReached, onLogged }: { to: ReachTo; onReached: () => void; onLogged: (said: string, item: WorkItem) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const log = async (result: CallResult) => {
    setBusy(true);
    setErr(null);
    try {
      const { item } = await api.reachCall(to.id, result, note);
      onLogged(`Logged: ${CALL_RESULTS.find((r) => r.value === result)!.label.toLowerCase()}. ${STAYS}`, item);
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };
  return (
    <div className="update reach-form">
      <fieldset disabled={busy}>
        <legend>How did the call go?</legend>
        <label className="note">
          Note for a missed call (optional)
          <input type="text" value={note} maxLength={CALL_NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="reach-do">
          <button type="button" className="btn-line" onClick={onReached}>Reached them</button>
          {CALL_RESULTS.map((r) => <button key={r.value} type="button" className="btn-line" onClick={() => void log(r.value)}>{r.label}</button>)}
        </div>
        <p className="hint">A voicemail or no answer is logged and the follow-up stays open.</p>
        {err && <p className="error" role="alert">{err}</p>}
      </fieldset>
    </div>
  );
}
