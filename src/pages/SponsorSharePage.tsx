import "../styles/donor-pages.css";
import { useId, useRef, useState } from "react";
import { todayEt } from "../lib/format";
import { CAPTION_MAX, CHANNELS, captions, type CaptionInput, type Channel, type Voice } from "../lib/sponsor-caption";
import { useData } from "../lib/useData";
import { signupsApi } from "../lib/event-signups-api";
import { wholeJpeg } from "../member/photo-crop";

const MOST = 10;
interface Shot { key: number; name: string; preview: string }

/** The picture as a file a sponsor can post: made smaller here, with where it was taken left out. */
async function fileOf(s: Shot): Promise<File> {
  const raw = atob(s.preview.slice(s.preview.indexOf(",") + 1));
  return new File([Uint8Array.from(raw, (ch) => ch.charCodeAt(0))], s.name, { type: "image/jpeg" });
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/**
 * Photos for sponsors: event photos and a ready caption for a sponsor's own marketing (A.J. and Seth, Dec 23 2026). It all
 * happens in this browser. The app saves and sends nothing: staff share it from their own phone or email.
 */
export function SponsorSharePage() {
  const id = useId(), today = todayEt();
  // Only staff who may see event sign-ups get a list to pick from. Everyone else types the event.
  const events = useData(() => signupsApi.events(), "share-events").data;
  const [v, setV] = useState<CaptionInput>({ sponsor: "", event: "", date: "", gave: "", channel: "social", voice: "sponsor" });
  const [turn, setTurn] = useState(0);
  const [typed, setTyped] = useState<string | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const next = useRef(1), file = useRef<HTMLInputElement>(null);

  const all = captions(v, today), text = typed ?? all[turn % all.length];
  // A new fact writes the caption again, so what someone changed by hand would be out of date.
  const set = (x: Partial<CaptionInput>) => { setV((o) => ({ ...o, ...x })); setTyped(null); setMsg(null); };
  const missing = !v.sponsor.trim() ? "Type the sponsor's name first." : !v.event.trim() ? "Type the event's name first." : null;

  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    setBusy(true);
    setMsg(null);
    const room = MOST - shots.length, made: Shot[] = [];
    let bad = 0;
    for (const f of files.slice(0, room)) {
      const r = await wholeJpeg(f);
      if (typeof r === "string") bad++;
      else { const key = next.current++; made.push({ key, name: `wcf-${slug(v.event) || "event"}-${key}.jpg`, preview: r.preview }); }
    }
    setShots((o) => [...o, ...made]);
    if (made.length) setAgreed(false);   // the yes was about the photos that were there
    setBusy(false);
    if (file.current) file.current.value = "";
    const said = [bad > 0 && `${bad} ${bad === 1 ? "picture" : "pictures"} couldn't be used. Choose JPG or PNG photos.`, files.length > room && `Only ${MOST} photos fit at a time.`].filter(Boolean).join(" ");
    if (said) setMsg({ ok: false, text: said });
  };
  /** Runs one of the buttons, once what it needs is there. */
  const go = async (photos: boolean, work: () => Promise<string | null>) => {
    if (missing) return setMsg({ ok: false, text: missing });
    if (photos && shots.length > 0 && !agreed) return setMsg({ ok: false, text: "Check the photos and tick the box under them first." });
    try {
      const done = await work();
      setMsg(done ? { ok: true, text: done } : null);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setMsg({ ok: false, text: "That didn't work on this device. Copy the caption and download the photos instead." });
    }
  };
  const copy = () => go(false, async () => { await navigator.clipboard.writeText(text); return "Caption copied."; });
  const download = () => go(true, async () => {
    for (const s of shots) {
      const url = URL.createObjectURL(await fileOf(s)), a = document.createElement("a");
      a.href = url;
      a.download = s.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    return `${shots.length} ${shots.length === 1 ? "photo" : "photos"} downloaded. If only one shows, your browser may be asking to allow the rest.`;
  });
  const share = () => go(true, async () => {
    const files = await Promise.all(shots.map(fileOf));
    if (files.length && !navigator.canShare?.({ files })) throw new Error("no files");
    await navigator.share({ text, ...(files.length ? { files } : {}) });
    return null;
  });
  const email = () => go(false, async () => {
    const body = `Here is a caption you're welcome to use or change${shots.length ? ", with photos attached" : ""}:\n\n${text}\n\nThank you for your support.\nWarriors Choice Foundation`;
    location.href = `mailto:?subject=${encodeURIComponent(`${shots.length ? "Photos and a caption" : "A caption"} from ${v.event.trim()}`)}&body=${encodeURIComponent(body)}`;
    return shots.length ? "Your email app opens with the caption. Download the photos and attach them yourself." : "Your email app opens with the caption.";
  });

  return (
    <>
      <div className="page-head">
        <h1>Photos for sponsors</h1>
        <p className="fresh">Give a sponsor event photos and a caption their marketing team can post. Nothing here is saved, and the app sends nothing: you share it yourself.</p>
      </div>
      <div className="share-cols">
        <section className="panel" aria-labelledby={`${id}-w`}>
          <div className="panel-head"><h2 id={`${id}-w`}>What happened</h2></div>
          <div className="field">
            <label htmlFor={`${id}-s`}>Sponsor</label>
            <input id={`${id}-s`} value={v.sponsor} maxLength={CAPTION_MAX.sponsor} autoComplete="off" onChange={(e) => set({ sponsor: e.target.value })} />
          </div>
          {events?.canSee && events.events.length > 0 && (
            <div className="field">
              <label htmlFor={`${id}-p`}>Fill in from an event <span className="hint-inline">(optional)</span></label>
              <select id={`${id}-p`} value="" onChange={(e) => { const x = events.events.find((y) => y.id === e.target.value); if (x) set({ event: x.name.slice(0, CAPTION_MAX.event), date: x.start.slice(0, 10) }); }}>
                <option value="">Choose an event</option>
                {events.events.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor={`${id}-e`}>Event</label>
            <input id={`${id}-e`} value={v.event} maxLength={CAPTION_MAX.event} autoComplete="off" aria-describedby={`${id}-eh`} onChange={(e) => set({ event: e.target.value })} />
            <span className="hint" id={`${id}-eh`}>Only an event the public may know about.</span>
          </div>
          <div className="field">
            <label htmlFor={`${id}-d`}>Date <span className="hint-inline">(optional)</span></label>
            <input id={`${id}-d`} type="date" value={v.date} onChange={(e) => set({ date: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-g`}>What they provided <span className="hint-inline">(optional)</span></label>
            <input id={`${id}-g`} value={v.gave} maxLength={CAPTION_MAX.gave} placeholder="lunch for 120 guests" autoComplete="off" onChange={(e) => set({ gave: e.target.value })} />
          </div>
        </section>
        <section className="panel" aria-labelledby={`${id}-ph`}>
          <div className="panel-head"><h2 id={`${id}-ph`}>Photos</h2></div>
          <div className="field">
            <label htmlFor={`${id}-f`}>Add photos</label>
            <p className="hint" id={`${id}-fh`}>Up to {MOST}. They stay on this device, and where they were taken is left out.</p>
            <input ref={file} id={`${id}-f`} type="file" accept="image/*" multiple aria-describedby={`${id}-fh`} disabled={busy || shots.length >= MOST} onChange={(e) => void add(e.target.files)} />
          </div>
          {busy && <p role="status">Getting them ready…</p>}
          {shots.length > 0 && (
            <>
              <ul className="share-photos">
                {shots.map((s, i) => (
                  <li key={s.key}><img src={s.preview} alt={`Photo ${i + 1}`} /><button type="button" className="link-btn" onClick={() => setShots((o) => o.filter((x) => x.key !== s.key))}>Remove<span className="sr-only"> photo {i + 1}</span></button></li>
                ))}
              </ul>
              <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> <span>Everyone you can recognize in these photos agreed to be in WCF&rsquo;s photos and to a sponsor using them, and no one is shown as being in a program.</span></label>
            </>
          )}
        </section>
      </div>
      <section className="panel" aria-labelledby={`${id}-c`}>
        <div className="panel-head"><h2 id={`${id}-c`}>Caption</h2></div>
        <div className="share-cols">
          <div className="field">
            <label htmlFor={`${id}-v`}>Who posts it</label>
            <select id={`${id}-v`} value={v.voice} onChange={(e) => { set({ voice: e.target.value as Voice }); setTurn(0); }}>
              <option value="sponsor">The sponsor</option>
              <option value="wcf">WCF, to thank them</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-ch`}>Where</label>
            <select id={`${id}-ch`} value={v.channel} onChange={(e) => { set({ channel: e.target.value as Channel }); setTurn(0); }}>
              {(Object.keys(CHANNELS) as Channel[]).map((k) => <option key={k} value={k}>{CHANNELS[k]}</option>)}
            </select>
          </div>
        </div>
        <div className="field share-text">
          <label htmlFor={`${id}-t`}>Change anything you like</label>
          <textarea id={`${id}-t`} rows={v.channel === "short" ? 4 : 10} value={text} aria-describedby={`${id}-n`} onChange={(e) => { setTyped(e.target.value); setMsg(null); }} />
          <p className="share-count" id={`${id}-n`}>{text.length} characters{v.channel === "short" && text.length > CAPTION_MAX.short && `. X allows ${CAPTION_MAX.short}, so shorten it for there`}</p>
        </div>
        {msg && <p className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
        <div className="row-actions">
          <button type="button" className="btn-red" onClick={() => void copy()}>Copy caption</button>
          {shots.length > 0 && <button type="button" className="btn-line" onClick={() => void download()}>Download photos</button>}
          {"share" in navigator && <button type="button" className="btn-line" onClick={() => void share()}>Share</button>}
          <button type="button" className="btn-line" onClick={() => void email()}>Email the caption</button>
          <button type="button" className="link-btn" onClick={() => { setTyped(null); setTurn((n) => n + 1); setMsg(null); }}>Another version</button>
        </div>
      </section>
    </>
  );
}
