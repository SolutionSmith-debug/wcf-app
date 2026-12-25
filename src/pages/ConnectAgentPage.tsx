import { useState } from "react";
import { api, errorText } from "../lib/api";
import { onLink } from "../lib/router";
import { useCameBack } from "../lib/useCameBack";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";

/** What an agent never gets, whoever it works for (worker/agent-tools.ts). Shown here and on the AI agents page. */
export const AGENT_NEVER = "assessment scores, high-risk and check-in follow-ups, safety roles, the Systems page, member accounts, or your Salesforce password and keys";

/**
 * The page an AI agent sends a staff member to before it may use the dashboard as them. Only in the browser the
 * agent opened (the server checks), and only for staff Salesforce allows (WCF App Agent permission set).
 */
export function ConnectAgentPage({ request }: { request: string }) {
  const { data: d, err, reload, retry } = useData(() => api.agentRequest(request), `agent-request-${request}`);
  const [write, setWrite] = useState(false);
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState<string | null>(null);
  useCameBack(() => { setBusy(false); reload(); });

  const head = (
    <div className="page-head">
      <h1>Connect an AI agent</h1>
      <p className="fresh">An AI agent asked to use this dashboard as you.</p>
    </div>
  );
  const back = <p><a className="go" href="/agents" onClick={onLink}>Go to AI agents</a></p>;
  if (err) return <>{head}<LoadError err={err} retry={retry} />{back}</>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;

  // Leaving this page: Salesforce sign-in for the agent's keys, or back to the agent.
  const go = (p: Promise<{ next: string }>) => {
    setBusy(true);
    setActErr(null);
    p.then((r) => window.location.assign(r.next)).catch((e) => {
      setActErr(errorText(e));
      setBusy(false);
    });
  };
  const minutes = Math.max(1, Math.ceil(d.expiresIn / 60));

  return (
    <>
      {head}
      <div className="panel">
        <h2 className="wrap">It calls itself &ldquo;{d.agent.name}&rdquo;</h2>
        <ul className="plain-list">
          <li>
            {d.agent.verifiedHost
              ? <>Its details were read from <strong className="wrap">{d.agent.verifiedHost}</strong>.</>
              : <>Its name isn&rsquo;t checked: any agent can choose a name. Allow it only if you just started connecting it yourself.</>}
          </li>
          <li>
            When you allow it, you&rsquo;re sent back to <strong className="wrap">{d.agent.returnsTo}</strong>
            {d.agent.onThisComputer ? <> (a program on this computer, for example Claude Code)</> : null}.
          </li>
        </ul>
      </div>

      <div className="panel">
        <h2>If you allow it</h2>
        <ul className="plain-list">
          <li>It sees what you, {d.user}, see in the app: Home, follow-ups, people, Intake, Resiliency, Service Dog and summaries.</li>
          <li>It never gets {AGENT_NEVER}.</li>
          <li>What it reads leaves WCF and goes to the company that runs the agent. Only connect one you trust with participants&rsquo; information.</li>
          <li>It works for up to 12 hours, then has to ask again. You can disconnect it sooner on the AI agents page.</li>
          <li>Everything it does is in the activity log under your name.</li>
        </ul>
        {d.allowed ? (
          <>
            <label className="check">
              <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />
              <span>
                Also let it record outreach, assign work and set follow-up dates
                <span className="hint check-hint">{d.asksToWrite ? "It asked for this. " : ""}Leave it off unless you need it. Only on open items you can see. It can make these changes without asking you each time.</span>
              </span>
            </label>
            <label className="check">
              <input type="checkbox" checked={started} onChange={(e) => setStarted(e.target.checked)} />
              <span>
                I started connecting this agent myself, just now
                <span className="hint check-hint">If a message, a website or another person sent you here, press Deny. That is how someone gets into your account without your password.</span>
              </span>
            </label>
            <p className="hint">Next, Salesforce asks you to sign in once more (it may go straight through). That gives the agent its own keys; it never sees yours. This request ends in about {minutes} minute{minutes === 1 ? "" : "s"}.</p>
          </>
        ) : (
          <p className="notice-plain">Your Salesforce access doesn&rsquo;t include connecting an AI agent. Ask an admin for the WCF App Agent permission set.</p>
        )}
        {actErr && <p className="error" role="alert">{actErr}</p>}
        <div className="after">
          {d.allowed && <button type="button" className="btn-red" disabled={busy || !started} onClick={() => go(api.approveAgent(request, write, started))}>Allow</button>}
          <button type="button" className="btn-line" disabled={busy} onClick={() => go(api.denyAgent(request))}>Deny</button>
        </div>
      </div>
    </>
  );
}
