import { useState } from "react";
import { HELP, helpLabel, type Help, type MemberContacts, type OpenPerson } from "../lib/contacts";
import { onLink } from "../lib/router";
import { FirstRows } from "../components/FirstRows";
import { memberApi, peerPhotoUrl } from "./api";
import { messageError, messageTo, useActs } from "./forum-parts";
import { Avatar, Check, Message, useMemberRead } from "./parts";
import "../styles/forum.css";

/**
 * Class coaches and alumni who said other members may write to them, and the reader's own choice to be one (Seth and A.J., Dec 24
 * 2026). On the Alumni page, and on Community for people still in a class. A private message is the only way to reach anyone here.
 * Nothing says how soon someone will answer: nobody here is on duty.
 */
export function OpenContacts({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.contacts, onEnd);
  const d = r.data;
  // Private messages are how anyone here is reached: without them there is nothing to show.
  if (d ? !d.on : r.problem === "off") return null;
  const coaches = d?.people.filter((p) => p.coach) ?? [], alumni = d?.people.filter((p) => !p.coach) ?? [];
  return (
    <>
      <section className="panel" id="open" aria-labelledby="open-h">
        <div className="panel-head"><h2 id="open-h">Open to contact</h2></div>
        <p>Class coaches and alumni who said other members can write to them. They&rsquo;re members like you, not counselors, and answer when they can.</p>
        {!d && !r.problem && <p className="empty">Loading…</p>}
        {!d && r.problem && <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
        {d && d.people.length === 0 && <p className="empty">Nobody yet. Coaches and alumni show here once they choose to.</p>}
        {coaches.length > 0 && <><h3 className="sub-h">Class coaches</h3><People rows={coaches} what="coaches" /></>}
        {alumni.length > 0 && <><h3 className="sub-h">Alumni</h3><People rows={alumni} what="alumni" /></>}
      </section>
      {d?.me.may && <Mine key={`${d.me.open}${d.me.help.join()}`} me={d.me} onChanged={r.retry} onEnd={onEnd} />}
    </>
  );
}

const People = ({ rows, what }: { rows: OpenPerson[]; what: string }) => (
  <FirstRows rows={rows} what={what}>
    {(shown) => (
      <ul className="rows act-end open-people">
        {shown.map((p) => (
          <li key={p.ref}>
            <Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} />
            <span className="open-who">
              <strong>{p.name}</strong>
              {p.help.length > 0 && <span className="row-meta">Can help with: {p.help.map(helpLabel).join(", ")}</span>}
            </span>
            <button type="button" className="btn-line rec" onClick={() => messageTo(p.ref)}>Message<span className="sr-only"> {p.name}</span></button>
          </li>
        ))}
      </ul>
    )}
  </FirstRows>
);

/** The reader's own choice. It starts off, and only they can switch it on. */
function Mine({ me, onChanged, onEnd }: { me: MemberContacts["me"]; onChanged: () => void; onEnd: (why: string) => void }) {
  const [help, setHelp] = useState<Help[]>(me.help);
  const { busy, msg, act } = useActs(messageError, onEnd);
  const save = (on: boolean) => act(async () => {
    await memberApi.openToContact(on, on ? help : []);
    onChanged();
  });
  return (
    <section className="panel" aria-labelledby="mine-h">
      <div className="panel-head"><h2 id="mine-h">{me.open ? "You’re open to contact" : "Would you like to be open to contact?"}</h2></div>
      <Message msg={msg} />
      {me.coach && <p>WCF named you a class coach. You show as one only while this is on.</p>}
      <p>
        {me.open ? "Everyone in a class, and all alumni, can see" : "Everyone in a class, and all alumni, would see"} your first name, last initial, photo and what you pick below, and can send you a private message here.
        Never your email, phone number or last name. You don&rsquo;t have to answer anyone, and you can stop at any time.
      </p>
      {!me.takes ? <p><a className="btn-line" href="/member/messages" onClick={onLink}>Turn on private messages first</a></p> : (
        <fieldset className="field open-pick">
          <legend>What are you glad to talk about? Pick any, or none.</legend>
          {HELP.map((h) => <Check key={h.value} checked={help.includes(h.value)} onChange={(on) => setHelp((now) => HELP.map((x) => x.value).filter((v) => (v === h.value ? on : now.includes(v))))}>{h.label}</Check>)}
        </fieldset>
      )}
      <div className="search-row">
        {me.takes && <button type="button" className="btn-line" disabled={busy || (me.open && help.join() === me.help.join())} onClick={() => void save(true)}>{busy ? "Saving…" : me.open ? "Save what you picked" : "Yes, show me here"}</button>}
        {me.open && <button type="button" className="btn-line" disabled={busy} onClick={() => void save(false)}>Take me off this list</button>}
      </div>
      {me.open && <p className="hint">If you come off, nobody new can write to you from here. Conversations you already have go on until you block the person.</p>}
    </section>
  );
}
