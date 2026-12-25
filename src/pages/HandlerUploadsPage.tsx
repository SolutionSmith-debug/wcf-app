import { useState } from "react";
import { api, errorText } from "../lib/api";
import { ago, shortDate } from "../lib/format";
import { money, mediaLook, type StaffDue, type StaffUpload, type StorageUse, type UploadsShow } from "../lib/handler";
import { navigate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";
import { FirstRows } from "../components/FirstRows";
import { PersonLink, Section } from "../components/Section";
import { Filter } from "../components/Filter";

const KIND: Record<StaffUpload["kind"], string> = { photo: "Training photo", video: "Training video", receipt: "Receipt", document: "Dog record" };

/** Service Dog: what handlers sent from the app. Photos and videos play here; receipts and records open in Salesforce. */
export function HandlerUploadsPage({ show }: { show: UploadsShow }) {
  const { data: d, err, reload, retry } = useData(() => api.handlerUploads(show), `handler-${show}`, { keep: true });
  const { list, used } = useKeepPlace<HTMLUListElement>(d);
  const head = (
    <div className="page-head">
      <h1>Handler uploads</h1>
      <p className="fresh">Training photos and videos, dog expense receipts and dog records sent by handlers in the member app.</p>
    </div>
  );
  return (
    <>
      {head}
      <Filter label="Show">
        <button type="button" className="chip" aria-pressed={show === "new"} onClick={() => navigate("/service-dog/uploads")}>Not seen yet</button>
        <button type="button" className="chip" aria-pressed={show === "all"} onClick={() => navigate("/service-dog/uploads?show=all")}>All recent</button>
        <button type="button" className="chip" aria-pressed={show === "media"} onClick={() => navigate("/service-dog/uploads?show=media")}>Photos and videos</button>
      </Filter>
      {err && <LoadError err={err} retry={retry} />}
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
          <ComingDue />
          <Section id="uploads" title={show === "new" ? "Not seen yet" : show === "media" ? "Photos and videos" : "Recent uploads"} count={d.items.length}
            hint={`${show === "media" ? "Largest first. " : ""}Marking something seen stops the handler from taking it back.`}>
            {d.items.length === 0 ? <p className="empty">{show === "new" ? "Nothing new." : "Nothing yet."}</p> : (
              <FirstRows key={show} rows={d.items} what="uploads">
                {(shown) => <ul ref={list} className="sent">{shown.map((u, i) => <Item key={u.id} u={u} onDone={() => { used(i); reload(); }} />)}</ul>}
              </FirstRows>
            )}
            {d.missing > 0 && (
              <p className="hint">
                These are the {show === "media" ? "largest" : "newest"} {d.items.length}. {d.missing.toLocaleString("en-US")} {show === "media" ? "smaller" : "older"} {d.missing === 1 ? "one isn\u2019t" : "ones aren\u2019t"} listed
                {show === "new" ? ": they are waiting too, and show here as you mark these seen." : "."}
              </p>
            )}
          </Section>
          {d.storage && <Storage u={d.storage} />}
        </>
      )}
    </>
  );
}

/** Dog records (shots, licenses) coming due in the next weeks or past due, from the next due dates handlers give. */
function ComingDue() {
  const { data: d, err, retry } = useData(() => api.handlerDue(), "handler-due");
  return (
    <Section id="due" title="Dog records coming due" count={d?.items.length}
      hint={d ? `Due in the next ${d.remindDays} days or past due, soonest first. Handlers see the same reminder and get an email ${d.remindDays} days before, 7 days before and the day after. A newer record of the same kind ends it.` : undefined}>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (d.items.length === 0 ? <p className="empty">Nothing coming due.</p> : (
        <ul className="due-list">
          {d.items.map((r, i) => <DueItem key={`${r.handlerId}-${r.dogName}-${r.what}-${i}`} r={r} />)}
        </ul>
      ))}
    </Section>
  );
}

