import { useEffect, useRef, useState } from "react";
import { api, packetUrl, type BoardAnswer } from "../lib/api";
import { refusalText } from "../lib/refusals";
import { etTime, shortDate } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { followThroughOpen, outcomeStart, recipientBody } from "../lib/board";
import { useData } from "../lib/useData";
import {
  ACTION_PATHS, AUTHORITIES, BOARD_DISPOSITIONS, CHECKS, COMMITTEE_DISPOSITIONS, DISCLOSURE_DISPOSITIONS, FORMAL, LANES, NOTE_STATUSES, NOTE_TYPES, SECTIONS,
  type BoardCycle, type BoardItem, type BoardNote,
} from "../lib/board-types";
import { Section } from "../components/Section";
import { OpButton, OpForm, type Field } from "../components/OpForm";
import { BoardNav, BoardRules, CHECK_LABEL } from "../components/Board";

const ITEM_FIELDS: Field[] = [
  { name: "topic", label: "Topic", kind: "text", max: 255, required: true },
  { name: "section", label: "Section", kind: "select", options: SECTIONS },
  { name: "lane", label: "Lane", kind: "select", options: LANES, required: true, hint: "Only a Decision or Proposed consent item can lead to a formal action." },
  { name: "order", label: "Order in the packet", kind: "number", min: 0, max: 999 },
  { name: "sponsor", label: "Sponsor", kind: "text", max: 120 },
  { name: "neededBy", label: "Decision needed by", kind: "date" },
  { name: "authority", label: "Whose decision it is", kind: "select", options: AUTHORITIES },
  { name: "committeeName", label: "Committee (if a committee's)", kind: "text", max: 80 },
  { name: "requestedOutcome", label: "Requested outcome", kind: "area", max: 2000, rows: 3 },
  { name: "recommendation", label: "Recommendation", kind: "area", max: 4000, rows: 3 },
  { name: "alternatives", label: "Alternatives considered", kind: "area", max: 4000, rows: 3 },
  { name: "impact", label: "Cost, risk and impact", kind: "area", max: 4000, rows: 3 },
  { name: "evidenceUrl", label: "Supporting documents (link)", kind: "url", max: 255, hint: "A link only the roster can open, in WCF's restricted Drive." },
];

