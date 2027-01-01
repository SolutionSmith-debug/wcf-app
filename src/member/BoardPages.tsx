import "../styles/member-home.css";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  AgendaView, ChatBox, ItemFacts, ItemList, MeetingRows, MinutesView, MotionCard, PdfLink, TaskRows, VoteRules, useLooking, useNewest, whenWhere,
} from "../components/BoardParts";
import { ClassCall } from "../components/ClassCall";
import { LoadError } from "../components/LoadError";
import { OpButton } from "../components/OpForm";
import { PageTabs } from "../components/PageTabs";
import { Section } from "../components/Section";
import { Asked, Consents, ItemAbout, ItemVotes, NewItem, OnAgenda, PlanMeeting } from "../components/board/RunBoard";
import { Actions, Agenda, Details, MeetingNow, Minutes as RunMinutes, RollCall, Votes } from "../components/board/RunMeeting";
import { BoardDoorContext } from "../components/board/door";
import { ApiError } from "../lib/api";
import {
  BOARD_NO, CONSENT_VERSION, CONSENT_WORDS, MAX, VOTES, isJoinLink, minutesWords, statusWords, whereItStands,
  type BoardHome, type BoardTask, type ItemFull, type MeetingFull, type Motion, type Plan, type Vote,
} from "../lib/board-meetings";
import { etTime, shortDate, todayEt } from "../lib/format";
import { onLink, type BoardPlace } from "../lib/router";
import { memberSteps } from "../lib/steps";
import { useData } from "../lib/useData";
import { memberApi, myBoardPdf } from "./api";
import { BoardFolk, MyCard, MyRecord } from "./BoardMine";
import { MY_BOARD, boardSays as says } from "./board-door";
import { Message, OutLink, useAction } from "./parts";
import { Item } from "./ToDo";

/**
 * WCF's board members' own pages (Seth, Dec 31 2026: "front end board user accounts", "voting privileges"): /member/board, one meeting and one
 * review item. They read what the Secretary shared, say if they're coming, vote during a meeting, sign or decline a written consent, answer the
 * minutes, review what they were asked to, and write to each other. Salesforce decides on every call whose seat this account holds: nothing here
 * says who is voting. What counts as the board deciding is said where it votes (VoteRules).
 */
type End = (why: string) => void;
type Load = () => Promise<void>;
const LINKS = MY_BOARD.links;
/** The Chair and the Secretary run the board from these same pages (Seth, Dec 31 2026: "Chair and Secretary run them"). */
const runsIt = (r: BoardHome["roles"]): boolean => r.chair || r.secretary;

export default function BoardPages({ at, open, onEnd }: { at: BoardPlace; open: boolean; onEnd: End }) {
  if (!open) return <><h1>Board</h1><p className="notice-plain">{BOARD_NO.accounts_off}</p></>;
  return (
    <BoardDoorContext.Provider value={MY_BOARD}>
      {at.at === "meeting" ? <OneMeeting key={at.ref} at={at} onEnd={onEnd} /> : at.at === "item" ? <OneItem key={at.ref} at={at} onEnd={onEnd} /> : <Front tab={at.tab} onEnd={onEnd} />}
    </BoardDoorContext.Provider>
  );
}

/** Loads one page, and again after each step without emptying it. Looking again by itself never moves anyone to the sign-in page. */
function useBoard<T>(get: () => Promise<T>, onEnd: End) {
  const [d, setD] = useState<T | null>(null), [err, setErr] = useState<string | null>(null);
  const now = useRef({ get, onEnd }), live = useRef(true), ask = useNewest();
  now.current = { get, onEnd };
  const load = useCallback(async () => { const mine = ask(), got = await now.current.get(); if (live.current && mine()) { setD(got); setErr(null); } }, [ask]);
  const first = useCallback(() => {
    setErr(null);
    load().catch((e: unknown) => {
      if (!live.current) return;
      if (e instanceof ApiError && e.status === 401) return now.current.onEnd(e.code);
      setErr(says(e));
    });
  }, [load]);
  useEffect(() => { live.current = true; first(); return () => { live.current = false; }; }, [first]);
  return { d, err, load, first };
}
const Waiting = ({ title, err, retry }: { title: string; err: string | null; retry: () => void }) =>
  <><h1>{title}</h1>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;

// ── the board's front page ───────────────────────────────────────────────────

