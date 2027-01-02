import { useEffect, useRef, useState } from "react";
import { ApiError, api, errorText } from "../lib/api";
import { ago, shortDate } from "../lib/format";
import { REMINDERS_END, REMINDERS_MOST, type ReminderStep, type Reminders } from "../lib/invites";
import type { AccountStatus } from "../lib/types";
import { PersonLink } from "./Section";

/** Why an interest form was held instead of emailed, or someone signing up by themselves was asked to wait. */
export const REVIEW_REASON: Record<string, string> = {
  no_email: "No email address on the record.",
  same_email: "Another Contact has the same email address.",
  has_records: "This Contact already has program records or assessment results. Check that it's the same person.",
  has_account: "This Contact already has an account, under a different email address.",
  email_in_use: "This email address already belongs to another person's account.",
  email_failed: "The invitation email didn't go out.",
  other_name: "Someone signed up with this email address, but gave a different name. Check that it's the same person.",
};

/** A person's app account, with the invitation. The account opens this record and no other. */
export function AppAccount({ personId, name, email, account: first }: { personId: string; name: string; email: string | null; account: AccountStatus }) {
  const [account, setAccount] = useState(first);
  const [busy, setBusy] = useState(false);
  const [others, setOthers] = useState<{ id: string; name: string }[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setAccount(first), [first]);
  useEffect(() => { if (msg || others) ref.current?.focus(); }, [msg, others]);

  const remind = async (step: ReminderStep) => {
    setBusy(true);
    setMsg(null);
    try {
      setAccount((await api.reminders(personId, step)).account);
      setMsg({ ok: true, text: step === "stop" ? "Stopped. They get no more reminders." : step === "start" ? "Started again. They get one a day until they have an account." : "Saved. They are off the list to call." });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const s = account.state, approving = s === "review", own = approving && account.from === "signup";

  const invite = async (confirm: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.invite(personId, confirm);
      setAccount(r.account);
      setOthers(null);
      setMsg({ ok: true, text: r.held ? `${approving ? "Approved" : "Invitation made"}. Real email is off here, so an admin can read the code in Systems & Governance.` : approving ? `Approved. The code to finish went to ${email}.` : `Invitation sent to ${email}.` });
    } catch (e) {
      if (e instanceof ApiError && e.code === "same_email") setOthers((e.body.others as { id: string; name: string }[]) ?? []);
      else { setOthers(null); setMsg({ ok: false, text: errorText(e) }); }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="acct">
      <div className="panel-head"><h2 id="acct">App account</h2></div>
      {s === "active" && <p>Has an account since {shortDate(account.since)}. {account.lastSignIn ? `Last signed in ${ago(account.lastSignIn)}.` : ""}</p>}
      {s === "invited" && <p>Invited {ago(account.since)}. The code works until {shortDate(account.codeExpires)}. If it ran out, they can ask for a new one on the sign-up page, or you can send one here.</p>}
      {s === "invited" && account.reminders && <ReminderLine r={account.reminders} busy={busy} onStep={(x) => void remind(x)} />}
      {approving && <p><strong>Waiting for approval.</strong> {own && <>{account.typedName ?? "Someone"} signed up on {shortDate(account.since)}. </>}{own && account.reason === "other_name" ? "This record has another name. Check that it's the same person." : REVIEW_REASON[account.reason ?? ""] ?? ""}</p>}
      {approving && !others && email && <p>If this is their record, approve it. We&rsquo;ll email a code to {email}, and the account they make with it opens this record.</p>}
      {own && !others && <p className="hint">If they&rsquo;re someone else, don&rsquo;t approve it here. Community relations or an admin can add them as a new person with the same email address, under Add someone on the Volunteers page, and invite them there.</p>}
      {s === "none" && <p className="muted">No account yet.{email ? " The invitation is an email with a code to create one." : " Add an email address in Salesforce to invite them."}</p>}
      {others && (
        <div ref={ref} tabIndex={-1} className="error" role="alert">
          <p>Another record has the same email address:</p>
          <ul>{others.map((o) => <li key={o.id}><PersonLink id={o.id} name={o.name} /></li>)}</ul>
          <p>The account will open <strong>{name}</strong>&rsquo;s record, the one on this page. If this is the wrong one, open the other and invite from there.</p>
          <div className="search-row">
            <button type="button" className="btn-red" disabled={busy} onClick={() => void invite(true)}>This is the right record. Send it</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setOthers(null)}>Cancel</button>
          </div>
        </div>
      )}
      {s !== "active" && !others && (
        <button type="button" className={approving ? "btn-red" : "btn-line"} disabled={busy || !email} onClick={() => void invite(false)}>{s === "invited" ? "Send a new code" : approving ? "Approve account" : "Send invitation"}</button>
      )}
      {msg && <div ref={ref} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</div>}
    </section>
  );
}

/** The daily reminder: how many went out, why they ended, and staff's own stop and start. Nothing where they are switched off and none went out. */
function ReminderLine({ r, busy, onStep }: { r: Reminders; busy: boolean; onStep: (s: ReminderStep) => void }) {
  if (!r.on && !r.sent && !r.end) return null;
  const sent = `${r.sent} of ${REMINDERS_MOST} reminders sent${r.sent && r.last ? `, the last email ${ago(r.last)}` : ""}.`;
  return (
    <>
      <p>{sent} {r.end ? REMINDERS_END[r.end] : r.on ? "One goes out each morning until they have an account." : "They are switched off for everyone right now."}</p>
      {(!r.end || r.end === "staff" || r.end === "limit") && (
        <p>
          <button type="button" className="link-btn" disabled={busy} onClick={() => onStep(!r.end ? "stop" : r.end === "limit" ? "called" : "start")}>{!r.end ? "Stop the reminders" : r.end === "limit" ? "I called them" : "Start the reminders again"}</button>
        </p>
      )}
    </>
  );
}
