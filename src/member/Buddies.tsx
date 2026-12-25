import "../styles/buddies.css";
import { useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { buddyNames, phoneDigits, phoneShown, sundayOf, type MemberBuddies } from "../lib/buddies";
import { onLink } from "../lib/router";
import { lessonHref } from "../lib/workbook";
import { memberApi, memberError, peerPhotoUrl } from "./api";
import { Avatar, Message, longDay, useAction, type useMemberRead } from "./parts";

const PHONE = "Type a US phone number with its area code, such as 352-555-0100.";
const errorText = (e: unknown): string => {
  if (e instanceof ApiError && e.code === "buddy_changed") return "Your buddy has changed since this page opened. Reload the page to see who it is now.";
  return e instanceof ApiError && e.code === "bad_details" ? PHONE : memberError(e);
};

/**
 * Their battle buddy on My class (Seth and A.J., Dec 24 2026): who to call for five minutes once a week, and "We talked". Not on the
 * page without a buddy. A phone number shows only when its owner chose to show it. book: the workbook in the app is switched on.
 */
export function BuddyPanel({ read, book }: { read: ReturnType<typeof useMemberRead<MemberBuddies>>; book: boolean }) {
  const [now, setNow] = useState<MemberBuddies | null>(null);
  useEffect(() => { if (read.data) setNow(read.data); }, [read.data]);
  const { busy, msg, run } = useAction(errorText);
  const b = now?.buddy;
  if (read.problem === "down" && !b) return <p className="error" role="alert">We can&rsquo;t show your battle buddy right now. <button type="button" className="link-btn" onClick={read.retry}>Try again</button></p>;
  if (!b) return null;
  const more = b.people.length > 1;
  return (
    <section className="panel bud-mates" aria-labelledby="buddy-h">
      <div className="panel-head"><h2 id="buddy-h">Your battle {more ? "buddies" : "buddy"}</h2></div>
      <ul className="names">
        {b.people.map((p, i) => (
          <li key={i}><Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} /><span>{p.name}{p.phone && <><br /><a className="link-btn" href={`tel:+1${p.phone}`}>{phoneShown(p.phone)}</a></>}</span></li>
        ))}
      </ul>
      <p>Talk for about five minutes once a week, for as long as the class runs. Give each other a SITREP: how you&rsquo;re doing and what you need.</p>
      {book && <p><a className="go" href={lessonHref("class", b.lesson)} onClick={onLink}>SITREP questions in your Week {b.lesson} workbook</a></p>}
      <Message msg={msg} />
      {b.talked ? (
        <p className="form-actions"><strong>You talked this week.</strong>
          {b.byMe && <button type="button" className="link-btn" disabled={busy} onClick={() => void run(async () => setNow(await memberApi.buddyUndo()), "Taken back.")}>Undo<span className="sr-only">: we talked this week</span></button>}
        </p>
      ) : (
        <p className="form-actions">
          <button type="button" className="btn-red" disabled={busy} onClick={() => void run(async () => setNow(await memberApi.buddyTalked()), "Saved.")}>{busy ? "Saving…" : "We talked this week"}</button>
          <span className="hint-inline">By {longDay(sundayOf(b.week))}. One of you is enough.</span>
        </p>
      )}
      <p className="hint after">WCF sees whether you talked, not what you said. If you think {more ? "one of them" : "your buddy"} is in danger, <a href="tel:911">call 911</a>. For a crisis, <a href="tel:988">call 988</a> and press 1.</p>
      <Phone key={b.phone} phone={b.phone} more={more} who={buddyNames(b.people)} busy={busy} onSave={(d) => void run(async () => setNow(await memberApi.buddyPhone(d)), d ? "Your number shows now." : "Your number doesn’t show any more.")} />
    </section>
  );
}

/** Showing a number is the member's own choice, starts off, and stops at once. */
function Phone({ phone, more, who, busy, onSave }: { phone: string | null; more: boolean; who: string; busy: boolean; onSave: (phone: string | null) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [bad, setBad] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = phoneDigits(text);
    setBad(!d);
    if (d) onSave(d);
    else document.getElementById("buddy-phone")?.focus();
  };
  return (
    <div className="bud-phone">
      <h3>Your phone number</h3>
      {phone ? (
        <>
          <p>{who} can see <strong>{phoneShown(phone)}</strong> here.</p>
          <p><button type="button" className="btn-line" disabled={busy} onClick={() => onSave(null)}>{busy ? "Saving…" : "Stop showing it"}</button></p>
        </>
      ) : open ? (
        <form className="stack" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="buddy-phone">Number to show {who}</label>
            <p className="hint" id="buddy-phone-hint">Only your {more ? "buddies see" : "buddy sees"} it in the app. You can stop showing it any time.</p>
            {bad && <p className="field-error" id="buddy-phone-err" role="alert">{PHONE}</p>}
            <input id="buddy-phone" type="tel" autoComplete="tel-national" maxLength={20} value={text} disabled={busy} aria-invalid={bad || undefined}
              aria-describedby={bad ? "buddy-phone-hint buddy-phone-err" : "buddy-phone-hint"} onChange={(e) => setText(e.target.value)} />
          </div>
          <p className="form-actions">
            <button type="submit" className="btn-line" disabled={busy}>{busy ? "Saving…" : "Show my number"}</button>
            <button type="button" className="link-btn" onClick={() => { setOpen(false); setBad(false); }}>Not now</button>
          </p>
        </form>
      ) : (
        <>
          <p>Your {more ? "buddies don’t" : "buddy doesn’t"} see your number unless you choose to show it. You can also swap numbers in class.</p>
          <p><button type="button" className="btn-line" onClick={() => setOpen(true)}>Show my number</button></p>
        </>
      )}
    </div>
  );
}
