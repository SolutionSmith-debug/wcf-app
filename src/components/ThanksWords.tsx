// Thank-yous in staff's own words: one email to one donor, and the saved ones to start from. The email itself is laid out in
// Salesforce (WCF_Thanks); the preview here shows its words, not its design. The sentence that names a gift, with its amount and
// date, comes from Salesforce too, and nobody types it.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FirstRows } from "./FirstRows";
import { LoadError } from "./LoadError";
import { Section } from "./Section";
import { plural } from "../lib/development-api";
import { ApiError } from "../lib/api";
import { fullDay } from "../lib/format";
import { CANT_EMAIL_TEXT, GIVING_EMAIL, NOT_A_RECEIPT, RULE_MAX, exact, greeting, type SavedData, type SavedThanks, type ThankableGift, type ThanksData } from "../lib/giving";
import { givingApi, givingErrorText } from "../lib/giving-api";
import { useData } from "../lib/useData";

interface Words { subject: string; message: string }

/** Fills in the subject and message from a saved one. What was typed before can be put back. */
export function StartFrom({ words, onPick, hint }: { words: Words; onPick: (w: Words) => void; hint?: string }) {
  const { data, err } = useData(() => givingApi.saved(), "saved", { text: givingErrorText });
  const [pick, setPick] = useState("");
  const [had, setHad] = useState<Words | null>(null);
  const id = useId();
  if (err) return <p className="hint">The saved thank-yous couldn\u2019t be read just now. You can still write your own.</p>;
  if (!data || data.saved.length === 0) return null;
  const choose = (next: string) => {
    setPick(next);
    const s = data.saved.find((x) => x.id === next);
    if (!s) return;
    const typed = (words.subject.trim() || words.message.trim()) && !data.saved.some((x) => x.subject === words.subject && x.message === words.message);
    if (typed) setHad({ subject: words.subject, message: words.message });
    onPick({ subject: s.subject, message: s.message });
  };
  return (
    <div className="field">
      <label htmlFor={`${id}-p`}>Start from a saved thank-you</label>
      <select id={`${id}-p`} value={pick} onChange={(e) => choose(e.target.value)}>
        <option value="">Pick one, or write your own below</option>
        {data.saved.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {hint && <p className="hint">{hint}</p>}
      {had && <button type="button" className="link-btn" onClick={() => { onPick(had); setHad(null); setPick(""); }}>Put back what I had</button>}
    </div>
  );
}

function WordsFields({ words, set, id, amounts }: { words: Words; set: (w: Partial<Words>) => void; id: string; /** Where an amount comes from. */ amounts: string }) {
  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-s`}>Subject</label>
        <input id={`${id}-s`} required maxLength={RULE_MAX.subject} autoComplete="off" value={words.subject} onChange={(e) => set({ subject: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-m`}>Message</label>
        <textarea id={`${id}-m`} rows={8} required maxLength={RULE_MAX.message} value={words.message} onChange={(e) => set({ message: e.target.value })} aria-describedby={`${id}-h`} />
        <p className="hint" id={`${id}-h`}>
          Starts &ldquo;Dear&rdquo; and their first name, and is signed Warriors Choice Foundation, so leave out both. {amounts}
        </p>
      </div>
    </>
  );
}

/** "$250.00, January 1, 2026" */
const giftText = (g: Pick<ThankableGift, "amount" | "goods" | "on">): string => `${g.goods ? "Donated goods" : exact(g.amount)}, ${fullDay(g.on)}`;

/** The gift the email names. Its amount and date come from Salesforce. */
function GiftPick({ gifts, pick, onPick, id }: { gifts: ThankableGift[]; pick: number; onPick: (n: number) => void; id: string }) {
  const g = gifts[pick];
  return (
    <div className="field">
      <label htmlFor={`${id}-g`}>Gift to thank them for</label>
      <select id={`${id}-g`} value={pick} onChange={(e) => onPick(Number(e.target.value))} aria-describedby={`${id}-gh`}>
        {gifts.map((x, i) => <option key={i} value={i}>{giftText(x)}</option>)}
        <option value={-1}>Don&rsquo;t name a gift</option>
      </select>
      <p className="hint" id={`${id}-gh`}>
        {g ? <>The email opens with: &ldquo;{g.says}&rdquo;{g.thankedOn && <> <strong>They were already thanked for this one on {fullDay(g.thankedOn)}.</strong></>}</> : "The email has your words only, with no amount."}
      </p>
    </div>
  );
}

/**
 * One email to one donor: write it, look it over, send it. thanks: the line on the list it settles. gifts: the ones it can name, newest
 * first, or null when they couldn't be read. first: which one is picked to begin with (the newest), -1 for none.
 */
