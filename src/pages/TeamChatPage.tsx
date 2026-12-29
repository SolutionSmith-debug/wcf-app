import "../styles/team-chat.css";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Filter } from "../components/Filter";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { addDays, dueDate, shortDate, timeOfDay, todayEt } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import {
  BOARD_HREF, CHAT_MAX, CHAT_MOST, CHAT_STEP, CHAT_VIEWS, GROUP_LABEL, GROUPS, boardActivity, chatHistory, chatHref, chatLate, newestAt, seenBy, toWords, waitsOn,
  type ChatBoard, type ChatData, type ChatEvent, type ChatTask, type ChatThread, type ChatTo, type ChatView, type ChatWords, type ChatTold,
} from "../lib/team-chat";
import { chatApi, chatErrorText, sayNews } from "../lib/team-chat-api";
import { TRACK_LABEL } from "../lib/tracks";
import { useData } from "../lib/useData";

/** While someone is here the page looks again by itself. It rests once they've been away from the keys for a while, to spare Salesforce. */
const AGAIN_MS = 60_000, AWAY_MS = 5 * 60_000;
/** Replies shown under a message before "Show earlier replies". */
const LAST = 3;

/** "2:14 PM" today, else "Dec 27, 2026, 2:14 PM". */
const when = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? timeOfDay(iso) : `${shortDate(iso)}, ${timeOfDay(iso)}`);

const EMPTY: Record<ChatView, string> = {
  all: "Nobody has written to you yet.", board: "Nobody has written here yet.", me: "Nobody is waiting on you.", asked: "You have no open asks.", done: "Nothing has been checked off yet.",
};

/**
 * Staff writing to each other: to a responsibility or to one person, and asking for something to be done (Seth and A.J., Dec 28
 * 2026). show "board": the All staff board, one running place that everyone reads and writes on, opened from here.
 */
