// Choosing a profile photo and framing it square. Used by the create-account form and by "Your photo".

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { memberError } from "./api";
import { Wrong, wrongProps } from "./parts";
import { MAX_ZOOM, draw, openPicture, startFraming, type Framing } from "./photo-crop";

/** A picture opened on this device, and how the square sits on it. */
export interface Picked { bmp: ImageBitmap; frame: Framing }

/** What to tell a member about a photo that couldn't be used. Anything else reads as it does everywhere. */
export function photoError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "bad_file" || e.code === "cant_draw") return "That picture couldn't be used. Choose another photo, or take a new one.";
    if (e.code === "too_big") return "That picture is too big to send. Choose another photo.";
  }
  return memberError(e);
}

/** Who sees the photo. Said wherever one is asked for, before it is sent. supporter = they aren't in a program, so there is no class. */
export const PhotoWho = ({ supporter = false }: { supporter?: boolean }) => supporter ? (
  <p className="hint">It&rsquo;s saved to your record at WCF, where staff who work with you can see it. Other members see it only if you put a result on the leaderboard, or join the Resiliency Program later.</p>
) : (
  <p className="hint">
    The people in your class see it next to your first name and last initial and, once your class finishes, so do
    other alumni. If you put a result on the leaderboard, every member sees it there. It&rsquo;s saved to your record at WCF, where staff who work with you can see it.
  </p>
);

/** children: what goes under the preview once there is one (a Save button). tips: for a picture that isn't of a member. */
export function PhotoPicker({ label, picked, onPick, disabled, required = false, supporter = false, tips, wrong, children }: {
  label: string; picked: Picked | null; onPick: (p: Picked) => void; disabled: boolean; required?: boolean; supporter?: boolean; tips?: string[]; wrong?: string; children?: ReactNode;
}) {
  const id = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const bmp = picked?.bmp ?? null, frame = picked?.frame;

  useEffect(() => {
    if (bmp && frame && canvas.current) draw(canvas.current, bmp, frame);
  }, [bmp, frame]);
  useEffect(() => () => bmp?.close(), [bmp]);
  // Saved or cleared: the box shouldn't go on naming a picture that is no longer waiting.
  useEffect(() => {
    if (!bmp && input.current) input.current.value = "";
  }, [bmp]);

  const pick = async (f: File | undefined) => {
    setProblem(null);
    if (!f) return;
    const r = await openPicture(f);
    if (typeof r !== "string") return onPick({ bmp: r, frame: startFraming(r) });
    if (!bmp && input.current) input.current.value = "";
    setProblem(r === "cant_open" ? "We can't open that picture on this device. Choose a JPG or PNG photo, or take a new one." : "That picture is too small. Choose a bigger photo.");
  };
  const move = (f: Partial<Framing>) => { if (picked) onPick({ bmp: picked.bmp, frame: { ...picked.frame, ...f } }); };

  // How far the square can move each way at this zoom, in the picture's pixels.
  const side = picked ? Math.min(picked.bmp.width, picked.bmp.height) / picked.frame.zoom : 0;
  return (
    <>
      <ul className="tips">
        {tips ? tips.map((t) => <li key={t}>{t}</li>) : (
          <>
            <li>Just you, with your face easy to see.</li>
            <li>Nothing you&rsquo;d mind {supporter ? "WCF staff" : "your classmates"} seeing.</li>
          </>
        )}
      </ul>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <p className="hint" id={`${id}-h`}>On a phone you can take one now or pick one you have. We make it smaller on this device before it&rsquo;s sent, which also leaves out where it was taken.</p>
        {!problem && <Wrong id={id} text={wrong} />}
        <input ref={input} id={id} {...wrongProps(id, problem ? undefined : wrong, `${id}-h`)} type="file" accept="image/*" required={required && !picked} disabled={disabled} onChange={(e) => void pick(e.target.files?.[0])} />
        {problem && <p className="error" role="alert">{problem}</p>}
      </div>
      {picked && (
        <div className="photo-frame">
          <canvas ref={canvas} className="photo-preview" role="img" aria-label="Preview of your new photo" />
          <div className="photo-controls">
            <Slider label="Zoom" min={1} max={MAX_ZOOM} step={0.05} value={picked.frame.zoom} text={`${picked.frame.zoom.toFixed(1)} times`} onChange={(zoom) => move({ zoom })} />
            {picked.bmp.width - side > 1 && (
              <Slider label="Move left or right" min={0} max={1} step={0.01} value={picked.frame.x} text={`${Math.round(picked.frame.x * 100)}% to the right`} onChange={(x) => move({ x })} />
            )}
            {picked.bmp.height - side > 1 && (
              <Slider label="Move up or down" min={0} max={1} step={0.01} value={picked.frame.y} text={`${Math.round(picked.frame.y * 100)}% down`} onChange={(y) => move({ y })} />
            )}
          </div>
          {children}
        </div>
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
