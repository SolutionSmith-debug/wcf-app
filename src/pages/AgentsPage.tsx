import { useState } from "react";
import { api, errorText } from "../lib/api";
import { ago } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { Section } from "../components/Section";
import { AGENT_NEVER } from "./ConnectAgentPage";

/** Why a connection was stopped after the second Salesforce sign-in (finishAgent in worker/agent-oauth.ts). */
const STOPPED: Record<string, string> = {
  expired: "That connection took longer than 10 minutes, so it was stopped. Start again from your agent.",
  other_browser: "That connection was started in a different browser, so it was stopped. Start again from your agent.",
  other_user: "Salesforce signed in someone other than the person who allowed the agent, so it was stopped. Sign in to Salesforce as yourself and start again from your agent.",
};

const at = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** A staff member's own AI agents: how to connect one, and the ones connected now (with Disconnect). */
export function AgentsPage({ connect }: { connect: string | null }) {
  const { data: d, err, reload, retry } = useData(() => api.agents(), "agents", { keep: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const disconnect = (id: string) => {
    setBusy(id);
    setActErr(null);
    api.disconnectAgent(id).then(reload).catch((e) => setActErr(errorText(e))).finally(() => setBusy(null));
  };
  const copy = (url: string) => {
    void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false));
  };

  const head = (
    <div className="page-head">
      <h1>AI agents</h1>
      <p className="fresh">Connect your own AI agent to this dashboard. It works as you, for up to 12 hours at a time.</p>
    </div>
  );
  const stopped = connect ? <p className="error" role="alert">{STOPPED[connect] ?? "That connection was stopped. Start again from your agent."}</p> : null;
  if (err) return <>{head}{stopped}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}{stopped}<p className="empty">Loading…</p></>;

  return (
    <>
      {head}
      {stopped}
      {!d.allowed && (
        <p className="notice-plain">Your Salesforce access doesn&rsquo;t include connecting an AI agent. Ask an admin for the WCF App Agent permission set.</p>
      )}

      <Section id="how" title="How to connect one">
        <ol className="plain-list">
          <li>
            In your agent, add a custom connector (an MCP server) with this address:
            <div className="field-row after">
              <code className="wrap">{d.mcpUrl}</code>
              <button type="button" className="btn-line" onClick={() => copy(d.mcpUrl)}>{copied ? "Copied" : "Copy"}</button>
            </div>
          </li>
          <li>Your agent opens a page here. Check its name and where it sends you back to, then choose Allow or Deny.</li>
          <li>Salesforce asks you to sign in once more (it may go straight through). That gives the agent its own keys; it never sees yours.</li>
          <li>After 12 hours the agent has to ask again.</li>
        </ol>
        <p className="hint">What your agent reads leaves WCF and goes to the company that runs the agent. Only connect one you trust with participants&rsquo; information.</p>
        <p className="hint">Agents never get: {AGENT_NEVER}. Everything an agent does is in the activity log under your name.</p>
      </Section>

      <Section id="connected" title="Connected now" count={d.agents.length}>
        {actErr && <p className="error" role="alert">{actErr}</p>}
        {d.agents.length === 0 ? <p className="empty">No agents connected.</p> : (
          <ul className="rows">
            {d.agents.map((a) => (
              <li key={a.id}>
                <strong className="wrap">{a.name}</strong>
                <span className="row-meta">
                  returns to {a.host} · {a.canWrite ? "can read and record changes" : "read only"} · connected {ago(a.connectedAt)} · last used {ago(a.lastUsedAt)} · ends {at(a.endsAt)}
                </span>
                <span className="row-actions">
                  <button type="button" className="btn-line" disabled={busy === a.id} onClick={() => disconnect(a.id)}>
                    {busy === a.id ? "Disconnecting…" : "Disconnect"}<span className="sr-only"> {a.name}</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
