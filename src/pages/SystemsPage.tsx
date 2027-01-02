import { api } from "../lib/api";
import { ago, timeOfDay } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { FirstRows } from "../components/FirstRows";
import { Section } from "../components/Section";
import { MailSetupPanel } from "../components/MailSetup";
import { HealthPanel, limitsToCheck, useHealth } from "../components/Governance";
import { PageTabs } from "../components/PageTabs";
import type { SystemsTab } from "../lib/router";
import type { FeedState } from "../lib/types";

const ACTION: Record<string, string> = {
  login: "Signed in", logout: "Signed out", "outreach.update": "Recorded outreach",
  "outreach.assign": "Changed owner", "outreach.followup": "Changed follow-up date",
  "person.add": "Added a volunteer or donor", "account.invite": "Invited to create an account", "account.review": "Account check", "account.reminder": "Sent a reminder to create an account", "account.reminders": "Reminders to create an account", "account.intake": "Reminded about the first questions", "member.join": "Member created an account",
  "member.signin": "Member signed in", "member.signout": "Member signed out", "member.reset": "Member changed password", "member.notices": "Member accepted new notices",
  "progress.view": "Looked at participant progress (averages)",
  "shop.add": "Added a shop product", "shop.change": "Changed a shop product", "shop.picture": "Put a new picture on a shop product",
  "store.printed": "Marked a store order printed", "store.unprinted": "Took back a printed mark",
  "store.packed": "Marked a store order packed", "store.unpacked": "Took back a packed mark", "store.hold": "Put a store order on hold", "store.unhold": "Took a store order off hold",
  "store.shipped": "Marked a store order shipped", "store.reopen": "Marked a store order not shipped",
  "store.label_bought": "Bought a shipping label", "store.label_printed": "Opened a shipping label", "store.label_voided": "Voided a shipping label",
  "access.review": "Marked the access review done", "access.give": "Gave a staff role", "access.take": "Took away a staff role",
  "makeup.approve": "Approved a make-up recording", "makeup.unapprove": "Took back a make-up approval",
  "roadmap.add": "Added a line to the executive roadmap", "roadmap.change": "Updated the executive roadmap", "roadmap.off": "Took a line off the executive roadmap", "roadmap.back": "Put a line back on the executive roadmap", "roadmap.workbook": "Brought in a newer roadmap workbook",
  "alerts.settings": "Changed alert or report settings",
  "agent.connect": "Connected an AI agent", "agent.disconnect": "Disconnected an AI agent", "agent.access": "AI agent permission check",
  "mail.connect": "Connected email sending", "mail.disconnect": "Disconnected email sending", "mail.test": "Sent test emails",
  "chat.notice": "Google Chat notice", "watch.alert": "Watchdog alert",
};

/** agent.<tool>: something a staff member's AI agent did as them (worker/mcp.ts). */
const actionLabel = (a: string): string => ACTION[a] ?? (a.startsWith("agent.") ? `AI agent: ${a.slice(6).replace(/_/g, " ")}` : a);

/** The app's own links and timers: "idle" there means switched off, not "nothing was due". */
const OWN = /^(app_|salesforce$)/;
const STATE: Record<FeedState, string> = {
  ok: "OK", quiet: "Quiet", problem: "Problem", idle: "Nothing due", unknown: "Can't tell",
};

/**
 * Systems & Governance, in two sections with one block to a tab (Seth, Dec 28 2026). System: form errors for everyone who can
 * see them; for admins, limits and storage, the feeds the app watches, background jobs and email. Governance, for admins:
 * the app's own log and the emails it held. A tab's number is what needs a look. The access review is under Staff access.
 */