function Front({ tab, onEnd }: { tab: Extract<BoardPlace, { at: "board" }>["tab"]; onEnd: End }) {
  const { d: h, err, load, first } = useBoard(memberApi.board, onEnd);
  if (!h) return <Waiting title="Board" err={err} retry={first} />;
  const at = tab === "written" && !h.writtenOpen ? "meetings" : tab, toSign = h.mine.filter((x) => x.kind === "sign").length;
  const runs = runsIt(h.roles), office = h.roles.chair && h.roles.secretary ? "Chair and Secretary" : h.roles.chair ? "Chair" : "Secretary", again = () => void load().catch(() => undefined);
  const link = (key: typeof tab, label: string, n = 0) => ({ href: key === "meetings" ? "/member/board" : `/member/board?tab=${key}`, label: n ? `${label} (${n})` : label, on: at === key });
  const late = (m: { startsAt: string | null }) => m.startsAt ?? "9", ahead = h.meetings.filter((m) => m.status === "Planning" || m.status === "Planned" || m.status === "In session").sort((x, y) => late(x).localeCompare(late(y)));
  const over = h.meetings.filter((m) => m.status === "Ended" || m.status === "Cancelled");
  return (
    <>
      <h1>Board</h1>
      <p className="lede">Meetings, votes and minutes of WCF&rsquo;s board.</p>
      {h.me && <MyCard me={h.me} runs={runs ? office : null} />}
      <PageTabs label="Board pages" tabs={[link("meetings", "Meetings"), link("items", "Review items"), ...(h.writtenOpen ? [link("written", "Written consents", toSign)] : []), link("chat", "Chat", at === "chat" ? 0 : h.chat?.news), link("yours", "My record"), link("people", "People")]} />
      {at === "meetings" && (
        <>
          <section className="panel" aria-labelledby="mine-h">
            <div className="panel-head"><h2 id="mine-h">Waiting for you</h2></div>
            {h.mine.length === 0 ? <p className="empty">Nothing right now.</p> : <ul className="to-do">{memberSteps({ board: h.mine }, todayEt()).map((s, n) => <Item key={n} s={s} />)}</ul>}
          </section>
          {runs && <PlanMeeting reload={again} />}
          <Section id="ahead" title="Coming up"><MeetingRows meetings={ahead} links={LINKS} empty="No meeting is planned right now." /></Section>
          <Section id="over" title="Past meetings" count={over.length}><MeetingRows meetings={over} links={LINKS} empty="None yet." /></Section>
          <Section id="todo" title="Action items" hint="What the board asked someone to do."><Tasks tasks={h.tasks.filter((t) => t.kind === "Action")} seats={h.seats} runs={runs} load={load} /></Section>
        </>
      )}
      {at === "items" && runs && <NewItem reload={again} />}
      {at === "items" && (
        <Section id="items" title="Review items" hint="What the board is asked to look at or decide. Each opens with its background, its exact wording and where it stands.">
          <ItemList items={h.items} links={LINKS} meetings={h.meetings} empty="Nothing to review right now." />
        </Section>
      )}
      {at === "written" && (runs ? <Consents d={h} runs own={(x) => x.state === "Open" && h.roles.votes && <Sign x={x} load={load} />} reload={again} /> : <Written h={h} load={load} />)}
      {at === "yours" && <MyRecord me={h.me} tasks={<Tasks tasks={h.tasks.filter((t) => t.mine)} seats={h.seats} load={load} />} />}
      {at === "people" && <BoardFolk roles={h.roles} reload={again} />}
      {at === "chat" && (
        <Section id="chat" title="Board chat" hint="For the board and whoever runs its meetings.">
          <ChatBox about="all" links={LINKS} does={{ load: (n) => memberApi.boardChat(n), say: (text) => memberApi.boardSay(text, "all"), errorText: says, seen: (when) => void memberApi.boardStep("seen", { at: when }).catch(() => undefined) }} />
        </Section>
      )}
    </>
  );
}

function Written({ h, load }: { h: BoardHome; load: Load }) {
  return (
    <Section id="written" title="Written consents" hint="An action the board takes without a meeting. It counts only once every voting director in office has signed.">
      {h.written.length === 0 && <p className="empty">None right now.</p>}
      {h.written.map((x) => {
        const item = h.items.find((i) => i.id === x.itemId);
        return <MotionCard key={x.ref} x={x} seats={h.seats} topic={item && `About ${item.topic}`}>{x.state === "Open" && h.roles.votes && <Sign x={x} load={load} />}</MotionCard>;
      })}
    </Section>
  );
}