/** One review: its release checks, recipients, items, notes and, once closed, each item's recorded outcome. */
export function BoardCyclePage({ id }: { id: string }) {
  const { data, err, reload, retry } = useData(() => api.boardCycle(id), `cycle-${id}`, { keep: true, text: refusalText });
  const [fresh, setFresh] = useState<BoardCycle | null>(null);
  const cy = fresh && fresh.id === id ? fresh : data;
  const take = (a: BoardAnswer) => {
    if ("cycle" in a) setFresh(a.cycle);
    else {
      setFresh(null);
      reload();
    }
  };
  // A director opening an issued review counts as a read receipt (never a vote). Sent once per visit.
  const sent = useRef(false);
  useEffect(() => {
    if (!cy || sent.current || !cy.roles.director || cy.status !== "Issued") return;
    const me = cy.recipients.find((r) => r.mine);
    if (!me || me.openedAt) return;
    sent.current = true;
    api.boardOp("opened", { cycleId: cy.id }).catch(() => { /* a receipt that fails is not worth an error */ });
  }, [cy]);

  if (err) return <><div className="page-head"><h1>Board review</h1></div><LoadError err={err} retry={retry} /></>;
  if (!cy) return <><div className="page-head"><h1>Board review</h1></div><p className="empty">Loading…</p></>;
  const r = cy.roles;
  const sec = r.secretary;
  const items = [...cy.items].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  return (
    <>
      <div className="page-head">
        <h1 className="no-dot">{cy.packetId}</h1>
        <p className="fresh">
          {cy.kind === "Committee" ? `${cy.committee ?? "Committee"} review` : "Board review"} · version {cy.version} · {cy.status === "Issued" ? "open for review" : cy.status.toLowerCase()}
        </p>
      </div>
      <BoardNav roles={r} here="cycle" />
      <BoardRules />
      {cy.kind === "Committee" && <p className="small">Committee authority: {cy.authorityBasis ?? "not recorded"}. A committee recommends; its review never stands in for board approval.</p>}
      <dl className="facts dates">
        <div><dt>Opens</dt><dd>{etTime(cy.opensAt) || "Not set"}</dd></div>
        <div><dt>Questions due</dt><dd>{etTime(cy.questionsDue) || "Not set"}</dd></div>
        <div><dt>Answers due</dt><dd>{etTime(cy.answersDue) || "Not set"}</dd></div>
        <div><dt>Closes</dt><dd>{etTime(cy.closesAt) || "Not set"}</dd></div>
      </dl>
      {cy.hasPacket && (
        <p>
          <a className="btn-line" href={packetUrl(cy.id)} target="_blank" rel="noopener">Open the packet (PDF, version {cy.version})</a>
          {cy.fingerprint && <span className="row-meta"> Fingerprint {cy.fingerprint.slice(0, 12)}…, issued {etTime(cy.issuedAt)}{cy.issuedBy ? ` by ${cy.issuedBy}` : ""}</span>}
        </p>
      )}
      {cy.chairSummary && <Section id="summary" title="Chair's summary"><p className="details-text">{cy.chairSummary}</p></Section>}
      {cy.status === "Draft" && (sec || r.chair) && <Release cy={cy} take={take} />}
      {cy.status !== "Draft" && <Recipients cy={cy} take={take} />}
      {sec && cy.status === "Issued" && <IssuedTools cy={cy} take={take} />}
      {cy.status === "Closed" && <p className="notice">Closed {etTime(cy.closedAt)}. Closing is not a meeting and decided nothing. {sec ? "Record each item's outcome once its formal action is verified." : ""}</p>}
      <Section id="items" title="Items" count={items.length}>
        {items.length === 0 && <p className="empty">No items yet.</p>}
        {items.map((i) => <Item key={i.id} cy={cy} i={i} take={take} />)}
        {sec && cy.status === "Draft" && (
          <details className="add-item">
            <summary>Add an item</summary>
            <OpForm fields={ITEM_FIELDS} fixed={{ cycleId: cy.id }} submit="Add the item" run={(b) => api.boardOp("item", b)} onDone={take} done="Added. Give it its wording next." />
          </details>
        )}
      </Section>
    </>
  );
}

function Release({ cy, take }: { cy: BoardCycle; take: (a: BoardAnswer) => void }) {
  const sec = cy.roles.secretary;
  const allChecks = CHECKS.every((k) => cy.checks[k]);
  return (
    <Section id="release" title="Before it goes out" hint="Every step is needed before the Secretary can issue it. Any change to the items after the Chair signs off needs the Chair again.">
      <h3 className="sub-h">1. Dates</h3>
      {sec ? (
        <details>
          <summary>Change the dates or details</summary>
          <OpForm changedOnly initial={cy} fixed={{ id: cy.id }} submit="Save" run={(b) => api.boardOp("cycle", b)} onDone={take} fields={[
            { name: "opensAt", label: "Opens", kind: "time", required: true },
            { name: "questionsDue", label: "Questions due", kind: "time", required: true },
            { name: "answersDue", label: "Answers due", kind: "time", required: true },
            { name: "closesAt", label: "Closes", kind: "time", required: true },
            { name: "chairSummary", label: "Chair's summary", kind: "area", max: 8000, rows: 4 },
            ...(cy.kind === "Committee" ? [
              { name: "committee", label: "Committee name", kind: "text", max: 80 } as Field,
              { name: "authorityBasis", label: "The committee's authority", kind: "text", max: 255 } as Field,
            ] : []),
          ]} />
        </details>
      ) : null}
      <p className="small">{cy.datesConfirmedOn ? `Confirmed against the bylaws' notice rules by ${cy.datesConfirmedBy ?? "the Secretary"}, ${shortDate(cy.datesConfirmedOn)}.` : "Not confirmed yet."}</p>
      {sec && !cy.datesConfirmedOn && <OpButton label="Confirm the dates" run={() => api.boardOp("confirm-dates", { id: cy.id })} onDone={take} done="Dates confirmed." />}

      <h3 className="sub-h">2. Release checks</h3>
      <ul className="plain-list checks">
        {CHECKS.map((k) => <li key={k}><CheckToggle cy={cy} k={k} take={take} /></li>)}
      </ul>

      <h3 className="sub-h">3. Chair&rsquo;s sign-off</h3>
      <p className="small">{cy.chairOk ? "The Chair has signed off on the packet as it stands." : "Not signed off yet."}</p>
      {cy.roles.chair && !cy.chairOk && <OpButton label="Sign off on this packet" run={() => api.boardOp("chair-ok", { id: cy.id })} onDone={take} done="Signed off." />}

      <h3 className="sub-h">4. Issue</h3>
      {sec ? <IssueForm cy={cy} ready={allChecks && cy.chairOk && !!cy.datesConfirmedOn} take={take} /> : <p className="small">The Secretary issues it.</p>}
    </Section>
  );
}