export function SystemsPage({ tab: asked }: { tab: SystemsTab }) {
  const { data: d, err, retry } = useData(() => api.systems(), "systems");
  const health = useHealth(d?.admin === true);
  const head = (
    <div className="page-head">
      <h1>Systems &amp; Governance</h1>
      {d && <p className="fresh">Updated {timeOfDay(d.asOf)}.</p>}
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;

  const feeds = d.watch?.feeds.filter((f) => f.state === "quiet" || f.state === "problem").length ?? 0;
  type Tab = { key: SystemsTab; label: string; count?: number; has: boolean };
  const system: Tab[] = [
    { key: "forms", label: "Form errors", count: d.formErrors.count, has: true },
    { key: "limits", label: "Limits", count: limitsToCheck(health.data), has: d.admin },
    { key: "feeds", label: "Feeds", count: feeds, has: Boolean(d.watch) },
    { key: "failed", label: "Failed jobs", count: d.failedJobs?.count, has: Boolean(d.failedJobs) },
    { key: "jobs", label: "Scheduled jobs", has: Boolean(d.scheduledJobs) },
    { key: "email", label: "Email", has: d.admin },
  ];
  const governance: Tab[] = [
    { key: "activity", label: "Activity log", has: Boolean(d.appLog) },
    { key: "held", label: "Held emails", count: d.outbox?.length, has: Boolean(d.outbox) },
  ];
  // A tab this person isn't offered opens the first one instead.
  const tab = [...system, ...governance].find((t) => t.key === asked && t.has)?.key ?? "forms";
  const row = (label: string, tabs: Tab[]) => tabs.some((t) => t.has) && (
    <>
      <h2>{label}</h2>
      <PageTabs label={label} tabs={tabs.filter((t) => t.has).map((t) => ({
        href: t.key === "forms" ? "/systems" : `/systems?tab=${t.key}`, label: t.count ? `${t.label} (${t.count})` : t.label, on: t.key === tab,
      }))} />
    </>
  );

  return (
    <>
      {head}
      <div className="sys-tabs">{row("System", system)}{row("Governance", governance)}</div>
      {!d.admin && <p className="hint">Limits, background jobs, email and the activity log are shown to Salesforce admins only.</p>}

      {tab === "forms" && <Section id="ferr" title="Open form errors" count={d.formErrors.count} available={d.formErrors.available}
        hint="FormAssembly couldn't save these submissions to Salesforce. Fix each one in Salesforce, then mark it resolved there.">
        {d.formErrors.rows.length === 0 ? <p className="empty">No open form errors.</p> : (
          <ul className="rows">
            {d.formErrors.rows.map((f) => (
              <li key={f.id}>
                <strong>{f.form ?? "Unknown form"}</strong>
                <span className="row-meta">{f.ref} · received {ago(f.receivedOn)}{f.responseId && <> · response {f.responseId}</>}</span>
                {f.error && <span className="row-note">{f.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>}

      {tab === "limits" && <HealthPanel {...health} />}

      {tab === "feeds" && d.watch && (
        <Section id="watch" title="Feeds the app watches" count={d.watch.feeds.filter((f) => f.state === "quiet" || f.state === "problem").length}
          hint={"Checked every hour. When one goes quiet or has a problem, staff get an email" + (d.watch.chat.systems ? " and a Google Chat notice" : "") + ", and again when it recovers."
            + (d.watch.checkedAt ? ` Last check ${when(d.watch.checkedAt)}.` : " Not checked yet.")}>
          <table className="dtable">
            <thead><tr><th scope="col">Feed</th><th scope="col">State</th><th scope="col">Last seen</th><th scope="col">Detail</th></tr></thead>
            <tbody>
              {d.watch.feeds.map((f) => (
                <tr key={f.key}>
                  <td data-label="Feed">{f.label}</td>
                  <td data-label="State"><span className={f.state === "problem" ? "tag-overdue" : "tag"}>{f.state === "idle" && OWN.test(f.key) ? "Off" : STATE[f.state]}</span></td>
                  <td data-label="Last seen">{when(f.last)}</td>
                  <td data-label="Detail">{f.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            Urgent Google Chat notices: {d.watch.chat.urgent ? "on (safety space)" : "off until the safety space's webhook is added"}.
            {d.watch.chat.failingSince && <> Sending has failed since {when(d.watch.chat.failingSince)}.</>}
            {d.watch.chat.lastSent && <> Last notice {when(d.watch.chat.lastSent)}.</>}
          </p>
        </Section>
      )}

      {tab === "failed" && d.failedJobs && (
        <Section id="failed" title="Failed background jobs, last 7 days" count={d.failedJobs.count} available={d.failedJobs.available}>
          {d.failedJobs.rows.length === 0 ? <p className="empty">None failed.</p> : (
            <ul className="rows">
              {d.failedJobs.rows.map((j) => (
                <li key={j.id}>
                  <strong>{j.className ?? j.type}</strong>
                  <span className="row-meta">{j.type} · {ago(j.completedOn)}</span>
                  {j.error && <span className="row-note">{j.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {tab === "jobs" && d.scheduledJobs && (
        <Section id="sched" title="Scheduled jobs" count={d.scheduledJobs.count} available={d.scheduledJobs.available}>
          {d.scheduledJobs.rows.length === 0 ? <p className="empty">No scheduled jobs.</p> : (
          <table className="dtable">
            <thead><tr><th scope="col">Job</th><th scope="col">Kind</th><th scope="col">State</th><th scope="col">Last run</th><th scope="col">Next run</th></tr></thead>
            <tbody>
              {d.scheduledJobs.rows.map((j) => (
                <tr key={j.kind + j.name}>
                  <td data-label="Job">{j.name}</td>
                  <td data-label="Kind">{j.kind === "Flow" ? "Flow" : "Apex"}</td>
                  <td data-label="State">{j.state === "WAITING" ? "Waiting (normal)" : j.state}</td>
                  <td data-label="Last run">{when(j.previous)}</td>
                  <td data-label="Next run">{when(j.next)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </Section>
      )}

      {tab === "email" && <MailSetupPanel />}

      {tab === "held" && d.outbox && (
        <Section id="mail" title="Held emails, last 24 hours" count={d.outbox.length}
          hint="Emails that aren't really sent from here wait in this list instead. Anyone with a code here could use it: keep it to yourself.">
          {d.outbox.length === 0 ? <p className="empty">None held.</p> : (
            <ul className="rows">
              {d.outbox.map((m) => (
                <li key={m.id}>
                  <strong>{m.subject}</strong>
                  <span className="row-meta wrap">To {m.to} · {when(m.at)}</span>
                  <details className="row-note"><summary>Read it</summary><p className="details-text">{m.text}</p></details>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {tab === "activity" && d.appLog && (
        <Section id="log" title="App activity, latest 100" count={d.appLog.length} hint="Sign-ins and changes made in this app. Kept 12 months. No notes or scores are stored.">
          {d.appLog.length === 0 ? <p className="empty">Nothing yet.</p> : (
            <FirstRows rows={d.appLog} what="entries">
              {(shown) => (
                <table className="dtable">
                  <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Result</th></tr></thead>
                  <tbody>
                    {shown.map((r, i) => (
                      <tr key={r.at + i}>
                        <td data-label="When">{when(r.at)}</td>
                        <td data-label="Who">{r.actor ?? "Unknown"}</td>
                        <td data-label="What">{actionLabel(r.action)}{r.detail && <span className="muted"> · {r.detail}</span>}</td>
                        <td data-label="Result">{r.outcome === "ok" ? "OK" : r.outcome === "denied" ? "Refused" : "Error"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </FirstRows>
          )}
        </Section>
      )}
    </>
  );
}

function when(iso: string | null): string {
  if (!iso) return "–";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "–";
  return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
