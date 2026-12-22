import { useState } from "react";
import { CONTACT_EMAIL } from "../legal/content";
import { onLink } from "../lib/router";
import { MY_PHOTO_URL, memberApi, memberError } from "./api";
import { Message, useAction, useMemberRead } from "./parts";

export function AccountPage({ onEnd }: { onEnd: (why: string) => void }) {
  const a = useAction(memberError);
  const photo = useMemberRead(memberApi.photoStatus, onEnd);
  const [broken, setBroken] = useState(false);
  return (
    <>
      <h1>Account</h1>
      <section className="panel" aria-labelledby="photo-h">
        <div className="panel-head"><h2 id="photo-h">Your photo</h2></div>
        {!photo.data && !photo.problem && <p className="empty">Loading…</p>}
        {photo.problem && <p className="empty">Your photo can&rsquo;t be checked right now.</p>}
        {photo.data?.photo && !broken && <img className="avatar avatar-lg" src={MY_PHOTO_URL} alt="Your photo" width="160" height="160" onError={() => setBroken(true)} />}
        {photo.data && !photo.data.photo && <p>You haven&rsquo;t added a photo yet.</p>}
        <p><a href="/member/photo" onClick={onLink}>{photo.data?.photo ? "Change or remove your photo" : "Add your photo"}</a></p>
        <p className="hint">The people in your class see it next to your first name and last initial and, once your class finishes, so do other graduates. WCF staff see it on your record.</p>
      </section>
      <section className="panel" aria-labelledby="pw-h">
        <div className="panel-head"><h2 id="pw-h">Password</h2></div>
        <p><a href="/member/reset" onClick={onLink}>Change your password</a></p>
      </section>
      <section className="panel" aria-labelledby="devices-h">
        <div className="panel-head"><h2 id="devices-h">Your devices</h2></div>
        <Message msg={a.msg} />
        <p>Lost a phone, or used a shared computer? Sign out everywhere, and every device will need a new emailed code.</p>
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.signOutEverywhere(); onEnd("everywhere"); })}>Sign out on every device</button>
      </section>
      <p className="hint after">Questions, or something here looks wrong? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
