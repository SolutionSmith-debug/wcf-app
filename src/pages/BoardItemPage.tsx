import { useState } from "react";
import { ChatBox, ItemFacts, MotionCard, TaskRows, whenWhere } from "../components/BoardParts";
import { LoadError } from "../components/LoadError";
import { OpButton, OpForm } from "../components/OpForm";
import { Section } from "../components/Section";
import { whereItStands, type ItemFull, type MeetingHead } from "../lib/board-meetings";
import { boardApi, boardErrorText } from "../lib/board-meetings-api";
import { shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { BOARD_LINKS, ITEM_FIELDS, WrittenForm, WrittenSteps } from "./BoardHomePage";

/** One thing the board is asked to look at or decide: its background and exact words, who was asked to review it, its votes, and where it stands. */
export function BoardItemPage({ id }: { id: string }) {
  const { data: i, err, reload, retry } = useData(() => boardApi.item(id), id, { keep: true, text: boardErrorText });
  const home = useData(() => boardApi.home(), "home", { keep: true, text: boardErrorText });
  const [edit, setEdit] = useState(false), [writing, setWriting] = useState(false);
  if (!i) return <><div className="page-head"><h1>Review item</h1></div>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const runs = i.roles.secretary || i.roles.chair, sec = i.roles.secretary, at = whereItStands(i), decided = at.stage === "decided", voting = i.motion?.state === "Open", written = home.data?.writtenOpen === true;
  const meeting = i.meetings.find((m) => m.id === i.meetingId) ?? home.data?.meetings.find((m) => m.id === i.meetingId);
  const again = () => { reload(); home.reload(); };
  return (
    <>
      <div className="page-head">
        <h1>{i.topic}</h1>
        <p className="fresh">{[i.code, i.lane && `For ${i.lane.toLowerCase()}`, i.sponsor && `brought by ${i.sponsor}`, i.neededBy && `needed by ${shortDate(i.neededBy)}`].filter(Boolean).join(" · ")}</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      <section className="panel" aria-labelledby="bi-now">
        <h2 id="bi-now">Where it stands</h2>
        <p><strong>{at.words}.</strong>{i.decidedOn && ` Recorded ${shortDate(i.decidedOn)}.`}</p>
        <p className="row-actions">
          {i.recordUrl && <a className="go" href={i.recordUrl} target="_blank" rel="noopener noreferrer">Formal record</a>}
          {i.cycleId && <a className="go" href={`/board/cycle/${i.cycleId}`} onClick={onLink}>7-day review{i.cycle ? ` ${i.cycle}` : ""}</a>}
          {decided && <a className="go" href="/board/reviews#decisions" onClick={onLink}>Who carries it out</a>}
        </p>
        {runs && !decided && <OnAgenda i={i} meeting={meeting} meetings={home.data?.meetings ?? []} locked={voting} reload={again} />}
      </section>
      <Section id="about" title="The item">
        {runs && !decided && !voting && !edit && (sec || !i.cycleId) && <div className="row-actions"><button type="button" className="btn-line" onClick={() => setEdit(true)}>Change it</button></div>}
        {edit ? (
          <>
            <OpForm fields={ITEM_FIELDS} initial={i} fixed={{ id: i.id }} changedOnly submit="Save" red text={boardErrorText} run={(b) => boardApi.step("item", b)} onDone={() => { setEdit(false); again(); }} />
            <div className="row-actions"><button type="button" className="btn-line" onClick={() => setEdit(false)}>Close without saving</button></div>
          </>
        ) : <ItemFacts i={i} />}
      </Section>
      <Asked i={i} runs={runs && !decided} reload={again} />
      <Section id="votes" title="Votes on it" count={i.motions.length} hint="A vote in a meeting is opened on that meeting’s page.">
        {i.motions.length === 0 && <p className="empty">Not voted on yet.</p>}
        {i.motions.map((x) => (
          <MotionCard key={x.id} x={x} seats={i.seats} topic={x.itemRevision !== null && x.itemRevision !== i.revision ? `On version ${x.itemRevision} of the wording` : undefined}>
            {x.way === "Written" ? runs && <WrittenSteps x={x} open={written} secretary={sec} seats={i.seats} reload={again} /> : x.meetingId && <p><a className="go" href={`${BOARD_LINKS.meeting(x.meetingId)}?tab=votes`} onClick={onLink}>Open its meeting</a></p>}
          </MotionCard>
        ))}
        {runs && written && !decided && !voting && i.lane === "Decision" && i.revision > 0 && (
          <>
            <div className="row-actions"><button type="button" className="btn-line" aria-expanded={writing} onClick={() => setWriting((x) => !x)}>{writing ? "Close the form" : "Ask every director to sign it instead"}</button></div>
            {writing && <WrittenForm items={[]} itemId={i.id} onDone={() => { setWriting(false); again(); }} />}
          </>
        )}
      </Section>
      {runs && (
        <Section id="chat" title="Chat about this item" hint="The same board chat, only what was written here.">
          <ChatBox about="item" links={BOARD_LINKS} does={{ load: (n) => boardApi.chat(n, { item: id }), say: (text) => boardApi.add("say", { text, itemId: id }), errorText: boardErrorText }} />
        </Section>
      )}
    </>
  );
}

function OnAgenda({ i, meeting, meetings, locked, reload }: { i: ItemFull; meeting?: MeetingHead; meetings: MeetingHead[]; locked: boolean; reload: () => void }) {
  const ahead = meetings.filter((m) => (m.status === "Planning" || m.status === "Planned" || m.status === "In session") && m.id !== i.meetingId);
  if (i.meetingId) {
    return (
      <>
      {meeting && <p className="row-meta">{whenWhere(meeting)}</p>}
      <div className="row-actions">
        <a className="go" href={BOARD_LINKS.meeting(i.meetingId)} onClick={onLink}>{meeting?.title ?? "Its meeting"}</a>
        {!locked && meeting?.status !== "Ended" && <OpButton label="Take it off that agenda" run={() => boardApi.step("agenda", { id: i.id, meetingId: null })} onDone={reload} text={boardErrorText} />}
      </div>
      </>
    );
  }
  if (!ahead.length) return <p className="hint">No meeting is planned yet. Once one is, you can put this on its agenda here.</p>;
  return (
    <OpForm inline fields={[{ name: "meetingId", label: "Put it on the agenda of", kind: "select", options: ahead.map((m) => ({ value: m.id, label: m.title })), required: true }]} fixed={{ id: i.id }} submit="Put it on" run={(b) => boardApi.step("agenda", b)} onDone={reload} text={boardErrorText} />
  );
}

/** Who was asked to read it, and what each of them said. */
function Asked({ i, runs, reload }: { i: ItemFull; runs: boolean; reload: () => void }) {
  const rows = i.tasks.filter((t) => t.kind === "Review"), [adding, setAdding] = useState(false);
  const free = i.seats.filter((s) => s.active && !rows.some((t) => t.seatId === s.id)).map((s) => ({ value: s.id, label: s.office ? `${s.name} (${s.office})` : s.name }));
  return (
    <Section id="asked" title="Who is reviewing it" count={rows.length} hint="Each one sees it on their own board pages and can write back. What they write is advice, not a vote.">
      <TaskRows onItem tasks={rows} seats={i.seats} links={BOARD_LINKS} empty="Nobody has been asked yet."
        act={runs ? (t) => !t.doneOn && <OpButton label="Take them off" confirm="They won’t see it as something to do any more." run={() => boardApi.step("drop", { id: t.id })} onDone={reload} text={boardErrorText} /> : undefined} />
      {runs && free.length > 0 && <div className="row-actions"><button type="button" className="btn-line" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Ask board members to review it"}</button></div>}
      {runs && adding && <div className="row-form"><OpForm fields={[{ name: "seatIds", label: "Who", kind: "pick", options: free, required: true }, { name: "dueOn", label: "By", kind: "date" }]} fixed={{ id: i.id }} submit="Ask them" text={boardErrorText} run={(b) => boardApi.step("assign", b)} onDone={() => { setAdding(false); reload(); }} /></div>}
    </Section>
  );
}
