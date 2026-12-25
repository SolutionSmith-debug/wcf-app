import "../styles/doctor.css";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError, api, errorText } from "../lib/api";
import { DOCTOR_CALLS, DOCTOR_LIMITS, DOCTOR_NOTE_MAX, DOCTOR_STATES, DOCTOR_TEXT_MAX, doctorStarter, type Doctor, type DoctorCall, type DoctorPanelData } from "../lib/doctor";
import { ago, shortDate } from "../lib/format";

/** What went wrong, in the doctor's terms: the shared words speak of a follow-up or the person. */
function doctorError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "need_who": return "Type the doctor's name or the clinic.";
      case "need_way": return "Add a phone number or an email address.";
      case "bad_phone": return "Check the phone number. Use digits, like (555) 010-0123.";
      case "bad_email": return "Check the email address.";
      case "no_email": return "There's no email address for this doctor now. Refresh the page.";
      case "no_doctor": return "Someone took this doctor off just now. Refresh the page.";
      case "email_failed": return "The email didn't go out, and nothing was logged. Check the address and try again.";
      case "do_not_contact": return "This person is marked do not contact in Salesforce, so nothing was sent.";
      case "too_many": return "This doctor has had five emails about this person in the past day, so nothing was sent. Try again tomorrow.";
      case "unsure": return "This may already have gone out, so it wasn't sent again. Refresh the page and look under Emails and calls first.";
    }
  }
  return errorText(e);
}

type Step = "edit" | "email" | "call";

/**
 * Their primary care doctor (Seth, Dec 24 2026): the details, and an email or a call from here, each one logged.
 * offer: they are in the Resiliency program, so an empty panel offers to add one. Anyone else sees it only once there is something in it.
 */
