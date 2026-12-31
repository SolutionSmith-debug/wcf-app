import { useState } from "react";
import { api, type BoardAnswer } from "../lib/api";
import { refusalText } from "../lib/refusals";
import { dueDate, etTime, shortDate, timeOfDay } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { CYCLE_KINDS, type BoardOverview, type DecisionRow } from "../lib/board-types";
import { Section } from "../components/Section";
import { OpForm, type Field } from "../components/OpForm";
import { BoardNav, BoardRules, BoardTabs, roleWords, withCadence } from "../components/Board";

const NEW_CYCLE: Field[] = [
  { name: "packetId", label: "Packet ID", kind: "text", max: 80, required: true, hint: "Year, quarter, BR for board or a committee's letters, and a number: 2027-Q1-BR01." },
  { name: "kind", label: "Board or committee", kind: "select", options: CYCLE_KINDS, required: true },
  { name: "committee", label: "Committee name", kind: "text", max: 80, hint: "Committees only." },
  { name: "authorityBasis", label: "The committee's authority", kind: "text", max: 255, hint: "Committees only: the charter or board resolution it acts under. A committee review never stands in for board approval." },
  { name: "opensAt", label: "Opens", kind: "time", required: true },
  { name: "questionsDue", label: "Questions due", kind: "time", hint: "Left empty: day 4." },
  { name: "answersDue", label: "Answers due", kind: "time", hint: "Left empty: day 5 (one set of answers)." },
  { name: "closesAt", label: "Closes", kind: "time", hint: "Left empty: day 7." },
];

