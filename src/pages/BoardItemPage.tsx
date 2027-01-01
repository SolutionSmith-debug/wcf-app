import { ChatBox } from "../components/BoardParts";
import { LoadError } from "../components/LoadError";
import { Section } from "../components/Section";
import { Asked, ItemAbout, ItemVotes, OnAgenda } from "../components/board/RunBoard";
import { BoardDoorContext } from "../components/board/door";
import { whereItStands } from "../lib/board-meetings";
import { BOARD_LINKS, STAFF_BOARD, boardApi, boardErrorText } from "../lib/board-meetings-api";
import { shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

/** One thing the board is asked to look at or decide: its background and exact words, who was asked to review it, its votes, and where it stands. */
export function BoardItemPage({ id }: { id: string }) {
  const { data: i, err, reload, retry } = useData(() => boardApi.item(id), id, { keep: true, text: boardErrorText });
  const home = useData(() => boardApi.home(), "home", { keep: true, text: boardErrorText });
  if (!i) return <><div className="page-head"><h1>Review item</h1></div>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const runs = i.roles.secretary || i.roles.chair, at = whereItStands(i), decided = at.stage === "decided", meetings = home.data?.meetings ?? [];
  const again = () => { reload(); home.reload(); };
  return (
    <BoardDoorContext.Provider value={STAFF_BOARD}>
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
        {runs && !decided && <OnAgenda i={i} meetings={meetings} reload={again} />}
      </section>
      <ItemAbout i={i} runs={runs && !decided} reload={again} />
      <Asked i={i} runs={runs && !decided} reload={again} />
      <ItemVotes i={i} runs={runs && !decided} written={home.data?.writtenOpen === true} reload={again} />
      {runs && (
        <Section id="chat" title="Chat about this item" hint="The same board chat, only what was written here.">
          <ChatBox about="item" links={BOARD_LINKS} does={{ load: (n) => boardApi.chat(n, { item: id }), say: (text) => boardApi.add("say", { text, itemId: id }), errorText: boardErrorText }} />
        </Section>
      )}
    </BoardDoorContext.Provider>
  );
}
