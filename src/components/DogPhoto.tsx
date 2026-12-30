// A dog's photo (Seth, Dec 23 2026: "The dogs should have pictures too"). Its handler adds or changes it on My dog; staff
// do on Handler practice. The Practice log only shows it.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { markFor } from "../lib/page-mark";
import { keepPage } from "../member/keep-page";
import { PhotoPicker, photoError, type Picked } from "../member/PhotoPicker";
import { toJpeg } from "../member/photo-crop";

export const memberDogPhoto = (ref: string) => `/api/member/handler/dog/${encodeURIComponent(ref)}/photo`;
export const staffDogPhoto = (ref: string) => `/api/handler-uploads/dog/${encodeURIComponent(ref)}/photo`;

const TIPS = ["Just your dog, with their face easy to see.", "No people in the picture."];
const STAFF_TIPS = ["Just the dog, with their face easy to see.", "No people in the picture."];

async function send(url: string, jpeg: Blob): Promise<void> {
  const res = await fetch(url, { method: "POST", body: jpeg, credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "image/jpeg", "X-WCF-App": "1", ...markFor(url) } });
  if (res.ok) return;
  const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  throw new ApiError(res.status, typeof b.error === "string" ? b.error : `http_${res.status}`, b);
}

/** The picture in a circle, or the dog's first letter while there is none (or it can't be shown). The name is always beside it. */
export function DogFace({ src, name }: { src: string | null; name: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  return src && broken !== src
    ? <img className="avatar dog-face" src={src} alt="" width="72" height="72" loading="lazy" onError={() => setBroken(src)} />
    : <span className="avatar avatar-none dog-face" aria-hidden="true">{name.trim()[0]?.toUpperCase()}</span>;
}

/** The dog's picture and name, and a button that opens the form to add or change it. beside: another button, next to that one. */
export function DogPhoto({ url, name, has, staff = false, beside, onSaved }: { url: string; name: string; has: boolean; staff?: boolean; beside?: ReactNode; onSaved?: () => void }) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** The one just saved, shown from this device. */
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const shown = has || saved !== null;
  // The form has just closed, so the page is shorter: bring the new picture back into view.
  useEffect(() => {
    if (!saved) return;
    status.current?.focus({ preventScroll: true });
    status.current?.scrollIntoView({ block: "center" });
  }, [saved]);

  const close = () => { setOpen(false); setPicked(null); setProblem(null); };
  const save = async () => {
    if (!picked) return;
    setBusy(true);
    setProblem(null);
    try {
      const out = await toJpeg(picked.bmp, picked.frame);
      if (!out) throw new ApiError(0, "cant_draw");
      await (staff ? send(url, out.blob) : keepPage(() => send(url, out.blob)));
      setSaved(out.preview);
      close();
      onSaved?.();
    } catch (e) {
      setProblem(photoError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dog-photo">
      <div className="dog-photo-head">
        <DogFace src={saved ?? (has ? url : null)} name={name} />
        <div>
          <p className="lede">{name}</p>
          <div className="row-actions"><button ref={button} type="button" className="link-btn" aria-expanded={open} aria-controls={open ? formId : undefined} disabled={busy} onClick={() => (open ? close() : setOpen(true))}>
            {shown ? "Change photo" : "Add a photo"}<span className="sr-only"> of {name}</span>
          </button>{beside}</div>
          {saved && !open && <p className="hint" role="status" tabIndex={-1} ref={status}>Photo saved.</p>}
        </div>
      </div>
      {open && (
        <div className="panel" id={formId} role="group" aria-label={`Photo of ${name}`}>
          <PhotoPicker label={`Photo of ${name}`} picked={picked} onPick={(p) => { setProblem(null); setPicked(p); }} disabled={busy} tips={staff ? STAFF_TIPS : TIPS} />
          <p className="hint">{staff ? "The dog’s handler sees it in their app too." : "It’s saved to your dog’s record at WCF, where staff who work with you and your dog can see it."}</p>
          {problem && <p className="error" role="alert">{problem}</p>}
          <div className="row-actions">
            <button type="button" className="btn-red" disabled={busy || !picked} onClick={() => void save()}>{busy ? "Saving…" : "Save photo"}</button>
            <button type="button" className="link-btn" disabled={busy} onClick={() => { close(); button.current?.focus(); }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
