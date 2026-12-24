import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../../lib/api";
import { dueDate, shortDate } from "../../lib/format";
import { SIGN_TEXT, hoursApi, hoursErrorText, toldText, type HoursChanged } from "../../lib/hours-api";
import { ENTRY_TEXT, STAFF_BACK_DAYS, cleanSignature, sayHours, type EntryProblem, type EntryToApprove, type HoursToApprove, type WorkEntry } from "../../lib/volunteer-hours";
import { PersonLink, Section } from "../Section";
import { Signature, type Signing } from "./Signature";
import { WorkFields, draftOf, readWork, type WorkDraft } from "./WorkFields";
import "../../styles/volunteer-hours.css";

export interface Waiting { d: HoursToApprove | null; err: string | null; closed: boolean; set: (d: HoursToApprove) => void; sign: Signing }

/** The hours waiting for approval, for the tab's count and its list. closed: Salesforce says this person doesn't approve hours. */
export function useWaiting(): Waiting {
  const [d, setD] = useState<HoursToApprove | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [name, setName] = useState("");
  useEffect(() => {
    let live = true;
    hoursApi.waiting().then((x) => { if (live) { setD(x); setName(x.signer ?? ""); } }).catch((e) => {
      if (!live) return;
      if (e instanceof ApiError && e.code === "forbidden") setClosed(true); else setErr(hoursErrorText(e));
    });
    return () => { live = false; };
  }, []);
  return { d, err, closed, set: setD, sign: { name, set: setName, own: !!d?.signer } };
}

/** Work volunteers logged outside an event, waiting for approval. Super admins and community relations only (see useWaiting). */
export function ToApprove({ w }: { w: Waiting }) {
  if (w.closed) return <p className="empty">Only super admins and community relations staff approve volunteer hours.</p>;
  if (w.err) return <p className="error" role="alert">Hours waiting for approval couldn&rsquo;t load. {w.err}</p>;
  if (!w.d) return <p className="empty">Loading hours to approve…</p>;
  return <List d={w.d} sign={w.sign} onChanged={w.set} />;
}

export const Tell = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <label className="check"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>Email the volunteer a link to their certificate</span></label>
);

function List({ d, sign, onChanged }: { d: HoursToApprove; sign: Signing; onChanged: (x: HoursChanged) => void }) {
  const [tell, setTell] = useState(true);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const unsigned = missing && !cleanSignature(sign.name);
  const approve = (e: EntryToApprove, x: WorkEntry) => {
    const name = cleanSignature(sign.name);
    setMissing(!name);
    if (name) return void act(() => hoursApi.approve(e.id, x, tell, name), `${sayHours(x.hours)} approved for ${e.name}, signed ${name}.`);
    setSaid(null);
    setErr(null);
    field.current?.focus();
  };
  const act = async (work: () => Promise<HoursChanged>, done: string) => {
    setBusy(true);
    setSaid(null);
    setErr(null);
    try {
      const x = await work();
      onChanged(x);
      setSaid([done, toldText(x.told)].filter(Boolean).join(" "));
    } catch (e) {
      setErr(hoursErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="hours-waiting" title="Hours to approve" count={d.waiting.length} hint="Work volunteers logged outside an event. Nothing counts until it's approved. Your signature goes on each one you approve.">
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {(unsigned || err) && <p className="error" role="alert">{unsigned ? SIGN_TEXT : err}</p>}
      {d.waiting.length === 0 ? <p className="empty">Nothing is waiting.</p> : (
        <>
          <Signature s={sign} missing={unsigned} input={field} />
          <Tell on={tell} onChange={setTell} />
          <ul className="rows work-rows">
            {d.waiting.map((e) => (
              <Entry key={e.id} e={e} today={d.today} busy={busy}
                onApprove={(x) => approve(e, x)}
                onDecline={() => void act(() => hoursApi.decline(e.id), `${e.name}'s ${sayHours(e.hours)} won't be counted.`)} />
            ))}
          </ul>
          {d.more && <p className="hint">More are waiting. They show as these are done.</p>}
        </>
      )}
    </Section>
  );
}

function Entry({ e, today, busy, onApprove, onDecline }: { e: EntryToApprove; today: string; busy: boolean; onApprove: (x: WorkEntry) => void; onDecline: () => void }) {
  const [mode, setMode] = useState<"row" | "edit" | "no">("row");
  const [v, setV] = useState<WorkDraft>(() => draftOf(e));
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const save = (ev: FormEvent) => {
    ev.preventDefault();
    const x = readWork(v, STAFF_BACK_DAYS);
    setProblem(typeof x === "string" ? x : null);
    if (typeof x !== "string") onApprove(x);
  };
  const { day, hours, kind, place, details } = e;
  const whose = <span className="sr-only"> {e.name}, {sayHours(e.hours)}</span>;
  return (
    <li>
      <div className="work-head">
        <span className="vol-name"><PersonLink id={e.personId} name={e.name} /></span>
        <strong>{sayHours(hours)}</strong>
      </div>
      <p className="work-what">{kind}: {details}</p>
      <p className="row-meta">{[dueDate(day), place === "My workplace" ? "Their workplace" : place, e.sentOn ? `sent ${shortDate(e.sentOn)}` : null].filter(Boolean).join(" · ")}</p>
      {e.own ? <p className="hint">These are your own hours, so another staff member has to approve them.</p> : mode === "row" ? (
        <div className="work-acts">
          <button type="button" className="btn-red" disabled={busy} onClick={() => onApprove({ day, hours, kind, place, details })}>Approve{whose}</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setMode("edit")}>Change{whose}</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setMode("no")}>Don&rsquo;t count{whose}</button>
        </div>
      ) : mode === "no" ? (
        <div className="work-ask">
          <p>Leave these hours out? {e.name} will see that WCF couldn&rsquo;t count them, and who to email. It can&rsquo;t be undone here, but you can add the hours yourself.</p>
          <div className="work-acts">
            <button type="button" className="btn-red" disabled={busy} onClick={onDecline}>Don&rsquo;t count them</button>
            <button type="button" className="btn-line" onClick={() => setMode("row")}>Go back</button>
          </div>
        </div>
      ) : (
        <form className="work-ask" onSubmit={save} noValidate>
          <WorkFields value={v} today={today} problem={problem} onChange={(x) => { setV(x); setProblem(null); }} />
          {problem && <p className="error" role="alert">{ENTRY_TEXT[problem]}</p>}
          <div className="work-acts">
            <button type="submit" className="btn-red" disabled={busy}>Save and approve</button>
            <button type="button" className="btn-line" onClick={() => { setMode("row"); setV(draftOf(e)); setProblem(null); }}>Go back</button>
          </div>
        </form>
      )}
    </li>
  );
}
