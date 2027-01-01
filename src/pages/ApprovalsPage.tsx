import { useId, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { refusalText } from "../lib/refusals";
import { ago, dueDate, money, shortDate, timeOfDay } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { askProblem, cutShort, newestFirst, waitingForMe } from "../lib/approvals";
import { ASK_LIMITS, REQUIRED, type ApprovalAsk, type ApprovalQueue, type ApprovalRequest, type ApprovalRule, type ApprovalType, type Blocked } from "../lib/approvals-types";
import { Section } from "../components/Section";
import { Filter } from "../components/Filter";

const TYPE_LABEL: Record<ApprovalType, string> = {
  message: "Group message", claim: "Program or marketing claim", k9cost: "Service dog operating cost", export: "Personal-data export",
  merge: "Record merge", system: "System change",
};

const BLOCKED_LABEL: Record<Blocked, string> = {
  type_not_open: "This kind of request isn't turned on yet.",
  approver_not_named: "Waiting: nobody is named to approve this kind of request yet.",
  alternate_not_named: "Waiting: the approver asked for this, and no alternate is named yet.",
  no_other_admin: "Waiting: nobody in the app is an admin yet.",
  second_not_named: "Waiting: it needs a second approver, and none is named yet.",
  second_is_requester: "Waiting: the second approver is the one asking, so someone else must be named.",
};

type AskField = Exclude<keyof ApprovalAsk, "type" | "title" | "reason" | "clinical">;

/** What each field means for each kind of request. Fields not listed aren't asked for. */
const ASK_FIELDS: Record<ApprovalType, Partial<Record<AskField, string>>> = {
  message: { after: "The message, word for word", audience: "Who gets it", touches: "How many people get it" },
  claim: { after: "The claim, word for word", evidence: "Where the proof is kept", audience: "Where it will be used" },
  k9cost: { amount: "Amount (dollars)", evidence: "Quote or estimate (where it's kept)" },
  export: { purpose: "What it's for", scope: "The least data that does the job (fields and people)", audience: "Who receives it",
    delivery: "How it gets there securely", touches: "How many people's records" },
  merge: { before: "The records to merge (as they are now)", after: "The record that stays", evidence: "Why they're the same person",
    recovery: "How it can be undone", touches: "How many records" },
  system: { before: "How it works now", after: "What changes", recovery: "How it can be undone" },
};

const LONG: AskField[] = ["before", "after"];

/** Staff approvals: ask someone who may decide to approve one exact action before anyone takes it. */
export function ApprovalsPage({ show }: { show: "waiting" | "mine" | "all" }) {
  const { data: d, err, reload, retry } = useData(() => api.approvals(), "approvals", { keep: true });
  const [asking, setAsking] = useState(false);
  // What the last change did: kept at page level because the row it came from may move to another list.
  const [flash, setFlash] = useState<string | null>(null);
  const changed = (text: string) => { setFlash(text); reload(); };
  const head = (
    <div className="page-head">
      <h1>Approvals</h1>
      <p className="fresh">Ask for one exact action to be approved before anyone takes it. The table below says who decides. An admin can approve their own request; nobody else can.{d?.asOf && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;
  const waiting = waitingForMe(d.requests);
  const every = newestFirst(d.requests), mine = every.filter((r) => r.mine), cut = cutShort(d, show);
  const list = show === "waiting" ? waiting : show === "mine" ? mine : every;
  const tab = (k: typeof show, label: string, n: number) => (
    <button type="button" className="chip" aria-pressed={show === k} onClick={() => navigate(k === "waiting" ? "/approvals" : `/approvals?show=${k}`)}>{label} ({n})</button>
  );
  return (
    <>
      {head}
      <Filter label="Show">
        {tab("waiting", "Waiting for me", waiting.length)}
        {tab("mine", "I asked", mine.length)}
        {tab("all", "All I can see", d.requests.length)}
      </Filter>
      <div className="row-actions">
        <button type="button" className="btn-red" aria-expanded={asking} onClick={() => setAsking((x) => !x)}>{asking ? "Close the form" : "Ask for approval"}</button>
      </div>
      {flash && <p className="ok" role="status">{flash}</p>}
      {asking && <AskForm rules={d.rules} onSent={(text) => { setAsking(false); changed(text); }} />}
      <Section id="requests" title={show === "waiting" ? "Waiting for your decision" : show === "mine" ? "Requests you made" : "Requests"} count={list.length}
        hint={show === "waiting" ? "Oldest first. Approve, refuse with a reason, or send it to the board." : undefined}>
        {list.length === 0 ? <p className="empty">{show === "waiting" ? "Nothing is waiting for you." : "No requests."}</p> : (
          <ul className="rows">
            {list.map((r) => <RequestRow key={r.id} r={r} rule={d.rules.find((x) => x.key === r.type)} onChanged={changed} />)}
          </ul>
        )}
        {cut && <p className="small">{cut}</p>}
      </Section>
      <Rules d={d} />
    </>
  );
}

function statusTag(r: ApprovalRequest) {
  return <span className={`status${r.status === "Waiting" || r.status === "Awaiting board" ? " is-open" : ""}`}>{r.status}</span>;
}

function RequestRow({ r, rule, onChanged }: { r: ApprovalRequest; rule: ApprovalRule | undefined; onChanged: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <span className="work-name">{r.title}</span>
      <span className="row-meta">{rule?.label ?? TYPE_LABEL[r.type]}{r.ref ? ` · ${r.ref}` : ""} · asked by {r.mine ? "you" : r.requestedBy ?? "staff"} {ago(r.requestedOn)}</span>
      {statusTag(r)}
      {r.blocked && <span className="row-meta row-note">{BLOCKED_LABEL[r.blocked]}</span>}
      <button type="button" className="btn-line rec" aria-expanded={open} onClick={() => setOpen((x) => !x)}>{open ? "Close" : r.needsYes ? "Decide" : "Open"}</button>
      {open && <div className="row-form"><RequestDetail r={r} onChanged={onChanged} /></div>}
    </li>
  );
}

function RequestDetail({ r, onChanged }: { r: ApprovalRequest; onChanged: (text: string) => void }) {
  const labels = ASK_FIELDS[r.type];
  const facts: [string, string][] = [];
  if (r.reason) facts.push(["Why", r.reason]);
  for (const k of Object.keys(labels) as AskField[]) {
    const v = r[k];
    if (v !== null && v !== undefined && v !== "") facts.push([labels[k] ?? k, k === "amount" ? money(v as number) : String(v)]);
  }
  if (r.type === "export") facts.push(["Clinical data", r.clinical ? (r.needsSecond ? "Yes: a second person reviews it" : "Yes") : "No"]);
  return (
    <div className="detail">
      <dl className="kv">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="details-text">{v}</dd></div>)}
        {r.approvals.map((a, k) => <div key={k}><dt>{a.part === "second" ? "Second approval" : "Approved"}</dt><dd>{a.by ?? "Approver"}, {shortDate(a.on)}</dd></div>)}
        {r.needsSecond && !r.approvals.some((a) => a.part === "second") && <div><dt>Second approval</dt><dd>Still needed</dd></div>}
        {r.decidedBy && r.status !== "Approved" && <div><dt>Decided by</dt><dd>{r.decidedBy}, {shortDate(r.decidedOn)}</dd></div>}
        {r.note && <div><dt>{r.status === "Awaiting board" || r.status === "Withdrawn" ? "Why it went to the board" : "Reason given"}</dt><dd className="details-text">{r.note}</dd></div>}
        {r.expiresOn && (r.status === "Approved" || r.status === "Expired") && <div><dt>Approval lasts to</dt><dd>{dueDate(r.expiresOn)}</dd></div>}
        {r.doneOn && <div><dt>Done</dt><dd>{r.doneBy ?? "Staff"}, {shortDate(r.doneOn)}{r.doneEvidence ? `: ${r.doneEvidence}` : ""}</dd></div>}
      </dl>
      {r.overLimit && <p className="notice">This is over the amount staff can approve, so it can only go to the board.</p>}
      {r.status === "Withdrawn" && r.note && <p className="small">The board&rsquo;s Secretary recorded it as withdrawn or for information only, so nothing was decided. If it is still needed, ask again.</p>}
      {r.status === "Awaiting board" && <p className="small">The board&rsquo;s Secretary has it as a draft decision item. It moves once the board&rsquo;s formal action is recorded.</p>}
      {r.canDecide && <DecideForm r={r} onChanged={onChanged} />}
      {r.mergeId && <div className="row-actions"><a className="btn-line" href={`/merge/${r.mergeId}`} onClick={onLink}>{r.status === "Approved" ? "Open the merge to carry it out" : "See the two records side by side"}</a></div>}
      {r.canMarkDone && <DoneForm id={r.id} onChanged={onChanged} />}
      {r.canWithdraw && r.status === "Approved" && <p className="small">If this merge no longer fits, withdraw it. Then you can look at the two records and ask again.</p>}
      {r.canWithdraw && <WithdrawButton id={r.id} onChanged={onChanged} />}
    </div>
  );
}

function DecideForm({ r, onChanged }: { r: ApprovalRequest; onChanged: (text: string) => void }) {
  const id = useId();
  const [decision, setDecision] = useState<"approve" | "decline" | "board" | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!decision) return setMsg({ ok: false, text: "Pick a decision." });
    if (decision !== "approve" && !note.trim()) return setMsg({ ok: false, text: "Say why in the note. It stays with the request." });
    setBusy(true);
    setMsg(null);
    try {
      const x = await api.decideApproval(r.id, decision, note.trim() || null);
      onChanged(`${r.title}: ${x.status === "Approved" ? `approved. ${r.mine ? "You" : "The person who asked"} can go ahead.` : x.status === "Awaiting board" ? "sent to the board." : x.status === "Not approved" ? "not approved. They'll see your reason." : "saved. It still needs a second approval."}`);
    } catch (z) {
      setMsg({ ok: false, text: refusalText(z) });
    } finally {
      setBusy(false);
    }
  };
  const opt = (v: typeof decision, label: string, off = false) => (
    <label className={`answer${decision === v ? " on" : ""}`}>
      <input type="radio" name={id} value={v} checked={decision === v} disabled={off} onChange={() => setDecision(v)} />
      <span>{label}</span>
    </label>
  );
  return (
    <form className="stack" onSubmit={go} noValidate>
      <fieldset className="choices">
        <legend className="sub-h">Your decision{r.part === "second" ? " (second approval)" : ""}</legend>
        {!r.needsYes && <p className="hint">This part is already approved. You can still {r.mine ? "send it to the board, or withdraw it below" : `stop it${r.canRefer ? " or send it to the board" : ""}`}.</p>}
        {r.needsYes && opt("approve", r.part === "second" ? "Approve as the second person" : "Approve exactly this", r.overLimit)}
        {!r.mine && opt("decline", "Don't approve")}
        {r.canRefer && opt("board", "Send it to the board")}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-n`}>Note{decision === "approve" || !decision ? <span className="opt"> (optional when approving)</span> : ""}</label>
        <p className="hint" id={`${id}-h`}>{r.mine ? "This stays with the request." : "The person who asked sees this."} Don&rsquo;t put anyone&rsquo;s private details here.</p>
        <textarea id={`${id}-n`} rows={3} maxLength={ASK_LIMITS.note} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${id}-h`} />
      </div>
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <button type="submit" className="btn-red" disabled={busy}>Save decision</button>
    </form>
  );
}