/** Signing with a typed name, or saying no. The words they agree to stand right above their name. */
function Sign({ x, load }: { x: Motion; load: Load }) {
  const id = useId(), a = useAction(says), [name, setName] = useState(""), [sure, setSure] = useState(false);
  const send = (yes: boolean) => a.run(async () => { await memberApi.boardStep("sign", { ref: x.id, version: CONSENT_VERSION, yes, name: yes ? name.trim() : null }); setName(""); setSure(false); await load(); }, yes ? "You signed it." : "Saved. You didn’t sign it.");
  const sign = (e: FormEvent) => { e.preventDefault(); if (!name.trim()) return a.setMsg({ ok: false, text: "Type your full name to sign." }); void send(true); };
  if (x.mine === "Signed") {
    return (
      <div className="board-own">
        <Message msg={a.msg} near />
        <p><strong>You signed this.</strong> It takes effect once everyone has.</p>
        {sure ? (
          <div className="row-actions"><button type="button" className="btn-stop" disabled={a.busy} onClick={() => void send(false)}>Yes, take it back</button><button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button></div>
        ) : <div className="row-actions"><button type="button" className="btn-line" onClick={() => setSure(true)}>Take my signature back</button></div>}
      </div>
    );
  }
  return (
    <form className="board-own" onSubmit={sign} noValidate>
      {x.mine === "Declined" && <p><strong>You said you won&rsquo;t sign this.</strong> You can still sign while it is open.</p>}
      <p className="board-agree">{CONSENT_WORDS}</p>
      <div className="field"><label htmlFor={id}>Your full name</label><input id={id} type="text" autoComplete="name" maxLength={MAX.signature} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <Message msg={a.msg} near />
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : "Sign it"}</button>
        {x.mine !== "Declined" && <button type="button" className="btn-line" disabled={a.busy} onClick={() => void send(false)}>I won&rsquo;t sign it</button>}
      </div>
    </form>
  );
}

/** Action items, theirs with a button. Whoever runs the board has one on each. */
function Tasks({ tasks, seats, runs = false, load }: { tasks: BoardTask[]; seats: BoardHome["seats"]; runs?: boolean; load: Load }) {
  return (
    <TaskRows tasks={tasks} seats={seats} links={LINKS} empty="None right now."
      act={(t) => (t.mine || runs) && <OpButton label={t.doneOn ? "It isn’t done yet" : "Mark it done"} text={says} onDone={() => void load()}
        run={() => (t.mine ? memberApi.boardStep("done", { ref: t.id, done: !t.doneOn, answer: null }) : memberApi.boardRun("done", { id: t.id, done: !t.doneOn }))} />} />
  );
}

// ── one meeting ──────────────────────────────────────────────────────────────

