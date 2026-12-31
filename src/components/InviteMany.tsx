import "../styles/person.css";
import { useEffect, useId, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { INVITE_BATCH, INVITE_WHY, REMINDERS_MOST, type InviteResult, type InviteWhy } from "../lib/invites";
import { PersonLink } from "./Section";

/** note: where they stand, so whoever sends it can leave someone out. */
export interface Invitable { id: string; name: string; note: string }
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/**
 * The app invitation for several people at once (Seth, Dec 31 2026: "We will send out all invites at the same time"). A few go in each request,
 * one request after the other, and the Worker checks each person again just before their email (worker/invite-many.ts). So stopping halfway,
 * losing the connection or pressing it twice never sends anyone two: whoever has an invitation is passed over.
 * list: whoever has no account and no invitation. onDone: closed. some: something was sent, so that list has changed.
 */
export function InviteMany({ list, onDone }: { list: Invitable[]; onDone: (some: boolean) => void }) {
  const id = useId();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [step, setStep] = useState<"pick" | "sure" | "sending" | "done">("pick");
  /** Who it is for, as picked when it started: the list may load again meanwhile. */
  const [to, setTo] = useState<Invitable[]>([]);
  const [said, setSaid] = useState<InviteResult[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const stop = useRef(false), live = useRef(true), box = useRef<HTMLDivElement>(null);
  useEffect(() => { live.current = true; return () => { live.current = false; stop.current = true; }; }, []);
  // The filters it opened from are gone, so the keyboard goes along.
  useEffect(() => { box.current?.focus(); }, [step]);
  useEffect(() => {
    if (step !== "sending") return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [step]);

  const picked = list.filter((p) => !off.has(p.id));
  const go = async (who: Invitable[], before: InviteResult[]) => {
    stop.current = false;
    setTo(who);
    setErr(null);
    setStep("sending");
    let all = before;
    const left = who.filter((p) => !before.some((r) => r.id === p.id));
    try {
      for (let i = 0; i < left.length && !stop.current; i += INVITE_BATCH) {
        const { results } = await api.inviteMany(left.slice(i, i + INVITE_BATCH).map((p) => p.id));
        all = [...all, ...results];
        if (live.current) setSaid(all);
      }
    } catch (e) {
      if (live.current) setErr(errorText(e));
    }
    if (live.current) setStep("done");
  };

  const went = said.filter((r) => r.said === "sent" || r.said === "held"), held = said.some((r) => r.said === "held"), left = to.length - said.length;
  const not = said.filter((r): r is { id: string; said: InviteWhy } => r.said !== "sent" && r.said !== "held");
  const nameOf = (x: string) => to.find((p) => p.id === x)?.name ?? "Someone";

  return (
    <>
      {step === "pick" && (
        <div ref={box} tabIndex={-1}>
          <p className="hint">Each person gets an email with a code to create their account. If they have no account the next day, they get one reminder a day, {REMINDERS_MOST} at most, and then they are on the list to call.</p>
          <fieldset className="invite-pick">
            <legend>Who gets it ({picked.length} of {list.length})</legend>
            <div className="search-row">
              <button type="button" className="link-btn" onClick={() => setOff(new Set())}>Tick all</button>
              <button type="button" className="link-btn" onClick={() => setOff(new Set(list.map((p) => p.id)))}>Untick all</button>
            </div>
            <div className="invite-names">
              {list.map((p) => (
                <label key={p.id} className="check"><input type="checkbox" checked={!off.has(p.id)} onChange={(e) => setOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(p.id); else n.add(p.id); return n; })} /><span>{p.name} <span className="row-meta">{p.note}</span></span></label>
              ))}
            </div>
          </fieldset>
          <div className="search-row">
            <button type="button" className="btn-red" disabled={!picked.length} onClick={() => setStep("sure")}>Invite {people(picked.length)}</button>
            <button type="button" className="btn-line" onClick={() => onDone(false)}>Not now</button>
          </div>
        </div>
      )}
      {step === "sure" && (
        <div ref={box} tabIndex={-1} className="notice-plain" role="group" aria-labelledby={`${id}-sure`}>
          <p id={`${id}-sure`}><strong>Send the invitation to {people(picked.length)} now?</strong> An email can&rsquo;t be taken back. Keep this page open until it&rsquo;s done.</p>
          <div className="search-row">
            <button type="button" className="btn-red" onClick={() => void go(picked, [])}>Yes, send {picked.length === 1 ? "it" : `all ${picked.length}`}</button>
            <button type="button" className="btn-line" onClick={() => setStep("pick")}>Not yet</button>
          </div>
        </div>
      )}
      {step === "sending" && (
        <div ref={box} tabIndex={-1}>
          <p><label htmlFor={`${id}-p`}>Sending: {said.length} of {to.length} done.</label></p>
          <p><progress id={`${id}-p`} max={to.length} value={said.length} /> <button type="button" className="link-btn" onClick={() => { stop.current = true; }}>Stop</button></p>
        </div>
      )}
      {step === "done" && (
        <div ref={box} tabIndex={-1} role="status">
          {err && <p className="error">{err} {left > 0 && "Nobody gets two if you carry on."}</p>}
          <p className={went.length ? "ok" : undefined}>{went.length ? `${held ? "Invitation made for" : "Invited"} ${people(went.length)}.${held ? " Real email is off here, so an admin can read the codes in Systems & Governance." : ""}` : "Nobody was invited."}{left > 0 && ` ${people(left)} still to go.`}</p>
          {not.length > 0 && (
            <>
              <h3>Not sent ({not.length})</h3>
              <ul className="rows">{not.map((r) => <li key={r.id}><PersonLink id={r.id} name={nameOf(r.id)} /><span className="row-meta">{INVITE_WHY[r.said]}</span></li>)}</ul>
            </>
          )}
          <div className="search-row">
            {left > 0 && <button type="button" className="btn-red" onClick={() => void go(to, said)}>Carry on with the other {left}</button>}
            <button type="button" className="btn-line" onClick={() => onDone(true)}>Done</button>
          </div>
        </div>
      )}
    </>
  );
}
