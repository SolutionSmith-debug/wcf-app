import { useCallback, useEffect, useRef, useState } from "react";
import { ChatBox, useLooking, useNewest, whenWhere } from "../components/BoardParts";
import { ClassCall } from "../components/ClassCall";
import { LoadError } from "../components/LoadError";
import { PageTabs } from "../components/PageTabs";
import { Section } from "../components/Section";
import { Actions, Agenda, Details, MeetingNow, Minutes, RollCall, Votes } from "../components/board/RunMeeting";
import { BoardDoorContext } from "../components/board/door";
import { ApiError } from "../lib/api";
import type { MeetingFull } from "../lib/board-meetings";
import { BOARD_LINKS, STAFF_BOARD, boardApi, boardErrorText } from "../lib/board-meetings-api";
import type { MeetingTab } from "../lib/router";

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
    <BoardDoorContext.Provider value={STAFF_BOARD}>
      {call && <ClassCall what="meeting" load={() => boardApi.room(id)} errorText={boardErrorText} outside={<button type="button" className="link-btn" onClick={() => setCall(false)}>Close Zoom here</button>} />}
      <div className="page-head">
        <h1>{m.title}</h1>
        <p className="fresh">{m.kind} meeting · {whenWhere(m)}</p>
      </div>
      <MeetingNow m={m} runs={runs} reload={reload} inCall={call} onCall={() => setCall(true)} />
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
    </BoardDoorContext.Provider>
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