export function TeamChatPage({ show }: { show: ChatView }) {
  const [n, setN] = useState(CHAT_STEP);
  const { data: d, err, reload, retry } = useData(() => chatApi.list(show, n), show, { keep: true, text: chatErrorText });
  const [said, setSaid] = useState<string | null>(null);
  const read = useRef("");
  useEffect(() => { if (n !== CHAT_STEP) reload(); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  useAgain(reload);

  // Everything new is on this list, so having it on the screen is having seen it.
  useEffect(() => {
    if (!d || (show !== "all" && show !== "board")) return;
    const at = newestAt(d.threads), fresh = show === "board" ? d.board.news : d.news - d.board.news;
    if (!at || fresh <= 0 || at <= read.current) return sayNews(d.news);
    read.current = at;
    chatApi.read(at, show === "board").catch(() => { read.current = ""; });
  }, [d, show]);

  const board = show === "board", talks = board || show === "all";
  const [activity, setActivity] = useState(false);
  const listed = d ? (talks ? d.threads.length : d.tasks.length) : 0;
  const changed = (words: string | null) => { setSaid(words); reload(); };
  return (
    <>
      <div className="page-head">
        <h1>{board ? "All staff" : "Team chat"}</h1>
        <p className="fresh">
          {d ? <>{board ? "Everyone with the app reads this and can write here." : "Messages between WCF staff."} Updated {timeOfDay(d.asOf)}. </> : err ? null : "Loading… "}
          <button type="button" className="link-btn" onClick={reload}>Refresh</button>
        </p>
      </div>
      {d && !board && <BoardBox b={d.board} />}
      {d && <Write d={d} board={board} onSent={changed} />}
      <Said text={said} />
      <Filter label="Show" wrap>
        {board ? [false, true].map((x) => <button key={String(x)} type="button" className="chip" aria-pressed={x === activity} onClick={() => setActivity(x)}>{x ? "Activity" : "Messages"}</button>) : CHAT_VIEWS.map((v) => (
          <button key={v.key} type="button" className="chip" aria-pressed={v.key === show} onClick={() => { setSaid(null); setN(CHAT_STEP); navigate(chatHref(v.key)); }}>
            {v.label}{v.key === "me" && d && d.waiting > 0 ? ` (${d.waiting})` : ""}
          </button>
        ))}
      </Filter>
      {err && <LoadError err={err} retry={retry} />}
      <Section id="messages" title={board ? (activity ? "Activity" : "Messages") : CHAT_VIEWS.find((v) => v.key === show)!.label} count={board && activity ? undefined : d?.total}>
        {!d && !err && <p className="empty">Loading…</p>}
        {d && d.total === 0 && <p className="empty">{EMPTY[show]}</p>}
        {d && board && activity && d.threads.length > 0 && <Activity threads={d.threads} />}
        {d && talks && !(board && activity) && d.threads.length > 0 && <ul className="tc-list">{d.threads.map((t) => <li key={t.id} className="tc-item"><Thread t={t} onChanged={changed} /></li>)}</ul>}
        {d && !talks && d.tasks.length > 0 && (
          <ul className="tc-list">
            {d.tasks.flatMap((id) => { const t = d.threads.find((x) => x.tasks.some((k) => k.id === id)); return t ? [<TaskRow key={id} k={t.tasks.find((k) => k.id === id)!} t={t} onChanged={changed} />] : []; })}
          </ul>
        )}
        {d && d.total > listed && (
          <p className="list-more">
            Showing {board && activity ? "what's under the newest " : ""}{listed} of {d.total.toLocaleString()}{board ? " messages" : ""}.{" "}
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

/** The way in to the All staff board: how much is new, and who wrote last. Never the words. */
const BoardBox = ({ b }: { b: ChatBoard }) => (
  <a className="tc-board cut" href={BOARD_HREF} onClick={onLink}>
    <strong>All staff board</strong>
    {b.news > 0 && <span className="tc-new">{b.news} new</span>}
    <span className="tc-last">{b.at ? <>{b.total} {b.total === 1 ? "message" : "messages"}. Last: {b.mine ? "you" : b.who}, {when(b.at)}</> : "Nobody has written here yet."}</span>
  </a>
);

/** Every message and reply on the board one after the other, the newest first. */
const Activity = ({ threads }: { threads: ChatThread[] }) => (
  <ol className="tc-list" aria-label="Activity">
    {boardActivity(threads).map(({ key, w, to }) => (
      <li key={key} className="tc-item">
        <div className="tc-head"><h3>{w.mine ? "You" : w.who} <span>{!to ? "wrote a message" : w.mine && to.mine ? "added to your message" : w.who === to.who ? "added to their message" : `replied to ${to.mine ? "you" : to.who}`}</span></h3><time dateTime={w.at}>{when(w.at)}</time></div>
        <Words w={w} />
      </li>
    ))}
  </ol>
);

function Write({ d, board, onSent }: { d: ChatData; board: boolean; onSent: (words: string) => void }) {
  const uid = useId();
  const [pick, setPick] = useState(board ? "everyone" : "");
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
    if (!pick) return setErr("Choose who it's for first.");
    if (!text.trim()) return setErr("Write a message first.");
    setBusy(true);
    setErr(null);
    try {
      const got = await chatApi.write({ to, person: person?.id ?? null, text, todo: ask, due: ask && due ? due : null });
      setText("");
      setTodo(false);
      setDue("");
      onSent(`${board ? "It's on the board" : `Sent to ${toWords(got.thread)}`}.${got.told ? TOLD[got.told] : ""}`);
    } catch (x) {
      setErr(chatErrorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" aria-labelledby={`${uid}-h`}>
      <div className="panel-head"><h2 id={`${uid}-h`}>{board ? "Write to all staff" : "Write a message"}</h2></div>
      <form onSubmit={(e) => void send(e)}>
        <fieldset className="tc-write" disabled={busy}>
          {!board && <div className="field tc-to">
            <label htmlFor={`${uid}-to`}>To</label>
            <select id={`${uid}-to`} value={pick} aria-describedby={`${uid}-who`} onChange={(e) => { setPick(e.target.value); setErr(null); }}>
              <option value="">Choose who it's for</option>
              <optgroup label="A responsibility">
                {GROUPS.filter((g) => g !== "everyone").map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
              </optgroup>
              <optgroup label="One person">
                {d.people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.track ? ` (${TRACK_LABEL[p.track]})` : ""}</option>)}
              </optgroup>
            </select>
            <p className="hint" id={`${uid}-who`}>{pick ? seenBy(to, person?.name ?? null, d.track) : "For everyone, use the All staff board."}</p>
          </div>}
          <div className="field">
            <label htmlFor={`${uid}-text`}>Message</label>
            <textarea id={`${uid}-text`} rows={3} value={text} maxLength={CHAT_MAX} aria-describedby={`${uid}-care`} onChange={(e) => { setText(e.target.value); setErr(null); }} />
            <p className="hint" id={`${uid}-care`}>Leave out anything private about someone WCF serves. That belongs on their own page. If someone may be in danger, call: nobody watches this chat.</p>
          </div>
          {!board && (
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

/** The words with a box to check them off, then by when, or who did it. */
function Task({ k, label, by, onChanged }: { k: ChatTask; label?: string; by?: string; onChanged: (words: string | null) => void }) {
  const { busy, err, run } = useRun();
  const done = k.doneOn !== null;
  return (
    <>
      <label className="check"><input type="checkbox" checked={done} disabled={busy} onChange={() => run(async () => { await chatApi.done(k.id, !done); onChanged(done ? "Open again." : "Checked off. It's in the Done list."); })} />
        <span className={label ? undefined : "tc-text"}>{label ?? k.text}</span></label>
      <p className="tc-state">
        {done ? `Done by ${k.doneBy ?? "someone"}, ${when(k.doneOn!)}` : <>{k.due && <span>Needed by {dueDate(k.due)}</span>}{chatLate(k, todayEt()) && <span className="tag-overdue">Late</span>}</>}
        {by && <span className="tc-by">{by}</span>}
      </p>
      {!k.mine && !label && k.text && <LinkCaution text={k.text} staff />}
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

/** One thing to do on the lists of them, with the talk it is in a press away. */
function TaskRow({ k, t, onChanged }: { k: ChatTask; t: ChatThread; onChanged: (words: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const to = t.to === "person" ? (k.mine ? waitsOn(t) : "you") : toWords(t);
  return (
    <li className="tc-item">
      <Task k={k} by={`${k.mine ? "You" : k.who} asked ${to}, ${when(k.at)}`} onChanged={onChanged} />
      <div className="tc-do"><button type="button" className="btn-line" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the conversation" : "Show the conversation"}</button></div>
      {open && <div className="tc-inside"><Thread t={t} onChanged={onChanged} /></div>}
    </li>
  );
}

/** What there is to do in one talk. The message itself comes first when it asks for something: its words are right above. */
function Tasks({ t, onChanged }: { t: ChatThread; onChanged: (words: string | null) => void }) {
  const uid = useId();
  const done = t.tasks.filter((k) => k.doneOn).length, many = t.tasks.length > 1;
  return (
    <div className="tc-tasks">
      <h4 id={uid}>To do{many && <span> ({done} of {t.tasks.length} done)</span>}</h4>
      <ul aria-labelledby={uid}>
        {t.tasks.map((k) => (
          <li key={k.id}>
            <Task k={k} label={k.id === t.id ? (many ? "What the message above asks" : "Done") : undefined} by={k.id === t.id ? undefined : `Added by ${k.mine ? "you" : k.who}`} onChanged={onChanged} />
            {k.mine && k.id !== t.id && <TakeBack id={k.id} what="task" onChanged={onChanged} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

const DID: Record<ChatEvent["did"], string> = { added: "added", done: "checked off", opened: "opened again" };
/** Who added, checked off or opened again what, and when. Oldest first. */
const History = ({ t }: { t: ChatThread }) => (
  <ol className="tc-history" aria-label="History">
    {chatHistory(t.tasks).map((e) => (
      <li key={e.key}><time dateTime={e.at}>{when(e.at)}</time><span><strong>{e.who}</strong> {DID[e.did]} {e.task.id === t.id ? "what the message asks" : `\u201c${e.task.text}\u201d`}</span></li>
    ))}
  </ol>
);

function Thread({ t, onChanged }: { t: ChatThread; onChanged: (words: string | null) => void }) {
  const [open, setOpen] = useState<"reply" | "task" | "history" | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? t.answers : t.answers.slice(-LAST), hidden = t.answered - shown.length, lost = t.answered - t.answers.length;
  const opener = (what: "reply" | "task" | "history", words: string) => (
    <button type="button" className="btn-line" aria-expanded={open === what} onClick={() => setOpen(open === what ? null : what)}>{open === what ? "Close" : words}<span className="sr-only">{open === what ? ` ${words.toLowerCase()}` : ""}, {t.mine ? "your message" : `message from ${t.who}`}</span></button>
  );

  return (
    <>
      <div className="tc-head">
        <h3>{t.mine ? "You" : t.who}{t.to !== "everyone" && <span> to {toWords(t)}</span>}</h3>
        <time dateTime={t.at}>{when(t.at)}</time>
      </div>
      <Words w={t} />
      {t.tasks.length > 0 && <Tasks t={t} onChanged={onChanged} />}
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
      <div className="tc-do">
        {!t.removed && opener("reply", "Reply")}
        {!t.removed && t.to !== "everyone" && opener("task", "Add a task")}
        {t.tasks.length > 0 && opener("history", "History")}
        {!t.removed && t.mine && <TakeBack id={t.id} what="message" onChanged={onChanged} />}
      </div>
      {open === "reply" && !t.removed && <Reply id={t.id} onSent={() => { setOpen(null); onChanged("Reply sent."); }} />}
      {open === "task" && !t.removed && <AddTask t={t} onSent={onChanged} />}
      {open === "history" && t.tasks.length > 0 && <History t={t} />}
    </>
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

/** Stays open after each one, so several can go in one after the other. */
function AddTask({ t, onSent }: { t: ChatThread; onSent: (words: string) => void }) {
  const uid = useId();
  const [text, setText] = useState(""), [due, setDue] = useState("");
  const { busy, err, run } = useRun();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!busy) box.current?.focus({ preventScroll: true }); }, [busy]);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) run(async () => { const got = await chatApi.task(t.id, { text, due: due || null }); setText(""); setDue(""); onSent(`Task added.${got.told ? TOLD[got.told] : ""}`); });
  };
  return (
    <form className="tc-reply" onSubmit={add}>
      <div className="tc-ask">
        <div className="field tc-what">
          <label htmlFor={uid}>What needs doing</label>
          <input ref={box} id={uid} type="text" value={text} maxLength={CHAT_MAX} disabled={busy} aria-describedby={`${uid}-who`} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${uid}-due`}>Needed by (optional)</label>
          <input id={`${uid}-due`} type="date" value={due} disabled={busy} min={todayEt()} max={addDays(todayEt(), 365)} onChange={(e) => setDue(e.target.value)} />
        </div>
      </div>
      <p className="hint" id={`${uid}-who`}>It waits on {waitsOn(t)} until someone checks it off.</p>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="tc-send"><button type="submit" className="btn-red" disabled={busy || !text.trim()}>{busy ? "Adding…" : "Add task"}</button></div>
    </form>
  );
}

/** One's own words only. It asks once more, because they're gone for good. */
function TakeBack({ id, what, onChanged }: { id: string; what: "message" | "reply" | "task"; onChanged: (words: string) => void }) {
  const [sure, setSure] = useState(false);
  const { busy, err, run } = useRun();
  if (!sure) return <button type="button" className="link-btn" onClick={() => setSure(true)}>Take back<span className="sr-only"> your {what}</span></button>;
  return (
    <div className="tc-sure" role="group" aria-label={`Take back your ${what}`}>
      <p>Delete this {what} {what === "task" ? "and its history " : ""}for everyone?</p>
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