function DueItem({ r }: { r: StaffDue["items"][number] }) {
  const when = r.days > 0 ? `due ${shortDate(r.dueOn)}, in ${r.days} day${r.days === 1 ? "" : "s"}` : r.days === 0 ? "due today" : `was due ${shortDate(r.dueOn)}, ${-r.days} day${r.days === -1 ? "" : "s"} ago`;
  return (
    <li className={r.days < 0 ? "past" : undefined}>
      <strong>{r.dogName}: {r.what}</strong>
      <span><PersonLink id={r.handlerId} name={r.handlerName} /> · {when}{r.date && <> · record dated {shortDate(r.date)}</>}
        {r.fileUrl && <> · <a className="link-btn" href={r.fileUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> ({r.dogName}: {r.what}, opens in a new tab)</span></a></>}
      </span>
    </li>
  );
}

function Item({ u, onDone }: { u: StaffUpload; onDone: () => void }) {
  const [media, setMedia] = useState<{ url: string; type: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const inApp = u.kind === "photo" || u.kind === "video";
  // A HEIC photo is tried as a picture first, because Safari can draw one. Where it can't be drawn, the button to download it stays.
  const [undrawn, setUndrawn] = useState(false);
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
      <p className="sent-head"><strong>{title}</strong>{u.date && <> · {shortDate(u.date)}</>} · sent {ago(u.sentAt)}{inApp && u.size > 0 && <> · {mb(u.size)}</>}</p>
      <p className="sent-meta">
        <PersonLink id={u.handlerId} name={u.handlerName} />{u.dogName && <> · {u.dogName}</>}
        {u.amount !== null && <> · {money(u.amount)}{u.vendor ? ` at ${u.vendor}` : ""}</>}
        {u.autofilled && <> · {u.changed ? "read from the receipt, then corrected by the handler" : "read from the receipt"}</>}
      </p>
      {u.note && <p className="sent-note">{u.note}</p>}
      {msg && <p className="error" role="alert">{msg}</p>}
      {media && mediaLook(media.type) === "video" && <video className="media" controls preload="metadata" src={media.url} aria-label={`${title} from ${u.handlerName}`} />}
      {media && mediaLook(media.type) === "picture" && <img className="media" src={media.url} alt={`${title} from ${u.handlerName}`} />}
      {media && mediaLook(media.type) === "file" && !undrawn && (
        <img className="media" src={media.url} alt={`${title} from ${u.handlerName}`} onError={() => setUndrawn(true)} />
      )}
      {media && mediaLook(media.type) === "file" && (
        <p>
          <a className="btn-line" href={media.url} download>Download the photo<span className="sr-only"> {title} from {u.handlerName}</span></a>
          {undrawn && <>{" "}<span className="hint">It&rsquo;s a HEIC photo, which most browsers can&rsquo;t show in a page.</span></>}
        </p>
      )}
      <div className="row-actions">
        {inApp && !media && (
          <button type="button" className="btn-line" disabled={busy} onClick={() => void run(async () => setMedia(await api.handlerPlay(u.id)))}>
            {u.kind === "video" ? "Play" : "Show"}<span className="sr-only"> {title} from {u.handlerName}</span>
          </button>
        )}
        {u.fileUrl && <a className="btn-line" href={u.fileUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> (opens in a new tab)</span></a>}
        {!u.seen && (
          <button type="button" className="btn-line" disabled={busy} onClick={() => void run(async () => { await api.handlerSeen(u.id); onDone(); })}>
            Mark seen<span className="sr-only"> {title} from {u.handlerName}</span>
          </button>
        )}
        {u.seen && <span className="muted small">Seen</span>}
        {inApp && !sure && (
          <button type="button" className="btn-line" disabled={busy} onClick={() => { setMsg(null); setSure(true); }}>Delete<span className="sr-only"> {title} from {u.handlerName}</span></button>
        )}
      </div>
      {sure && (
        <div className="notice-plain" role="group" aria-label={`Delete ${title} from ${u.handlerName}`}>
          <p>Delete this {u.kind} for good? {u.handlerName} won&rsquo;t see it in the app any more either, and isn&rsquo;t told. It can&rsquo;t be brought back.</p>
          <div className="row-actions">
            <button type="button" className="btn-line" autoFocus disabled={busy} onClick={() => setSure(false)}>Keep it</button>
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void run(async () => { await api.handlerRemove(u.id); onDone(); })}>{busy ? "Deleting…" : "Yes, delete it"}</button>
          </div>
        </div>
      )}
    </li>
  );
}

const gb = (n: number) => `${(n / 1e9).toFixed(n > 0 && n < 1e8 ? 2 : 1)} GB`;
const mb = (n: number) => (n < 1e6 ? "under 1 MB" : `${Math.round(n / 1e6)} MB`);
const num = (n: number) => n.toLocaleString("en-US");

/** Photo and video storage against what Cloudflare gives free. The app stops below the free line, so nothing is charged. */
function Storage({ u }: { u: StorageUse }) {
  const used = u.storedBytes + u.reservedBytes;
  return (
    <Section id="storage" title="Photo and video storage" hint={`Cloudflare stores up to ${gb(u.freeBytes)} free. The app stops taking new photos and videos before that, so the card on file is never charged.`}>
      {u.level !== "ok" && (
        <p className="notice-plain" role="status">
          {u.level === "full"
            ? "Storage is full: long videos may already be refused. To make room, choose Photos and videos above and delete what WCF no longer needs."
            : "Storage is filling up. Handlers can still send photos and videos for now."}
        </p>
      )}
      <table className="dtable">
        <thead><tr><th scope="col">What</th><th scope="col">Used</th><th scope="col">App stops at</th><th scope="col">Free from Cloudflare</th></tr></thead>
        <tbody>
          <tr><td data-label="What">Space ({num(u.files)} {u.files === 1 ? "file" : "files"})</td><td data-label="Used">{gb(used)}</td><td data-label="App stops at">{gb(u.stopBytes)}</td><td data-label="Free from Cloudflare">{gb(u.freeBytes)}</td></tr>
          <tr><td data-label="What">Writes this month</td><td data-label="Used">{num(u.writes)}</td><td data-label="App stops at">{num(u.stopWrites)}</td><td data-label="Free from Cloudflare">{num(u.freeWrites)}</td></tr>
          <tr><td data-label="What">Reads this month</td><td data-label="Used">{num(u.reads)}</td><td data-label="App stops at">{num(u.stopReads)}</td><td data-label="Free from Cloudflare">{num(u.freeReads)}</td></tr>
        </tbody>
      </table>
    </Section>
  );
}
