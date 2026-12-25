import { useState } from "react";
import { api, type BoardAnswer } from "../lib/api";
import { refusalText } from "../lib/refusals";
import { money, shortDate, timeOfDay } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { APPLIES_TO, DOC_KINDS, DOC_STATUSES, SIGNATURES, type Execution, type GovDoc, type Register } from "../lib/board-types";
import { Section } from "../components/Section";
import { OpButton, OpForm, type Field } from "../components/OpForm";
import { BoardNav } from "../components/Board";

const DOC_FIELDS: Field[] = [
  { name: "code", label: "Code", kind: "text", max: 10, required: true, hint: "D01–D15 director forms, S01–S05 supplementary, P-1 and up for policies." },
  { name: "title", label: "Title", kind: "text", max: 80, required: true },
  { name: "kind", label: "Kind", kind: "select", options: DOC_KINDS, required: true },
  { name: "appliesTo", label: "Signed by", kind: "select", options: APPLIES_TO },
  { name: "area", label: "Area", kind: "text", max: 80 },
  { name: "frequency", label: "How often", kind: "text", max: 80 },
  { name: "revision", label: "Revision", kind: "text", max: 20 },
  { name: "status", label: "Status", kind: "select", options: DOC_STATUSES, required: true, hint: "Approved needs the board item that adopted it, with its adoption and effective dates." },
  { name: "approvingAuthority", label: "Approving authority", kind: "text", max: 120 },
  { name: "adoptedByItemId", label: "Adopted by (board item Id)", kind: "text", max: 18 },
  { name: "adoptedOn", label: "Adopted on", kind: "date" },
  { name: "effectiveOn", label: "Effective", kind: "date" },
  { name: "nextReviewOn", label: "Next review", kind: "date" },
  { name: "ownerRole", label: "Owner", kind: "text", max: 80 },
  { name: "evidenceUrl", label: "Where the adopted copy is (link)", kind: "url", max: 255 },
];

const EXEC_FIELDS: Field[] = [
  { name: "receivedOn", label: "Received", kind: "date" },
  { name: "reviewed", label: "Reviewed", kind: "check" },
  { name: "acknowledgedOn", label: "Acknowledged", kind: "date" },
  { name: "signature", label: "Signature", kind: "select", options: SIGNATURES },
  { name: "signedOn", label: "Signed on", kind: "date" },
  { name: "exception", label: "Exception", kind: "text", max: 255 },
  { name: "followUpOn", label: "Follow up on", kind: "date" },
  { name: "evidenceLocation", label: "Where the signed copy is", kind: "text", max: 255 },
  { name: "verified", label: "Verified by the Secretary", kind: "check" },
];

