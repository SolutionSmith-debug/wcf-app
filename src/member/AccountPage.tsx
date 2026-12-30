import { useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { PHONE_ICON } from "../lib/phone-icon";
import { onLink } from "../lib/router";
import type { MemberDevice, MemberPasskeys } from "../lib/types";
import { MY_PHOTO_URL, memberApi, memberError } from "./api";
import { PhonePanel } from "./MyPhone";
import { EmailField, Message, PasswordField, useAction, useMemberRead } from "./parts";
import { makePasskey, passkeysWork } from "./passkey";

/** supporter = they aren't in a program, so there is no class to see their photo: only the leaderboard, if they send a result. */
export function AccountPage({ onEnd, supporter }: { onEnd: (why: string) => void; supporter: boolean }) {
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
        <p><a className="go" href="/member/photo" onClick={onLink}>{photo.data?.photo ? "Change your photo" : "Add your photo"}</a></p>
        <p className="hint">{supporter ? "WCF staff see it on your record. If you have a result on the leaderboard, other members see it there." : "The people in your class see it next to your first name and last initial and, once your class finishes, so do other alumni. If you have a result on the leaderboard, every member sees it there. WCF staff see it on your record."}</p>
      </section>
      <PhonePanel onEnd={onEnd} />
      <section className="panel" aria-labelledby="pw-h">
        <div className="panel-head"><h2 id="pw-h">Password</h2></div>
        <p><a className="go" href="/member/reset" onClick={onLink}>Change your password</a></p>
        <p className="hint">A new password signs you out on every other device and removes your passkeys.</p>
      </section>
      <section className="panel" aria-labelledby="give-h">
        <div className="panel-head"><h2 id="give-h">My giving</h2></div>
        <p><a className="go" href="/member/giving" onClick={onLink}>See your gifts to WCF</a></p>
        <p className="hint">Each year you gave, with a PDF for your taxes.</p>
      </section>
      <section className="panel" aria-labelledby="wrote-h">
        <div className="panel-head"><h2 id="wrote-h">Messages from WCF</h2></div>
        <p><a className="go" href="/member/from-wcf" onClick={onLink}>Read what WCF has sent you here</a></p>
      </section>
      <section className="panel" aria-labelledby="phone-h">
        <div className="panel-head"><h2 id="phone-h">WCF on your phone</h2></div>
        <p><a className="go" href={PHONE_ICON.member} onClick={onLink}>{PHONE_ICON.label}</a></p>
        <p className="hint">An icon on your home screen that opens WCF with one tap. Steps for iPhone and Android.</p>
      </section>
      <Passkeys onEnd={onEnd} />
      <Devices onEnd={onEnd} />
      <p className="hint after">Questions, or something here looks wrong? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}

/** "December 22 at 3:15 PM", in the member's own time. The year only when it isn't this year. */
function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-US", { month: "long", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  return `${day} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}
const day = (iso: string) => when(iso).split(" at ")[0];

/** Optional passkeys: add one (with the password again), see them, remove one. */
function Passkeys({ onEnd }: { onEnd: (why: string) => void }) {
  const read = useMemberRead(memberApi.passkeys, onEnd);
  const [fresh, setFresh] = useState<MemberPasskeys | null>(null);
  const keys = fresh ?? read.data;
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const a = useAction(memberError);
  const works = passkeysWork();

  const add = (e: FormEvent) => {
    e.preventDefault();
    void a.run(async () => {
      const { options } = await memberApi.passkeyAddStart(email, password);
      setPassword("");
      setFresh(await memberApi.passkeyAddFinish(await makePasskey(options)));
      setAdding(false);
      setEmail("");
    }, "Passkey added. Next time you sign in on this device, choose \u201cSign in with a passkey\u201d.");
  };

  return (
    <section className="panel" aria-labelledby="passkey-h">
      <div className="panel-head"><h2 id="passkey-h">Passkeys</h2></div>
      <p>A passkey lets a phone or computer sign you in with your face, fingerprint or screen lock instead of your password and an emailed code. It&rsquo;s optional. Your face and fingerprint stay on your device: WCF never sees them.</p>
      <Message msg={a.msg} />
      {!keys && !read.problem && <p className="empty">Loading…</p>}
      {read.problem && <p className="empty">Your passkeys can&rsquo;t be listed right now.</p>}
      {keys && keys.passkeys.length === 0 && <p className="empty">You haven&rsquo;t added a passkey.</p>}
      {keys && keys.passkeys.length > 0 && (
        <ul className="devices">
          {keys.passkeys.map((p) => (
            <li key={p.ref}>
              <div className="dev-name">Passkey added on {p.label}</div>
              <div className="dev-meta">Added {day(p.addedOn)}. {p.lastUsedOn ? `Last used ${when(p.lastUsedOn)}.` : "Not used yet."}</div>
              <button type="button" className="btn-line" disabled={a.busy}
                onClick={() => void a.run(async () => setFresh(await memberApi.removePasskey(p.ref)), "Passkey removed. You can also delete it from your phone or password manager, where it is listed under WCF.")}>
                Remove passkey<span className="sr-only"> added on {p.label}, {day(p.addedOn)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!works && <p className="hint">This browser can&rsquo;t make passkeys. You can still sign in with your password.</p>}
      {works && !adding && keys && keys.passkeys.length < keys.max && (
        <button type="button" className="btn-line" onClick={() => { a.setMsg(null); setAdding(true); }}>Add a passkey on this device</button>
      )}
      {works && adding && (
        <form className="stack" onSubmit={add} aria-labelledby="add-key-h">
          <h3 id="add-key-h" className="sub-h">Add a passkey</h3>
          <p className="hint">To keep your account safe, type your email address and password first. Then your device asks for your face, fingerprint or screen lock.</p>
          <EmailField value={email} onChange={setEmail} />
          <PasswordField value={password} onChange={setPassword} />
          <div className="search-row">
            <button type="submit" className="btn-red" disabled={a.busy}>Continue</button>
            <button type="button" className="btn-line" disabled={a.busy} onClick={() => { a.setMsg(null); setPassword(""); setAdding(false); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Every device signed in or remembered, with "sign out this device", and the lost-phone button. */
function Devices({ onEnd }: { onEnd: (why: string) => void }) {
  const read = useMemberRead(memberApi.devices, onEnd);
  const [fresh, setFresh] = useState<MemberDevice[] | null>(null);
  const list = fresh ?? read.data?.devices ?? null;
  const a = useAction(memberError);

  const signOut = (d: MemberDevice) => void a.run(async () => {
    const r = await memberApi.signOutDevice(d.ref);
    if (r.here) return onEnd("out");
    setFresh(r.devices);
  }, `Signed out on ${d.label}.${d.remembered ? " It will need an emailed code to sign in again." : ""}`);

  return (
    <section className="panel" aria-labelledby="devices-h">
      <div className="panel-head"><h2 id="devices-h">Your devices</h2></div>
      <p>Phones and computers signed in to your account now, or remembered so they don&rsquo;t need an emailed code.</p>
      <Message msg={a.msg} />
      {!list && !read.problem && <p className="empty">Loading…</p>}
      {read.problem && <p className="empty">Your devices can&rsquo;t be listed right now.</p>}
      {list && (
        <ul className="devices">
          {list.map((d) => (
            <li key={d.ref}>
              <div className="dev-name">{d.label}{d.here && <> <span className="tag">This device</span></>}</div>
              <div className="dev-meta">
                {d.signedIn ? "Signed in now." : "Signed out."} {d.remembered ? "Remembered: no emailed code needed." : "Not remembered."} Last used {when(d.lastActive)}.
              </div>
              <button type="button" className="btn-line" disabled={a.busy} onClick={() => signOut(d)}>
                {d.here ? "Sign out here" : <>Sign out this device<span className="sr-only">: {d.label}, last used {when(d.lastActive)}</span></>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3 className="sub-h">Lost a phone, or used a shared computer?</h3>
      <p>Sign out everywhere. Every device will need a new emailed code, and your passkeys are removed.</p>
      <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.signOutEverywhere(); onEnd("everywhere"); })}>Sign out on every device</button>
    </section>
  );
}
