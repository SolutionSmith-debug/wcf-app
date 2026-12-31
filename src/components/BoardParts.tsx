import "../styles/board.css";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  MAX, STAGES, agendaTimes, minutesWords, motionSays, rollWords, seatName, statusWords, whereItStands,
  type BoardChat, type BoardTask, type ChatMessage, type ItemFull, type ItemHead, type MeetingFull, type MeetingHead, type Motion, type Seat, type Stage,
} from "../lib/board-meetings";
import { announce } from "../lib/announce";
import { BUSY_EVENT } from "../lib/busy";
import { dueDate, etClock, etTime, shortDate, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { Filter } from "./Filter";
import { FirstRows } from "./FirstRows";
import { LinkCaution } from "./LinkCaution";
import { LoadError } from "./LoadError";

// What the staff pages and the board members' own pages both show of a meeting, a vote, a review item, the minutes and the chat. Each side
// brings where its links go and how it asks; what is shown comes from the same place, so the two never say different things.

export interface BoardLinks { meeting: (id: string) => string; item: (id: string) => string }

/** What decides something and what doesn't, wherever the board votes, reads or talks. */
export function VoteRules({ written }: { written: boolean }) {
  return (
    <div className="notice board-rules" role="note" aria-label="What counts as the board deciding">
      <p><strong>Only a vote decides.</strong> A vote is taken during a meeting with enough directors present, on the exact wording shown, and stands once the board approves that meeting&rsquo;s minutes.
        {written && " Between meetings, an action counts only when every voting director in office has signed its written consent."}
        {" "}Reviews, notes and the chat aren&rsquo;t votes, and no answer isn&rsquo;t a yes.</p>
    </div>
  );
}

const length = (n: number | null) => (n ? `${n} minutes` : "");
/** Where it takes place, saying Zoom once: many write "Zoom" as the place too. */
const where = (m: Pick<MeetingHead, "place" | "zoom">): string => [m.place, m.zoom && !/zoom/i.test(m.place ?? "") && "Zoom"].filter(Boolean).join(" and ");
export const whenWhere = (m: MeetingHead): string => [etTime(m.startsAt) || "No day set yet", length(m.minutes), where(m)].filter(Boolean).join(" · ");

export function MeetingRows({ meetings, links, empty }: { meetings: MeetingHead[]; links: BoardLinks; empty: string }) {
  if (!meetings.length) return <p className="empty">{empty}</p>;
  return (
    <FirstRows rows={meetings} what="meetings" first={10}>
      {(shown) => (
        <ul className="rows">
          {shown.map((m) => (
            <li key={m.ref}>
              <a className="go" href={links.meeting(m.id)} onClick={onLink}>{m.title}</a>
              <span className="row-meta">{m.kind} · {whenWhere(m)}</span>
              <span className={m.status === "In session" ? "status is-open" : "status"}>{m.status === "Ended" ? minutesWords(m.minutesStatus) : statusWords(m.status)}</span>
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}

/** Every review item with where it stands, and a choice for each stage there is one in. */
export function ItemList({ items, links, meetings, empty }: { items: ItemHead[]; links: BoardLinks; meetings: MeetingHead[]; empty: string }) {
  const [stage, setStage] = useState<Stage | null>(null);
  const rows = items.map((i) => ({ i, at: whereItStands(i) })), there = STAGES.filter((s) => rows.some((r) => r.at.stage === s.key));
  const on = there.some((s) => s.key === stage) ? stage : null, shown = rows.filter((r) => !on || r.at.stage === on);
  if (!items.length) return <p className="empty">{empty}</p>;
  return (
    <>
      {there.length > 1 && (
        <Filter label="Where it stands">
          <button type="button" className="chip" aria-pressed={!on} onClick={() => setStage(null)}>All ({rows.length})</button>
          {there.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={on === s.key} onClick={() => setStage(s.key)}>{s.label} ({rows.filter((r) => r.at.stage === s.key).length})</button>)}
        </Filter>
      )}
      <FirstRows key={on ?? "all"} rows={shown} what="items">
        {(some) => (
          <ul className="rows">
            {some.map(({ i, at }) => {
              const meeting = i.meetingId ? meetings.find((m) => m.id === i.meetingId) : undefined;
              return (
                <li key={i.code ?? i.id}>
                  <a className="go" href={links.item(i.id)} onClick={onLink}>{i.topic}</a>
                  <span className="row-meta">{[i.code, i.lane && `For ${i.lane.toLowerCase()}`, i.neededBy && `needed by ${shortDate(i.neededBy)}`, meeting && meeting.title].filter(Boolean).join(" · ")}</span>
                  <span className={at.stage === "voting" ? "status is-open" : "status"}>{at.words}</span>
                </li>
              );
            })}
          </ul>
        )}
      </FirstRows>
    </>
  );
}

/** Exact words to vote on: never shortened, never restyled, and marked as somebody's wording. */
export const Wording = ({ text }: { text: string }) => <blockquote className="board-words">{text}</blockquote>;

/** One motion or written consent: its words, how it stands and who said what. How someone voted shows only once the vote is over. */
export function MotionCard({ x, seats, topic, children }: { x: Motion; seats: Seat[]; topic?: ReactNode; children?: ReactNode }) {
  const id = useId(), written = x.way === "Written";
  return (
    <article className={x.state === "Open" ? "board-motion is-open" : "board-motion"} aria-labelledby={id}>
      <h3 id={id}>{written ? "Written consent" : x.minutesOfId ? "Motion to approve minutes" : "Motion"} {x.ref}</h3>
      {topic && <p className="row-meta">{topic}</p>}
      <Wording text={x.wording} />
      {!written && (x.movedById || x.secondedById) && <p className="row-meta">Moved by {x.movedById ? seatName(seats, x.movedById) : "nobody yet"}, seconded by {x.secondedById ? seatName(seats, x.secondedById) : "nobody yet"}.</p>}
      {x.setNeeded !== null && <p className="row-meta">Needs {x.setNeeded} votes for it: {x.neededWhy}</p>}
      <p className="board-says"><strong>{motionSays(x).replace(/\.$/, "")}.</strong>{x.dueOn && x.state === "Open" ? ` Please answer by ${shortDate(x.dueOn)}.` : ""}{x.closedAt && x.state === "Closed" ? ` ${etTime(x.closedAt)}.` : ""}</p>
      {x.votes.length > 0 && (written || x.state !== "Open") && (
        <ul className="rows cols board-votes" aria-label={written ? "Who has signed" : "How each director voted"}>
          {x.votes.map((v) => (
            <li key={v.seatId}>
              <span>{seatName(seats, v.seatId)}</span>
              <strong>{v.vote}</strong>
              {(v.bySecretary || (written && v.at)) && <span className="row-meta">{v.bySecretary ? "said out loud, typed in by the Secretary" : shortDate(v.at)}</span>}
            </li>
          ))}
        </ul>
      )}
      {x.recordUrl && <p><a className="go" href={x.recordUrl} target="_blank" rel="noopener noreferrer">Signed record</a></p>}
      {children}
    </article>
  );
}

export function TaskRows({ tasks, seats, links, empty, act, onItem }: { tasks: BoardTask[]; seats: Seat[]; links: BoardLinks; empty: string; act?: (t: BoardTask) => ReactNode; /** On the item's own page a row is who was asked, not the item again. */ onItem?: boolean }) {
  if (!tasks.length) return <p className="empty">{empty}</p>;
  const who = (t: BoardTask) => (t.seatId ? seatName(seats, t.seatId) : t.person), today = todayEt();
  return (
    <FirstRows rows={tasks} what="of these">
      {(shown) => (
        <ul className="rows">
          {shown.map((t) => (
            <li key={t.ref}>
              {onItem ? <span className="work-name">{who(t)}</span> : t.kind === "Review" && t.itemId ? <a className="go" href={links.item(t.itemId)} onClick={onLink}>{t.item ?? "Review item"}</a> : <span className="work-name">{t.what}</span>}
              <span className="row-meta">{[t.kind === "Review" && !onItem && "To review", !onItem && who(t), t.dueOn && !t.doneOn && `due ${dueDate(t.dueOn)}`].filter(Boolean).join(" · ")}</span>
              <span className={t.doneOn ? "status" : "status is-open"}>{t.doneOn ? `Done ${shortDate(t.doneOn)}` : t.dueOn && t.dueOn < today ? "Late" : "Open"}</span>
              {t.answer && <span className="row-meta row-note">{t.answer}</span>}
              {t.answer && <LinkCaution text={t.answer} staff />}
              {act?.(t)}
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}

/** The agenda in order. As a plan, each part has its time and what it covers; as minutes, only what was written down: a planned time never stands there as one that was kept. */
export function AgendaView({ m, as }: { m: MeetingFull; as: "plan" | "minutes" }) {
  const { total, starts } = agendaTimes(m.agenda, m.startsAt);
  if (!m.agenda.length) return <p className="empty">No agenda yet.</p>;
  return (
    <>
      <ol className="board-agenda">
        {m.agenda.map((p, k) => (
          <li key={p.key}>
            <h3>{p.title}</h3>
            {as === "plan" ? <><p className="row-meta">{[etClock(starts[k]), length(p.minutes), p.who].filter(Boolean).join(" · ")}</p>{p.about && <p>{p.about}</p>}</>
              : p.notes ? <p className="board-notes">{p.notes}</p> : <p className="row-meta">Nothing was written down.</p>}
          </li>
        ))}
      </ol>
      {as === "plan" && total > 0 && <p className="row-meta">{total} minutes in all.</p>}
    </>
  );
}

/** The minutes as they read now: what whoever runs the meeting wrote, with the roll call, the votes and the action items the app already has. */
export function MinutesView({ m }: { m: MeetingFull }) {
  const roll = rollWords(m), voted = m.motions.filter((x) => x.state !== "Draft"), todo = m.tasks.filter((t) => t.kind === "Action");
  const row = (label: string, value: ReactNode) => (value ? <div><dt>{label}</dt><dd>{value}</dd></div> : null);
  return (
    <div className="board-minutes">
      <dl className="kv">
        {row("Meeting", `${m.title} (${m.kind.toLowerCase()})`)}
        {row("Called to order", etTime(m.openedAt))}
        {row("Where", where(m))}
        {row("Presiding", m.presidingId && seatName(m.seats, m.presidingId))}
        {row("Recorded by", m.recorder)}
        {row("Notice", [m.noticeOn && `given ${shortDate(m.noticeOn)}`, m.noticeHow].filter(Boolean).join(", "))}
        {row("Directors present", roll.present)}
        {row("Left early", roll.left)}
        {row("Directors absent", roll.absent || "None")}
        {row("Others from the board", roll.others)}
        {row("Guests", m.guests)}
        {row("Quorum", m.openedAt && roll.quorum)}
      </dl>
      <AgendaView m={m} as="minutes" />
      <h3>Votes</h3>
      {voted.length ? voted.map((x) => <MotionCard key={x.ref} x={x} seats={m.seats} />) : <p>No votes were taken.</p>}
      <h3>Action items</h3>
      {todo.length ? <ul>{todo.map((t) => <li key={t.ref}>{t.what} ({[t.seatId ? seatName(m.seats, t.seatId) : t.person, t.dueOn && `by ${shortDate(t.dueOn)}`].filter(Boolean).join(", ") || "nobody named"})</li>)}</ul> : <p>None.</p>}
      <dl className="kv">
        {row("Adjourned", etTime(m.adjournedAt))}
        {row("Next meeting", etTime(m.nextAt))}
        {row("Prepared by", m.minutesBy)}
        {row("Approved", m.minutesApprovedOn && `${shortDate(m.minutesApprovedOn)}${m.minutesBasis ? `: ${m.minutesBasis}` : ""}`)}
      </dl>
    </div>
  );
}

/** Everything written about one review item. */
export function ItemFacts({ i }: { i: ItemFull }) {
  const part = (label: string, text: string | null) => (text ? <><h3>{label}</h3><p className="board-notes">{text}</p><LinkCaution text={text} staff /></> : null);
  const none = !i.requestedOutcome && !i.recommendation && !i.alternatives && !i.impact && !i.wording && !i.evidenceUrl;
  return (
    <>
      {none && <p className="empty">Nothing is written about this yet.</p>}
      {part("What is being asked", i.requestedOutcome)}
      {part("Recommendation", i.recommendation)}
      {part("Other choices", i.alternatives)}
      {part("What it costs and changes", i.impact)}
      {i.wording && <><h3>Exact wording to vote on <span className="row-meta">(version {i.revision})</span></h3><Wording text={i.wording} /></>}
      {i.evidenceUrl && <p><a className="go" href={i.evidenceUrl} target="_blank" rel="noopener noreferrer">Supporting documents</a></p>}
    </>
  );
}

/** How often an open chat or a meeting in session looks again, and how long after the last touch it stops: a page nobody is at must not stay signed in by itself. */
const LOOK_MS = 15_000, AWAY_MS = 10 * 60_000;
/** Looks again while the page is in front of someone who is using it or is in the call, and at once when they come back to it. */
export function useLooking(look: () => void, on: boolean): void {
  const now = useRef(look);
  now.current = look;
  useEffect(() => {
    if (!on) return;
    let used = Date.now();
    const here = () => { const back = Date.now() - used > AWAY_MS; used = Date.now(); if (back) now.current(); };
    const shown = () => { if (document.visibilityState === "visible") { used = Date.now(); now.current(); } };
    const t = window.setInterval(() => { if (document.visibilityState === "visible" && Date.now() - used < AWAY_MS) now.current(); }, LOOK_MS);
    const events = ["pointerdown", "keydown", "scroll", BUSY_EVENT] as const;
    events.forEach((e) => window.addEventListener(e, here, { passive: true }));
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, here));
      document.removeEventListener("visibilitychange", shown);
    };
  }, [on]);
}
/** Answers that come back out of order: only one asked for later than the one on the page replaces it. */
export function useNewest(): () => () => boolean {
  const asked = useRef(0), shown = useRef(0);
  return useCallback(() => { const mine = ++asked.current; return () => { if (mine < shown.current) return false; shown.current = mine; return true; }; }, []);
}

export interface ChatDoes {
  load: (n: number) => Promise<BoardChat>;
  say: (text: string) => Promise<unknown>;
  errorText: (e: unknown) => string;
  /** The newest message was on the screen. */
  seen?: (at: string) => void;
}
const STEP = 60, MOST = 300;
/**
 * The board's chat, or the part of it about one item or one meeting. Oldest first, the newest by the box to write in. Everyone in it is on the
 * board or runs it. Written words stay: nothing is edited, because board messages are records.
 */
export function ChatBox({ does, links, about, on = true }: { does: ChatDoes; links: BoardLinks; about: "all" | "item" | "meeting"; /** It is in front of someone, not on a tab that is closed. */ on?: boolean }) {
  const box = useId(), [n, setN] = useState(STEP), [d, setD] = useState<BoardChat | null>(null), [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [msg, setMsg] = useState<string | null>(null);
  const now = useRef(does), end = useRef<HTMLLIElement>(null), last = useRef("");
  now.current = does;
  const ask = useNewest();
  const look = useCallback(async (quiet = false) => {
    const mine = ask();
    try { const got = await now.current.load(n); if (mine()) { setD(got); setErr(null); } } catch (e) { if (!quiet) setErr(now.current.errorText(e)); }
  }, [n, ask]);
  useEffect(() => { void look(); }, [look]);
  useLooking(() => void look(true), on && d !== null);
  const newest = d?.messages.at(-1)?.at ?? "";
  useEffect(() => {
    if (!newest || newest === last.current) return;
    // A new message keeps the end of the list in view, without moving the page under someone who is typing or reading above.
    const list = end.current?.parentElement;
    if (list) list.scrollTop = list.scrollHeight;
    last.current = newest;
    now.current.seen?.(newest);
  }, [newest]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    try { await does.say(text.trim()); setText(""); announce("Sent."); await look(true); } catch (x) { setMsg(does.errorText(x)); } finally { setBusy(false); }
  };
  if (!d) return err ? <LoadError err={err} retry={() => void look()} /> : <p className="empty">Loading…</p>;
  const who = (m: ChatMessage) => (m.mine ? "You" : m.seatId ? seatName(d.seats, m.seatId) : m.role ?? "WCF");
  return (
    <div className="board-chat">
      {d.total > d.messages.length && (n < MOST ? <button type="button" className="btn-line" onClick={() => setN((x) => Math.min(MOST, x + STEP * 2))}>Show earlier messages</button> : <p className="hint">Only the newest {MOST} messages show here. {d.total - d.messages.length} older ones are kept in Salesforce.</p>)}
      {d.messages.length === 0 ? <p className="empty">Nobody has written here yet.</p> : (
        <ul className="board-said" tabIndex={0} aria-label="Messages, oldest first">
          {d.messages.map((m, k) => (
            <li key={d.total - d.messages.length + k} ref={k === d.messages.length - 1 ? end : undefined} className={m.mine ? "is-mine" : undefined}>
              <p className="row-meta"><strong>{who(m)}</strong> · {etTime(m.at)}</p>
              <p className="board-notes">{m.text}</p>
              <LinkCaution text={m.text} staff />
              {about === "all" && m.itemId && m.item && <a className="link-btn" href={links.item(m.itemId)} onClick={onLink}>About: {m.item}</a>}
              {about === "all" && m.meetingId && m.meeting && <a className="link-btn" href={links.meeting(m.meetingId)} onClick={onLink}>About: {m.meeting}</a>}
            </li>
          ))}
        </ul>
      )}
      <form className="board-write" onSubmit={(e) => void send(e)}>
        <label htmlFor={box}>Write to the board{about === "item" ? " about this item" : about === "meeting" ? " about this meeting" : ""}</label>
        <textarea id={box} rows={3} maxLength={MAX.says} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${box}-h`} />
        <p className="hint" id={`${box}-h`}>Everyone on the board with their pages open can read this, and it is kept with the board&rsquo;s records. Nothing written here is a vote.</p>
        {msg && <p className="error" role="alert">{msg}</p>}
        <button type="submit" className="btn-red" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send"}</button>
      </form>
    </div>
  );
}

/** "Agenda (PDF)" and "Minutes (PDF)": plain downloads, signed in by cookie. */
export const PdfLink = ({ href, children }: { href: string; children: ReactNode }) => <a className="link-btn" href={href} download>{children}</a>;
