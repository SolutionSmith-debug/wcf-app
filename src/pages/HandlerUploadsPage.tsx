import { useState } from "react";
import { api, errorText } from "../lib/api";
import { ago, shortDate } from "../lib/format";
import { money, type StaffUpload } from "../lib/handler";
import { navigate } from "../lib/router";
import { useData } from "../lib/useData";
import { PersonLink, Section } from "../components/Section";

const KIND: Record<StaffUpload["kind"], string> = { photo: "Training photo", video: "Training video", receipt: "Receipt", document: "Dog record" };

/** Service Dog: what handlers sent from the app. Photos and videos play here; receipts and records open in Salesforce. */
export function HandlerUploadsPage({ show }: { show: "new" | "all" }) {
  const { data: d, err, reload } = useData(() => api.handlerUploads(show), `handler-${show}`);
  const head = (
    <div className="page-head">
      <h1>Handler uploads</h1>
      <p className="fresh">Training photos and videos, dog expense receipts and dog records sent by handlers in the member app.</p>
    </div>
  );
  return (
    <>
      {head}
      <div className="chips" role="group" aria-label="Which uploads">
        <button type="button" className="chip" aria-pressed={show === "new"} onClick={() => navigate("/service-dog/uploads")}>Not seen yet</button>
        <button type="button" className="chip" aria-pressed={show === "all"} onClick={() => navigate("/service-dog/uploads?show=all")}>All recent</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <Section id="totals" title={`Dog expenses in ${d.year}`} count={d.totals.length} hint="Receipts handlers sent, by the date on the receipt.">
            {d.totals.length === 0 ? <p className="empty">No receipts this year.</p> : (
              <table className="dtable">
                <thead><tr><th scope="col">Dog</th><th scope="col">Handler</th><th scope="col">Receipts</th><th scope="col">Total</th></tr></thead>
                <tbody>
                  {d.totals.map((t) => (
                    <tr key={`${t.dogName}-${t.handlerName}`}><td data-label="Dog">{t.dogName}</td><td data-label="Handler">{t.handlerName}</td><td data-label="Receipts">{t.count}</td><td data-label="Total">{money(t.total)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
          <Section id="uploads" title={show === "new" ? "Not seen yet" : "Recent uploads"} count={d.items.length}
            hint="Marking something seen stops the handler from taking it back.">
            {d.items.length === 0 ? <p className="empty">{show === "new" ? "Nothing new." : "Nothing yet."}</p> : (
              <ul className="sent">
                {d.items.map((u) => <Item key={u.id} u={u} onSeen={reload} />)}
              </ul>
            )}
          </Section>
        </>
      )}
    </>
  );
}

function Item({ u, onSeen }: { u: StaffUpload; onSeen: () => void }) {
  const [media, setMedia] = useState<{ url: string; type: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const title = [KIND[u.kind], u.category].filter(Boolean).join(": ");
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li>
      <p className="sent-head"><strong>{title}</strong>{u.date && <> · {shortDate(u.date)}</>} · sent {ago(u.sentAt)}</p>
      <p className="sent-meta">
        <PersonLink id={u.handlerId} name={u.handlerName} />{u.dogName && <> · {u.dogName}</>}
        {u.amount !== null && <> · {money(u.amount)}{u.vendor ? ` at ${u.vendor}` : ""}</>}
        {u.autofilled && <> · {u.changed ? "read from the receipt, then corrected by the handler" : "read from the receipt"}</>}
      </p>
      {u.note && <p className="sent-note">{u.note}</p>}
      {msg && <p className="error" role="alert">{msg}</p>}
      {media && (media.type.startsWith("video/")
        ? <video className="media" controls preload="metadata" src={media.url} aria-label={`${title} from ${u.handlerName}`} />
        : <img className="media" src={media.url} alt={`${title} from ${u.handlerName}`} />)}
      <div className="row-actions">
        {(u.kind === "photo" || u.kind === "video") && !media && (
          <button type="button" className="btn-line" disabled={busy} onClick={() => void run(async () => setMedia(await api.handlerPlay(u.id)))}>
            {u.kind === "video" ? "Play" : "Show"}<span className="sr-only"> {title} from {u.handlerName}</span>
          </button>
        )}
        {u.fileUrl && <a className="btn-line" href={u.fileUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> (opens in a new tab)</span></a>}
        {!u.seen && (
          <button type="button" className="btn-line" disabled={busy} onClick={() => void run(async () => { await api.handlerSeen(u.id); onSeen(); })}>
            Mark seen<span className="sr-only"> {title} from {u.handlerName}</span>
          </button>
        )}
        {u.seen && <span className="muted small">Seen</span>}
      </div>
    </li>
  );
}