export function DoctorPanel({ personId, offer }: { personId: string; offer: boolean }) {
  const [data, setData] = useState<DoctorPanelData | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const [step, setStep] = useState<Step | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const msg = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let live = true;
    setErr(null);
    api.doctor(personId).then((d) => { if (live) setData(d); }).catch((e: unknown) => { if (live) setErr(e); });
    return () => { live = false; };
  }, [personId, tries]);
  // The form that had the focus is gone once it's saved, so the focus goes to what happened.
  useEffect(() => { if (said) msg.current?.focus(); }, [said]);

  // On another track, or their own record: not theirs to see, so nothing is said about it.
  if (err instanceof ApiError && (err.code === "forbidden" || err.code === "own_record")) return null;
  if (!data && !err) return null;
  if (data && !data.doctor && data.history.length === 0 && !offer) return null;

  const d = data?.doctor ?? null;
  const flip = (s: Step) => { setSaid(null); setStep(step === s ? null : s); };
  const finished = (words: string, now: DoctorPanelData | null) => { setStep(null); setSaid(words); if (now) setData(now); else setTries((n) => n + 1); };

  return (
    <section className="panel" aria-labelledby="doctor">
      <div className="panel-head"><h2 id="doctor">Primary care doctor</h2></div>
      {!data && <p className="error" role="alert">{doctorError(err)} <button type="button" className="link-btn" onClick={() => setTries((n) => n + 1)}>Try again</button></p>}
      {data && !d && step !== "edit" && (
        <div className="doc-none"><p>No doctor on file yet.</p><button type="button" className="btn-line" onClick={() => flip("edit")}>Add their doctor</button></div>
      )}
      {data && d && (
        <>
          <p className="doc-who"><strong>{d.name ?? d.clinic}</strong>{d.name && d.clinic && <span>{d.clinic}</span>}</p>
          <div className="reach-line">
            {/* Tapping the number starts the call on their phone, so the question about it is ready when they come back. */}
            {d.phone && <a className="link-btn" href={`tel:${d.phone.split("x")[0].replace(/[^\d+]/g, "")}`} onClick={() => { setSaid(null); setStep("call"); }}><span className="sr-only">Call the doctor, </span>{d.phone}</a>}
            {d.email && <a className="link-btn" href={`mailto:${d.email}`} onClick={(e) => { e.preventDefault(); setSaid(null); setStep("email"); }}><span className="sr-only">Write to the doctor, </span>{d.email}</a>}
          </div>
          <p className="row-meta">{d.permission ? `Signed permission on file${d.permissionOn ? `, ticked ${shortDate(d.permissionOn)}` : ""}` : "Signed permission not ticked yet"}</p>
          <div className="reach-do">
            {d.email && <button type="button" className="btn-line" aria-expanded={step === "email"} onClick={() => flip("email")}>{step === "email" ? "Close" : "Email the doctor"}</button>}
            {d.phone && <button type="button" className="btn-line" aria-expanded={step === "call"} onClick={() => flip("call")}>{step === "call" ? "Close" : "Log a call"}<span className="sr-only"> with the doctor</span></button>}
            <button type="button" className="btn-line" aria-expanded={step === "edit"} onClick={() => flip("edit")}>{step === "edit" ? "Close" : "Change"}<span className="sr-only"> the doctor's details</span></button>
          </div>
        </>
      )}
      {data && step === "edit" && <Details personId={personId} was={d} onDone={finished} onCancel={() => setStep(null)} />}
      {data && d && step === "email" && (data.stop
        ? <p className="notice-plain">{data.personName} is marked do not contact in Salesforce, so nothing can be sent about them from here.</p>
        : <Email personId={personId} name={data.personName} doctor={d} onDone={finished} />)}
      {data && d && step === "call" && <Call personId={personId} permission={d.permission} onDone={finished} />}
      {said && <p ref={msg} tabIndex={-1} className="ok" role="status">{said}</p>}
      {data && data.history.length > 0 && (
        <details>
          <summary>Emails and calls ({data.history.length})</summary>
          <ul className="log">
            {data.history.map((h) => (
              <li key={h.id}><strong>{DOCTOR_STATES[h.state]}</strong> <span className="row-meta">{[h.doctor, h.by && `by ${h.by}`, h.on && ago(h.on)].filter(Boolean).join(" · ")}</span>{h.text && <span className="doc-words">{h.text}</span>}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const NoPermission = () => <p className="notice-plain">Nobody has ticked that their signed permission is on file. Check that WCF has it before you share anything about them.</p>;

function Details({ personId, was, onDone, onCancel }: { personId: string; was: Doctor | null; onDone: (said: string, d: DoctorPanelData) => void; onCancel: () => void }) {
  const uid = useId();
  const [v, setV] = useState({ name: was?.name ?? "", clinic: was?.clinic ?? "", phone: was?.phone ?? "", email: was?.email ?? "", permission: was?.permission ?? false });
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const run = async (words: string, go: () => Promise<DoctorPanelData>) => {
    setBusy(true);
    setErr(null);
    try { onDone(words, await go()); } catch (e) { setErr(doctorError(e)); setBusy(false); }
  };
  const box = (k: keyof typeof DOCTOR_LIMITS, label: string, type: string) => (
    <div className="field">
      <label htmlFor={`${uid}-${k}`}>{label}</label>
      <input ref={k === "name" ? first : undefined} id={`${uid}-${k}`} type={type} value={v[k]} maxLength={DOCTOR_LIMITS[k]} autoComplete="off" onChange={(e) => { setV({ ...v, [k]: e.target.value }); setErr(null); }} />
    </div>
  );
  return (
    <form className="update" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); if (!busy) void run("Saved.", () => api.saveDoctor(personId, v)); }}>
      <fieldset disabled={busy}>
        <legend>{was ? "Change their doctor" : "Add their doctor"}</legend>
        <div className="doc-fields">
          {box("name", "Doctor's name", "text")}
          {box("clinic", "Clinic or practice", "text")}
          {box("phone", "Phone", "tel")}
          {box("email", "Email", "email")}
        </div>
        <label className="check"><input type="checkbox" checked={v.permission} onChange={(e) => setV({ ...v, permission: e.target.checked })} /> <span>WCF has their signed permission to talk with this doctor</span></label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="reach-do">
          <button type="submit" className="btn-red">{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="btn-line" onClick={onCancel}>Cancel</button>
          {was && !sure && <button type="button" className="btn-line" onClick={() => setSure(true)}>Remove this doctor</button>}
          {was && sure && <button type="button" className="btn-stop" onClick={() => void run("Removed. Past emails and calls stay listed.", () => api.removeDoctor(personId))}>Yes, remove</button>}
        </div>
      </fieldset>
    </form>
  );
}

function Email({ personId, name, doctor, onDone }: { personId: string; name: string; doctor: Doctor; onDone: (said: string, d: DoctorPanelData | null) => void }) {
  const uid = useId();
  const [text, setText] = useState(() => doctorStarter(name));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { area.current?.focus({ preventScroll: true }); }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const s = await api.emailDoctor(personId, text);
      onDone(`${s.state === "held" ? "Not delivered: real email is switched off here." : "Email sent."} ${s.panel ? "It's logged below." : "Check that it's listed below. If it isn't, note it yourself."}`, s.panel);
    } catch (x) {
      setErr(doctorError(x));
      setBusy(false);
    }
  };
  return (
    <form className="update reach-form" onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy}>
        <legend>Email {doctor.name ?? doctor.clinic}</legend>
        {!doctor.permission && <NoPermission />}
        <label className="note">
          Message
          <textarea ref={area} value={text} maxLength={DOCTOR_TEXT_MAX} rows={5} aria-describedby={`${uid}-h`} onChange={(e) => { setText(e.target.value); setErr(null); }} />
        </label>
        <p className="hint" id={`${uid}-h`}>
          It opens with &ldquo;Hello{doctor.name ? ` ${doctor.name}` : ""},&rdquo; and is signed Warriors Choice Foundation, without your name. Answers go to {CONTACT_EMAIL}. Others in the office may read it, so keep results and health details for a call.
        </p>
        {err && <p className="error" role="alert">{err}</p>}
        <button type="submit" className="btn-red" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send and log it"}</button>
      </fieldset>
    </form>
  );
}

function Call({ personId, permission, onDone }: { personId: string; permission: boolean; onDone: (said: string, d: DoctorPanelData) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const log = async (result: DoctorCall) => {
    setBusy(true);
    setErr(null);
    try {
      onDone(`Logged: ${DOCTOR_CALLS.find((r) => r.value === result)!.label.toLowerCase()}.`, await api.callDoctor(personId, result, note));
    } catch (e) {
      setErr(doctorError(e));
      setBusy(false);
    }
  };
  return (
    <div className="update reach-form">
      <fieldset disabled={busy}>
        <legend>How did the call go?</legend>
        {!permission && <NoPermission />}
        <label className="note">
          Note (optional)
          <input type="text" value={note} maxLength={DOCTOR_NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="reach-do">
          {DOCTOR_CALLS.map((r) => <button key={r.value} type="button" className="btn-line" onClick={() => void log(r.value)}>{r.label}</button>)}
        </div>
        {err && <p className="error" role="alert">{err}</p>}
      </fieldset>
    </div>
  );
}
