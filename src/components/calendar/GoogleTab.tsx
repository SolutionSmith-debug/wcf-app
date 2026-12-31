import { useState } from "react";
import { ApiError } from "../../lib/api";
import type { GoogleSetup } from "../../lib/booking";
import { calendarError, googleApi } from "../../lib/calendar-api";
import { ago } from "../../lib/format";
import { useData } from "../../lib/useData";
import { LoadError } from "../LoadError";
import { Section } from "../Section";

const STATE: Record<GoogleSetup["state"], string> = {
  off: "Google Calendar isn’t set up for this app yet.",
  ready: "Google Calendar is ready to connect.",
  ok: "Connected.",
  lapsed: "Google ended the connection, so the two calendars are no longer kept in step. Connect it again.",
};
/** What Google's page sent the person back with (worker/google-calendar.ts). */
const SAID: Record<string, string> = {
  connected: "Connected. The next step is to share the calendar with staff, below.",
  cancelled: "You left Google’s page before saying yes, so nothing changed.",
  expired: "That took too long, or was opened in another browser. Press Connect again.",
  wrong_account: "That wasn’t a WCF account. Press Connect again and choose one that ends in WCF’s own address.",
  not_allowed: "The box for the calendar wasn’t ticked on Google’s page. Press Connect again and tick it.",
  failed: "Google didn’t finish the connection. Press Connect again.",
};

/** Connecting WCF's Google calendar, and what it holds. The app makes its own calendar and can't open any other. */
export function GoogleTab() {
  const [again, setAgain] = useState(0), { data: d, err, retry } = useData(async () => googleApi.setup().catch((e: unknown) => { if (e instanceof ApiError && e.status === 403) return "closed" as const; throw e; }), `google-setup-${again}`, { text: calendarError });
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [bad, setBad] = useState<string | null>(null);
  const [said, setSaid] = useState(() => SAID[new URLSearchParams(window.location.search).get("google") ?? ""] ?? "");
  const press = async (work: () => Promise<void>) => {
    setBusy(true);
    setBad(null);
    setSaid("");
    try { await work(); } catch (e) { setBad(calendarError(e)); } finally { setBusy(false); }
  };
  const connect = () => press(async () => { window.location.assign((await googleApi.connect()).url); });
  const stop = () => press(async () => { await googleApi.disconnect(); setSure(false); setSaid("Disconnected. The calendar stays in Google, and connecting again picks it up where it was."); setAgain((n) => n + 1); });
  return (
    <>
      <Section id="google" title="WCF’s Google calendar">
        {said && <p className="notice-plain" role="status">{said}</p>}
        {!d ? (err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>) : d === "closed" ? <p>An admin connects Google Calendar here. Once it&rsquo;s connected, what staff add shows under the Calendar tab.</p> : (
          <>
            <p>{STATE[d.state]}{d.state === "ok" && d.account ? ` ${d.account} owns the calendar.` : ""}{d.state === "ok" && d.syncedAt ? ` Brought in step ${ago(d.syncedAt)}.` : ""}</p>
            {bad && <p className="error" role="alert">{bad}</p>}
            {sure ? (
              <div className="notice-plain">
                <p>Disconnect Google Calendar? What staff added stops showing here, and new bookings stop showing there. Nothing in Google is deleted.</p>
                <p className="row-actions"><button type="button" className="btn-stop" disabled={busy} onClick={() => void stop()}>Yes, disconnect</button><button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button></p>
              </div>
            ) : d.state !== "off" && (
              <p className="row-actions">
                {d.state === "ok" ? <>{d.url && <a className="go" href={d.url} target="_blank" rel="noopener noreferrer">Open it in Google Calendar<span className="sr-only"> (opens in a new tab)</span></a>}<button type="button" className="btn-line" disabled={busy} onClick={() => setSure(true)}>Disconnect</button></>
                  : <button type="button" className="btn-red" disabled={busy} onClick={() => void connect()}>Connect Google Calendar</button>}
              </p>
            )}
            {(d.state === "ready" || d.state === "lapsed") && <p className="hint">Google asks which account to use. Pick a WCF one that will stay, because it owns the calendar.</p>}
          </>
        )}
      </Section>
      {d && d !== "closed" && d.state === "ok" && (
        <Section id="share" title="Get it on staff phones">
          <ol className="steps-plain">
            <li>Open the calendar in Google with the button above, signed in as {d.account ?? "the account that connected it"}.</li>
            <li>Under &ldquo;My calendars&rdquo;, point at the calendar, open its three dots and choose &ldquo;Settings and sharing&rdquo;.</li>
            <li>Under &ldquo;Shared with&rdquo;, add each staff member. &ldquo;Make changes to events&rdquo; lets them add to it from their phone.</li>
            <li>Google emails each of them a link. After they press it, the calendar shows in their own Google Calendar.</li>
          </ol>
        </Section>
      )}
      <Section id="what" title="What goes where">
        <ul className="plain-list">
          <li>The app makes one calendar of its own and can&rsquo;t open any other. Nobody&rsquo;s own calendar is read.</li>
          <li>Bookings, class nights, training sessions, closed times and the WCF events members can see go onto it, with the time only. No names, no notes and no links, because it is on people&rsquo;s phones.</li>
          <li>What staff add in Google shows in the Team Room too.</li>
          <li>Changing or deleting a booking in Google changes nothing here: the app puts it back within the hour. Change it under Bookings.</li>
          <li>Something staff add doesn&rsquo;t stop members from booking at that time. Close booking during it if it should.</li>
        </ul>
      </Section>
    </>
  );
}