function DoneForm({ id, onChanged }: { id: string; onChanged: (text: string) => void }) {
  const fid = useId();
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!evidence.trim()) return setMsg({ ok: false, text: "Say where the record of what was done is kept." });
    setBusy(true);
    setMsg(null);
    try {
      await api.approvalDone(id, evidence.trim());
      onChanged("Marked done.");
    } catch (z) {
      setMsg({ ok: false, text: refusalText(z) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" onSubmit={go} noValidate>
      <div className="field">
        <label htmlFor={fid}>Done: where is the record of it?</label>
        <p className="hint" id={`${fid}-h`}>For example the Mailchimp campaign name, the export&rsquo;s secure folder, or the merge&rsquo;s Salesforce record.</p>
        <input id={fid} type="text" maxLength={ASK_LIMITS.doneEvidence} value={evidence} onChange={(e) => setEvidence(e.target.value)} aria-describedby={`${fid}-h`} />
      </div>
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <button type="submit" className="btn-line" disabled={busy}>Mark done</button>
    </form>
  );
}

function WithdrawButton({ id, onChanged }: { id: string; onChanged: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.withdrawApproval(id);
      onChanged("Withdrawn.");
    } catch (z) {
      setMsg(refusalText(z));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row-actions">
      <button type="button" className="btn-line" onClick={go} disabled={busy}>Withdraw this request</button>
      {msg && <p className="error" role="alert">{msg}</p>}
    </div>
  );
}

function AskForm({ rules, onSent }: { rules: ApprovalRule[]; onSent: (text: string) => void }) {
  const id = useId();
  const [type, setType] = useState<ApprovalType | "">("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [clinical, setClinical] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const rule = rules.find((r) => r.key === type);
  const fields = type ? (Object.keys(ASK_FIELDS[type]) as AskField[]) : [];
  const v = (k: string) => vals[k] ?? "";
  const set = (k: string, x: string) => setVals((o) => ({ ...o, [k]: x }));
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!type) return setMsg({ ok: false, text: "Pick what kind of request this is." });
    const need = ["title", "reason", ...REQUIRED[type]];
    const gap = need.find((k) => !v(k).trim());
    if (gap) return setMsg({ ok: false, text: `Fill in "${gap === "title" ? "Short title" : gap === "reason" ? "Why it's needed" : ASK_FIELDS[type][gap as AskField] ?? gap}".` });
    const ask: ApprovalAsk = { type, title: v("title").trim(), reason: v("reason").trim() };
    for (const k of fields) {
      const s = v(k).trim();
      if (!s) continue;
      if (k === "touches") ask.touches = Number(s);
      else if (k === "amount") ask.amount = Number(s);
      else ask[k] = s;
    }
    if (type === "export") ask.clinical = clinical;
    const wrong = askProblem(ask);
    if (wrong) return setMsg({ ok: false, text: wrong });
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.askApproval(ask);
      onSent(r.blocked ? `Sent. ${BLOCKED_LABEL[r.blocked]}` : r.overLimit ? "Sent. It's over the staff limit, so it can only go to the board." : r.needsYes ? "Sent. You can approve it yourself: it's under Waiting for me." : "Sent. Whoever can approve it sees it now under Waiting for me.");
    } catch (z) {
      setMsg({ ok: false, text: refusalText(z) });
    } finally {
      setBusy(false);
    }
  };
  const max = (k: string) => (k in ASK_LIMITS ? ASK_LIMITS[k as keyof typeof ASK_LIMITS] : 255);
  return (
    <form className="panel stack" onSubmit={go} noValidate aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`}>Ask for approval</h2>
      <p className="hint">Describe exactly what will happen. What you send can&rsquo;t be changed afterward: withdraw it and ask again instead. Don&rsquo;t put participants&rsquo; private details here.</p>
      <div className="field">
        <label htmlFor={`${id}-type`}>What needs approval</label>
        <select id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value as ApprovalType | "")}>
          <option value="">Choose</option>
          {rules.map((r) => <option key={r.key} value={r.key} disabled={!r.open}>{r.label}{r.open ? "" : " (not turned on yet)"}</option>)}
        </select>
      </div>
      {rule && <p className="small">{rule.anyAdmin ? "Any admin can approve this." : rule.approver ? <>Decided by {rule.approver}{rule.alternate ? <>, or {rule.alternate} when {rule.approver} is the one asking</> : null}.</> : "Nobody is named to approve this yet, so it will wait until someone is."}{rule.maxAmount !== null && <> Staff can approve up to {money(rule.maxAmount)}; above that it goes to the board.</>} An admin can approve their own.{rule.requirements && <> {rule.requirements}</>}</p>}
      {type === "merge" && <p className="notice-plain">Two records of one person? Start from their page instead: find the person and press Compare under Possible duplicates. The app then does the merge once it&rsquo;s approved, and can undo it. <a className="go" href="/people" onClick={onLink}>Find the person</a></p>}
      {type && (
        <>
          <Text id={`${id}-title`} label="Short title" value={v("title")} max={ASK_LIMITS.title} onChange={(x) => set("title", x)} required />
          <Text id={`${id}-reason`} label="Why it's needed" value={v("reason")} max={ASK_LIMITS.reason} onChange={(x) => set("reason", x)} required area />
          {fields.map((k) => (
            <Text key={k} id={`${id}-${k}`} label={ASK_FIELDS[type][k] ?? k} value={v(k)} max={max(k)} onChange={(x) => set(k, x)}
              required={REQUIRED[type].includes(k)} area={LONG.includes(k)} number={k === "touches" || k === "amount"} />
          ))}
          {type === "export" && (
            <label className="check" htmlFor={`${id}-clin`}>
              <input id={`${id}-clin`} type="checkbox" checked={clinical} onChange={(e) => setClinical(e.target.checked)} />
              <span>It includes clinical data (scores, check-in answers, health details). A second person reviews it, unless an admin is the one asking.</span>
            </label>
          )}
        </>
      )}
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <button type="submit" className="btn-red" disabled={busy || !type}>Send request</button>
    </form>
  );
}

function Text(p: { id: string; label: string; value: string; max: number; onChange: (v: string) => void; required?: boolean; area?: boolean; number?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={p.id}>{p.label}{!p.required && <span className="opt"> (optional)</span>}</label>
      {p.area ? <textarea id={p.id} rows={4} maxLength={p.max} value={p.value} onChange={(e) => p.onChange(e.target.value)} aria-required={p.required || undefined} />
        : <input id={p.id} type={p.number ? "number" : "text"} inputMode={p.number ? "decimal" : undefined} min={p.number ? 0 : undefined} step={p.number ? "any" : undefined}
          maxLength={p.number ? undefined : p.max} value={p.value} onChange={(e) => p.onChange(e.target.value)} aria-required={p.required || undefined} />}
    </div>
  );
}

function Rules({ d }: { d: ApprovalQueue }) {
  return (
    <Section id="who-decides" title="Who decides what" hint="Set by WCF leadership in Salesforce. “Recommended” rows are in use and stand until leadership ratifies them.">
      <table className="dtable">
        <thead><tr><th scope="col">Request</th><th scope="col">Approver</th><th scope="col">Second person</th><th scope="col">Limit</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {d.rules.map((r) => (
            <tr key={r.key}>
              <td data-label="Request">{r.label}{r.days ? <span className="row-meta"> (approval lasts {r.days} days)</span> : null}</td>
              <td data-label="Approver">{r.anyAdmin ? "Any admin" : <>{r.approver ?? "Not named yet"}{r.alternate ? <span className="row-meta"> (alternate: {r.alternate})</span> : null}</>}</td>
              <td data-label="Second person">{r.secondReview === "Always" ? r.secondApprover ?? "Always (not named yet)" : r.secondReview === "If clinical data" ? `If clinical data: ${r.secondApprover ?? "not named yet"}` : "No"}</td>
              <td data-label="Limit">{r.maxAmount !== null ? `Up to ${money(r.maxAmount)}` : "None"}</td>
              <td data-label="Status">{!r.open ? "Not turned on" : r.status ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">An admin can approve their own request of any kind, without the approver or second person named here. A cost over its limit still goes to the board. An admin is anyone in this app who is a Salesforce admin or a super admin, and isn&rsquo;t on a track.</p>
      <p className="notice small">Payments aren&rsquo;t approved here. All payments are final: the app never releases, refunds or automates a payment, and Finance review stays separate.</p>
    </Section>
  );
}
