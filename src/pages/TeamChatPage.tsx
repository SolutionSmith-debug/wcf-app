import "../styles/team-chat.css";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Filter } from "../components/Filter";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { addDays, dueDate, shortDate, timeOfDay, todayEt } from "../lib/format";
import { navigate } from "../lib/router";
import {
  CHAT_MAX, CHAT_MOST, CHAT_STEP, CHAT_VIEWS, GROUP_LABEL, GROUPS, chatHref, chatLate, newestAt, seenBy, toWords,
  type ChatData, type ChatThread, type ChatTo, type ChatView, type ChatWords, type ChatTold,
} from "../lib/team-chat";
import { chatApi, chatErrorText } from "../lib/team-chat-api";
import { TRACK_LABEL } from "../lib/tracks";
import { useData } from "../lib/useData";

/** While someone is here the page looks again by itself. It rests once they've been away from the keys for a while, to spare Salesforce. */
const AGAIN_MS = 60_000, AWAY_MS = 5 * 60_000;
/** Replies shown under a message before "Show earlier replies". */
const LAST = 3;

/** "2:14 PM" today, else "Dec 27, 2026, 2:14 PM". */
const when = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? timeOfDay(iso) : `${shortDate(iso)}, ${timeOfDay(iso)}`);

const EMPTY: Record<ChatView, string> = {
  all: "Nobody has written anything yet.", me: "Nobody is waiting on you.", asked: "You have no open asks.", done: "Nothing has been marked done yet.",
};

/** Staff writing to each other: to everyone, to a responsibility or to one person, and asking for something to be done (Seth and A.J., Dec 28 2026). */
export function TeamChatPage({ show }: { show: ChatView }) {
  const [n, setN] = useState(CHAT_STEP);
  const { data: d, err, reload, retry } = useData(() => chatApi.list(show, n), show, { keep: true, text: chatErrorText });
  const [said, setSaid] = useState<string | null>(null);
  const read = useRef("");
  useEffect(() => { if (n !== CHAT_STEP) reload(); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  useAgain(reload);

  // Everything new is on this list, so having it on the screen is having seen it.
  useEffect(() => {
    const at = d && show === "all" ? newestAt(d.threads) : null;
    if (!at || at <= read.current) return;
    read.current = at;
    chatApi.read(at).catch(() => { read.current = ""; });
  }, [d, show]);

  const changed = (words: string | null) => { setSaid(words); reload(); };
  return (
    <>
      <div className="page-head">
        <h1>Team chat</h1>
        <p className="fresh">
          {d ? <>Messages between WCF staff. Updated {timeOfDay(d.asOf)}. </> : err ? null : "Loading… "}
          <button type="button" className="link-btn" onClick={reload}>Refresh</button>
        </p>
      </div>
      {d && <Write d={d} onSent={changed} />}
      <Said text={said} />
      <Filter label="Show" wrap>
        {CHAT_VIEWS.map((v) => (
          <button key={v.key} type="button" className="chip" aria-pressed={v.key === show} onClick={() => { setSaid(null); setN(CHAT_STEP); navigate(chatHref(v.key)); }}>
            {v.label}{v.key === "me" && d && d.waiting > 0 ? ` (${d.waiting})` : ""}
          </button>
        ))}
      </Filter>
      {err && <LoadError err={err} retry={retry} />}
      <Section id="messages" title={CHAT_VIEWS.find((v) => v.key === show)!.label} count={d?.total}>
        {!d && !err && <p className="empty">Loading…</p>}
        {d && d.threads.length === 0 && <p className="empty">{EMPTY[show]}</p>}
        {d && d.threads.length > 0 && <ul className="tc-list">{d.threads.map((t) => <Thread key={t.id} t={t} onChanged={changed} />)}</ul>}
        {d && d.total > d.threads.length && (
          <p className="list-more">
            Showing {d.threads.length} of {d.total.toLocaleString()}.{" "}
            {n < CHAT_MOST ? <button type="button" className="btn-line" onClick={() => setN(Math.min(CHAT_MOST, n + CHAT_STEP))}>Show more</button> : "Older ones stay in Salesforce."}
          </p>
        )}
      </Section>
    </>
  );
}

/** Loads again every minute while the tab shows and someone is using it, and when they come back to it. */
function useAgain(reload: () => void) {
  const run = useRef(reload);
  run.current = reload;
  useEffect(() => {
    let used = Date.now(), looked = Date.now();
    const look = () => { looked = Date.now(); run.current(); };
    const here = () => { const back = Date.now() - used > AWAY_MS; used = Date.now(); if (back) look(); };
    const shown = () => { if (document.visibilityState === "visible" && Date.now() - looked > AGAIN_MS / 2) { used = Date.now(); look(); } };
    const t = window.setInterval(() => { if (document.visibilityState === "visible" && Date.now() - used < AWAY_MS) look(); }, AGAIN_MS);
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, here, { passive: true }));
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, here));
      document.removeEventListener("visibilitychange", shown);
    };
  }, []);
}