/** Board and committee review: every review, items waiting for one, and formal actions with their follow-through. */
export function BoardPage() {
  const { data: d, err, reload, retry } = useData(() => api.board(), "board", { keep: true, text: refusalText });
  const [adding, setAdding] = useState(false);
  const head = (
    <div className="page-head">
      <h1>Board reviews</h1>
      <p className="fresh">A week for the board to read and ask, before anything is voted on. Times are Eastern.{d?.asOf && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;
  const r = d.roles;
  const drafts = d.cycles.filter((c) => c.status === "Draft");
  return (
    <>
      {head}
      {(r.secretary || r.chair || r.responder) && <BoardTabs here="reviews" runs={r.secretary || r.chair} />}
      <p className="small">You&rsquo;re here as {roleWords(r)}.</p>
      <BoardNav roles={r} here="board" />
      <BoardRules />
      {r.secretary && (
        <div className="row-actions">
          <button type="button" className="btn-red" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Start a review"}</button>
        </div>
      )}
      {adding && (
        <div className="panel">
          <h2>Start a review</h2>
          <p className="hint">The dates follow WCF&rsquo;s bylaws on notice: the Secretary confirms them before the review is issued.</p>
          <OpForm fields={NEW_CYCLE} initial={{ kind: "Board" }} submit="Save as a draft" red
            run={(b) => api.boardOp("cycle", withCadence(b))}
            onDone={(a: BoardAnswer) => { if ("cycle" in a) navigate(`/board/cycle/${a.cycle.id}`); else reload(); }} />
        </div>
      )}
      <Section id="reviews" title="Reviews" count={d.cycles.length}>
        {d.cycles.length === 0 ? <p className="empty">No reviews yet.</p> : (
          <ul className="rows">
            {d.cycles.map((c) => (
              <li key={c.id}>
                <a href={`/board/cycle/${c.id}`} onClick={onLink} className="go">{c.packetId}</a>
                <span className="row-meta">{c.kind === "Committee" ? `${c.committee ?? "Committee"} (committee)` : "Board"} · version {c.version} · opens {etTime(c.opensAt) || "not set"} · closes {etTime(c.closesAt) || "not set"}</span>
                <span className={`status${c.status === "Issued" ? " is-open" : ""}`}>{c.status === "Issued" ? "Open for review" : c.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {(r.secretary || r.chair) && <Waiting d={d} onChanged={reload} drafts={drafts} />}
      <Decisions d={d} onChanged={reload} />
    </>
  );
}

function Waiting({ d, drafts, onChanged }: { d: BoardOverview; drafts: BoardOverview["cycles"]; onChanged: () => void }) {
  return (
    <Section id="waiting" title="Waiting for a review" count={d.waiting.length} hint="Items sent from a staff request or a committee recommendation. The Secretary puts each into a draft review.">
      {d.waiting.length === 0 ? <p className="empty">Nothing is waiting.</p> : (
        <ul className="rows">
          {d.waiting.map((w) => (
            <li key={w.id}>
              <span className="work-name">{w.topic}</span>
              <span className="row-meta">{w.fromRequest ? "From a staff request" : w.fromCommittee ? "Recommended by a committee" : "Added by the Secretary"} · {w.lane ?? "lane not set"} · {shortDate(w.createdAt)}</span>
              {d.roles.secretary && (
                <div className="row-form">
                  {drafts.length === 0 ? <p className="small">Start a review first, then add this item to it.</p> : (
                    <OpForm inline fields={[{ name: "cycleId", label: "Add to review", kind: "select", options: drafts.map((c) => ({ value: c.id, label: c.packetId })), required: true }]}
                      fixed={{ id: w.id }} submit="Add" run={(b) => api.boardOp("item-cycle", b)} onDone={onChanged} />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Decisions({ d, onChanged }: { d: BoardOverview; onChanged: () => void }) {
  return (
    <Section id="decisions" title="Formal actions and follow-through" count={d.decisions.length}
      hint="Recorded by the Secretary after a verified meeting or written action. Without that, an item stays “Pending formal action”.">
      {d.decisions.length === 0 ? <p className="empty">None recorded yet.</p> : (
        <ul className="rows">
          {d.decisions.map((x) => <DecisionItem key={x.id} x={x} canComplete={x.ownerIsMe || d.roles.secretary} onChanged={onChanged} />)}
        </ul>
      )}
    </Section>
  );
}

function DecisionItem({ x, canComplete, onChanged }: { x: DecisionRow; canComplete: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const followUp = x.disposition === "Approved" || x.disposition === "Approved within committee authority";
  return (
    <li>
      <span className="work-name">{x.code ? `${x.code}: ` : ""}{x.topic}</span>
      <span className="row-meta">
        {x.cycleId ? <a className="link-btn" href={`/board/cycle/${x.cycleId}`} onClick={onLink}>{x.packetId}</a> : x.packetId}
        {x.actionPath && x.actionPath !== "Not requested" ? ` · ${x.actionPath}` : ""}{x.verifiedOn ? `, verified ${shortDate(x.verifiedOn)}` : ""}
        {x.effectiveAt ? ` · effective ${etTime(x.effectiveAt)}` : ""}
        {x.recordUrl && <> · <a className="link-btn" href={x.recordUrl} target="_blank" rel="noopener noreferrer">Formal record</a></>}
      </span>
      <span className="status">{x.disposition}</span>
      {followUp && (
        <span className="row-meta row-note">
          {x.completedOn ? `Done ${shortDate(x.completedOn)}${x.completionEvidence ? `: ${x.completionEvidence}` : ""}` : `Follow-through: ${x.owner ?? "no owner"}${x.dueOn ? `, due ${dueDate(x.dueOn)}` : ""}`}
        </span>
      )}
      {followUp && !x.completedOn && canComplete && (
        <>
          <button type="button" className="btn-line rec" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Close" : "Mark done"}</button>
          {open && (
            <div className="row-form">
              <OpForm fields={[
                { name: "evidence", label: "Where the record of it is", kind: "text", max: 255, required: true },
                { name: "completedOn", label: "Done on", kind: "date", required: true },
              ]} fixed={{ itemId: x.id }} submit="Mark done" run={(b) => api.boardOp("complete", b)} onDone={onChanged} />
            </div>
          )}
        </>
      )}
    </li>
  );
}

