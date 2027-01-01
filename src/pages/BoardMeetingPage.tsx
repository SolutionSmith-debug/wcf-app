import { useCallback, useEffect, useRef, useState } from "react";
import {
  AgendaView, ChatBox, ItemList, MinutesView, MotionCard, PdfLink, TaskRows, VoteRules, useLooking, useNewest, whenWhere,
} from "../components/BoardParts";
import { ClassCall } from "../components/ClassCall";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { OpButton, OpForm, type Field } from "../components/OpForm";
import { PageTabs } from "../components/PageTabs";
import { Section } from "../components/Section";
import { ApiError } from "../lib/api";
import {
  HOWS, MAX, MEETING_KINDS, NOTE_HELP, VOTES, agendaTimes, isJoinLink, minutesWords, presentVoters, seatName, statusWords, stillToAnswer,
  type AgendaPart, type Attendance, type BoardHome, type How, type MeetingFull, type MeetingStatus, type Motion, type Seat,
} from "../lib/board-meetings";
import { boardApi, boardErrorText, boardPdf } from "../lib/board-meetings-api";
import { etClock, etTime, shortDate } from "../lib/format";
import type { MeetingTab } from "../lib/router";
import { useData } from "../lib/useData";
import { BOARD_LINKS, OutcomeForm } from "./BoardHomePage";

const HOUR = 3_600_000;
type Reload = () => Promise<void>;
const editable = (m: MeetingFull) => (m.roles.secretary || m.roles.chair) && m.status !== "Cancelled" && (m.minutesStatus === "Draft" || m.minutesStatus === "With the board");

/** One meeting from planning it to filing its minutes, in the order it is worked through. */
export function BoardMeetingPage({ id, tab }: { id: string; tab: MeetingTab }) {
  const [m, setM] = useState<MeetingFull | null>(null), [err, setErr] = useState<string | null>(null), [final, setFinal] = useState(false), [call, setCall] = useState(false);
  const live = useRef(true), ask = useNewest();
  const reload = useCallback(async () => { const mine = ask(), got = await boardApi.meeting(id); if (live.current && mine()) { setM(got); setErr(null); } }, [id, ask]);
  const first = useCallback(() => reload().catch((e: unknown) => { if (live.current) { setErr(boardErrorText(e)); setFinal(e instanceof ApiError && (e.status === 403 || e.status === 404)); } }), [reload]);
  useEffect(() => { live.current = true; void first(); return () => { live.current = false; }; }, [first]);
  // Other people mark themselves here and vote while it runs.
  useLooking(() => void reload().catch(() => undefined), m?.status === "In session");
  if (!m) return <><div className="page-head"><h1>Board meeting</h1></div>{err ? <LoadError err={err} retry={final ? null : () => void first()} /> : <p className="empty">Loading…</p>}</>;
  const runs = m.roles.secretary || m.roles.chair, open = m.motions.filter((x) => x.state === "Open").length, todo = m.tasks.filter((t) => t.kind === "Action"), asked = m.replies.filter((r) => r.answer === "Correction" && !r.settled).length;
  const at = !runs && (tab === "chat" || tab === "details") ? "agenda" : tab;
  const link = (key: MeetingTab, label: string, n = 0) => ({ href: `/board/meeting/${id}${key === "agenda" ? "" : `?tab=${key}`}`, label: n ? `${label} (${n})` : label, on: at === key });
  return (
    <>
      {call && <ClassCall what="meeting" load={() => boardApi.room(id)} errorText={boardErrorText} outside={<button type="button" className="link-btn" onClick={() => setCall(false)}>Close Zoom here</button>} />}
      <div className="page-head">
        <h1>{m.title}</h1>
        <p className="fresh">{m.kind} meeting · {whenWhere(m)}</p>
      </div>
      <Now m={m} runs={runs} reload={reload} inCall={call} onCall={() => setCall(true)} />
      <PageTabs here label="This meeting" tabs={[
        link("agenda", "Agenda"), link("roll", "Roll call"), link("votes", "Votes", open), link("actions", "Action items", todo.filter((t) => !t.doneOn).length), link("minutes", "Minutes", asked),
        ...(runs ? [link("chat", "Chat"), link("details", "Details")] : []),
      ]} />
      <div hidden={at !== "agenda"}><Agenda m={m} reload={reload} /></div>
      <div hidden={at !== "roll"}><RollCall m={m} runs={runs} reload={reload} /></div>
      <div hidden={at !== "votes"}><Votes m={m} runs={runs} reload={reload} /></div>
      <div hidden={at !== "actions"}><Actions m={m} runs={runs} reload={reload} /></div>
      <div hidden={at !== "minutes"}><Minutes m={m} runs={runs} reload={reload} /></div>
      {runs && <div hidden={at !== "chat"}><MeetingChat id={id} on={at === "chat"} /></div>}
      {runs && <div hidden={at !== "details"}><Details key={m.status === "Cancelled" ? "off" : "on"} m={m} reload={reload} /></div>}
    </>
  );
}

