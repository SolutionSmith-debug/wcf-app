import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../../lib/api";
import { eventErrorText, eventsApi } from "../../lib/events-api";
import type { InviteEnd, SamePerson } from "../../lib/events-types";
import { REMINDERS_MOST } from "../../lib/invites";
import { PersonLink, Section } from "../Section";

type Box = "firstName" | "lastName" | "email" | "phone" | "kind";
type Kind = "volunteer" | "donor" | "both";
const KINDS: [Kind, string][] = [["volunteer", "Volunteer"], ["donor", "Donor"], ["both", "Both"]];
const EMPTY = { firstName: "", lastName: "", email: "", phone: "" };
/** Which box an answer about one belongs to. */
const AT: Record<string, Box> = { bad_email: "email", need_email: "email", need_contact: "email", email_in_use: "email", bad_phone: "phone" };
const WHY: Record<SamePerson["by"], string> = { email: "same email address", phone: "same mobile number", name: "same name" };
const ENDED: Record<InviteEnd, (email: string) => string> = {
  no: () => "No invitation was sent. You can send one from their page.",
  sent: (e) => `The invitation went to ${e}.`,
  held: () => "The invitation is made. Real email is off here, so an admin can read the code in Systems & Governance.",
  not_yet: () => "No invitation was sent: the app can't email that address yet. Send it from their page once it can.",
  failed: () => "The invitation didn't go out. Open their page to send it.",
};

/** Add a volunteer or donor and invite them to the app, without opening Salesforce. Anyone WCF may already have is shown first. */
export function AddPerson() {
  const id = useId(), form = useRef<HTMLFormElement>(null), next = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(EMPTY), [kind, setKind] = useState<Kind | null>(null), [invite, setInvite] = useState(true);
  const [bad, setBad] = useState<Partial<Record<Box, string>>>({}), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [same, setSame] = useState<SamePerson[] | null>(null), [seen, setSeen] = useState<string[]>([]);
  const [done, setDone] = useState<{ id: string; name: string; text: string; donor: boolean } | null>(null);
  useEffect(() => { if (same || done) next.current?.focus(); }, [same, done]);
  useEffect(() => { if (!busy) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [bad, busy]);

  const send = async (not: string[]) => {
    const wrong: typeof bad = {}, email = v.email.trim(), phone = v.phone.trim();
    if (!v.firstName.trim()) wrong.firstName = "Type their first name.";
    if (!v.lastName.trim()) wrong.lastName = "Type their last name.";
    if (!email && invite) wrong.email = eventErrorText(new ApiError(400, "need_email"));
    else if (!email && !phone) wrong.email = eventErrorText(new ApiError(400, "need_contact"));
    if (!kind) wrong.kind = "Pick one.";
    setBad(wrong);
    setErr(null);
    if (Object.keys(wrong).length) return;
    setBusy(true);
    try {
      const r = await eventsApi.addPerson({ firstName: v.firstName, lastName: v.lastName, email: email || null, phone: phone || null, volunteer: kind !== "donor", invite, seen: not });
      setSeen(not);
      if ("same" in r) setSame(r.same);
      else {
        setDone({ id: r.added, name: `${v.firstName.trim()} ${v.lastName.trim()}`, text: ENDED[r.invite](email), donor: kind !== "volunteer" });
        setV(EMPTY); setKind(null); setInvite(true); setSame(null); setSeen([]);
      }
    } catch (e) {
      const box = e instanceof ApiError ? AT[e.code] : undefined, text = eventErrorText(e);
      if (box) { setSame(null); setBad({ [box]: text }); } else setErr(text);
    } finally {
      setBusy(false);
    }
  };
  /** Another word typed is another person to look for. */
  const change = (b: Box) => { setBad((x) => ({ ...x, [b]: undefined })); setSame(null); setSeen([]); setErr(null); setDone(null); };
  const field = (k: keyof typeof EMPTY, label: string, type: string, max: number) => (
    <div className="field">
      <label htmlFor={`${id}-${k}`}>{label}</label>
      {bad[k] && <p id={`${id}-${k}-e`} className="error" role="alert">{bad[k]}</p>}
      <input id={`${id}-${k}`} type={type} autoComplete="off" maxLength={max} value={v[k]} disabled={busy} aria-invalid={bad[k] ? true : undefined} aria-describedby={bad[k] ? `${id}-${k}-e` : undefined}
        onChange={(e) => { setV({ ...v, [k]: e.target.value }); change(k); }} />
    </div>
  );

  return (
    <Section id="add-person" title="Add a volunteer or donor" hint="Adds them to Salesforce. If WCF may already have them, you see that first and nobody is added.">
      {done && (
        <div ref={next} tabIndex={-1} className="ok" role="status">
          <p><strong>{done.name}</strong> is added. {done.text}{done.donor && " They count as a donor once their first gift is on record."}</p>
          <p><PersonLink id={done.id} name={`Open ${done.name}’s page`} /></p>
        </div>
      )}
      <form ref={form} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void send(seen); }}>
        <div className="walkin-grid">
          {field("firstName", "First name", "text", 40)}
          {field("lastName", "Last name", "text", 80)}
          {field("email", invite ? "Email" : "Email (optional if mobile given)", "email", 80)}
          {field("phone", invite ? "Mobile (optional)" : "Mobile (optional if email given)", "tel", 20)}
        </div>
        <fieldset className="choose" disabled={busy} aria-describedby={bad.kind ? `${id}-k` : undefined}>
          <legend>Who are they?</legend>
          {bad.kind && <p id={`${id}-k`} className="error" role="alert">{bad.kind}</p>}
          <div className="radios">
            {KINDS.map(([k, label]) => (
              <label key={k} className={kind === k ? "on" : ""}>
                <input type="radio" name={`${id}-kind`} checked={kind === k} aria-invalid={bad.kind ? true : undefined} onChange={() => { setKind(k); setBad((x) => ({ ...x, kind: undefined })); setDone(null); }} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="answer add-invite">
          <input type="checkbox" checked={invite} disabled={busy} onChange={(e) => { setInvite(e.target.checked); change("email"); }} />
          <span>Email them an invitation to create their account<br /><small className="muted">It has a button and a 6-digit code. The daily reminder follows, {REMINDERS_MOST} at most, until they have an account.</small></span>
        </label>
        {same && (
          <div ref={next} tabIndex={-1} className="notice-plain" role="alert">
            <p><strong>WCF may already have this person. Nobody has been added.</strong></p>
            <ul className="rows">
              {same.map((p) => <li key={p.id}>{p.name ? <PersonLink id={p.id} name={p.name} /> : <span>A record your Salesforce access doesn&rsquo;t open</span>}<span className="row-meta">{WHY[p.by]}</span></li>)}
            </ul>
            <p>If one of these is them, open it and send the invitation from there.</p>
            <div className="row-actions">
              <button type="button" className="btn-line" disabled={busy} onClick={() => void send([...seen, ...same.map((p) => p.id)])}>{busy ? "Adding…" : "None of these is them. Add"}</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setSame(null)}>Cancel</button>
            </div>
          </div>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        {!same && <div className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Adding…" : invite ? "Add and send the invitation" : "Add"}</button></div>}
      </form>
    </Section>
  );
}