export function ThanksEmail({ donor, thanks = null, name, firstName, gifts, first = 0, onChanged, onSent, onCancel }: {
  donor: string; thanks?: string | null; name: string; firstName: string | null; gifts: ThankableGift[] | null; first?: number;
  /** The gifts changed in Salesforce: read them again. */ onChanged?: () => void; onSent: (now: ThanksData) => void; onCancel?: () => void;
}) {
  const [pick, setPick] = useState(first);
  const about = gifts?.[pick] ?? null, named = about && { gift: about.id, says: about.says };
  const [words, setWords] = useState<Words>({ subject: "", message: "" });
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const id = useId();
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (looking) top.current?.focus(); }, [looking]);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
    } catch (e) {
      setMsg({ ok: false, text: givingErrorText(e) });
      // The words stay; the gifts are read again, and the one to name is picked again.
      if (e instanceof ApiError && e.code === "gift_changed") { setPick(-1); setLooking(false); onChanged?.(); }
    } finally {
      setBusy(false);
    }
  };
  const said = msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>;
  if (!looking) return (
    <form key="write" className="stack rule-form" aria-label={`Write to ${name}`} onSubmit={(e: FormEvent) => { e.preventDefault(); setMsg(null); setLooking(true); }}>
      {said}
      {gifts ? gifts.length > 0 && <GiftPick gifts={gifts} pick={pick} onPick={setPick} id={id} /> : <p className="notice-plain">Their gifts couldn&rsquo;t be read just now. You can still write, without naming one.</p>}
      <StartFrom words={words} onPick={setWords} />
      <WordsFields words={words} set={(w) => setWords((x) => ({ ...x, ...w }))} id={id}
        amounts={about ? "The amount and date come from the gift above, so leave those out too." : "It adds no amounts or tax wording: their receipt or giving history has those."} />
      <div className="row-actions">
        <button type="submit" className="btn-line" disabled={!words.subject.trim() || !words.message.trim()}>Look it over</button>
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
  return (
    <div key="look" className="stack rule-form">
      <h4 className="note-look" ref={top} tabIndex={-1}>This is what {name} will read</h4>
      <div className="note-preview">
        <p className="hint">Subject: {words.subject.trim()}</p>
        <p className="note-title">Thank you.</p>
        <p>{greeting(firstName)}</p>
        {about && <p>{about.says}</p>}
        {words.message.split(/\n/).filter((l) => l.trim()).map((l, i) => <p key={i}>{l.trim()}</p>)}
        {about && <p>{NOT_A_RECEIPT}</p>}
        <p>Questions? Just reply to this email, or write to us at {GIVING_EMAIL}.</p>
        <p>Thank you,<br /><strong>Warriors Choice Foundation</strong></p>
      </div>
      <p className="hint">It goes out right away, in WCF&rsquo;s email design, and can&rsquo;t be taken back. Answers come to the info address.</p>
      {said}
      <div className="row-actions">
        <button type="button" className="btn-red" disabled={busy} onClick={() => void run(async () => onSent(await givingApi.note({ donor, thanks, ...words, ...named })))}>Send to {name}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={() => void run(async () => { await givingApi.sampleNote(donor, named, words.subject, words.message); setMsg({ ok: true, text: "A sample is on its way to your own email address." }); })}>Send me a sample</button>
        <button type="button" className="link-btn" disabled={busy} onClick={() => { setMsg(null); setLooking(false); }}>Keep writing</button>
      </div>
    </div>
  );
}

/**
 * Writing to a donor whose gifts aren't on the page yet: reads them first. first: which gift to begin with, from the ones they gave.
 * known: how to greet them when their gifts can't be read, so a thank-you on the list can still be written.
 */
export function WriteTo({ donor, thanks, name, known, first, onSent, onCancel }: {
  donor: string; thanks?: string; name: string; known?: { firstName: string | null }; first?: (gifts: ThankableGift[]) => number; onSent: (now: ThanksData) => void; onCancel: () => void;
}) {
  const { data: d, err, reload, retry } = useData(() => givingApi.donor(donor), donor, { keep: true, text: givingErrorText });
  const cancel = <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>;
  // Once the form is open it stays, so what someone typed does too.
  const [open, setOpen] = useState(false);
  useEffect(() => { if (d || (err && known)) setOpen(true); }, [d, err, known]);
  if (!d && !open) return err && !known ? <><LoadError err={err} retry={retry} /><div className="row-actions">{cancel}</div></> : <p className="empty" role="status">Reading their gifts…</p>;
  if (d?.cantEmail && !known) return <><p className="empty">{CANT_EMAIL_TEXT[d.cantEmail]}</p><div className="row-actions">{cancel}</div></>;
  return <ThanksEmail donor={donor} thanks={thanks} name={name} firstName={known ? known.firstName : d?.firstName ?? null} gifts={d ? d.thankable : null} first={d ? first?.(d.thankable) ?? 0 : -1}
    onChanged={reload} onSent={onSent} onCancel={onCancel} />;
}

