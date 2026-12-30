import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { ASK_NOTE_MAX, ownPhone } from "../lib/call";
import type { CallAbout, CallWhen, MemberCall } from "../lib/types";
import { memberApi, memberError } from "./api";
import { SupportNote } from "./forum-parts";
import { MyPhone, PhoneField } from "./MyPhone";
import { Message, longDay, useAction, useMemberRead } from "./parts";

const ABOUT: { key: CallAbout; label: string }[] = [
  { key: "class", label: "My class" },
  { key: "checkin", label: "A check-in" },
  { key: "dog", label: "The service dog program" },
  { key: "other", label: "Something else" },
];
const WHEN: { key: CallWhen; label: string }[] = [
  { key: "morning", label: "Morning" },
  { key: "afternoon", label: "Afternoon" },
  { key: "evening", label: "Evening" },
  { key: "any", label: "Any time" },
];

/** What WCF promises back, in the member privacy notice's words: no number of days (Seth, Dec 27 2026). */
const PROMISE = "Someone from WCF will call you during business hours.";

/**
 * "Ask WCF to call me": opens a call request in staff My Work. Two fixed choices, a note if they want to say why (Seth, Dec 29 2026),
 * and their phone number when WCF has none or they want another one used. This is not crisis care and nobody watches the box, so the
 * crisis lines stand above it, and a note with a watch phrase in it shows them again once it is sent.
 * folded = My steps: one button, which opens the same form in its place.
 */
export function CallMe({ onEnd, folded = false }: { onEnd: (why: string) => void; folded?: boolean }) {
  const r = useMemberRead(memberApi.call, onEnd);
  const [state, setState] = useState<MemberCall | null>(null);
  useEffect(() => { if (r.data) setState(r.data); }, [r.data]);
  const id = useId();
  const [open, setOpen] = useState(!folded);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (folded && open) head.current?.focus(); }, [folded, open]);
  if (r.problem === "off") return null;
  if (!open && !state?.waiting && r.problem !== "down") {
    return (
      <p className="ask">
        <button type="button" className="btn-line" onClick={() => setOpen(true)}>Ask WCF to call me</button>
        <span className="hint">This is not for a crisis.</span>
      </p>
    );
  }
  return (
    <section className="panel callme" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`} ref={head} tabIndex={-1}>Talk to someone at WCF</h2></div>
      {!state && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "down" && <p>To talk to someone at WCF, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      {state && <CallBody state={state} onAsked={setState} />}
    </section>
  );
}

function NotCrisis() {
  return (
    <p className="notice-plain not-crisis">
      <strong>This is not for a crisis.</strong> WCF calls back during business hours. If you are in crisis or thinking about harming yourself,
      {" "}<a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, right now. If anyone is in immediate danger, <a href="tel:911">call 911</a>.
    </p>
  );
}

function CallBody({ state, onAsked }: { state: MemberCall; onAsked: (c: MemberCall) => void }) {
  const [about, setAbout] = useState<CallAbout | null>(null);
  const [when, setWhen] = useState<CallWhen>("any");
  const [tried, setTried] = useState(false);
  const [note, setNote] = useState("");
  const [other, setOther] = useState(false), [number, setNumber] = useState(""), [badNumber, setBadNumber] = useState(false);
  const [support, setSupport] = useState(false);
  const { busy, msg, run } = useAction(memberError);
  const id = useId();
  const first = useRef<HTMLInputElement>(null), phoneBox = useRef<HTMLInputElement>(null);
  const phone = state.phoneEnding
    ? <>We&rsquo;ll call the number on file ending in <strong>{state.phoneEnding}</strong>.</>
    : <>We don&rsquo;t have a phone number for you. Add one so we can call you back.</>;
  const typing = !state.phoneEnding || other;

  if (state.waiting) {
    return (
      <>
        <Message msg={msg} />
        <p>You asked for a call{state.askedOn ? ` on ${longDay(state.askedOn)}` : ""}.{state.phoneEnding ? ` ${PROMISE}` : ""}</p>
        <p>{phone}</p>
        <MyPhone ending={state.phoneEnding} onSaved={(phoneEnding) => onAsked({ ...state, phoneEnding })} />
        {support && <SupportNote asked />}
        <NotCrisis />
      </>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const mine = typing ? ownPhone(number) : null;
    setBadNumber(typing && !mine);
    if (!about) return first.current?.focus();
    if (typing && !mine) return phoneBox.current?.focus();
    void run(async () => {
      const now = await memberApi.askCall({ about, when, ...(note.trim() ? { note: note.trim() } : {}), ...(mine ? { phone: mine } : {}) });
      setSupport(now.support);
      onAsked(now);
    }, "Thanks. WCF has your request.");
  };
  const missing = tried && !about;
  return (
    <form onSubmit={submit} className="stack" noValidate>
      <p>Have a question, or want to talk something through? Ask, and WCF will call you back.</p>
      <NotCrisis />
      <fieldset className="choose" disabled={busy} aria-describedby={missing ? "about-err" : undefined}>
        <legend>What&rsquo;s it about?</legend>
        {missing && <p id="about-err" className="error" role="alert">Choose what it&rsquo;s about.</p>}
        <div className="radios">
          {ABOUT.map((x, i) => (
            <label key={x.key} className={about === x.key ? "on" : ""}>
              <input ref={i === 0 ? first : undefined} type="radio" name="call-about" value={x.key} checked={about === x.key} onChange={() => setAbout(x.key)} />
              {x.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="choose" disabled={busy}>
        <legend>Best time to call (Eastern time)</legend>
        <div className="radios">
          {WHEN.map((x) => (
            <label key={x.key} className={when === x.key ? "on" : ""}>
              <input type="radio" name="call-when" value={x.key} checked={when === x.key} onChange={() => setWhen(x.key)} />
              {x.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-n`}>Why would you like a call? <span className="opt">(optional)</span></label>
        <p className="hint" id={`${id}-nh`}>WCF staff read this before they call you, not right away. Leave out passwords and card numbers.</p>
        <textarea id={`${id}-n`} rows={4} maxLength={ASK_NOTE_MAX} value={note} disabled={busy} aria-describedby={`${id}-nh`} onChange={(e) => setNote(e.target.value)} />
        {note.length > ASK_NOTE_MAX - 200 && <p className="hint" role="status">{ASK_NOTE_MAX - note.length} characters left.</p>}
      </div>
      {!state.phoneEnding && <p>{phone}</p>}
      {typing && <PhoneField value={number} onChange={(v) => { setNumber(v); setBadNumber(false); }} busy={busy} bad={badNumber} box={phoneBox} />}
      {state.phoneEnding && (
        <p>{!other && <>{phone} </>}<button type="button" className="link-btn" disabled={busy} onClick={() => { setOther(!other); setBadNumber(false); }}>
          {other ? `Use the number ending in ${state.phoneEnding}` : "Use a different number"}
        </button></p>
      )}
      <div><button type="submit" className="btn-line" disabled={busy}>{busy ? "Sending…" : "Ask WCF to call me"}</button></div>
      <Message msg={msg} />
    </form>
  );
}