/** The governance register: each document's adoption, and each seat's receipt, acknowledgment and signature. */
export function BoardRegisterPage() {
  const { data, err, retry } = useData(() => api.boardRegister(), "register", { keep: true, text: refusalText });
  const { data: me } = useData(() => api.boardMe(), "board-me", { keep: true, text: refusalText });
  const [fresh, setFresh] = useState<Register | null>(null);
  const [adding, setAdding] = useState(false);
  const d = fresh ?? data;
  const take = (a: BoardAnswer) => { if ("register" in a) setFresh(a.register); };
  const head = (
    <div className="page-head">
      <h1>Governance register</h1>
      <p className="fresh">Version, review status and acknowledgment are tracked apart from any vote. Signing here is a record, not a signature.{d?.asOf && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d || !me) return <>{head}<p className="empty">Loading…</p></>;
  const sec = me.secretary;
  const groups = DOC_KINDS.map((k) => ({ kind: k, docs: d.docs.filter((x) => x.kind === k) })).filter((g) => g.docs.length);
  return (
    <>
      {head}
      <BoardNav roles={me} here="register" />
      {sec && (
        <div className="row-actions">
          {!d.docs.some((x) => x.code === "D01") && (
            <OpButton label="Add the standard register as drafts" confirm="This adds D01–D15 and S01–S05 from the Dec 21 governance package as Draft. Codes already here are left alone."
              run={() => api.boardOp("doc-seed", {})} onDone={take} done="Added as drafts." />
          )}
          <button type="button" className="btn-line" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Add a document"}</button>
        </div>
      )}
      {adding && <div className="panel"><OpForm fields={DOC_FIELDS} initial={{ kind: "Policy", status: "Draft", ownerRole: "Secretary" }} submit="Add" run={(b) => api.boardOp("doc", b)} onDone={(a) => { take(a); setAdding(false); }} /></div>}
      {d.docs.length === 0 && <p className="empty">The register is empty.</p>}
      {groups.map((g) => (
        <Section key={g.kind} id={`kind-${g.kind.replace(/\W+/g, "-").toLowerCase()}`} title={g.kind === "Policy" ? "Policies" : `${g.kind}s`} count={g.docs.length}>
          <ul className="rows">
            {g.docs.map((x) => <DocRow key={x.id} x={x} d={d} sec={sec} take={take} />)}
          </ul>
        </Section>
      ))}
    </>
  );
}

function DocRow({ x, d, sec, take }: { x: GovDoc; d: Register; sec: boolean; take: (a: BoardAnswer) => void }) {
  const [open, setOpen] = useState(false);
  const rows = d.executions.filter((e) => e.docId === x.id);
  const signed = rows.filter((e) => e.signature === "Signed" && !e.stale).length;
  const seatName = (id: string) => d.seats.find((s) => s.id === id)?.name ?? "Seat";
  const notYet = d.seats.filter((s) => !rows.some((e) => e.seatId === s.id));
  return (
    <li>
      <span className="work-name">{x.code}: {x.title}</span>
      <span className="row-meta">
        {x.appliesTo ?? ""}{x.revision ? ` · rev ${x.revision}` : ""}{x.frequency ? ` · ${x.frequency}` : ""}
        {x.adoptedOn ? ` · adopted ${shortDate(x.adoptedOn)}${x.adoptedBy ? ` (${x.adoptedBy})` : ""}` : ""}{x.nextReviewOn ? ` · review ${shortDate(x.nextReviewOn)}` : ""}
      </span>
      <span className="status">{x.status}</span>
      {rows.length > 0 && <span className="row-meta row-note">{signed} of {rows.length} signed for this revision</span>}
      <button type="button" className="btn-line rec" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Close" : "Open"}</button>
      {open && (
        <div className="row-form stack">
          {rows.length > 0 && (
            <table className="dtable">
              <thead><tr><th scope="col">Seat</th><th scope="col">Issued</th><th scope="col">Acknowledged</th><th scope="col">Signature</th><th scope="col">Verified</th></tr></thead>
              <tbody>
                {rows.map((e) => <ExecRow key={e.id} e={e} name={seatName(e.seatId)} pledge={x.code === "S01"} sec={sec} take={take} />)}
              </tbody>
            </table>
          )}
          {sec && x.status === "Approved" && x.appliesTo !== "Not signed by seats" && notYet.length > 0 && (
            <details>
              <summary>Issue it for signature</summary>
              <OpForm fields={[{ name: "seatIds", label: "Issue to", kind: "pick", options: notYet.map((s) => ({ value: s.id, label: `${s.name}${s.voting ? "" : " (non-voting)"}` })), required: true }]}
                fixed={{ docId: x.id }} submit="Issue" run={(b) => api.boardOp("doc-issue", b)} onDone={take} />
            </details>
          )}
          {sec && x.status !== "Approved" && <p className="small">It can be issued for signature once it&rsquo;s Approved, with the board item that adopted it.</p>}
          {sec && (
            <details>
              <summary>Edit the document</summary>
              <OpForm changedOnly initial={x} fixed={{ id: x.id }} fields={DOC_FIELDS} submit="Save" run={(b) => api.boardOp("doc", b)} onDone={take} />
            </details>
          )}
        </div>
      )}
    </li>
  );
}

function ExecRow({ e, name, pledge, sec, take }: { e: Execution; name: string; pledge: boolean; sec: boolean; take: (a: BoardAnswer) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr>
        <td data-label="Seat">{name}{e.stale && <span className="row-meta"> (earlier revision)</span>}</td>
        <td data-label="Issued">{shortDate(e.issuedOn)}{e.receivedOn ? `; received ${shortDate(e.receivedOn)}` : ""}</td>
        <td data-label="Acknowledged">{e.acknowledgedOn ? shortDate(e.acknowledgedOn) : e.reviewed ? "Reviewed" : ""}</td>
        <td data-label="Signature">{e.signature}{e.signedOn ? ` ${shortDate(e.signedOn)}` : ""}{e.pledge !== null ? ` · pledge ${money(e.pledge)}` : ""}{e.exception ? ` · ${e.exception}` : ""}</td>
        <td data-label="Verified">
          {e.verifiedOn ? `${e.verifiedBy ?? "Secretary"}, ${shortDate(e.verifiedOn)}` : ""}
          {sec && <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Close" : `Update ${name}`}</button>}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5}>
            <OpForm changedOnly initial={{ ...e, verified: !!e.verifiedOn }} fixed={{ id: e.id }}
              fields={[...EXEC_FIELDS, ...(pledge ? [{ name: "pledge", label: "Event fundraising pledge (dollars)", kind: "number", min: 0, max: 1e9, step: 1, hint: "The pledge only. Funds received are tracked by Finance." } as Field] : [])]}
              submit="Save" run={(b) => api.boardOp("execution", b)} onDone={take} />
          </td>
        </tr>
      )}
    </>
  );
}
