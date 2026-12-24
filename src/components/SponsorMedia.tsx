import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MEDIA_MAX, SPONSOR_VIDEO_BYTES, oneLine, type StaffListing } from "../lib/donor-pages";
import { VIDEO_BIG, VIDEO_NO, addMediaPhoto, addMediaVideo, donorPagesError, listingMedia, removeMedia } from "../lib/donor-pages-api";
import { cleanVideo } from "../lib/mp4";
import { stillOf } from "../lib/video-still";
import { wholeJpeg } from "../member/photo-crop";
import { guessType } from "../member/upload";
import { MediaTile } from "./SponsorGallery";

const NO_PHOTO: Record<Exclude<Awaited<ReturnType<typeof wholeJpeg>>, object>, string> = {
  cant_open: "That picture can't be opened on this device. Choose a JPG or PNG photo.",
  too_small: "That picture is too small. Choose a bigger photo.",
  too_thin: "That picture is too long and thin. Choose another photo.",
  too_big: "That picture is too big. Choose another photo.",
};
type Ready = { kind: "photo"; jpeg: string; preview: string } | { kind: "video"; video: Blob; type: string; jpeg: string; preview: string };

/** The photo or video as it will be sent, with where it was taken left out, or why it can't be. */
async function ready(f: File): Promise<Ready | string> {
  const type = guessType(f);
  if (!type.startsWith("video/")) {
    const r = await wholeJpeg(f);
    return typeof r === "string" ? NO_PHOTO[r] : { kind: "photo", jpeg: r.base64, preview: r.preview };
  }
  if (f.size > SPONSOR_VIDEO_BYTES) return VIDEO_BIG;
  if (type !== "video/mp4" && type !== "video/quicktime") return VIDEO_NO;
  const still = await stillOf(f), video = still && (await cleanVideo(f));
  if (!still || !video) return VIDEO_NO;
  const r = await wholeJpeg(new File([still], "still.jpg", { type: "image/jpeg" }));
  return typeof r === "string" ? VIDEO_NO : { kind: "video", video, type, jpeg: r.base64, preview: r.preview };
}

