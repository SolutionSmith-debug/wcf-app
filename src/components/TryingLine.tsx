import { useState } from "react";
import { api, errorText } from "../lib/api";
import { dueDate } from "../lib/format";
import { tryingWords, type Trying } from "../lib/trying";
import type { WorkItem } from "../lib/types";

/** Someone staff couldn't reach: how the automatic emails stand, and the button that stops them or starts them again. */
export function TryingLine({ id, name, trying, onChanged }: { id: string; name: string; trying: Trying; onChanged?: (item: WorkItem | null) => void }) {
  const [now, setNow] = useState({ of: trying, trying });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const t = now.of === trying ? now.trying : trying;
  const go = t.state === "emailing" ? "stop" as const : "start" as const;
  // Starting them again can't help someone who must not be written to, or while they are switched off.
  const can = go === "stop" || (t.on && t.why !== "do_not_contact" && t.why !== "opted_out");
  const press = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { item } = await api.reachEmails(id, go);
      if (item.trying) setNow({ of: trying, trying: item.trying });
      setMsg({ ok: true, text: go === "stop" ? "Stopped. They stay on this list." : "Started again." });
      onChanged?.(item);
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="trying">
      <p>
        {tryingWords(t, dueDate)}{" "}
        {can && <button type="button" className="link-btn" disabled={busy} onClick={() => void press()}>{go === "stop" ? "Stop the emails" : "Start the emails again"}<span className="sr-only"> to {name}</span></button>}
      </p>
      {msg && <p className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
    </div>
  );
}