function CheckToggle({ cy, k, take }: { cy: BoardCycle; k: (typeof CHECKS)[number]; take: (a: BoardAnswer) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const on = cy.checks[k];
  const flip = async () => {
    setBusy(true);
    setMsg(null);
    try {
      take(await api.boardOp("check", { id: cy.id, check: k, done: !on }));
    } catch (e) {
      setMsg(refusalText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={on} disabled={busy || !cy.roles.secretary} onChange={flip} />
        <span>{CHECK_LABEL[k]}</span>
      </label>
      {msg && <p className="error" role="alert">{msg}</p>}
    </>
  );
}

function IssueForm({ cy, ready, take }: { cy: BoardCycle; ready: boolean; take: (a: BoardAnswer) => void }) {
  const { data: roster, err, retry } = useData(() => api.boardRoster(), "roster", { keep: true, text: refusalText });
  if (err) return <LoadError err={err} retry={retry} />;
  if (!roster) return <p className="empty">Loading the roster…</p>;
  const seats = roster.seats.filter((s) => s.active && s.verifiedOn);
  const label = (s: (typeof seats)[number]) => `${s.name}${s.office !== "None" ? `, ${s.office}` : ""}${s.voting ? "" : " (non-voting)"}`;
  const hint = "Issuing freezes the packet as a PDF with a fingerprint.";
  return (
    <>
      {!ready && <p className="small">Finish the dates, the release checks and the Chair&rsquo;s sign-off first.</p>}
      {cy.kind === "Committee" ? (
        <OpForm key={seats.length} disabled={!ready} red submit="Issue the packet" fixed={{ id: cy.id }} initial={{ seatIds: [] }}
          fields={[{ name: "seatIds", label: "Committee members", kind: "pick", options: seats.map((s) => ({ value: s.id, label: label(s) })), required: true, hint: `Verified, active seats only. ${hint}` }]}
          run={(b) => api.boardOp("issue", b)} onDone={take} done="Issued. Send the notice the way the bylaws require, then mark it sent below." />
      ) : (
        <>
          <p className="small">A board review goes to every verified, active seat on the roster ({seats.length}). {hint}</p>
          {seats.length > 0 && <ul className="plain-list">{seats.map((s) => <li key={s.id}>{label(s)}</li>)}</ul>}
          <OpButton red label="Issue the packet" disabled={!ready || seats.length === 0} confirm="Issue it now? The wording is frozen once it goes out."
            run={() => api.boardOp("issue", { id: cy.id })} onDone={take} done="Issued. Send the notice the way the bylaws require, then mark it sent below." />
        </>
      )}
    </>
  );
}

function Recipients({ cy, take }: { cy: BoardCycle; take: (a: BoardAnswer) => void }) {
  const privy = cy.roles.secretary || cy.roles.chair;
  return (
    <Section id="recipients" title="Sent to" count={cy.recipients.length} hint={privy ? `Notice: ${cy.noticeChannel ?? "how it went out isn't recorded yet"}. Opening the packet is a read receipt, not a vote.` : "Opening the packet is a read receipt, not a vote."}>
      <ul className="rows">
        {cy.recipients.map((x) => (
          <li key={x.id}>
            <span className="work-name">{x.name}{x.mine ? " (you)" : ""}</span>
            <span className="row-meta">{x.office && x.office !== "None" ? `${x.office} · ` : ""}{x.voting ? "voting" : "non-voting"}</span>
            {(privy || x.mine) && (
              <span className="row-meta row-note">
                {x.noticeSentAt ? `Notice sent ${etTime(x.noticeSentAt)}` : "Notice not marked sent"} · {x.openedAt ? `opened ${etTime(x.openedAt)}` : "not opened"}
                {x.accessIssue ? ` · access problem: ${x.accessIssue}` : ""}
              </span>
            )}
            {cy.roles.secretary && cy.status === "Issued" && !x.noticeSentAt && (
              <div className="row-form"><OpButton label="Mark notice sent" run={() => api.boardOp("recipient", { id: x.id, noticeSent: true })} onDone={take} /></div>
            )}
          </li>
        ))}
      </ul>
      {cy.roles.secretary && cy.status === "Issued" && cy.recipients.length > 0 && (
        <details>
          <summary>Record how the notice went out, or an access problem</summary>
          <OpForm fields={[
            { name: "id", label: "Who", kind: "select", options: cy.recipients.map((x) => ({ value: x.id, label: x.name })), required: true },
            { name: "channel", label: "How the notice went out (for the whole review)", kind: "text", max: 120, hint: "Leave empty to keep what is recorded." },
            { name: "accessIssue", label: "Access problem", kind: "text", max: 255, hint: "For example: couldn't open the PDF. Leave empty to clear it." },
          ]} submit="Save" run={(b) => api.boardOp("recipient", recipientBody(b))} onDone={take} />
        </details>
      )}
    </Section>
  );
}

function IssuedTools({ cy, take }: { cy: BoardCycle; take: (a: BoardAnswer) => void }) {
  return (
    <Section id="tools" title="Secretary">
      <div className="stack">
        <OpButton label="Reissue the packet" confirm={`This freezes a new packet (version ${cy.version + 1}) with every item's current wording. Send the notice again after.`}
          run={() => api.boardOp("reissue", { id: cy.id })} onDone={take} done="Reissued." />
        <details>
          <summary>Keep it open longer</summary>
          <OpForm fields={[{ name: "closesAt", label: "New closing time", kind: "time", required: true }]} initial={{ closesAt: cy.closesAt }} fixed={{ id: cy.id }}
            submit="Extend" run={(b) => api.boardOp("extend", b)} onDone={take} />
        </details>
        <OpButton label="Close the review" confirm="Closing ends notes. It is not a meeting and decides nothing."
          run={() => api.boardOp("close", { id: cy.id })} onDone={take} done="Closed." />
      </div>
    </Section>
  );
}

function Item({ cy, i, take }: { cy: BoardCycle; i: BoardItem; take: (a: BoardAnswer) => void }) {
  const r = cy.roles;
  const sec = r.secretary;
  const canWrite = sec || r.responder;
  const revs = [...i.revisions].sort((a, b) => b.version - a.version);
  const current = revs.find((v) => v.version === i.revision) ?? revs[0];
  const notesOpen = cy.status === "Issued" && (!i.closesAt || Date.parse(i.closesAt) > Date.now());
  const mySeat = r.director && r.seatId ? r.seatId : null;
  const seatOptions = cy.recipients.map((x) => ({ value: x.seatId, label: x.name }));
  const formal = i.disposition !== null && (FORMAL as readonly string[]).includes(i.disposition);
  const decidable = i.lane === "Decision" || i.lane === "Proposed consent";
  const titleId = `item-${i.id}`;
  return (
    <article className="board-item" aria-labelledby={titleId}>
      <h3 id={titleId}>{i.code ? `${i.code}: ` : ""}{i.topic}</h3>
      <p className="row-meta">
        {[i.section, i.lane !== i.section ? i.lane : null, i.authority ? `${i.authority}${i.committeeName ? ` (${i.committeeName})` : ""}` : null, i.sponsor ? `sponsor ${i.sponsor}` : null,
          i.neededBy ? `needed by ${shortDate(i.neededBy)}` : null].filter(Boolean).join(" · ")}
      </p>
      <p className="tags">
        {i.pulled && <span className="tag">Pulled from consent</span>}
        {i.fromRequest && <span className="tag">From a staff request</span>}
        {i.fromCommittee && <span className="tag">Committee recommendation</span>}
        {i.continues && <span className="tag">Continues {i.continues}</span>}
        <span className="tag">{i.revision ? `Wording v${i.revision}` : "No wording yet"}</span>
      </p>
      {i.reopenedUntil && <p className="small">Reopened for notes until {etTime(i.reopenedUntil)} after a material change.</p>}
      <dl className="kv">
        {i.requestedOutcome && <div><dt>Requested outcome</dt><dd className="details-text">{i.requestedOutcome}</dd></div>}
        {i.recommendation && <div><dt>Recommendation</dt><dd className="details-text">{i.recommendation}</dd></div>}
        {i.alternatives && <div><dt>Alternatives</dt><dd className="details-text">{i.alternatives}</dd></div>}
        {i.impact && <div><dt>Cost, risk and impact</dt><dd className="details-text">{i.impact}</dd></div>}
        {i.evidenceUrl && <div><dt>Supporting documents</dt><dd><a className="link-btn" href={i.evidenceUrl} target="_blank" rel="noopener noreferrer">Open</a></dd></div>}
      </dl>
      <h4 className="sub-h">Wording{current ? ` (version ${current.version})` : ""}</h4>
      {current ? <p className="details-text wording">{current.text}</p> : <p className="empty">No wording yet.</p>}
      {revs.length > 1 && (
        <details>
          <summary>Earlier wording ({revs.length - 1})</summary>
          {revs.filter((v) => v !== current).map((v) => (
            <div key={v.version} className="old-rev">
              <p className="row-meta">Version {v.version}{v.at ? `, ${etTime(v.at)}` : ""}{v.by ? ` by ${v.by}` : ""}{v.material ? " · material change" : ""}</p>
              <p className="details-text">{v.text}</p>
            </div>
          ))}
        </details>
      )}
      {current && current.version > 1 && current.whatChanged && <p className="small">What changed in version {current.version}: {current.whatChanged}{current.notified ? ` (told: ${current.notified})` : ""}</p>}
      {i.answer && (<><h4 className="sub-h">Staff answer</h4><p className="details-text">{i.answer}</p></>)}
      <Notes cy={cy} i={i} take={take} />
      {i.disclosures && i.disclosures.length > 0 && (
        <>
          <h4 className="sub-h">Conflicts disclosed</h4>
          <ul className="rows">
            {i.disclosures.map((x) => (
              <li key={x.id}>
                <span>{x.from ?? "Director"}</span><span className="row-meta">{shortDate(x.on)}{x.enteredBySecretary ? " · entered by the Secretary" : ""}</span>
                <span className="status">{x.disposition}</span>
                {sec && (
                  <div className="row-form">
                    <OpForm inline fields={[{ name: "disposition", label: "Disposition", kind: "select", options: DISCLOSURE_DISPOSITIONS, required: true }]}
                      initial={{ disposition: x.disposition }} fixed={{ id: x.id }} submit="Save" run={(b) => api.boardOp("disclosure-disposition", b)} onDone={take} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="item-actions">
        {notesOpen && (mySeat || sec) && (
          <details>
            <summary>{sec ? "Enter a note for a director" : "Add a note"}</summary>
            <OpForm key={`n-${i.revision}`} fields={[
              ...(sec ? [{ name: "seatId", label: "From", kind: "select", options: seatOptions, required: true } as Field] : []),
              { name: "type", label: "Type", kind: "select", options: NOTE_TYPES.filter((t) => t !== "Pull from consent" || i.lane === "Proposed consent"), required: true },
              { name: "body", label: "Note", kind: "area", max: 4000, required: true, hint: "A note is not a vote. Only the Secretary, the Chair and the staff contact read it. Conflict details go to the Secretary privately, never here." },
            ]} fixed={{ itemId: i.id }} submit="Send note" run={(b) => api.boardAdd("note", b)} onDone={take} done="Sent." />
          </details>
        )}
        {cy.status === "Issued" && (mySeat || sec) && (
          <details>
            <summary>Record a conflict of interest</summary>
            <p className="hint">Only that a conflict exists and its outcome are kept here. Give the details to the Secretary privately.</p>
            <OpForm fields={sec ? [{ name: "seatId", label: "Director", kind: "select", options: seatOptions, required: true }] : []} fixed={{ itemId: i.id }}
              submit={sec ? "Record it" : "Record that I have a conflict"} run={(b) => api.boardAdd("disclosure", b)} onDone={take} done="Recorded. The Secretary will follow up." />
          </details>
        )}
        {canWrite && cy.status !== "Closed" && (
          <details>
            <summary>{current ? "Change the wording" : "Give the wording"}</summary>
            <OpForm key={`r-${i.revision}`} initial={{ text: current?.text ?? "" }} fields={[
              { name: "text", label: "Wording", kind: "area", max: 32000, rows: 8, required: true },
              ...(current ? [
                { name: "whatChanged", label: "What changed", kind: "text", max: 255, required: true } as Field,
                { name: "material", label: "This is a material change", kind: "check", hint: "After issue, a material change reopens notes on this item and the packet must be reissued." } as Field,
                { name: "notified", label: "Who was told, and how", kind: "text", max: 255 } as Field,
              ] : []),
            ]} fixed={{ itemId: i.id }} submit="Save as a new version" run={(b) => api.boardOp("revision", b)} onDone={take} done="Saved. Earlier wording is kept." />
          </details>
        )}
        {canWrite && cy.status === "Issued" && (
          <details>
            <summary>{i.answer ? "Change the staff answer" : "Answer directors' questions"}</summary>
            <OpForm initial={{ text: i.answer ?? "" }} fields={[{ name: "text", label: "One set of answers", kind: "area", max: 8000, rows: 6, required: true, hint: `Due ${etTime(cy.answersDue)}.` }]}
              fixed={{ itemId: i.id }} submit="Save answer" run={(b) => api.boardOp("answer", b)} onDone={take} />
          </details>
        )}
        {sec && cy.status === "Draft" && (
          <details>
            <summary>Edit the item</summary>
            <OpForm changedOnly initial={i} fixed={{ id: i.id }} fields={ITEM_FIELDS} submit="Save" run={(b) => api.boardOp("item", b)} onDone={take} />
            <OpButton label="Take it out of this review" run={() => api.boardOp("item-cycle", { id: i.id, cycleId: null })} onDone={take} done="Moved back to waiting." />
          </details>
        )}
        {sec && cy.status === "Issued" && !formal && (
          <details>
            <summary>Reopen notes on this item</summary>
            <OpForm fields={[{ name: "until", label: "Notes open until", kind: "time", required: true }]} fixed={{ itemId: i.id }} submit="Reopen" run={(b) => api.boardOp("reopen", b)} onDone={take} />
          </details>
        )}
      </div>
      <Outcome cy={cy} i={i} formal={formal} decidable={decidable} take={take} />
    </article>
  );
}

function Notes({ cy, i, take }: { cy: BoardCycle; i: BoardItem; take: (a: BoardAnswer) => void }) {
  if (i.notes.length === 0) return null;
  const marks = cy.roles.secretary || cy.roles.responder;
  return (
    <>
      <h4 className="sub-h">Notes ({i.notes.length})</h4>
      <ul className="rows">
        {i.notes.map((n: BoardNote) => (
          <li key={n.id}>
            <span className="work-name">{n.type}</span>
            <span className="row-meta">{n.from ?? "Director"}{n.enteredBySecretary ? " (entered by the Secretary)" : ""} · {etTime(n.at)}{n.revision ? ` · on wording v${n.revision}` : ""}</span>
            <span className="status">{n.status}</span>
            <p className="details-text row-note">{n.body}</p>
            {marks && (
              <div className="row-form">
                <OpForm inline fields={[{ name: "status", label: "Where it stands", kind: "select", options: NOTE_STATUSES, required: true }]} initial={{ status: n.status }}
                  fixed={{ id: n.id }} submit="Save" run={(b) => api.boardOp("note-status", b)} onDone={take} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Outcome({ cy, i, formal, decidable, take }: { cy: BoardCycle; i: BoardItem; formal: boolean; decidable: boolean; take: (a: BoardAnswer) => void }) {
  const sec = cy.roles.secretary;
  const follow = sec && cy.status === "Closed" && formal && followThroughOpen(i);
  const needStaff = follow || (sec && cy.status === "Closed" && !formal);
  const { data: staff, err: staffErr, retry: staffRetry } = useData(() => (needStaff ? api.staff() : Promise.resolve({ staff: [] })), `staff-${needStaff}`);
  const people = (staff?.staff ?? []).map((s) => ({ value: s.id, label: s.name }));
  // Whoever has it now stays in the list, also when they no longer use the app.
  const owners = i.ownerId && !people.some((p) => p.value === i.ownerId) ? [{ value: i.ownerId, label: i.owner ?? "The person who has it now" }, ...people] : people;
  if (cy.status !== "Closed" && !i.disposition) return null;
  const options = (cy.kind === "Committee" ? COMMITTEE_DISPOSITIONS : BOARD_DISPOSITIONS).filter((x) => decidable || !(FORMAL as readonly string[]).includes(x));
  return (
    <div className="outcome">
      <h4 className="sub-h">Outcome</h4>
      {i.disposition ? (
        <dl className="kv">
          <div><dt>Recorded</dt><dd>{i.disposition}{i.dispositionBy ? `, by ${i.dispositionBy}` : ""}{i.dispositionOn ? ` ${shortDate(i.dispositionOn)}` : ""}{i.dispositionRevision ? ` (wording v${i.dispositionRevision})` : ""}</dd></div>
          {i.actionPath && i.actionPath !== "Not requested" && <div><dt>How</dt><dd>{i.actionPath}</dd></div>}
          {i.verifiedBy && <div><dt>Verified</dt><dd>{i.verifiedBy}, {shortDate(i.verifiedOn)}{i.basis ? `: ${i.basis}` : ""}</dd></div>}
          {i.recordUrl && <div><dt>Formal record</dt><dd><a className="link-btn" href={i.recordUrl} target="_blank" rel="noopener noreferrer">Open</a></dd></div>}
          {i.meetingSummary && <div><dt>Meeting</dt><dd>{i.meetingSummary}</dd></div>}
          {i.effectiveAt && <div><dt>Effective</dt><dd>{etTime(i.effectiveAt)}</dd></div>}
          {i.recusals && <div><dt>Recusals</dt><dd>{i.recusals}</dd></div>}
          {i.owner && <div><dt>Follow-through</dt><dd>{i.owner}{i.dueOn ? `, due ${shortDate(i.dueOn)}` : ""}{i.completedOn ? `; done ${shortDate(i.completedOn)}` : ""}</dd></div>}
          {i.carryForwardOn && <div><dt>Carried forward to</dt><dd>{shortDate(i.carryForwardOn)}</dd></div>}
        </dl>
      ) : <p className="small">Pending formal action.</p>}
      {sec && cy.status === "Closed" && !formal && (
        <details>
          <summary>Record the outcome</summary>
          {staffErr && <LoadError err={`The list of people to follow through didn't load. ${staffErr}`} retry={staffRetry} />}
          <p className="hint">Approved or Not approved needs the verified path, who verified it, the basis, a link to the formal record and the current wording. Once saved, a formal outcome is final.</p>
          <OpForm key={`o-${i.revision}`} initial={outcomeStart(i)} fixed={{ itemId: i.id }} fields={[
            { name: "disposition", label: "Outcome", kind: "select", options, required: true },
            { name: "actionPath", label: "How it was taken", kind: "select", options: ACTION_PATHS },
            { name: "verifiedBy", label: "Verified by", kind: "text", max: 120 },
            { name: "verifiedOn", label: "Verified on", kind: "date" },
            { name: "basis", label: "Basis (quorum, unanimous written consent, …)", kind: "text", max: 255 },
            { name: "recordUrl", label: "Formal record (minutes or signed consent) link", kind: "url", max: 255 },
            { name: "meetingSummary", label: "Meeting summary", kind: "text", max: 255 },
            { name: "effectiveAt", label: "Effective", kind: "time" },
            { name: "revision", label: "Wording version it covers", kind: "number", min: 1, max: 999 },
            { name: "recusals", label: "Recusals", kind: "text", max: 255 },
            { name: "ownerId", label: "Follow-through owner", kind: "select", options: owners },
            { name: "dueOn", label: "Follow-through due", kind: "date" },
            { name: "carryForwardOn", label: "Carry forward to (deferred items)", kind: "date" },
          ]} submit="Record the outcome" run={(b) => api.boardOp("closeout", b)} onDone={take} />
        </details>
      )}
      {follow && (
        <details>
          <summary>Change who follows through</summary>
          {staffErr && <LoadError err={`The list of people to follow through didn't load. ${staffErr}`} retry={staffRetry} />}
          <p className="hint">The outcome stays as recorded. This changes only who does the work and by when.</p>
          <OpForm key={`f-${i.ownerId}-${i.dueOn}`} initial={i} fixed={{ itemId: i.id }} changedOnly fields={[
            { name: "ownerId", label: "Follow-through owner", kind: "select", options: owners, required: true },
            { name: "dueOn", label: "Follow-through due", kind: "date", required: true },
          ]} submit="Save who follows through" run={(b) => api.boardOp("closeout", b)} onDone={take} />
        </details>
      )}
    </div>
  );
}
