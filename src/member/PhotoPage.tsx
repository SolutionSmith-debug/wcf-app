import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { onLink } from "../lib/router";
import { MY_PHOTO_URL, memberApi, memberError } from "./api";
import { Message, useAction, useMemberRead } from "./parts";
import { MAX_ZOOM, draw, openPicture, startFraming, toJpeg, type Framing } from "./photo-crop";

function photoError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "bad_file" || e.code === "cant_draw") return "That picture couldn't be used. Choose another photo, or take a new one.";
    if (e.code === "too_big") return "That picture is too big to send. Choose another photo.";
  }
  return memberError(e);
}

/**
 * "Add your photo": straight after a member creates their account, and any time from My steps or Account.
 * Seth, Dec 21 2026: asked at sign-up, "Not now" allowed; classmates and graduates see it with the member's name.
 */
export function PhotoPage({ welcome, onEnd }: { welcome: boolean; onEnd: (why: string) => void }) {
  const status = useMemberRead(memberApi.photoStatus, onEnd);
  /** What saving or removing here changed, ahead of the status read. */
  const [has, setHas] = useState<boolean | null>(null);
  /** The photo just saved, shown from this device so an older copy is never shown in its place. */
  const [saved, setSaved] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [frame, setFrame] = useState<Framing>({ zoom: 1, x: 0.5, y: 0.5 });
  const [removing, setRemoving] = useState(false);
  const a = useAction(photoError);
  const fileId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hasPhoto = has ?? status.data?.photo ?? null;

  useEffect(() => {
    if (bmp && canvas.current) draw(canvas.current, bmp, frame);
  }, [bmp, frame]);
  useEffect(() => () => bmp?.close(), [bmp]);

  const pick = async (f: File | undefined) => {
    a.setMsg(null);
    if (!f) return;
    const r = await openPicture(f);
    if (r === "cant_open") return a.setMsg({ ok: false, text: "We can't open that picture on this device. Choose a JPG or PNG photo, or take a new one." });
    if (r === "too_small") return a.setMsg({ ok: false, text: "That picture is too small. Choose a bigger photo." });
    setFrame(startFraming(r));
    setBmp(r);
  };

  const save = () => void a.run(async () => {
    if (!bmp) return;
    const out = await toJpeg(bmp, frame);
    if (!out) throw new ApiError(0, "cant_draw");
    await memberApi.savePhoto(out.blob);
    setSaved(out.preview);
    setHas(true);
    setBroken(false);
    setBmp(null);
    if (input.current) input.current.value = "";
  }, "Your photo is saved.");

  const remove = () => void a.run(async () => {
    await memberApi.removePhoto();
    setHas(false);
    setSaved(null);
    setRemoving(false);
  }, "Your photo is removed.");

  // How far the square can move each way at this zoom, in the picture's pixels.
  const side = bmp ? Math.min(bmp.width, bmp.height) / frame.zoom : 0;
  const roomX = bmp ? bmp.width - side : 0, roomY = bmp ? bmp.height - side : 0;

  return (
    <>
      {welcome && hasPhoto !== true && <p className="notice-ok" role="status">Your account is ready.</p>}
      <h1>{hasPhoto ? "Your photo" : "Add your photo"}</h1>
      <p>A photo helps WCF staff and the people in your class know who you are.</p>
      <p className="hint">
        The people in your class see it next to your first name and last initial and, once your class finishes, so do
        other graduates. It&rsquo;s saved to your record at WCF, where staff who work with you can see it.
      </p>
      <Message msg={a.msg} />
      {status.problem && has === null && (
        <p className="error" role="alert">We can&rsquo;t check for your photo right now. <button type="button" className="link-btn" onClick={status.retry}>Try again</button></p>
      )}
      {hasPhoto && !bmp && (
        <section className="panel" aria-labelledby="photo-now-h">
          <div className="panel-head"><h2 id="photo-now-h">Your photo now</h2></div>
          {saved ? <img className="avatar avatar-lg" src={saved} alt="Your photo" width="160" height="160" />
            : broken ? <p className="empty">Your photo can&rsquo;t be shown right now.</p>
            : <img className="avatar avatar-lg" src={MY_PHOTO_URL} alt="Your photo" width="160" height="160" onError={() => setBroken(true)} />}
          {removing ? (
            <div className="confirm">
              <p>Remove your photo? It&rsquo;s deleted from your WCF record, and your classmates see your initials instead.</p>
              <div className="after">
                <button type="button" className="btn-line" disabled={a.busy} onClick={remove}>Yes, remove my photo</button>
                <button type="button" className="link-btn" onClick={() => setRemoving(false)}>Keep it</button>
              </div>
            </div>
          ) : (
            <p className="after"><button type="button" className="link-btn" onClick={() => setRemoving(true)}>Remove my photo</button></p>
          )}
        </section>
      )}
      <section className="panel" aria-labelledby="photo-pick-h">
        <div className="panel-head"><h2 id="photo-pick-h">{hasPhoto ? "Choose a new photo" : "Choose a photo"}</h2></div>
        <ul className="tips">
          <li>Just you, with your face easy to see.</li>
          <li>Nothing you&rsquo;d mind your classmates seeing.</li>
        </ul>
        <div className="field">
          <label htmlFor={fileId}>Photo</label>
          <p className="hint" id={`${fileId}-h`}>On a phone you can take one now or pick one you have. We make it smaller on this device before it&rsquo;s sent, which also leaves out where it was taken.</p>
          <input ref={input} id={fileId} type="file" accept="image/*" aria-describedby={`${fileId}-h`} disabled={a.busy} onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
        {bmp && (
          <div className="photo-frame">
            <canvas ref={canvas} className="photo-preview" role="img" aria-label="Preview of your new photo" />
            <div className="photo-controls">
              <Slider label="Zoom" min={1} max={MAX_ZOOM} step={0.05} value={frame.zoom} text={`${frame.zoom.toFixed(1)} times`}
                onChange={(zoom) => setFrame((f) => ({ ...f, zoom }))} />
              {roomX > 1 && (
                <Slider label="Move left or right" min={0} max={1} step={0.01} value={frame.x} text={`${Math.round(frame.x * 100)}% to the right`}
                  onChange={(x) => setFrame((f) => ({ ...f, x }))} />
              )}
              {roomY > 1 && (
                <Slider label="Move up or down" min={0} max={1} step={0.01} value={frame.y} text={`${Math.round(frame.y * 100)}% down`}
                  onChange={(y) => setFrame((f) => ({ ...f, y }))} />
              )}
            </div>
            <button type="button" className="btn-red" disabled={a.busy} onClick={save}>{a.busy ? "Saving…" : "Save photo"}</button>
          </div>
        )}
      </section>
      {hasPhoto ? (
        <p className="after"><a href="/member" onClick={onLink}>Go to My steps</a></p>
      ) : (
        <p className="after">
          <a href="/member" onClick={onLink}>Not now</a>
          <span className="hint">You can add one later from My steps or Account.</span>
        </p>
      )}
    </>
  );
}

function Slider({ label, min, max, step, value, text, onChange }: { label: string; min: number; max: number; step: number; value: number; text: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="field slider">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}
