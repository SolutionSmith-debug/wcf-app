import "../styles/person.css";
import { useEffect, useId, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { HIGH_RISK, isLate, lastDate, mostUrgentFirst, reasonWords, statusWords } from "../lib/followups";
import { ago, dueDate, shortDate, todayEt } from "../lib/format";
import { initials } from "../lib/photo";
import { classWords, standing, stepsLine, type Fact } from "../lib/standing";
import { onLink } from "../lib/router";
import { mayTake } from "../lib/tracks";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { FLAG_REASONS, type OutreachEntry, type PersonData, type PersonTrack, type StaffMember } from "../lib/types";
import { AfterCoursePanel } from "../components/AfterCourse";
import { AppAccount } from "../components/AppAccount";
import { DoctorPanel } from "../components/DoctorPanel";
import { Duplicates } from "../components/Duplicates";
import { EventNotesPanel } from "../components/EventNotes";
import { ScoresPanel } from "../components/ScoresPanel";
import { Timeline } from "../components/Timeline";
import { ReachOut } from "../components/ReachOut";
import { OutreachForm, useRecordOutreach } from "../components/RecordOutreach";

/** What Salesforce calls the Resiliency Program for someone with nothing on file in it (WCF_TrackChecklist.RES_NONE). */
const NOT_STARTED = "Not started";

/** The follow-up the address ends in (#follow-up-<id>), when Home's list or another list opened the page at one. */
const asked = (): string | null => /^#follow-up-([A-Za-z0-9]{15,18})$/.exec(location.hash)?.[1] ?? null;

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One person: what is open, where they stand said once, then everything that happened. A panel with nothing in it isn't shown. */
export function PersonPage({ id }: { id: string }) {
  const { data, err, reload, retry } = useData<PersonData>(() => api.person(id), id, { keep: true });
  const timeline = useData(() => api.timeline(id), id, { keep: true });
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  // Follow-ups saved on this visit stay where they are, so the answer and "How long did that take?" can be read.
  const [touched, setTouched] = useState<string[]>([]);
  useEffect(() => setTouched([]), [id]);

  // Who can be given work. If this fails, people can still claim work for themselves.
  useEffect(() => {
    api.staff().then((r) => setStaff(r.staff)).catch(() => setStaff([]));
  }, []);

  const saved = (which: string) => {
    setTouched((t) => (t.includes(which) ? t : [...t, which]));
    reload();
    timeline.reload();
  };

  if (!data) return <>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const p = data.person;
  const place = [p.city, p.state].filter(Boolean).join(", ");
  // Volunteers and donors have records too: with nothing on file in a program they get no checklist.
  const tracks = data.tracks.filter((t) => t.key !== "resiliency" || data.tracks.length > 1 || t.current !== NOT_STARTED || t.steps.some((s) => s.done));
  // An account waiting for approval comes near the top; otherwise the app account is the last thing on the page.
  const account = data.account && <AppAccount personId={p.id} name={p.name} email={p.email} account={data.account} />;
  const approve = data.account?.state === "review";
  const now = mostUrgentFirst(data.outreach.filter((o) => o.open || touched.includes(o.id)));
  const earlier = data.outreach.filter((o) => !now.includes(o));
  const main = now.find((o) => o.open)?.id;

  return (
    <>
      <div className="page-head person-head">
        <PersonFace key={p.id} id={p.id} name={p.name} has={p.photo} />
        <h1 className="as-written">{p.name}</h1>
        <p className="contact">
          {p.phone && <a className="link-btn" href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>{p.phone}</a>}
          {p.email && <a className="link-btn" href={`mailto:${p.email}`}>{p.email}</a>}
          {place && <span>{place}</span>}
          <a className="sf-open link-btn" href={data.salesforceUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> (new tab)</span></a>
        </p>
      </div>
      {err && <LoadError err={err} retry={retry} />}

      {now.length > 0 && (
        <section className="panel" aria-labelledby="follow-ups">
          <div className="panel-head"><h2 id="follow-ups">Open follow-ups</h2></div>
          {now.map((o) => <FollowUp key={o.id} o={o} name={p.name} phone={p.phone} staff={staff} main={o.id === main} onSaved={() => saved(o.id)} />)}
        </section>
      )}

      {approve && account}

      <Standing tracks={tracks} facts={timeline.data || timeline.err ? standing(timeline.data, tracks) : null}
        giving={timeline.data?.events.some((e) => e.kind === "gift") ? p.id : null} />

      <DoctorPanel key={`doctor-${p.id}`} personId={p.id} offer={tracks.some((t) => t.key === "resiliency")} />

      <Timeline key={p.id} data={timeline.data} err={timeline.err} reload={timeline.reload} />

      <Duplicates personId={p.id} />

      <AfterCoursePanel personId={p.id} />

      <EventNotesPanel personId={p.id} />

      {data.canViewScores && <ScoresPanel personId={p.id} />}

      {earlier.length > 0 && (
        <section className="panel" aria-labelledby="earlier">
          <details className="fold">
            <summary><h2 id="earlier">Earlier follow-ups <span className="head-count">({earlier.length})</span></h2></summary>
            {earlier.map((o) => (
              <article key={o.id} className="earlier" aria-label={`${reasonWords(o.reason)}, ${o.ref}`}>
                <p><strong>{reasonWords(o.reason)}</strong> <span className="ref">{o.ref}</span></p>
                <p className="row-meta">{[sentence(statusWords(o.status, false)), `opened ${ago(o.openedOn)}`, o.lastUpdateBy && `last update by ${o.lastUpdateBy}, ${ago(o.lastUpdateOn)}`].filter(Boolean).join(" · ")}</p>
                <TheirNote text={o.memberNote} />
                <History log={o.log} />
              </article>
            ))}
          </details>
        </section>
      )}

      {!approve && account}
    </>
  );
}

/** Their profile photo, or their initials. Empty alt text: the name is right beside it. */
function PersonFace({ id, name, has }: { id: string; name: string; has: boolean }) {
  const [broken, setBroken] = useState(false);
  if (!has || broken) return <span className="avatar avatar-none person-face" aria-hidden="true">{initials(name)}</span>;
  return <img className="avatar person-face" src={`/api/person/${encodeURIComponent(id)}/photo`} alt="" width={96} height={96} decoding="async" onError={() => setBroken(true)} />;
}

/** Where they stand, one line for each program with its steps folded behind it. Nothing at all when nothing is on file. */
function Standing({ tracks, facts, giving }: { tracks: PersonTrack[]; facts: Fact[] | null; /** Only for the Development role: nobody else gets a gift on the timeline. */ giving: string | null }) {
  if (tracks.length === 0 && !facts?.length && !giving) return null;
  // Volunteer hours, gifts, and a program whose checklist this person isn't shown.
  const others = (facts ?? []).filter((f) => !tracks.some((t) => t.key === f.track));
  return (
    <section className="panel" aria-labelledby="stand">
      <div className="panel-head"><h2 id="stand">Where they stand</h2></div>
      {others.length > 0 && <p className="tl-now">{others.map((f) => <span key={f.label + f.value}><strong>{f.label}:</strong> {f.value}</span>)}</p>}
      {giving && <p className="row-actions"><a className="go" href={`/development/giving/${giving}`} onClick={onLink}>Giving history</a></p>}
      {tracks.map((t) => (
        <details key={t.key} className="fold program">
          <summary><span><strong>{t.label}:</strong> {[facts?.find((f) => f.track === t.key)?.value, stepsLine(t)].filter(Boolean).join(" · ")}</span></summary>
          <ol className="steps">
            {t.steps.map((s, k) => (
              <li key={k} className={s.done ? "done" : "todo"}>
                <span className="mark" aria-hidden="true">{s.done ? "✓" : ""}</span>
                <span className="step-label">{classWords(s.label)}<span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span></span>
                <span className="step-note">{[shortDate(s.date), s.note].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ol>
        </details>
      ))}
    </section>
  );
}

/** What they wrote when they pressed "Ask WCF to call me". It shows here and nowhere else. */
function TheirNote({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="fu-note">
      <p><strong>Their note:</strong></p>
      <p className="as-typed">{text}</p>
      <LinkCaution text={text} staff />
    </div>
  );
}

function History({ log }: { log: string[] }) {
  if (log.length === 0) return null;
  return (
    <details>
      <summary>History ({log.length})</summary>
      <ul className="log">{log.map((l, k) => <li key={k}>{l}</li>)}</ul>
    </details>
  );
}

/** One open follow-up: what it is, who has it, and one button. main: the most urgent one, whose button is the page's red one. */
function FollowUp({ o, name, phone, staff, main, onSaved }: { o: OutreachEntry; name: string; phone: string | null; staff: StaffMember[] | null; main: boolean; onSaved: () => void }) {
  const [open, setOpen] = useState(() => o.open && asked() === o.id);
  const [start, setStart] = useState("");
  const { busy, save, result, saved } = useRecordOutreach(o.id, () => { setOpen(false); onSaved(); });
  const card = useRef<HTMLElement>(null);
  // Opened from a list at this follow-up: go to it. Its form is open already and has the focus. The first one is in view, under the name.
  useEffect(() => {
    if (asked() === o.id && !main) card.current?.scrollIntoView({ block: "start" });
  }, [o.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const risk = o.reason === HIGH_RISK;

  return (
    <article ref={card} id={`follow-up-${o.id}`} aria-label={`${reasonWords(o.reason)}, ${o.ref}`} className={`follow-up${risk ? " risk" : ""}`}>
      <div className="fu-head">
        <div>
          <h3>{reasonWords(o.reason)} {isLate(o) && <span className="tag-overdue">Late</span>}</h3>
          <p className="row-meta">
            {[sentence(statusWords(o.status, o.open, o.lastUpdateBy !== null)), `opened ${ago(o.openedOn)}`, o.lastUpdateBy && `last update by ${o.lastUpdateBy}, ${ago(o.lastUpdateOn)}`].filter(Boolean).join(" · ")} <span className="ref">{o.ref}</span>
          </p>
        </div>
        {o.open && (
          <button type="button" className={main && !open ? "btn-red" : "btn-line"} aria-expanded={open} onClick={() => { setStart(""); setOpen(!open); }}>
            {open ? "Close" : saved ? "Record something else" : "Record what happened"}<span className="sr-only">: {reasonWords(o.reason)}, {o.ref}</span>
          </button>
        )}
      </div>
      <TheirNote text={o.memberNote} />
      {/* Their number and address are at the top of the page. */}
      {o.open && <ReachOut to={{ id: o.id, reason: o.reason, name, phone, email: null, trying: o.trying, withVolunteer: o.withVolunteer }} contact={false} onReached={() => { setStart("Contacted"); setOpen(true); }} onTried={onSaved} />}
      {o.open && open && <OutreachForm id={o.id} reason={o.reason} busy={busy} onSave={save} start={start} key={start} />}
      {/* Outside the form: saving closes the form, but the result must still show. */}
      {result}
      {o.open && <OwnerAndDate o={o} staff={staff} onSaved={onSaved} />}
      <History log={o.log} />
    </article>
  );
}

/** Who has a follow-up and when it is due, in one line. "Change" opens both together, with one Save. */
function OwnerAndDate({ o, staff, onSaved }: { o: OutreachEntry; staff: StaffMember[] | null; onSaved: () => void }) {
  const me = staff?.find((m) => m.me) ?? null;
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);
  const uid = useId();
  const today = todayEt();
  useEffect(() => { if (msg) msgRef.current?.focus(); }, [msg]);

  // A high-risk or check-in follow-up goes only to someone with a safety role (Salesforce refuses anyone else too).
  const flag = FLAG_REASONS.has(o.reason);
  const choices = (staff ?? []).filter((m) => (flag ? m.responder : mayTake(m.track, o.reason)));
  const roleNote = (m: StaffMember) => (flag ? (m.role === "lead" ? ", safety lead" : m.role === "deputy" ? ", safety deputy" : "") : "");
  // Someone who can't be picked any more still shows as the owner until it is changed.
  const gone = o.assignedToId !== null && !choices.some((m) => m.id === o.assignedToId);

  const run = async (work: { said: string; go: () => Promise<unknown> }[]) => {
    setBusy(true);
    setMsg(null);
    const done: string[] = [];
    try {
      for (const w of work) { await w.go(); done.push(w.said); }
      setMsg({ ok: true, text: `Saved: ${done.join(", ")}.` });
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: done.length > 0 ? `Saved: ${done.join(", ")}. The rest didn't save. ${errorText(e)}` : errorText(e) });
    } finally {
      setBusy(false);
      if (done.length > 0) onSaved();
    }
  };
  const giveTo = (to: string | null) => ({
    said: to === null ? "no owner" : to === me?.id ? "it's yours" : `${staff?.find((m) => m.id === to)?.name ?? "someone else"} has it`, go: () => api.assign(o.id, to),
  });
  const flip = () => { setOwner(o.assignedToId ?? ""); setDate(o.followUpOn ?? ""); setMsg(null); setOpen(!open); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const work = [
      ...(owner !== (o.assignedToId ?? "") ? [giveTo(owner || null)] : []),
      ...(date !== (o.followUpOn ?? "") ? [{ said: date ? `follow up ${dueDate(date)}` : "no follow-up date", go: () => api.followUp(o.id, date || null) }] : []),
    ];
    if (work.length === 0) setOpen(false); else void run(work);
  };

  return (
    <div className="fu-owner">
      <p>
        <span>{o.assignedToName ? `Owner: ${o.assignedToName}` : "No owner yet"}{o.followUpOn && ` · follow up ${dueDate(o.followUpOn)}`}</span>
        {!o.assignedToId && me && !open && <button type="button" className="link-btn" disabled={busy} onClick={() => void run([giveTo(me.id)])}>Claim it</button>}
        <button type="button" className="link-btn" aria-expanded={open} disabled={busy} onClick={flip}>{open ? "Cancel" : "Change"}<span className="sr-only"> the owner or the follow-up date</span></button>
      </p>
      {open && (
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend className="sr-only">Owner and follow-up date</legend>
            {choices.length > 0 && (
              <div className="field">
                <label htmlFor={`${uid}-o`}>Owner</label>
                <select id={`${uid}-o`} value={owner} onChange={(e) => setOwner(e.target.value)}>
                  <option value="">No owner</option>
                  {gone && <option value={o.assignedToId!}>{o.assignedToName ?? "The owner now"}</option>}
                  {choices.map((m) => <option key={m.id} value={m.id}>{m.name}{m.me ? " (you)" : ""}{roleNote(m)}</option>)}
                </select>
              </div>
            )}
            <div className="field">
              <label htmlFor={`${uid}-d`}>Follow-up date</label>
              {/* A date already past stays as it is until it is changed, so it must not fail the form's own check. */}
              <input id={`${uid}-d`} type="date" value={date} min={o.followUpOn && o.followUpOn < today ? o.followUpOn : today} max={lastDate(today)} onChange={(e) => setDate(e.target.value)} />
            </div>
            <button type="submit" className="btn-line">{busy ? "Saving…" : "Save"}</button>
          </fieldset>
        </form>
      )}
      {msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
    </div>
  );
}