/** Staff add and take off the photos and videos donors see under one sponsorship. */
export function SponsorMedia({ l, onDone, onChanged }: { l: StaffListing; onDone: () => void; onChanged: () => void }) {
  const id = useId();
  const [picked, setPicked] = useState<Ready | null>(null);
  const [caption, setCaption] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<"open" | "send" | "remove" | null>(null);
  const [sent, setSent] = useState(0);
  const [asked, setAsked] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null), said = useRef<HTMLParagraphElement>(null), stop = useRef<AbortController | null>(null);
  useEffect(() => { box.current?.focus(); return () => stop.current?.abort(); }, []);
  useEffect(() => { if (msg) said.current?.focus(); }, [msg]);

  const clear = () => {
    setPicked(null);
    setCaption("");
    if (file.current) file.current.value = "";
  };
  const pick = async (f: File | undefined) => {
    setMsg(null);
    setPicked(null);
    if (!f) return;
    setBusy("open");
    const r = await ready(f).catch(() => "That file can't be used. Choose another one.");
    setBusy(null);
    if (typeof r !== "string") return setPicked(r);
    if (file.current) file.current.value = "";
    setMsg({ ok: false, text: r });
  };
  const run = async (what: "send" | "remove", work: () => Promise<unknown>, done: string) => {
    setMsg(null);
    setBusy(what);
    try {
      await work();
      setMsg({ ok: true, text: done });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof DOMException && e.name === "AbortError" ? "Stopped. Nothing was added." : donorPagesError(e) });
      return false;
    } finally {
      setBusy(null);
      onChanged();
    }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const words = oneLine(caption);
    if (!picked) return setMsg({ ok: false, text: "Choose a photo or a video first." });
    if (!words) return setMsg({ ok: false, text: "Say what it shows." });
    setSent(0);
    stop.current = new AbortController();
    const signal = stop.current.signal;
    const work = () => (picked.kind === "photo" ? addMediaPhoto(l, words, picked.jpeg) : addMediaVideo(l, words, picked.video, picked.type, picked.jpeg, (n, all) => setSent(Math.floor((n / all) * 100)), signal));
    if (await run("send", work, l.status === "Draft" ? "Added. Donors see it once this is open." : "Added. Donors can see it now.")) clear();
  };
  const media = listingMedia(l), count = (k: "photo" | "video") => l.media.filter((m) => m.kind === k).length;
  return (
    <div className="notice-plain" role="group" ref={box} tabIndex={-1} aria-label={`Photos and videos of ${l.title}`}>
      <p className="dp-tight">Donors see these under {l.title}, newest first. {count("photo")} of {MEDIA_MAX.photos} photos and {count("video")} of {MEDIA_MAX.videos} videos used.</p>
      {msg && <p ref={said} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {media.length > 0 && (
        <ul className="sp-manage">
          {media.map((m) => (
            <li key={m.key}>
              <MediaTile m={m} />
              {asked === m.key ? (
                <div className="row-actions">
                  <button type="button" className="btn-line" disabled={busy !== null} onClick={() => void run("remove", () => removeMedia(m.key), "Taken off. Donors don't see it any more.").then(() => setAsked(null))}>{busy === "remove" ? "Taking it off…" : "Yes, take it off for good"}</button>
                  <button type="button" className="link-btn" onClick={() => setAsked(null)}>Keep it</button>
                </div>
              ) : <button type="button" className="link-btn" disabled={busy !== null} onClick={() => setAsked(m.key)}>Take off<span className="sr-only">: {m.caption}</span></button>}
            </li>
          ))}
        </ul>
      )}
      <form className="sp-add" noValidate onSubmit={(e) => void add(e)}>
        <ul className="tips">
          <li>Show what the gifts pay for: the dog training, new gear, a classroom being set up.</li>
          <li>No one WCF serves, no children, no names, house numbers or license plates. Never the person a dog may go to.</li>
        </ul>
        <div className="field">
          <label htmlFor={`${id}-f`}>Photo or video</label>
          <p className="hint" id={`${id}-fh`}>Videos: MP4 or MOV, up to {SPONSOR_VIDEO_BYTES / 1024 / 1024} MB, about a minute from a phone. Where it was taken is left out before it&rsquo;s sent.</p>
          <input ref={file} id={`${id}-f`} type="file" accept="image/*,video/mp4,video/quicktime" aria-describedby={`${id}-fh`} disabled={busy !== null} onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
        {busy === "open" && <p role="status">Getting it ready…</p>}
        {picked && <img className="sp-picked" src={picked.preview} alt={picked.kind === "video" ? "A still from the video you chose" : "The photo you chose"} />}
        <div className="field">
          <label htmlFor={`${id}-c`}>What it shows</label>
          <input id={`${id}-c`} value={caption} maxLength={MEDIA_MAX.caption} placeholder="Juniper on her first long leash walk" aria-describedby={`${id}-ch`} disabled={busy === "send"} onChange={(e) => setCaption(e.target.value)} />
          <span className="hint" id={`${id}-ch`}>Donors read this under it. For a video, say what someone would hear, too.</span>
        </div>
        {busy === "send" && picked?.kind === "video" && <p><progress max={100} value={sent} aria-label="Sending the video" /> {sent < 100 ? `${sent}% sent` : "Checking it…"} <button type="button" className="link-btn" onClick={() => stop.current?.abort()}>Stop</button></p>}
        <div className="row-actions">
          <button type="submit" className="btn-red" disabled={busy !== null}>{busy === "send" ? "Adding…" : "Add it"}</button>
          <button type="button" className="btn-line" disabled={busy === "send"} onClick={onDone}>Done</button>
        </div>
      </form>
    </div>
  );
}