function OneMeeting({ at, onEnd }: { at: Extract<BoardPlace, { at: "meeting" }>; onEnd: End }) {
  const { d: m, err, load, first } = useBoard(() => memberApi.boardMeeting(at.ref), onEnd), [call, setCall] = useState<"guest" | "host" | null>(null);
  useLooking(() => void load().catch(() => undefined), m?.status === "In session");
  if (!m) return <Waiting title="Board meeting" err={err} retry={first} />;
  const voting = m.motions.filter((x) => x.state === "Open"), runs = runsIt(m.roles), out = m.minutesStatus !== "Draft";
  const tab = !runs && (at.tab === "roll" || at.tab === "details" || (at.tab === "minutes" && !out)) ? "agenda" : at.tab;
  const join = m.zoomLink && isJoinLink(m.zoomLink) ? m.zoomLink : null;
  const link = (key: typeof tab, label: string, n = 0) => ({ href: `/member/board/meeting/${at.ref}${key === "agenda" ? "" : `?tab=${key}`}`, label: n ? `${label} (${n})` : label, on: tab === key });
  return (
    <>
      {call && (
        <ClassCall key={call} what="meeting" load={() => (call === "host" ? memberApi.boardHostRoom(m.id) : memberApi.boardRoom(m.id))} errorText={says}
          outside={<><button type="button" className="link-btn" onClick={() => setCall(null)}>Close Zoom here</button>{join && <> <OutLink className="link-btn" href={join} what="opens Zoom in a new tab">Join on Zoom instead</OutLink></>}</>} />
      )}
      <h1>{m.title}</h1>
      <p className="lede">{m.kind} meeting of WCF&rsquo;s board · {whenWhere(m)}</p>
      {runs && <MeetingNow m={m} runs reload={load} inCall={!!call} onCall={() => setCall("host")} />}
      <Now m={m} runs={runs} join={join} load={load} call={!!call} onCall={() => setCall("guest")} />
      {runs ? (
        <>
          {voting.length > 0 && tab !== "votes" && <p className="notice">The board is voting now. <a className="go" href={link("votes", "").href} onClick={onLink}>Vote, and close the vote</a></p>}
          <RunTabs m={m} tab={tab} link={link} load={load} />
        </>
      ) : (
        <>
          {voting.map((x) => <Section key={x.ref} id={`now-${x.ref}`} title="The board is voting now"><MotionCard x={x} seats={m.seats} topic={aboutItem(m, x)}><VoteForm x={x} m={m} load={load} /></MotionCard></Section>)}
          <PageTabs here label="This meeting" tabs={[link("agenda", "Agenda"), link("votes", "Votes"), link("actions", "Action items"), ...(out ? [link("minutes", "Minutes")] : []), link("chat", "Chat")]} />
          <div hidden={tab !== "agenda"}>
            <Section id="agenda" title="Agenda"><p><PdfLink href={myBoardPdf(m.id, "agenda")}>Agenda (PDF)</PdfLink></p><AgendaView m={m} as="plan" /></Section>
            {m.items.length > 0 && <Section id="for" title="To review for this meeting" count={m.items.length}><ItemList items={m.items} links={LINKS} meetings={[]} empty="" /></Section>}
          </div>
          <div hidden={tab !== "votes"}>
            <Section id="votes" title="Votes">
              <VoteRules written={false} />
              {m.motions.length === 0 && <p className="empty">No motions yet.</p>}
              {m.motions.map((x) => <MotionCard key={x.ref} x={x} seats={m.seats} topic={aboutItem(m, x)} />)}
            </Section>
          </div>
          <div hidden={tab !== "actions"}><Section id="actions" title="Action items"><Tasks tasks={m.tasks.filter((t) => t.kind === "Action")} seats={m.seats} load={load} /></Section></div>
          {out && <div hidden={tab !== "minutes"}><Minutes m={m} load={load} /></div>}
        </>
      )}
      <div hidden={tab !== "chat"}><Talk on={tab === "chat"} what="meeting" refNow={m.id} place={m.ref} /></div>
    </>
  );
}

/** The same tools the Team Room has for a meeting, with this person's own vote and their own answer to the minutes where those belong. */
function RunTabs({ m, tab, link, load }: { m: MeetingFull; tab: string; link: (key: "agenda" | "roll" | "votes" | "actions" | "minutes" | "chat" | "details", label: string, n?: number) => { href: string; label: string; on: boolean }; load: Load }) {
  const open = m.motions.filter((x) => x.state === "Open").length, todo = m.tasks.filter((t) => t.kind === "Action" && !t.doneOn).length, asked = m.replies.filter((r) => r.answer === "Correction" && !r.settled).length;
  return (
    <>
      <PageTabs here label="This meeting" tabs={[link("agenda", "Agenda"), link("roll", "Roll call"), link("votes", "Votes", open), link("actions", "Action items", todo), link("minutes", "Minutes", asked), link("chat", "Chat"), link("details", "Details")]} />
      <div hidden={tab !== "agenda"}><Agenda m={m} reload={load} /></div>
      <div hidden={tab !== "roll"}><RollCall m={m} runs reload={load} /></div>
      <div hidden={tab !== "votes"}><Votes m={m} runs own={(x) => x.state === "Open" && <VoteForm x={x} m={m} load={load} />} reload={load} /></div>
      <div hidden={tab !== "actions"}><Actions m={m} runs reload={load} /></div>
      <div hidden={tab !== "minutes"}><RunMinutes m={m} runs own={<MyAnswer m={m} load={load} />} reload={load} /></div>
      <div hidden={tab !== "details"}><Details key={m.status === "Cancelled" ? "off" : "on"} m={m} reload={load} /></div>
    </>
  );
}
const aboutItem = (m: MeetingFull, x: Motion): ReactNode => { const i = m.items.find((y) => y.id === x.itemId); return i && `About ${i.topic}`; };

