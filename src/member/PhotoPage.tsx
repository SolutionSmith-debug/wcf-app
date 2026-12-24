import { useState } from "react";
import { ApiError } from "../lib/api";
import { onLink } from "../lib/router";
import { CONTACT_EMAIL } from "../legal/links";
import { MY_PHOTO_URL, memberApi } from "./api";
import { Message, useAction, useMemberRead } from "./parts";
import { toJpeg } from "./photo-crop";
import { PhotoPicker, PhotoWho, photoError, type Picked } from "./PhotoPicker";

/**
 * "Your photo": a member puts a new photo in place of the one they made their account with (Seth, Dec 23 2026: every
 * account has one, so it can be changed here but not removed). Someone without one, because their account is older than
 * that or WCF took theirs down, adds it here from the reminder on My steps.
 */
export function PhotoPage({ onEnd, supporter }: { onEnd: (why: string) => void; supporter: boolean }) {
  const status = useMemberRead(memberApi.photoStatus, onEnd);
  /** The photo just saved, shown from this device so an older copy is never shown in its place. */
  const [saved, setSaved] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const a = useAction(photoError);
  const hasPhoto = saved !== null || status.data?.photo === true;

  const save = () => void a.run(async () => {
    if (!picked) return;
    const out = await toJpeg(picked.bmp, picked.frame);
    if (!out) throw new ApiError(0, "cant_draw");
    await memberApi.savePhoto(out.blob);
    setSaved(out.preview);
    setPicked(null);
  }, "Your photo is saved.");

  return (
    <>
      <h1>{hasPhoto ? "Your photo" : "Add your photo"}</h1>
      <p>A photo helps WCF staff {supporter ? "know who you are when you come to an event" : "and the people in your class know who you are"}.</p>
      <PhotoWho supporter={supporter} />
      <Message msg={a.msg} />
      {status.problem && saved === null && (
        <p className="error" role="alert">We can&rsquo;t check for your photo right now. <button type="button" className="link-btn" onClick={status.retry}>Try again</button></p>
      )}
      {hasPhoto && !picked && (
        <section className="panel" aria-labelledby="photo-now-h">
          <div className="panel-head"><h2 id="photo-now-h">Your photo now</h2></div>
          {saved ? <img className="avatar avatar-lg" src={saved} alt="Your photo" width="160" height="160" />
            : broken ? <p className="empty">Your photo can&rsquo;t be shown right now.</p>
            : <img className="avatar avatar-lg" src={MY_PHOTO_URL} alt="Your photo" width="160" height="160" onError={() => setBroken(true)} />}
          <p className="hint after">Need it taken down? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </section>
      )}
      <section className="panel" aria-labelledby="photo-pick-h">
        <div className="panel-head"><h2 id="photo-pick-h">{hasPhoto ? "Choose a new photo" : "Choose a photo"}</h2></div>
        <PhotoPicker label="Photo" picked={picked} onPick={(p) => { a.setMsg(null); setPicked(p); }} disabled={a.busy} supporter={supporter}>
          <button type="button" className="btn-red" disabled={a.busy} onClick={save}>{a.busy ? "Saving…" : "Save photo"}</button>
        </PhotoPicker>
      </section>
      <p className="after"><a className="go" href="/member" onClick={onLink}>{supporter ? "Go to Home" : "Go to My steps"}</a></p>
    </>
  );
}
