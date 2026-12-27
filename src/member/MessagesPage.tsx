import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import type { ReportReason } from "../lib/forum";
import { MESSAGE_MAX, MESSAGE_TERMS, REPORT_CONTEXT, type MemberMessages, type MessageItem, type MessagePerson, type MessageTalk, type MessageThread } from "../lib/messages";
import { useFirst } from "../components/FirstRows";
import { readCameFrom } from "../lib/router";
import { LinkCaution } from "../components/LinkCaution";
import { memberApi, peerPhotoUrl } from "./api";
import { BLOCK_WORDS, ReportForm, SupportNote, Sure, Write, messageError, takeWriteTo, useActs, when } from "./forum-parts";
import { Avatar, Message, useMemberRead } from "./parts";
import { SharedWorkout } from "./SharedWorkout";
import "../styles/forum.css";

/**
 * Private messages between two classmates or two graduates (Seth, Dec 23 and 24 2026). Reached from Community, Alumni and My steps.
 *
 * Before anyone writes one, they read how messages work (MESSAGE_TERMS) and turn them on. The box to write in says again
 * that WCF sees a message only if one of the two reports it, and what a moderator then sees. Nothing here says anyone is
 * watching or when anyone will answer. "Isn't taking messages" never says whether that person switched them off or
 * blocked the reader. New messages show when the page is opened or "Check for new messages" is pressed.
 */

/** This step of the browser is an open conversation. */
const inTalk = () => (history.state as { talk?: boolean } | null)?.talk === true;

/** Who a conversation is opened with: from the list, from the people they can write to, or from a post. */
type To = { talk: string } | { person: string };