/** Their own part: coming, here, and joining. For whoever runs the meeting this stands under the tools, and only while there is something in it. */
function Now({ m, runs, join, load, call, onCall }: { m: MeetingFull; runs: boolean; join: string | null; load: Load; call: boolean; onCall: () => void }) {
  const a = useAction(says), me = m.attendance.find((x) => x.seatId === m.roles.seatId), here = m.status === "In session", soon = m.status === "Planned";
  const plan = (p: Plan) => void a.run(async () => { await memberApi.boardStep("plan", { ref: m.id, plan: p }); await load(); });
  if (runs && !here && !soon) return null;
  return (
    <section className="panel" aria-labelledby="mb-now">
      <h2 id="mb-now">{runs ? "You at this meeting" : m.status === "Ended" ? minutesWords(m.minutesStatus) : statusWords(m.status)}</h2>
      {m.status === "Ended" && <p>It ended {etTime(m.adjournedAt)}.</p>}
      {m.status === "Cancelled" && <p>This meeting isn&rsquo;t taking place.</p>}
      {soon && (
        <div role="group" aria-labelledby="mb-coming">
          <p id="mb-coming"><strong>Are you coming?</strong></p>
          <div className="chips wrap">
          {(["Coming", "Not coming"] as const).map((p) => <button key={p} type="button" className="chip" disabled={a.busy} aria-pressed={me?.plan === p} onClick={() => plan(p)}>{p === "Coming" ? "I’m coming" : "I can’t come"}</button>)}
          </div>
        </div>
      )}
      {here && (me?.state ? <p>You are marked {me.state === "Left" ? "as having left" : me.state.toLowerCase()}{me.state === "Present" ? ", so your vote counts" : ""}.{runs ? "" : " Tell whoever runs the meeting if that isn’t right."}</p>
        : runs ? <p>Mark yourself on the roll call too: only someone marked present can vote. <a className="go" href={`${LINKS.meeting(m.id)}?tab=roll`} onClick={onLink}>Roll call</a></p>
        : me?.hereAt ? <p>You said you&rsquo;re here. Whoever runs the meeting marks you present, and then you can vote.</p>
          : <p><button type="button" className="btn-red" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.boardStep("here", { ref: m.id }); await load(); })}>I&rsquo;m here</button></p>)}
      <Message msg={a.msg} near />
      {(here || soon) && !call && (join || (here && m.callHere)) && (
        <div className="row-actions">
          {here && m.callHere && <button type="button" className={me?.hereAt || me?.state ? "btn-red" : "btn-line"} onClick={onCall}>Join Zoom here, beside the agenda</button>}
          {join && <OutLink className="btn-line" href={join} what="opens Zoom in a new tab">Join on Zoom</OutLink>}
        </div>
      )}
      {(here || soon) && m.zoomPass && <p className="row-meta">Zoom passcode: {m.zoomPass}</p>}
    </section>
  );
}

/** Their own vote. Nobody sees how anyone voted until the vote closes. */
function VoteForm({ x, m, load }: { x: Motion; m: MeetingFull; load: Load }) {
  const a = useAction(says), name = useId(), [pick, setPick] = useState<Vote | null>(null), present = m.attendance.some((y) => y.seatId === m.roles.seatId && y.state === "Present");
  const mine = VOTES.find((v) => v === x.mine) ?? null, on = pick ?? mine;
  const send = (e: FormEvent) => { e.preventDefault(); if (on) void a.run(async () => { await memberApi.boardStep("vote", { ref: x.id, vote: on }); await load(); setPick(null); }, `Your vote is saved: ${on.toLowerCase()}.`); };
  if (!m.roles.votes) return <p>Your seat doesn&rsquo;t vote.</p>;
  if (!present) return <p>You can vote once {runsIt(m.roles) ? "you are marked present on the roll call" : "whoever runs the meeting marks you present"}.</p>;
  return (
    <form className="board-own" onSubmit={send}>
      <fieldset className="radios">
        <legend>Your vote</legend>
        {VOTES.map((v) => <label key={v}><input type="radio" name={name} checked={on === v} onChange={() => { setPick(v); a.setMsg(null); }} /><span>{SAY[v]}</span></label>)}
      </fieldset>
      <Message msg={a.msg} near />
      <button type="submit" className="btn-red" disabled={a.busy || !on || on === mine}>{a.busy ? "Saving…" : mine ? "Change my vote" : "Save my vote"}</button>
      <p className="hint">{mine ? `Saved: ${mine.toLowerCase()}. ` : ""}You can change it until the vote closes. Then everyone sees how each director voted, and it goes in the minutes.</p>
    </form>
  );
}
const SAY: Record<Vote, string> = { For: "For", Against: "Against", Abstain: "Abstain: I’m here and don’t vote either way", Recused: "Recused: I have a conflict of interest" };