/** Where the meeting stands and the next thing to do about it. */
function Now({ m, runs, reload, inCall, onCall }: { m: MeetingFull; runs: boolean; reload: Reload; inCall: boolean; onCall: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  const at = m.startsAt ? Date.parse(m.startsAt) : NaN, canOpen = now >= at - 12 * HOUR && now <= at + 24 * HOUR, canHost = m.status === "In session" || (m.status === "Planned" && now >= at - 2 * HOUR && now <= at + 8 * HOUR);
  const to = (status: MeetingStatus) => () => boardApi.step("status", { id: m.id, to: status });
  const btn = { onDone: () => void reload(), text: boardErrorText };
  const coming = m.attendance.filter((a) => a.plan === "Coming"), not = m.attendance.filter((a) => a.plan === "Not coming");
  const reopen = m.status === "Ended" && m.minutesStatus === "Draft" && m.minutesVersion === 0 && !!m.adjournedAt && now < Date.parse(m.adjournedAt) + 3 * HOUR;
  return (
    <section className="panel" aria-labelledby="bm-now">
      <h2 id="bm-now">{m.status === "Ended" ? minutesWords(m.minutesStatus) : m.status === "Planning" ? "Being planned: the board can’t see it yet" : statusWords(m.status)}</h2>
      {m.status === "In session" && <p>Called to order {etTime(m.openedAt)}. {presentVoters(m)} of {m.inOffice} voting directors are marked present, and {m.quorumNeeded} are needed for a quorum.</p>}
      {m.status === "Ended" && <p>Adjourned {etTime(m.adjournedAt)}.</p>}
      {(m.status === "Planning" || m.status === "Planned") && <p>{m.inOffice} voting directors are in office, and a quorum is {m.quorumNeeded}{m.quorumSet ? "" : " (a majority, unless you set another number under Details)"}.</p>}
      {m.status === "Planned" && (coming.length > 0 || not.length > 0) && <p>{[coming.length > 0 && `Coming: ${coming.map((a) => seatName(m.seats, a.seatId)).join(", ")}.`, not.length > 0 && `Not coming: ${not.map((a) => seatName(m.seats, a.seatId)).join(", ")}.`].filter(Boolean).join(" ")}</p>}
      {runs && (
        <div className="row-actions">
          {m.zoom && canHost && !inCall && <HostZoom m={m} onCall={onCall} />}
          {m.status === "Planning" && <OpButton {...btn} label="Share it with the board" red confirm="Board members whose pages are open will see it and can say whether they’re coming. No email goes out." run={to("Planned")} disabled={!m.startsAt} />}
          {m.status === "Planned" && <OpButton {...btn} label="Call it to order" red={canOpen} run={to("In session")} disabled={!canOpen} />}
          {m.status === "In session" && <OpButton {...btn} label="End the meeting" confirm="This notes the time it adjourned. Votes can’t be opened after it." run={to("Ended")} />}
          {reopen && <OpButton {...btn} label="Open it again" confirm="Only for a meeting that was ended by mistake." run={to("In session")} />}
          {(m.status === "Planning" || m.status === "Planned") && <ZoomSetUp m={m} btn={btn} />}
          {m.status === "Planned" && <OpButton {...btn} label="Take it back from the board" confirm="The board won’t see it until you share it again." run={to("Planning")} />}
          {(m.status === "Planning" || m.status === "Planned") && <OpButton {...btn} label="Cancel the meeting" confirm={`It stays on record as cancelled, and its review items go back to waiting.${m.zoom ? " Zoom keeps its own copy: delete it there." : ""}`} run={to("Cancelled")} />}
        </div>
      )}
      {runs && m.status === "Planning" && !m.startsAt && <p className="hint">Set the day and time under Details first.</p>}
      {runs && m.status === "Planned" && !canOpen && <p className="hint">It can be called to order from 12 hours before it starts.</p>}
      {m.zoomLink && isJoinLink(m.zoomLink) && m.status !== "Ended" && m.status !== "Cancelled" && (
        <p className="row-meta">Zoom: <a className="link-btn" href={m.zoomLink} target="_blank" rel="noopener noreferrer">Join as a guest</a>{m.zoomPass && <> Passcode {m.zoomPass}.</>}</p>
      )}
      <p className="row-actions"><PdfLink href={boardPdf(m.id, "agenda")}>Agenda (PDF)</PdfLink>{m.openedAt && <PdfLink href={boardPdf(m.id, "minutes")}>{m.minutesStatus === "Approved" || m.minutesStatus === "Filed" ? "Minutes (PDF)" : "Minutes as they stand (PDF)"}</PdfLink>}</p>
    </section>
  );
}

function ZoomSetUp({ m, btn }: { m: MeetingFull; btn: { onDone: () => void; text: (e: unknown) => string } }) {
  const run = () => boardApi.step("zoom", { id: m.id });
  if (m.zoom) return m.zoomOld ? <OpButton {...btn} label="Give Zoom the new time" run={run} done="Zoom has the new time." /> : null;
  return <OpButton {...btn} label="Set up Zoom" disabled={!m.startsAt} confirm="This makes a Zoom meeting in WCF’s account, the same one the classes use, so it can’t overlap a class. It isn’t recorded and Zoom emails nobody: board members join from their own page." run={run} done="Zoom is ready." />;
}

/** Opening the call as its host, inside this page where that is switched on, and in Zoom itself always. */
function HostZoom({ m, onCall }: { m: MeetingFull; onCall: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [link, setLink] = useState<string | null>(null);
  const start = async () => {
    // The window has to open on the click itself, or the browser blocks it; its address comes a moment later.
    const w = window.open("", "_blank");
    setBusy(true);
    setErr(null);
    setLink(null);
    try {
      const { url } = await boardApi.host(m.id);
      if (w) { w.opener = null; w.location.replace(url); } else setLink(url);
    } catch (e) {
      w?.close();
      setErr(boardErrorText(e));
    } finally { setBusy(false); }
  };
  return (
    <>
      {m.callHere && <button type="button" className="btn-line" onClick={onCall}>Start Zoom here, beside the agenda</button>}
      <button type="button" className="btn-line" disabled={busy} onClick={() => void start()}>{busy ? "Opening Zoom…" : m.callHere ? "Start it in the Zoom app instead" : "Start it on Zoom"}</button>
      {link && <p role="status">Your browser blocked the new window. <a className="go" href={link} target="_blank" rel="noreferrer">Open the meeting here</a></p>}
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

// ── the agenda, and what is written down under it ────────────────────────────

const newPart = (parts: AgendaPart[]): AgendaPart => {
  let n = parts.length + 1;
  while (parts.some((p) => p.key === `part-${n}`)) n++;
  return { key: `part-${n}`, title: "", minutes: null, who: null, about: null, notes: null };
};

/** What was typed here and isn't saved yet, with the agenda it was typed over: a page that refreshes itself never takes words away. */
function useAgenda(m: MeetingFull, reload: Reload) {
  const [draft, setDraft] = useState<AgendaPart[] | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const base = useRef({ was: "", seen: "" }), now = useRef(draft);
  now.current = draft;
  const change = (next: AgendaPart[]) => {
    if (!now.current) base.current = { was: JSON.stringify(m.agenda), seen: m.seen };
    setMsg(null);
    setDraft(next);
  };
  useEffect(() => {
    if (!draft) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [draft]);
  const save = async () => {
    const sent = now.current;
    if (!sent || busy) return;
    const blank = sent.find((p) => !p.title.trim());
    if (blank) return setMsg({ ok: false, text: "Give every part a name, or take it out." });
    setBusy(true);
    setMsg(null);
    try {
      // Something else about the meeting changed since (the roll call, a time): only a changed agenda is somebody else's work.
      await boardApi.step("meeting", { id: m.id, seen: JSON.stringify(m.agenda) === base.current.was ? m.seen : base.current.seen, agenda: sent });
      await reload();
      // Anything typed while it was saving stays, over what was just saved.
      if (now.current === sent) setDraft(null); else base.current = { was: "", seen: "" };
      setMsg({ ok: true, text: "Saved." });
    } catch (e) { setMsg({ ok: false, text: boardErrorText(e) }); } finally { setBusy(false); }
  };
  // Typed on while the last save was running: what is on the page now is the one it was typed over.
  useEffect(() => { if (draft && !base.current.was) base.current = { was: JSON.stringify(m.agenda), seen: m.seen }; }, [draft, m]);
  return { parts: draft ?? m.agenda, dirty: !!draft, change, save, drop: () => { setDraft(null); setMsg(null); }, busy, msg };
}

function Agenda({ m, reload }: { m: MeetingFull; reload: Reload }) {
  const can = editable(m), a = useAgenda(m, reload), [plan, setPlan] = useState(false), { total, starts } = agendaTimes(a.parts, m.startsAt);
  const started = m.status === "In session" || m.status === "Ended";
  const set = (k: number, v: Partial<AgendaPart>) => a.change(a.parts.map((p, i) => (i === k ? { ...p, ...v } : p)));
  const move = (k: number, by: -1 | 1) => { const next = [...a.parts], [one] = next.splice(k, 1); next.splice(k + by, 0, one); a.change(next); };
  const bar = (a.dirty || a.msg) && (
    <div className="board-save">
      {a.msg && <p className={a.msg.ok ? "ok" : "error"} role={a.msg.ok ? "status" : "alert"}>{a.msg.text}</p>}
      {a.dirty && <div className="row-actions"><button type="button" className="btn-red" disabled={a.busy} onClick={() => void a.save()}>{a.busy ? "Saving…" : "Save"}</button><button type="button" className="btn-line" disabled={a.busy} onClick={a.drop}>Undo my changes</button></div>}
    </div>
  );
  return (
    <>
      <Section id="agenda" title={started ? "Agenda and notes" : "Agenda"} hint={can && started ? "Write down what was said and done under each part. It becomes the minutes, with the roll call, votes and action items filled in by themselves." : undefined}>
        {can && <div className="row-actions"><button type="button" className="btn-line" aria-expanded={plan} onClick={() => setPlan((x) => !x)}>{plan ? "Done changing the order" : "Change the agenda"}</button></div>}
        {!can ? <AgendaView m={m} as={started ? "minutes" : "plan"} /> : (
          <ol className="board-agenda is-edit">
            {a.parts.map((p, k) => (
              <li key={p.key}>
                {plan ? (
                  <fieldset className="board-part">
                    <legend>Part {k + 1}</legend>
                    <div className="field"><label htmlFor={`t-${p.key}`}>Name</label><input id={`t-${p.key}`} type="text" value={p.title} maxLength={MAX.partTitle} onChange={(e) => set(k, { title: e.target.value })} /></div>
                    <div className="board-two">
                      <div className="field"><label htmlFor={`m-${p.key}`}>Minutes <span className="opt">(optional)</span></label><input id={`m-${p.key}`} type="number" inputMode="numeric" min={1} max={480} value={p.minutes ?? ""} onChange={(e) => set(k, { minutes: /^\d{1,3}$/.test(e.target.value) && Number(e.target.value) > 0 ? Number(e.target.value) : null })} /></div>
                      <div className="field"><label htmlFor={`w-${p.key}`}>Who leads it <span className="opt">(optional)</span></label><input id={`w-${p.key}`} type="text" value={p.who ?? ""} maxLength={MAX.partWho} onChange={(e) => set(k, { who: e.target.value || null })} /></div>
                    </div>
                    <div className="field"><label htmlFor={`a-${p.key}`}>What it covers <span className="opt">(optional)</span></label><textarea id={`a-${p.key}`} rows={2} value={p.about ?? ""} maxLength={MAX.partAbout} onChange={(e) => set(k, { about: e.target.value || null })} /></div>
                    <div className="row-actions">
                      <button type="button" className="link-btn" disabled={k === 0} onClick={() => move(k, -1)}>Move up<span className="sr-only">: {p.title}</span></button>
                      <button type="button" className="link-btn" disabled={k === a.parts.length - 1} onClick={() => move(k, 1)}>Move down<span className="sr-only">: {p.title}</span></button>
                      {!p.notes && <button type="button" className="link-btn" onClick={() => a.change(a.parts.filter((_, i) => i !== k))}>Take out<span className="sr-only">: {p.title}</span></button>}
                    </div>
                  </fieldset>
                ) : (
                  <>
                    <h3>{p.title}</h3>
                    <p className="row-meta">{[etClock(starts[k]), p.minutes && `${p.minutes} minutes`, p.who].filter(Boolean).join(" · ")}</p>
                    {p.about && <p>{p.about}</p>}
                    {started && (
                      <div className="field">
                        <label htmlFor={`n-${p.key}`}>Notes<span className="sr-only"> on {p.title}</span></label>
                        {NOTE_HELP[p.key] && <p className="hint" id={`nh-${p.key}`}>{NOTE_HELP[p.key]}</p>}
                        <textarea id={`n-${p.key}`} rows={3} value={p.notes ?? ""} maxLength={MAX.partNotes} aria-describedby={NOTE_HELP[p.key] ? `nh-${p.key}` : undefined} onChange={(e) => set(k, { notes: e.target.value || null })} />
                      </div>
                    )}
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
        {can && total > 0 && <p className="row-meta">{total} minutes in all.</p>}
        {plan && can && a.parts.length < MAX.parts && <div className="row-actions"><button type="button" className="btn-line" onClick={() => a.change([...a.parts, newPart(a.parts)])}>Add a part</button></div>}
        {bar}
      </Section>
      <Section id="meeting-items" title="Items for this meeting" count={m.items.length} hint="What the board reviews or decides here. Each opens with its background and exact wording.">
        <ItemList items={m.items} links={BOARD_LINKS} meetings={[]} empty="No review items on this agenda yet." />
        {can && m.status !== "Ended" && <AddItem m={m} reload={reload} />}
      </Section>
    </>
  );
}

/** Items that aren't on an agenda yet, to put on this one. */
function AddItem({ m, reload }: { m: MeetingFull; reload: Reload }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="row-actions"><button type="button" className="btn-line" aria-expanded={open} onClick={() => setOpen((x) => !x)}>{open ? "Close the list" : "Put an item on this agenda"}</button></div>
      {open && <PickItem m={m} onDone={() => { setOpen(false); void reload(); }} />}
    </>
  );
}
const waiting = (h: BoardHome) => h.items.filter((i) => !i.meetingId && !i.disposition && i.motion?.state !== "Open");
function PickItem({ m, onDone }: { m: MeetingFull; onDone: () => void }) {
  const { data: h, err, retry } = useData(() => boardApi.home(), "home", { text: boardErrorText });
  if (err) return <LoadError err={err} retry={retry} />;
  if (!h) return <p className="empty">Loading…</p>;
  const items = waiting(h);
  if (!items.length) return <p className="empty">Every item is on an agenda or settled. Add a new one under Review items on the Board page.</p>;
  return (
    <div className="row-form board-new">
      <OpForm fields={[{ name: "id", label: "Which item", kind: "select", options: items.map((i) => ({ value: i.id, label: i.topic })), required: true }]} fixed={{ meetingId: m.id }} submit="Put it on the agenda" text={boardErrorText}
        run={(b) => boardApi.step("agenda", b)} onDone={onDone} />
    </div>
  );
}

// ── who is here ──────────────────────────────────────────────────────────────

function RollCall({ m, runs, reload }: { m: MeetingFull; runs: boolean; reload: Reload }) {
  const [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null);
  const seats = m.seats.filter((s) => s.active || m.attendance.some((a) => a.seatId === s.id && a.state)), can = runs && editable(m) && (m.status === "In session" || m.status === "Ended");
  const mark = async (s: Seat, state: Attendance, how: How | null) => {
    setBusy(s.id);
    setErr(null);
    try { await boardApi.step("attend", { id: m.id, seatId: s.id, state, how }); await reload(); } catch (e) { setErr(boardErrorText(e)); } finally { setBusy(null); }
  };
  return (
    <Section id="roll" title="Roll call" hint={can ? "Only someone marked present can vote. A board member who pressed “I’m here” on their own page says so here, and you still mark them." : m.status === "Planned" || m.status === "Planning" ? "This opens when the meeting is called to order." : undefined}>
      {m.openedAt && <p><strong>{presentVoters(m)} of {m.inOffice} voting directors present.</strong> A quorum is {m.quorumNeeded}.</p>}
      {err && <p className="error" role="alert">{err}</p>}
      <ul className="rows">
        {seats.map((s) => {
          const a = m.attendance.find((x) => x.seatId === s.id);
          return (
            <li key={s.id}>
              <span className="work-name">{s.name}</span>
              <span className="row-meta">{[s.office, s.voting ? "votes" : "doesn’t vote", can && !a?.state && a?.plan, a?.hereAt && !a.state && "says they’re here"].filter(Boolean).join(" · ")}</span>
              {!can && <span className="status">{a?.state ? `${a.state === "Left" ? "Left early" : a.state}${a.how ? `, ${a.how.toLowerCase()}` : ""}` : m.openedAt ? "Not marked" : a?.plan ?? "Hasn’t said yet"}</span>}
              {can && (
                <div className="row-form chips wrap" role="group" aria-label={`${s.name}: here or not`}>
                  {HOWS.map((h) => <button key={h} type="button" className="chip" disabled={busy === s.id} aria-pressed={a?.state === "Present" && a.how === h} onClick={() => void mark(s, "Present", h)}>{h === "In person" ? "Here in person" : `Here by ${h === "Zoom" ? "Zoom" : "phone"}`}</button>)}
                  <button type="button" className="chip" disabled={busy === s.id} aria-pressed={a?.state === "Left"} onClick={() => void mark(s, "Left", null)}>Left early</button>
                  <button type="button" className="chip" disabled={busy === s.id} aria-pressed={a?.state === "Absent"} onClick={() => void mark(s, "Absent", null)}>Absent</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// ── motions and votes ────────────────────────────────────────────────────────

const voters = (m: MeetingFull) => m.seats.filter((s) => s.active && s.voting).map((s) => ({ value: s.id, label: s.name }));
const motionFields = (m: MeetingFull): Field[] => [
  { name: "movedById", label: "Moved by", kind: "select", options: voters(m), hint: "Can wait until the vote opens." },
  { name: "secondedById", label: "Seconded by", kind: "select", options: voters(m) },
  { name: "setNeeded", label: "Votes needed, if more than a majority", kind: "number", min: 1, max: 99, hint: "Leave empty for a majority of the directors present." },
  { name: "neededWhy", label: "Where that number comes from", kind: "text", max: MAX.why, hint: "Such as the section of the bylaws." },
];
const words = (rows: number): Field => ({ name: "wording", label: "Exact words of the motion", kind: "area", max: MAX.wording, rows, required: true, hint: "Directors vote on these words as they stand." });

function Votes({ m, runs, reload }: { m: MeetingFull; runs: boolean; reload: Reload }) {
  const [adding, setAdding] = useState(false), may = runs && (m.status === "Planning" || m.status === "Planned" || m.status === "In session");
  const used = new Set(m.motions.filter((x) => x.state !== "Withdrawn").map((x) => x.itemId)), items = m.items.filter((i) => i.lane === "Decision" && !used.has(i.id) && i.revision > 0);
  return (
    <Section id="votes" title="Votes" count={m.motions.length}>
      <VoteRules written={false} />
      {may && <div className="row-actions"><button type="button" className="btn-line" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Write a motion"}</button></div>}
      {adding && may && <NewMotion m={m} items={items.map((i) => ({ value: i.id, label: i.topic }))} onDone={() => { setAdding(false); void reload(); }} />}
      {m.motions.length === 0 && <p className="empty">No motions yet.</p>}
      {m.motions.map((x) => <OneMotion key={x.id} x={x} m={m} runs={runs} reload={reload} />)}
    </Section>
  );
}

function NewMotion({ m, items, onDone }: { m: MeetingFull; items: { value: string; label: string }[]; onDone: () => void }) {
  const [about, setAbout] = useState<"words" | "item" | "minutes">(items.length ? "item" : "words");
  const { data: h, err, retry } = useData(() => boardApi.home(), "home", { text: boardErrorText });
  const out = (h?.meetings ?? []).filter((x) => x.id !== m.id && x.minutesStatus === "With the board").map((x) => ({ value: x.id, label: x.title }));
  const fixed = { way: "Meeting", meetingId: m.id, itemId: null, minutesOfId: null };
  const kinds = [["item", "A review item’s wording", items.length], ["minutes", "Approving earlier minutes", out.length], ["words", "New words", 1]] as const;
  const top: Field[] = about === "item" ? [{ name: "itemId", label: "Which item", kind: "select", options: items, required: true, hint: "Its exact wording becomes the motion." }]
    : about === "minutes" ? [{ name: "minutesOfId", label: "Whose minutes", kind: "select", options: out, required: true, hint: "When it carries, those minutes are approved as the board read them." }, words(2)] : [words(5)];
  return (
    <div className="row-form board-new">
      <div className="chips wrap" role="group" aria-label="What the motion is about">
        {kinds.map(([k, label, n]) => n > 0 && <button key={k} type="button" className="chip" aria-pressed={about === k} onClick={() => setAbout(k)}>{label}</button>)}
      </div>
      {/* The words can still be typed: only the earlier minutes to approve are missing. */}
      {err && <LoadError err={err} retry={retry} />}
      <OpForm key={about} fields={[...top, ...motionFields(m)]} initial={about === "minutes" ? { wording: "RESOLVED, that the minutes are approved as sent to the board." } : {}} submit="Save the motion" text={boardErrorText}
        run={(b) => boardApi.add("motion", { ...fixed, wording: null, dueOn: null, ...b })} onDone={onDone} />
    </div>
  );
}

function OneMotion({ x, m, runs, reload }: { x: Motion; m: MeetingFull; runs: boolean; reload: Reload }) {
  const [edit, setEdit] = useState(false), [typing, setTyping] = useState(false);
  const step = (what: string) => () => boardApi.step(what, { id: x.id }), btn = { onDone: () => void reload(), text: boardErrorText };
  const left = x.state === "Open" ? stillToAnswer(x, m.seats, m.attendance) : [], item = m.items.find((i) => i.id === x.itemId), own = !x.itemId;
  const here = m.seats.filter((s) => s.voting && m.attendance.some((a) => a.seatId === s.id && a.state === "Present"));
  const body = { id: x.id, itemId: x.itemId, minutesOfId: x.minutesOfId, dueOn: null };
  return (
    <MotionCard x={x} seats={m.seats} topic={item && `About ${item.topic}`}>
      {x.state === "Open" && <p className="row-meta">{x.answered.length > 0 && `Answered: ${x.answered.map((id) => seatName(m.seats, id)).join(", ")}. `}{left.length > 0 ? `Still to answer: ${left.map((s) => s.name).join(", ")}.` : "Everyone present has answered."} How each one voted shows when you close it.</p>}
      {runs && x.state === "Draft" && (
        <>
          <div className="row-actions">
            <OpButton {...btn} label="Open the vote" red disabled={m.status !== "In session"} run={step("open")} />
            <button type="button" className="btn-line" aria-expanded={edit} onClick={() => setEdit((v) => !v)}>{edit ? "Close the form" : "Change it"}</button>
            <OpButton {...btn} label="Withdraw" confirm="It stays on record as withdrawn." run={step("withdraw")} />
          </div>
          {m.status !== "In session" && <p className="hint">Voting opens once the meeting is called to order.</p>}
          {edit && <div className="row-form"><OpForm fields={[...(own ? [words(5)] : []), ...motionFields(m)]} initial={x} fixed={own ? body : { ...body, wording: null }} submit="Save" text={boardErrorText} run={(b) => boardApi.step("motion", b)} onDone={() => { setEdit(false); void reload(); }} /></div>}
        </>
      )}
      {runs && x.state === "Open" && (
        <>
          <div className="row-actions">
            <OpButton {...btn} label="Close the vote" red disabled={left.length > 0} run={step("close")} />
            {m.roles.secretary && <button type="button" className="btn-line" aria-expanded={typing} onClick={() => setTyping((v) => !v)}>{typing ? "Close the form" : "Type in a vote said out loud"}</button>}
            <OpButton {...btn} label="Withdraw" confirm="It stays on record as withdrawn, with the answers given so far." run={step("withdraw")} />
          </div>
          {typing && m.roles.secretary && (
            <div className="row-form">
              <p className="hint">For a director who can&rsquo;t vote from their own account. It is marked as typed in by the Secretary, and it never replaces a vote they gave themselves.</p>
              <OpForm fields={[{ name: "seatId", label: "Who", kind: "select", options: here.map((s) => ({ value: s.id, label: s.name })), required: true }, { name: "vote", label: "Their vote", kind: "select", options: VOTES, required: true }]}
                fixed={{ id: x.id }} submit="Save their vote" fresh text={boardErrorText} run={(b) => boardApi.step("vote", b)} onDone={() => void reload()} />
            </div>
          )}
        </>
      )}
      {x.state === "Closed" && x.itemId && m.roles.secretary && item && (!item.disposition || item.disposition === "Pending formal action") && (
        m.minutesStatus === "Filed" ? <OutcomeForm x={x} reload={() => void reload()} /> : <p className="hint">Once these minutes are approved and filed, record the outcome here. Staff can&rsquo;t act on it before that.</p>
      )}
    </MotionCard>
  );
}

// ── who does what ────────────────────────────────────────────────────────────

const taskFields = (seats: Seat[]): Field[] => [
  { name: "what", label: "What has to be done", kind: "text", max: MAX.what, required: true },
  { name: "seatId", label: "Board member", kind: "select", options: seats.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name })), hint: "They see it on their own pages. For anyone else, type a name below instead." },
  { name: "person", label: "Or someone else", kind: "text", max: MAX.name },
  { name: "dueOn", label: "By", kind: "date" },
];
function Actions({ m, runs, reload }: { m: MeetingFull; runs: boolean; reload: Reload }) {
  const [adding, setAdding] = useState(false), rows = m.tasks.filter((t) => t.kind === "Action");
  return (
    <Section id="actions" title="Action items" count={rows.length}>
      {runs && m.status !== "Cancelled" && <div className="row-actions"><button type="button" className="btn-line" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Add an action item"}</button></div>}
      {adding && <div className="row-form board-new"><OpForm fields={taskFields(m.seats)} fixed={{ meetingId: m.id }} submit="Add it" check={(b) => (b.seatId || b.person ? null : "Say who does it: pick a board member, or type someone else\u2019s name.")} text={boardErrorText} run={(b) => boardApi.add("task", b)} onDone={() => { setAdding(false); void reload(); }} /></div>}
      <TaskRows tasks={rows} seats={m.seats} links={BOARD_LINKS} empty="None yet."
        act={runs ? (t) => (
          <div className="row-actions">
            <OpButton label={t.doneOn ? "Open it again" : "Mark done"} run={() => boardApi.step("done", { id: t.id, done: !t.doneOn })} onDone={() => void reload()} text={boardErrorText} />
            {!t.doneOn && <OpButton label="Take it off" confirm="It goes off the list and out of the minutes." run={() => boardApi.step("drop", { id: t.id })} onDone={() => void reload()} text={boardErrorText} />}
          </div>
        ) : undefined} />
    </Section>
  );
}

// ── the minutes ──────────────────────────────────────────────────────────────

function Minutes({ m, runs, reload }: { m: MeetingFull; runs: boolean; reload: Reload }) {
  const btn = { onDone: () => void reload(), text: boardErrorText }, current = m.replies.filter((r) => r.version === m.minutesVersion), before = m.replies.filter((r) => r.version !== m.minutesVersion);
  const sec = m.roles.secretary, out = m.minutesStatus === "With the board", missed = m.seats.filter((s) => s.active && !m.attendance.some((a) => a.seatId === s.id && a.state));
  if (!m.openedAt) return <Section id="minutes" title="Minutes"><p className="empty">They start when the meeting is called to order.</p></Section>;
  return (
    <>
      <Section id="minutes" title="Minutes" hint="Put together from the agenda notes, the roll call, the votes and the action items. They are a draft until the board approves them.">
        <p><strong>{m.status === "Ended" ? minutesWords(m.minutesStatus) : "The meeting is still going"}.</strong>{m.minutesVersion > 0 && ` Version ${m.minutesVersion}${m.minutesSentOn ? `, sent ${shortDate(m.minutesSentOn)}` : ""}.`}{m.minutesApprovedOn && ` Approved ${shortDate(m.minutesApprovedOn)}${m.minutesBasis ? `: ${m.minutesBasis}` : ""}.`}</p>
        {runs && m.status === "Ended" && (m.minutesStatus === "Draft" || out) && (
          <div className="row-actions">
            <OpButton {...btn} label={m.minutesVersion ? "Send the board a new version" : "Send them to the board to read"} red={!out} confirm="Board members read them on their own pages and say whether they look right. No email goes out." run={() => boardApi.step("minutes", { id: m.id, out: true })} />
            {out && <OpButton {...btn} label="Take them back" confirm="The board can’t read them until you send them again." run={() => boardApi.step("minutes", { id: m.id, out: false })} />}
          </div>
        )}
        {runs && editable(m) && missed.length > 0 && <p className="hint">Not marked on the roll call, so not in these minutes: {missed.map((s) => s.name).join(", ")}.</p>}
        {out && <p className="hint">The board approves them with a vote at its next meeting: write a motion there about approving earlier minutes. Everyone saying they look right isn&rsquo;t an approval.</p>}
        {sec && m.status === "Ended" && out && (
          <details className="board-more">
            <summary>They were approved outside the app</summary>
            <OpForm fields={[{ name: "on", label: "Approved on", kind: "date", required: true }, { name: "basis", label: "How the board approved them", kind: "text", max: MAX.basis, required: true, hint: "Such as the vote and the meeting it was taken at." }]} fixed={{ id: m.id }} submit="Mark them approved" text={boardErrorText} run={(b) => boardApi.step("approved", b)} onDone={() => void reload()} />
          </details>
        )}
        {sec && m.minutesStatus === "Approved" && (
          <OpForm fields={[{ name: "url", label: "Link to the signed minutes", kind: "url", max: MAX.link, required: true, hint: "Save the signed copy in the board’s restricted folder, then paste its link." }]} fixed={{ id: m.id }} submit="File them" red text={boardErrorText} run={(b) => boardApi.step("file", b)} onDone={() => void reload()} />
        )}
        {m.minutesRecord && <p><a className="go" href={m.minutesRecord} target="_blank" rel="noopener noreferrer">Signed minutes</a></p>}
        <MinutesView m={m} />
      </Section>
      {m.minutesVersion > 0 && (
        <Section id="replies" title="What the board said" count={current.length}>
          {current.length === 0 ? <p className="empty">Nobody has answered this version yet.</p> : <Replies m={m} rows={current} runs={runs} reload={reload} />}
          {before.length > 0 && <details className="board-more"><summary>Earlier versions ({before.length})</summary><Replies m={m} rows={before} runs={false} reload={reload} /></details>}
        </Section>
      )}
    </>
  );
}
function Replies({ m, rows, runs, reload }: { m: MeetingFull; rows: MeetingFull["replies"]; runs: boolean; reload: Reload }) {
  return (
    <FirstRows rows={rows} what="answers">
      {(shown) => (
        <ul className="rows">
          {shown.map((r) => (
            <li key={r.id}>
              <span className="work-name">{seatName(m.seats, r.seatId)}</span>
              <span className="row-meta">Version {r.version} · {shortDate(r.at)}</span>
              <span className={r.answer === "Correction" && !r.settled ? "status is-open" : "status"}>{r.answer === "Correction" ? (r.settled ? "Correction, settled" : "Asked for a correction") : "Looks right"}</span>
              {r.note && <p className="row-form board-notes">{r.note}</p>}
              <LinkCaution text={r.note} staff />
              {runs && r.answer === "Correction" && <OpButton label={r.settled ? "Not settled yet" : "Mark it settled"} run={() => boardApi.step("settle", { id: r.id, settled: !r.settled })} onDone={() => void reload()} text={boardErrorText} />}
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}

function MeetingChat({ id, on }: { id: string; on: boolean }) {
  const [was, setWas] = useState(on);
  useEffect(() => { if (on) setWas(true); }, [on]);
  if (!was) return null;
  return (
    <Section id="chat" title="Chat about this meeting" hint="The same board chat, only what was written here.">
      <ChatBox about="meeting" on={on} links={BOARD_LINKS} does={{ load: (n) => boardApi.chat(n, { meeting: id }), say: (text) => boardApi.add("say", { text, meetingId: id }), errorText: boardErrorText }} />
    </Section>
  );
}

// ── the rest of the record ───────────────────────────────────────────────────

/** Some boxes of the meeting's record. It sends only what was changed here, and never over what somebody else changed in the same boxes meanwhile. */
function RecordForm({ m, fields, start, whole, reload }: { m: MeetingFull; fields: Field[]; /** Starting values, when they aren't the meeting's own. */ start?: Record<string, unknown>; /** These boxes belong together: send all of them. */ whole?: boolean; reload: Reload }) {
  const from = (start ?? m) as unknown as Record<string, unknown>, were = JSON.stringify(fields.map((f) => from[f.name] ?? null)), base = useRef({ were, seen: m.seen });
  const save = async (b: Record<string, unknown>) => {
    await boardApi.step("meeting", { ...b, id: m.id, seen: base.current.were === were ? m.seen : base.current.seen });
    const got = await boardApi.meeting(m.id);
    base.current = { were: JSON.stringify(fields.map((f) => (f.name === "quorumNeeded" && !got.quorumSet ? null : (got as unknown as Record<string, unknown>)[f.name] ?? null))), seen: got.seen };
  };
  return <OpForm fields={fields} initial={from} changedOnly={!whole} submit="Save" text={boardErrorText} run={save} onDone={() => void reload()} disabled={!editable(m)} />;
}

function Details({ m, reload }: { m: MeetingFull; reload: Reload }) {
  const seats = m.seats.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name })), started = !!m.openedAt, voted = m.motions.some((x) => x.openedAt);
  return (
    <div className="board-forms">
      {!editable(m) && <p className="notice">{m.status === "Cancelled" ? "This meeting was cancelled, so nothing on it can change." : "The board has approved these minutes, so nothing on this meeting can change."}</p>}
      <Section id="when" title="When and where">
        <RecordForm m={m} reload={reload} fields={[
          { name: "title", label: "What it is called", kind: "text", max: MAX.title, required: true }, { name: "kind", label: "Kind of meeting", kind: "select", options: MEETING_KINDS, required: true },
          ...(started ? [] : [{ name: "startsAt", label: "Day and time", kind: "time" } satisfies Field]), { name: "minutes", label: "Minutes", kind: "number", min: 5, max: 720 }, { name: "place", label: "Place", kind: "text", max: MAX.place },
        ]} />
        {m.zoom && !started && <p className="hint">After changing the time, press &ldquo;Give Zoom the new time&rdquo; at the top.</p>}
      </Section>
      <Section id="notice" title="Notice to the board" hint="When and how everyone was told. The app doesn’t send a notice: send it the way the bylaws ask, then write it down here. WCF’s template suggests the packet goes out seven days before.">
        <RecordForm m={m} reload={reload} fields={[{ name: "noticeOn", label: "Given on", kind: "date" }, { name: "noticeHow", label: "How", kind: "text", max: MAX.noticeHow }, { name: "noticeRecord", label: "Link to a copy of it", kind: "url", max: MAX.link }]} />
      </Section>
      <Section id="quorum" title="Quorum" hint={`Now ${m.quorumNeeded} of ${m.inOffice} voting directors${m.quorumBasis ? `: ${m.quorumBasis}` : ", a majority"}.`}>
        {voted ? <p>A vote was already opened with this quorum, so it stays for this meeting.</p> : (
          <RecordForm m={m} reload={reload} whole start={{ quorumNeeded: m.quorumSet ? m.quorumNeeded : null, quorumBasis: m.quorumBasis }} fields={[
            { name: "quorumNeeded", label: "Directors needed", kind: "number", min: 1, max: 99, hint: "Leave empty for a majority of the voting directors in office." }, { name: "quorumBasis", label: "Where that number comes from", kind: "text", max: MAX.basis, hint: "Such as the section of the bylaws." },
          ]} />
        )}
      </Section>
      <Section id="people" title="Who runs it and what comes next">
        <RecordForm m={m} reload={reload} fields={[
          { name: "presidingId", label: "Presiding", kind: "select", options: seats }, { name: "recorder", label: "Taking the notes", kind: "text", max: MAX.name }, { name: "guests", label: "Guests", kind: "text", max: MAX.guests },
          { name: "minutesBy", label: "Minutes prepared by", kind: "text", max: MAX.name }, { name: "nextAt", label: "Next meeting", kind: "time" },
        ]} />
      </Section>
    </div>
  );
}