const TOLD: Record<Exclude<ChatTold, null>, string> = {
  sent: " They got an email that something is waiting. It doesn't say what.",
  held: " No email went out, because email isn't switched on here. It shows on their Home page.",
  failed: " The email about it didn't go out to everyone. It shows on their Home page.",
};

function Write({ d, onSent }: { d: ChatData; onSent: (words: string) => void }) {
  const uid = useId();
  const [pick, setPick] = useState("everyone");
  const [text, setText] = useState("");
  const [todo, setTodo] = useState(false);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const to = ((GROUPS as readonly string[]).includes(pick) ? pick : "person") as ChatTo;
  const person = to === "person" ? d.people.find((p) => p.id === pick) ?? null : null;
  const ask = todo && to !== "everyone";

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!text.trim()) return setErr("Write a message first.");
    setBusy(true);
    setErr(null);
    try {
      const got = await chatApi.write({ to, person: person?.id ?? null, text, todo: ask, due: ask && due ? due : null });
      setText("");
      setTodo(false);
      setDue("");
      onSent(`Sent to ${toWords(got.thread)}.${got.told ? TOLD[got.told] : ""}`);
    } catch (x) {
      setErr(chatErrorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" aria-labelledby={`${uid}-h`}>
      <div className="panel-head"><h2 id={`${uid}-h`}>Write a message</h2></div>
      <form onSubmit={(e) => void send(e)}>
        <fieldset className="tc-write" disabled={busy}>
          <div className="field tc-to">
            <label htmlFor={`${uid}-to`}>To</label>
            <select id={`${uid}-to`} value={pick} aria-describedby={`${uid}-who`} onChange={(e) => setPick(e.target.value)}>
              <option value="everyone">Everyone</option>
              <optgroup label="A responsibility">
                {GROUPS.filter((g) => g !== "everyone").map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
              </optgroup>
              <optgroup label="One person">
                {d.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.track ? ` (${TRACK_LABEL[p.track]})` : ""}</option>)}
              </optgroup>
            </select>
            <p className="hint" id={`${uid}-who`}>{seenBy(to, person?.name ?? null, d.track)}</p>
          </div>
          <div className="field">
            <label htmlFor={`${uid}-text`}>Message</label>
            <textarea id={`${uid}-text`} rows={3} value={text} maxLength={CHAT_MAX} aria-describedby={`${uid}-care`} onChange={(e) => { setText(e.target.value); setErr(null); }} />
            <p className="hint" id={`${uid}-care`}>Leave out anything private about someone WCF serves. That belongs on their own page. If someone may be in danger, call: nobody watches this chat.</p>
          </div>
          {to !== "everyone" && (
            <div className="tc-ask">
              <div className="field"><label className="check"><input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} />This is something to do</label></div>
              {todo && (
                <div className="field">
                  <label htmlFor={`${uid}-due`}>Needed by (optional)</label>
                  <input id={`${uid}-due`} type="date" value={due} min={todayEt()} max={addDays(todayEt(), 365)} onChange={(e) => setDue(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {err && <p className="error" role="alert">{err}</p>}
          <div className="tc-send"><button type="submit" className="btn-red">{busy ? "Sending…" : ask ? "Send and ask" : "Send"}</button></div>
        </fieldset>
      </form>
    </section>
  );
}

function Thread({ t, onChanged }: { t: ChatThread; onChanged: (words: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const { busy, err, run } = useRun();
  const shown = all ? t.answers : t.answers.slice(-LAST), hidden = t.answered - shown.length, lost = t.answered - t.answers.length;
  const mark = (done: boolean) => run(async () => { await chatApi.done(t.id, done); onChanged(done ? "Marked done." : "Open again."); });

  return (
    <li className="tc-item">
      <div className="tc-head">
        <h3>{t.mine ? "You" : t.who} <span>to {toWords(t)}</span></h3>
        <time dateTime={t.at}>{when(t.at)}</time>
      </div>
      <Words w={t} />
      {t.todo && !t.removed && (t.doneOn
        ? <p className="tc-state">Done{t.doneBy ? ` by ${t.doneBy}` : ""}, {when(t.doneOn)}</p>
        : <p className="tc-state open">To do{t.due && `, needed by ${dueDate(t.due)}`}{chatLate(t, todayEt()) && <span className="tag-overdue">Late</span>}</p>)}
      {hidden > 0 && !all && t.answers.length > LAST && (
        <p className="tc-more"><button type="button" className="link-btn" onClick={() => setAll(true)}>Show {t.answers.length - LAST} earlier {t.answers.length - LAST === 1 ? "reply" : "replies"}</button></p>
      )}
      {lost > 0 && (all || t.answers.length <= LAST) && <p className="hint">{lost} older {lost === 1 ? "reply isn't" : "replies aren't"} shown.</p>}
      {shown.length > 0 && (
        <ul className="tc-answers" aria-label="Replies">
          {shown.map((a) => (
            <li key={a.id}>
              <div className="tc-head"><strong>{a.mine ? "You" : a.who}</strong><time dateTime={a.at}>{when(a.at)}</time></div>
              <Words w={a} />
              {a.mine && <TakeBack id={a.id} what="reply" onChanged={onChanged} />}
            </li>
          ))}
        </ul>
      )}
      {!t.removed && (
        <div className="tc-do">
          <button type="button" className="btn-line" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Reply"}<span className="sr-only"> to {t.mine ? "your message" : t.who}</span></button>
          {t.todo && <button type="button" className="btn-line" disabled={busy} onClick={() => mark(!t.doneOn)}>{t.doneOn ? "Open it again" : "Mark done"}</button>}
          {t.mine && <TakeBack id={t.id} what="message" onChanged={onChanged} />}
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {open && !t.removed && <Reply id={t.id} onSent={() => { setOpen(false); onChanged("Reply sent."); }} />}
    </li>
  );
}

const Words = ({ w }: { w: ChatWords }) => (
  w.text === null ? <p className="tc-gone">Taken back by the person who wrote it.</p> : <><p className="tc-text">{w.text}</p>{!w.mine && <LinkCaution text={w.text} staff />}</>
);

function Reply({ id, onSent }: { id: string; onSent: () => void }) {
  const uid = useId();
  const [text, setText] = useState("");
  const { busy, err, run } = useRun();
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) run(async () => { await chatApi.reply(id, text); onSent(); });
  };
  return (
    <form className="tc-reply" onSubmit={send}>
      <div className="field">
        <label htmlFor={uid}>Your reply</label>
        <textarea ref={box} id={uid} rows={2} value={text} maxLength={CHAT_MAX} disabled={busy} onChange={(e) => setText(e.target.value)} />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="tc-send"><button type="submit" className="btn-red" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send reply"}</button></div>
    </form>
  );
}

/** One's own words only. It asks once more, because they're gone for good. */
function TakeBack({ id, what, onChanged }: { id: string; what: "message" | "reply"; onChanged: (words: string) => void }) {
  const [sure, setSure] = useState(false);
  const { busy, err, run } = useRun();
  if (!sure) return <button type="button" className="link-btn" onClick={() => setSure(true)}>Take back<span className="sr-only"> your {what}</span></button>;
  return (
    <div className="tc-sure" role="group" aria-label={`Take back your ${what}`}>
      <p>Delete this {what} for everyone?</p>
      <button type="button" className="btn-stop" disabled={busy} onClick={() => run(async () => { await chatApi.remove(id); onChanged(`Your ${what} is gone.`); })}>Take it back</button>
      <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

/** One press at a time, with what went wrong. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = useCallback((work: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    work().catch((e: unknown) => setErr(chatErrorText(e))).finally(() => setBusy(false));
  }, []);
  return { busy, err, run };
}