function Minutes({ m, load }: { m: MeetingFull; load: Load }) {
  return (
    <Section id="minutes" title="Minutes"
      hint={m.minutesStatus === "With the board" ? "A draft until the board approves them with a vote. Saying they look right isn’t that vote." : undefined}>
      <p><strong>{minutesWords(m.minutesStatus)}.</strong> Version {m.minutesVersion}{m.minutesSentOn && `, sent ${shortDate(m.minutesSentOn)}`}.{m.minutesApprovedOn && ` Approved ${shortDate(m.minutesApprovedOn)}.`}</p>
      <p className="row-actions"><PdfLink href={myBoardPdf(m.id, "minutes")}>Minutes (PDF)</PdfLink>{m.minutesRecord && <OutLink className="go" href={m.minutesRecord}>Signed minutes</OutLink>}</p>
      <MinutesView m={m} />
      <MyAnswer m={m} load={load} />
    </Section>
  );
}

/** Whether the minutes that are out look right to them. */
function MyAnswer({ m, load }: { m: MeetingFull; load: Load }) {
  const id = useId(), a = useAction(says), mine = m.replies.find((r) => r.seatId === m.roles.seatId && r.version === m.minutesVersion), [fix, setFix] = useState(false), [note, setNote] = useState("");
  const send = (answer: "Looks right" | "Correction") => a.run(async () => { await memberApi.boardStep("reply", { ref: m.id, version: m.minutesVersion, answer, note: answer === "Correction" ? note.trim() : null }); setFix(false); setNote(""); await load(); }, answer === "Correction" ? "Your correction was sent." : "Saved. Thank you for reading them.");
  if (m.minutesStatus !== "With the board") return null;
  return (
    <div className="board-own">
      <h3>Do they look right?</h3>
      {mine && <p>You answered: {mine.answer === "Correction" ? `a correction${mine.settled ? ", which is settled" : ""}` : "they look right"}.{mine.note && ` “${mine.note}”`}</p>}
      <Message msg={a.msg} near />
      {fix ? (
        <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) void send("Correction"); }}>
          <div className="field"><label htmlFor={id}>What should be corrected?</label><textarea id={id} rows={4} maxLength={MAX.correction} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <div className="row-actions"><button type="submit" className="btn-red" disabled={a.busy || !note.trim()}>{a.busy ? "Sending…" : "Send my correction"}</button><button type="button" className="btn-line" onClick={() => setFix(false)}>Close</button></div>
        </form>
      ) : (
        <div className="row-actions">
          {mine?.answer !== "Looks right" && <button type="button" className="btn-red" disabled={a.busy} onClick={() => void send("Looks right")}>They look right</button>}
          <button type="button" className="btn-line" onClick={() => { setFix(true); a.setMsg(null); }}>Something needs correcting</button>
        </div>
      )}
    </div>
  );
}

/** The part of the board's chat about one meeting or item, once its tab was opened. */
function Talk({ on, what, refNow, place }: { on: boolean; what: "meeting" | "item"; refNow: string; place: string }) {
  const [was, setWas] = useState(on);
  useEffect(() => { if (on) setWas(true); }, [on]);
  if (!was) return null;
  return (
    <Section id="chat" title={`Chat about this ${what}`} hint="Part of the board’s chat: everyone on the board can read it there too.">
      <ChatBox about={what} on={on} links={LINKS} does={{ load: (n) => memberApi.boardChat(n, { what, ref: refNow }), say: (text) => memberApi.boardSay(text, `${what} ${place}`, { [what]: refNow }), errorText: says }} />
    </Section>
  );
}

// ── one review item ──────────────────────────────────────────────────────────