/** The thank-yous staff wrote and saved, to start from. */
export function SavedThankYous() {
  const { data, err, retry } = useData(() => givingApi.saved(), "saved", { text: givingErrorText });
  const [fresh, setFresh] = useState<SavedData | null>(null);
  const d = fresh ?? data;
  const [edit, setEdit] = useState<SavedThanks | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; undo?: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msg) box.current?.focus(); }, [msg]);
  const move = async (s: { id: string; name: string }, removed: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      setFresh(await givingApi.removeWords(s.id, removed));
      setMsg({ ok: true, text: removed ? `${s.name}: taken off.` : "Put back.", undo: removed ? s.id : undefined });
    } catch (e) {
      setMsg({ ok: false, text: givingErrorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const saved = (x: SavedData, name: string) => { setFresh(x); setEdit(null); setMsg({ ok: true, text: `${name}: saved.` }); };
  const start = (s: SavedThanks) => { setMsg(null); setEdit(s); };
  return (
    <Section id="thanks-saved" title="Our own thank-yous" fold={d ? (d.saved.length === 0 ? "None saved yet." : `${plural(d.saved.length, "thank-you email")} saved to start from.`) : err ? "Couldn\u2019t be read just now." : "Loading\u2026"}
      hint="Write a thank-you once and start from it when you write to a donor, or when a rule sends an email by itself. Using one copies its words.">
      {msg && (
        <div ref={box} tabIndex={-1} role={msg.ok ? "status" : "alert"} className={`${msg.ok ? "notice-ok" : "error"} giving-msg`}>
          <span>{msg.text}</span>
          {msg.undo && <button type="button" className="link-btn" disabled={busy} onClick={() => void move({ id: msg.undo!, name: "" }, false)}>Undo</button>}
        </div>
      )}
      {err && <LoadError err={err} retry={retry} />}
      {d && d.saved.length > 0 && (
        <FirstRows rows={d.saved} what="thank-yous">
          {(some) => (
            <ul className="gift-list">
              {some.map((s) => (
                <li key={s.id}>
                  <h3>{s.name}</h3>
                  <p className="row-meta">Subject: {s.subject}</p>
                  {edit?.id === s.id ? <SavedForm start={edit} onSaved={saved} onCancel={() => setEdit(null)} /> : (
                    <>
                      <p className="note-words">{s.message}</p>
                      <div className="row-actions">
                        <button type="button" className="link-btn" disabled={busy} onClick={() => start(s)}>Change<span className="sr-only"> {s.name}</span></button>
                        <button type="button" className="link-btn" disabled={busy} onClick={() => void move(s, true)}>Take off<span className="sr-only"> {s.name}</span></button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </FirstRows>
      )}
      {d && !edit && <button type="button" className="btn-line" onClick={() => start({ id: "", name: "", subject: "", message: "" })}>Write a new one</button>}
      {d && edit && !edit.id && <SavedForm start={edit} onSaved={saved} onCancel={() => setEdit(null)} />}
    </Section>
  );
}

function SavedForm({ start, onSaved, onCancel }: { start: SavedThanks; onSaved: (d: SavedData, name: string) => void; onCancel: () => void }) {
  const [s, setS] = useState(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const { id: was, ...words } = s;
      onSaved(await givingApi.saveWords({ ...(was ? { id: was } : {}), ...words }), s.name.trim());
    } catch (x) {
      setErr(givingErrorText(x));
      setBusy(false);
    }
  };
  return (
    <form className="stack rule-form" aria-label={start.id ? `Change ${start.name}` : "Write a new thank-you"} onSubmit={(e) => void save(e)}>
      <div className="field">
        <label htmlFor={`${id}-n`}>Name</label>
        <input id={`${id}-n`} required maxLength={RULE_MAX.name} autoComplete="off" value={s.name} onChange={(e) => setS((x) => ({ ...x, name: e.target.value }))} />
        <p className="hint">Only staff see it.</p>
      </div>
      <WordsFields words={s} set={(w) => setS((x) => ({ ...x, ...w }))} id={id} amounts="Leave out amounts and dates too: those come from the gift, when you write to a donor or a rule sends it." />
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>Save</button>
        <button type="button" className="link-btn" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
