import { useEffect, useState } from "react";
import { ApiError, send } from "../lib/api";
import { stopLinkToken } from "../lib/invites";
import { onLink } from "../lib/router";
import { CONTACT_EMAIL } from "../legal/links";
import { memberError } from "./api";
import { MemberFrame, Message, useAction } from "./parts";

/**
 * The link in the daily reminder to create an account (worker/invite-reminders.ts), without a sign-in. Opening it changes nothing, because mail
 * services open links by themselves: only the button does.
 */
export function StopRemindersPage() {
  const [token, setToken] = useState(() => stopLinkToken(location.hash));
  const [bad, setBad] = useState(false);
  /** null: nothing was pressed yet. */
  const [stopped, setStopped] = useState<boolean | null>(null);
  const a = useAction(memberError);
  useEffect(() => {
    const read = () => { setToken(stopLinkToken(location.hash)); setBad(false); setStopped(null); };
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const set = (stop: boolean) => a.run(async () => {
    try {
      await send("/api/stop-reminders", { method: "POST", body: JSON.stringify({ token, stop }) });
      setStopped(stop);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "bad_link")) throw e;
      setBad(true);
    }
  }, stop ? "Done. We won't send you any more reminders." : "Done. You'll get one a day again until your account is set up.");
  const join = <a className="go" href="/join" onClick={onLink}>Create your account</a>;
  return (
    <MemberFrame title="Reminder emails" narrow>
      <h1>Reminder emails</h1>
      {bad || !token ? (
        <p className="notice-plain" role="alert">This link doesn&rsquo;t work, or part of it is missing. Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and WCF will stop the reminders for you.</p>
      ) : (
        <>
          <p>{!stopped && "We email you once a day until your WCF account is set up. You can stop those emails here. "}Your invitation stays open, so you can still create your account later.</p>
          <Message msg={a.msg} />
          <div className="search-row">
            {stopped
              ? <button type="button" className="btn-line" disabled={a.busy} onClick={() => void set(false)}>I pressed this by mistake</button>
              : <button type="button" className="btn-red" disabled={a.busy} onClick={() => void set(true)}>Stop the reminders</button>}
            {join}
          </div>
        </>
      )}
    </MemberFrame>
  );
}