function OneItem({ at, onEnd }: { at: Extract<BoardPlace, { at: "item" }>; onEnd: End }) {
  const { d: i, err, load, first } = useBoard(() => memberApi.boardItem(at.ref), onEnd);
  if (!i) return <Waiting title="Review item" err={err} retry={first} />;
  const reviews = i.tasks.filter((t) => t.kind === "Review"), mine = reviews.find((t) => t.mine), meeting = i.meetings.find((m) => m.id === i.meetingId);
  const runs = runsIt(i.roles), sign = (x: Motion): ReactNode => x.way === "Written" && x.state === "Open" && i.roles.votes && <Sign x={x} load={load} />;
  return (
    <>
      <h1>{i.topic}</h1>
      <p className="lede">{[i.lane && `For ${i.lane.toLowerCase()}`, i.sponsor && `brought by ${i.sponsor}`, i.neededBy && `needed by ${shortDate(i.neededBy)}`].filter(Boolean).join(" · ")}</p>
      {runs ? <RunItem i={i} mine={mine} sign={sign} load={load} /> : (
        <>
          <section className="panel" aria-labelledby="mi-now">
            <h2 id="mi-now">Where it stands</h2>
            <p>{whereItStands(i).words}.</p>
            {meeting && <MeetingRows meetings={[meeting]} links={LINKS} empty="" />}
          </section>
          <Section id="about" title="The item"><ItemFacts i={i} /></Section>
          {mine && <MyReview t={mine} load={load} />}
          {reviews.some((t) => !t.mine) && <Section id="asked" title="Others reviewing it"><TaskRows onItem tasks={reviews.filter((t) => !t.mine)} seats={i.seats} links={LINKS} empty="" /></Section>}
          {i.motions.length > 0 && <Section id="votes" title="Votes on it">{i.motions.map((x) => <MotionCard key={x.ref} x={x} seats={i.seats}>{sign(x)}</MotionCard>)}</Section>}
        </>
      )}
      <Talk on what="item" refNow={i.id} place={i.code ?? i.topic} />
    </>
  );
}

/** The same tools the Team Room has for an item, with this person's own review and signature where those belong. */
function RunItem({ i, mine, sign, load }: { i: ItemFull; mine?: BoardTask; sign: (x: Motion) => ReactNode; load: Load }) {
  const home = useData(() => MY_BOARD.api.home(), "home", { keep: true, text: says }), at = whereItStands(i), change = at.stage !== "decided";
  const again = () => { void load().catch(() => undefined); home.reload(); };
  return (
    <>
      <section className="panel" aria-labelledby="mi-now">
        <h2 id="mi-now">Where it stands</h2>
        <p><strong>{at.words}.</strong>{i.decidedOn && ` Recorded ${shortDate(i.decidedOn)}.`}</p>
        {i.recordUrl && <p className="row-actions"><OutLink className="go" href={i.recordUrl}>Formal record</OutLink></p>}
        {home.err && <LoadError err={home.err} retry={home.retry} />}
        {change && <OnAgenda i={i} meetings={home.data?.meetings ?? []} reload={again} />}
      </section>
      <ItemAbout i={i} runs={change} reload={again} />
      {mine && <MyReview t={mine} load={load} />}
      <Asked i={i} runs={change} reload={again} />
      <ItemVotes i={i} runs={change} written={home.data?.writtenOpen === true} own={sign} reload={again} />
    </>
  );
}

function MyReview({ t, load }: { t: BoardTask; load: Load }) {
  const id = useId(), a = useAction(says), [text, setText] = useState(t.answer ?? "");
  const send = (done: boolean) => a.run(async () => { await memberApi.boardStep("done", { ref: t.id, done, answer: text.trim() || null }); await load(); }, done ? "Saved. Thank you." : undefined);
  return (
    <Section id="mine" title="Your review" hint="The board can read what you write here. It is advice, not a vote.">
      <p>{t.doneOn ? `You finished this ${shortDate(t.doneOn)}.` : `You were asked to review this${t.dueOn ? ` by ${shortDate(t.dueOn)}` : ""}.`}</p>
      <form onSubmit={(e) => { e.preventDefault(); void send(true); }}>
        <div className="field"><label htmlFor={id}>What you think <span className="opt">(optional)</span></label><textarea id={id} rows={4} maxLength={MAX.says} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <Message msg={a.msg} near />
        <div className="row-actions">
          <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : t.doneOn ? "Save what I changed" : "I’ve reviewed it"}</button>
          {t.doneOn && <button type="button" className="btn-line" disabled={a.busy} onClick={() => void send(false)}>I&rsquo;m not done yet</button>}
        </div>
      </form>
    </Section>
  );
}