export function MessagesPage({ onEnd, fitness }: { onEnd: (why: string) => void; fitness: boolean }) {
  const r = useMemberRead(memberApi.messages, onEnd);
  const [to, setTo] = useState<To | null>(() => {
    const person = takeWriteTo();
    return person ? { person } : null;
  });
  const d = r.data, problem = !d && r.problem;
  // An open conversation is a step of its own in the browser, so its Back button closes the conversation and not the page.
  const open = (x: To) => {
    const came = readCameFrom();
    history.pushState({ ...(came && { from: came.from, steps: came.steps + 1 }), talk: true }, "");
    setTo(x);
  };
  const close = () => { setTo(null); r.retry(); };
  const back = () => { if (inTalk()) history.back(); else close(); };
  const closing = useRef(close);
  closing.current = close;
  useEffect(() => {
    const on = () => { if (!inTalk()) closing.current(); };
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return (
    <>
      <h1>Private messages</h1>
      {!d && !problem && <p className="empty">Loading…</p>}
      {problem === "off" && <p className="notice-plain">Private messages aren&rsquo;t switched on yet.</p>}
      {problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your messages right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {d && !d.member && <p className="notice-plain">Private messages are for people in a class and for alumni. Once you&rsquo;re in a class, you&rsquo;ll find them here.</p>}
      {d?.member && !d.on && <p className="notice-plain">Private messages aren&rsquo;t switched on right now.</p>}
      {d?.on && !d.takes && <TurnOn again={d.again} onDone={r.retry} onEnd={onEnd} />}
      {d?.takes && to && <Conversation key={"talk" in to ? to.talk : to.person} to={to} fitness={fitness} onBack={back} onEnd={onEnd} />}
      {d?.takes && !to && <Inbox d={d} onOpen={open} onRefresh={r.retry} />}
      {d?.member && !to && <Choices d={d} onChanged={r.retry} onEnd={onEnd} />}
    </>
  );
}

/** What a member reads first, and again whenever the words change. */
function TurnOn({ again, onDone, onEnd }: { again: boolean; onDone: () => void; onEnd: (why: string) => void }) {
  const { busy, msg, act } = useActs(messageError, onEnd);
  const on = () => act(async () => {
    await memberApi.messagesOn();
    onDone();
  });
  return (
    <section className="panel" aria-labelledby="how-h">
      <div className="panel-head"><h2 id="how-h">{again ? "How messages work has changed" : "Read this first"}</h2></div>
      <Message msg={msg} />
      <p>{again ? "Please read it again before you see or write any more messages." : "You can write to one other person, just the two of you. Here is how it works."}</p>
      <ul className="forum-terms">{MESSAGE_TERMS.points.map((p) => <li key={p}>{p}</li>)}</ul>
      <p><button type="button" className="btn-red" disabled={busy} onClick={() => void on()}>{busy ? "Saving…" : again ? "I've read this. Keep messages on" : "I've read this. Turn on messages"}</button></p>
    </section>
  );
}

// ── the list ─────────────────────────────────────────────────────────────────

function Inbox({ d, onOpen, onRefresh }: { d: MemberMessages; onOpen: (to: To) => void; onRefresh: () => void }) {
  const { shown, more } = useFirst(d.talks, "conversations", 20);
  return (
    <>
      <section className="panel" aria-labelledby="talks-h">
        <div className="panel-head">
          <h2 id="talks-h">Your conversations</h2>
          <button type="button" className="link-btn" onClick={onRefresh}>Check for new messages</button>
        </div>
        {d.talks.length === 0 && <p className="empty">Nothing yet. Choose someone below to write to.</p>}
        {d.talks.length > 0 && <ul className="msg-list">{shown.map((t) => <li key={t.talk}><TalkRow t={t} onOpen={() => onOpen({ talk: t.talk })} /></li>)}</ul>}
        {more}
      </section>
      <PickPerson people={d.people} onOpen={(person) => onOpen({ person })} />
    </>
  );
}

function TalkRow({ t, onOpen }: { t: MessageTalk; onOpen: () => void }) {
  return (
    <button type="button" className={t.unread ? "msg-row cut is-new" : "msg-row cut"} onClick={onOpen}>
      <Avatar name={t.person.name} src={t.person.photo && peerPhotoUrl(t.person.photo)} />
      <span className="msg-row-text">
        <strong>{t.person.name}</strong>{t.unread && <span className="tag tag-miss">New</span>}
        <span className="row-meta">{t.last === null ? "No messages showing" : `${t.mine ? "You: " : ""}${t.last}`}</span>
      </span>
      {t.at && <span className="row-meta msg-row-when">{when(t.at)}</span>}
    </button>
  );
}

/** Classmates and, once they finish, graduates who have turned messages on, by first name, with a box to find one. */
function PickPerson({ people, onOpen }: { people: MessagePerson[]; onOpen: (person: string) => void }) {
  const id = useId();
  const [find, setFind] = useState("");
  const words = find.trim().toLowerCase();
  const found = words ? people.filter((p) => p.name.toLowerCase().includes(words)) : people;
  const { shown, more } = useFirst(found, "people", 12);
  return (
    <section className="panel" aria-labelledby="pick-h">
      <div className="panel-head"><h2 id="pick-h">Write to someone</h2></div>
      <p className="hint">People you can write to: they&rsquo;re in your class, you&rsquo;ve both finished, or they&rsquo;re a coach or alum who is open to contact. All of them have turned messages on. You can send one message, and more once they answer.</p>
      {people.length === 0 && <p className="empty">Nobody you can write to has turned messages on yet.</p>}
      {people.length > 8 && (
        <div className="field msg-find">
          <label htmlFor={id}>Find someone</label>
          <input id={id} type="search" autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
      )}
      {people.length > 0 && found.length === 0 && <p className="empty">Nobody by that name.</p>}
      {found.length > 0 && (
        <ul className="msg-people">
          {shown.map((p) => (
            <li key={p.ref}>
              <button type="button" className="msg-row cut" onClick={() => onOpen(p.ref)}>
                <Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} /><span><span className="sr-only">Write to </span><strong>{p.name}</strong></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {more}
    </section>
  );
}

/** People they have blocked, and turning messages off. Blocks can be taken off even while messages are off. */
function Choices({ d, onChanged, onEnd }: { d: MemberMessages; onChanged: () => void; onEnd: (why: string) => void }) {
  const { busy, msg, act } = useActs(messageError, onEnd);
  const [off, setOff] = useState(false);
  const unblock = (p: MessagePerson) => act(async () => {
    await memberApi.block(p.ref, false);
    onChanged();
    return `${p.name} is no longer blocked.`;
  });
  const turnOff = () => act(async () => {
    await memberApi.messagesOff();
    setOff(false);
    onChanged();
  });
  if (!d.takes && d.blocked.length === 0 && !msg) return null;
  return (
    <section className="panel" aria-labelledby="choices-h">
      <div className="panel-head"><h2 id="choices-h">Your choices</h2></div>
      <Message msg={msg} />
      {d.blocked.length > 0 && (
        <>
          <h3 className="sub-h">Blocked</h3>
          <ul className="rows act-end">
            {d.blocked.map((p) => (
              <li key={p.ref} className="has-face"><Avatar name={p.name} src={p.photo && peerPhotoUrl(p.photo)} /><strong>{p.name}</strong><button type="button" className="btn-line rec" disabled={busy} onClick={() => void unblock(p)}>Unblock<span className="sr-only"> {p.name}</span></button></li>
            ))}
          </ul>
        </>
      )}
      {d.takes && (
        <>
          <details className="msg-how">
            <summary>How messages work</summary>
            <ul className="forum-terms">{MESSAGE_TERMS.points.map((p) => <li key={p}>{p}</li>)}</ul>
          </details>
          {!off && <p><button type="button" className="link-btn" onClick={() => setOff(true)}>Turn messages off</button></p>}
          {off && (
            <Sure label="Turn messages off" busy={busy} yes="Turn them off" no="Keep them on" onYes={() => void turnOff()} onNo={() => setOff(false)}>
              Turn messages off? Nobody can write to you, and you can&rsquo;t see your conversations until you turn them on again. Nothing is deleted.
            </Sure>
          )}
        </>
      )}
    </section>
  );
}

// ── one conversation ─────────────────────────────────────────────────────────

const NOTE = `Private between the two of you. In the app, WCF sees a message only if one of you reports it: a moderator then sees that message and the ${REPORT_CONTEXT} before it.`;

function Conversation({ to, fitness, onBack, onEnd }: { to: To; fitness: boolean; onBack: () => void; onEnd: (why: string) => void }) {
  const [t, setT] = useState<MessageThread | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [support, setSupport] = useState(false);
  const [asking, setAsking] = useState(false);
  const { busy, msg, act } = useActs(messageError, onEnd);
  const head = useRef<HTMLHeadingElement>(null);
  const newest = useRef<HTMLLIElement>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setBad(null);
    memberApi.openTalk(to).then((x) => { if (live) setT(x); }).catch((e: unknown) => {
      if (!live) return;
      if (e instanceof ApiError && e.status === 401) onEnd(e.code); else setBad(e instanceof ApiError && e.status < 500 ? messageError(e) : "We can't show this conversation right now.");
    });
    return () => { live = false; };
  }, [onEnd, tries]); // eslint-disable-line react-hooks/exhaustive-deps -- `to` never changes here: another one is another conversation
  const here = t !== null;
  // Opens where the two left off: at the newest message, beside the box to write in. With none yet, at the person's name.
  useEffect(() => {
    if (!here) return;
    const last = newest.current;
    if (!last) return head.current?.focus();
    last.focus({ preventScroll: true });
    if (last.getBoundingClientRect().bottom > window.innerHeight) last.scrollIntoView({ block: "center" });
  }, [here]);

  const name = t?.person.name ?? "";
  const reread = (x: MessageThread) => memberApi.openTalk(x.talk ? { talk: x.talk } : { person: x.person.ref });
  /** Says so when nothing has come in, so the button never looks as if it did nothing. */
  const check = () => act(async () => {
    if (!t) return;
    const theirs = (x: MessageThread) => x.messages.filter((m) => !m.mine).at(-1)?.at ?? "";
    const now = await reread(t);
    setT(now);
    return theirs(now) > theirs(t) ? `${name} has written to you.` : "Nothing new yet.";
  });
  const send = (text: string) => act(async () => {
    if (!t) return;
    const s = await memberApi.sendMessage(t.talk ? { talk: t.talk } : { person: t.person.ref }, text);
    setT({ ...t, talk: s.talk, state: s.state, messages: [...t.messages, s.message] });
    setSupport(s.support);
    return "Sent.";
  });
  const earlier = () => act(async () => {
    if (!t?.more) return;
    const p = await memberApi.openTalk({ more: t.more });
    setT({ ...t, messages: [...p.messages, ...t.messages], more: p.more });
  });
  const patch = (ref: string, next: (m: MessageItem) => MessageItem | null) => setT((x) => x && { ...x, messages: x.messages.flatMap((m) => (m.ref === ref ? next(m) ?? [] : [m])) });
  const report = (ref: string, reason: ReportReason) => act(async () => {
    await memberApi.reportMessage(ref, reason);
    patch(ref, (m) => ({ ...m, reported: true }));
    return "Thanks. Your report has gone to WCF's moderators. If you think someone is in danger right now, call 911, or call 988 and press 1.";
  });
  const remove = (ref: string) => act(async () => {
    await memberApi.removeMessage(ref);
    patch(ref, () => null);
    // With the message that was waiting for an answer gone, they may be able to write again.
    if (t?.state === "wait") await reread(t).then((now) => setT((x) => x && { ...x, state: now.state })).catch(() => undefined);
    return "Taken back. It no longer shows to either of you.";
  });
  const block = () => act(async () => {
    if (!t) return;
    await memberApi.block(t.person.ref, true);
    onBack();
  });

  return (
    <section aria-labelledby="with-h">
      <p><button type="button" className="link-btn" onClick={onBack}>See all conversations</button></p>
      {!t && !bad && <p className="empty">Loading…</p>}
      {bad && <p className="error" role="alert">{bad} <button type="button" className="link-btn" onClick={() => setTries((n) => n + 1)}>Try again</button></p>}
      {t && (
        <>
          <div className="msg-with">
            <Avatar name={name} src={t.person.photo && peerPhotoUrl(t.person.photo)} />
            <h2 id="with-h" ref={head} tabIndex={-1} className="as-written">{name}</h2>
          </div>
          <p className="forum-actions">
            <button type="button" className="link-btn" disabled={busy} onClick={() => setAsking(true)}>Block<span className="sr-only"> {name}</span></button>
          </p>
          {asking && <Sure label={`Block ${name}`} busy={busy} yes={`Block ${name}`} onYes={() => void block()} onNo={() => setAsking(false)}>Block {name}? {BLOCK_WORDS}</Sure>}
          {t.more && <p><button type="button" className="btn-line" disabled={busy} onClick={() => void earlier()}>Show earlier messages</button></p>}
          {t.messages.length === 0 && <p className="empty">No messages between you yet.</p>}
          <ol className="msg-thread" aria-label={`Messages with ${name}`}>
            {t.messages.map((m, i) => <li key={m.ref} className={m.mine ? "mine" : undefined} {...(i === t.messages.length - 1 && { ref: newest, tabIndex: -1 })}><Bubble m={m} fitness={fitness} from={name} busy={busy} onReport={report} onRemove={remove} /></li>)}
          </ol>
          <p className="forum-actions"><button type="button" className="link-btn" disabled={busy} onClick={() => void check()}>Check for new messages</button></p>
          <Message msg={msg} />
          {support && <SupportNote />}
          {t.state === "ok" && <Write label={`Write to ${name}`} max={MESSAGE_MAX} busy={busy} button="Send" onSend={send} note={NOTE} />}
          {t.state === "wait" && <p className="notice-plain">You can write again once {name} answers.</p>}
          {t.state === "off" && <p className="notice-plain">{name} isn&rsquo;t taking messages right now.</p>}
        </>
      )}
    </section>
  );
}

function Bubble({ m, fitness, from, busy, onReport, onRemove }: { m: MessageItem; fitness: boolean; from: string; busy: boolean; onReport: (ref: string, reason: ReportReason) => Promise<boolean>; onRemove: (ref: string) => Promise<boolean> }) {
  const [ask, setAsk] = useState<"report" | "remove" | null>(null);
  return (
    <div className="msg">
      <p className="row-meta">{m.mine ? "You" : from}, {when(m.at)}</p>
      <p className="msg-text">{m.text}</p>
      {!m.mine && <LinkCaution text={m.text} />}
      {m.workout && <SharedWorkout w={m.workout} mine={m.mine} canSave={fitness} />}
      {m.hidden && <p className="forum-state">WCF took this message down, so only you can see it.</p>}
      {ask === null && (
        <p className="forum-actions">
          {m.mine && !m.hidden && <button type="button" className="link-btn" disabled={busy} onClick={() => setAsk("remove")}>Take back<span className="sr-only"> your message</span></button>}
          {!m.mine && !m.reported && <button type="button" className="link-btn" disabled={busy} onClick={() => setAsk("report")}>Report<span className="sr-only"> this message from {from}</span></button>}
          {m.reported && <span className="row-meta">Reported</span>}
        </p>
      )}
      {ask === "remove" && (
        <Sure label="Take back your message" busy={busy} yes="Take it back" no="Keep it" onYes={() => void onRemove(m.ref)} onNo={() => setAsk(null)}>
          Take this message back? It will stop showing to both of you. If {from} already read it, this doesn&rsquo;t undo that, and WCF&rsquo;s records keep a copy.
        </Sure>
      )}
      {ask === "report" && (
        <ReportForm what="message" busy={busy} onCancel={() => setAsk(null)} onSend={(reason) => void onReport(m.ref, reason).then((ok) => { if (ok) setAsk(null); })}>
          A WCF moderator will see this message and the {REPORT_CONTEXT} before it, with both of your names, and nothing else you&rsquo;ve written to each other. {from} isn&rsquo;t told.
        </ReportForm>
      )}
    </div>
  );
}
