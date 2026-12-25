import { useState } from "react";
import { ApiError, errorText, staffSend } from "../lib/api";
import { SENDER_USE, type MailSetup } from "../lib/mail-setup";
import { useData } from "../lib/useData";
import { Section } from "./Section";

// Systems & Governance: sending email through Google as WCF's info address, and which address each kind goes out from (worker/google-mail.ts).

const read = () => staffSend<MailSetup>("/api/mail-setup");
const post = <T,>(step: "connect" | "test" | "disconnect") => staffSend<T>(`/api/mail-setup/${step}`, { method: "POST" });

const STATE: Record<MailSetup["state"], string> = {
  off: "Google isn't set up for this app yet.",
  ready: "Google is ready to connect. Until then, emails are held in the list below.",
  ok: "Connected to Google. The app can send as WCF, and can't read any mailbox.",
  lapsed: "Google stopped accepting the connection, so emails aren't going out. Connect it again.",
};
const REAL: Record<MailSetup["real"], string> = {
  nobody: "Real email is off here: nobody gets any.",
  admin: "Only WCF's admin mailbox gets real email here. Everyone else's is held in the list below.",
  listed: "Only the addresses on this app's list get real email here.",
  everyone: "Everyone gets real email from here.",
};
/** What Google's page sent the person back with. */
const SAID: Record<string, string> = {
  connected: "Connected. Send the test emails next.", cancelled: "You left Google's page before saying yes, so nothing changed.",
  expired: "That took too long, or was opened in another browser. Press Connect again.",
  wrong_mailbox: "That was a different mailbox. Press Connect again and choose WCF's info address.",
  not_allowed: "The box that lets the app send email wasn't ticked. Press Connect again and tick it.",
  failed: "Google didn't finish the connection. Press Connect again.",
};

export function MailSetupPanel() {
  const [again, setAgain] = useState(0);
  const { data: d, err } = useData(read, `mail-setup-${again}`);
  const [busy, setBusy] = useState(false), [ending, setEnding] = useState(false);
  const [said, setSaid] = useState(() => SAID[new URLSearchParams(window.location.search).get("mail") ?? ""] ?? "");

  async function press(work: () => Promise<string>) {
    setBusy(true);
    setSaid("");
    try {
      setSaid(await work());
    } catch (e) {
      setSaid(e instanceof ApiError && e.code === "not_set_up" ? "Google isn't set up for this app yet." : errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const connect = () => press(async () => {
    window.location.assign((await post<{ url: string }>("connect")).url);
    return "Opening Google…";
  });
  const test = () => press(async () => {
    const { results } = await post<{ results: { result: string }[] }>("test");
    const sent = results.filter((r) => r.result === "sent").length;
    return sent === results.length ? `All ${sent} test emails went to WCF's admin mailbox. Check who each one says it is from.` : `${sent} of ${results.length} test emails went out.`;
  });
  const disconnect = () => press(async () => {
    await post("disconnect");
    setEnding(false);
    setAgain((n) => n + 1);
    return "Disconnected. Emails are held again.";
  });

  return (
    <Section id="mail-setup" title="Email the app sends">
      {err ? <p className="error" role="alert">{err}</p> : !d ? <p className="empty">Loading…</p> : (
        <>
          <p>{STATE[d.state]} {REAL[d.real]}</p>
          <table className="dtable">
            <thead><tr><th scope="col">Sent from</th><th scope="col">Which emails</th></tr></thead>
            <tbody>{d.senders.map((s) => <tr key={s.key}><td data-label="Sent from">{s.address}</td><td data-label="Which emails">{SENDER_USE[s.key]}</td></tr>)}</tbody>
          </table>
          <div className="row-actions">
            {(d.state === "ready" || d.state === "lapsed") && <button type="button" className="btn-red" disabled={busy} onClick={connect}>Connect Google</button>}
            {d.state === "ok" && !ending && <>
              <button type="button" className="btn-red" disabled={busy || d.real === "nobody"} onClick={test}>Send test emails</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setEnding(true)}>Disconnect</button>
            </>}
            {ending && <>
              <button type="button" className="btn-stop" disabled={busy} onClick={disconnect}>Yes, stop sending email</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setEnding(false)}>Keep it</button>
            </>}
          </div>
        </>
      )}
      <p role="status">{said}</p>
    </Section>
  );
}
