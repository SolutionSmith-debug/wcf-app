import "../styles/merge.css";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { PersonLink, Section } from "../components/Section";
import { api } from "../lib/api";
import { dueDate, fullDay, shortDate } from "../lib/format";
import { changedText, COUNT_LABEL, NO_CONTACT_LABEL, PICK_LABEL, REASON_TEXT, REFUSAL_TEXT, STATE_LABEL, WARNING_TEXT, WHY_LABEL } from "../lib/merge";
import {
  ASK_REASON_MAX, COUNTS, REASON_MIN, UNDO_REASON_MAX, type Compare, type MergeOne, type MergePair, type MergeRow, type MergeSide, type PickKey, type Side,
} from "../lib/merge-types";
import { mergeText } from "../lib/refusals";
import { navigate, onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";

const n = (k: number, one: string, many = `${one}s`) => `${k.toLocaleString("en-US")} ${k === 1 ? one : many}`;
const value = (r: MergeRow, side: Side) => (r.key === "birthdate" ? fullDay(r[side]) : r[side]) || null;

/** Two records that may be one person: which stays, what it keeps, and the request to merge them. Nothing is merged here. */
export function MergePairPage({ keep, gone }: { keep: string; gone: string }) {
  const { data: d, err, retry } = useData(() => api.mergePair(keep, gone), `${keep}/${gone}`, { text: mergeText });
  const [picks, setPicks] = useState<Partial<Record<PickKey, Side>>>({});
  useEffect(() => setPicks({}), [keep, gone]);
  const c = d?.compare;
  return (
    <>
      <div className="page-head">
        <h1>One person, one record</h1>
        <p className="fresh">Two records side by side. If they are the same person, ask for them to be merged. Nothing changes until it is approved, and a merge can be undone.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && c && (
        <>
          <Matching c={c} />
          <Blocked c={c} swap={() => navigate(`/merge/${gone}/${keep}`)} />
          <Section id="side" title="Side by side" hint={c.refusal ? undefined : "Where the two disagree, pick the one that is right. Everything else is worked out for you."}>
            <CompareTable c={c} picks={picks} onPick={c.refusal ? undefined : (k, v) => setPicks((p) => ({ ...p, [k]: v }))} />
            {c.refusal !== "keep_other" && c.keepReasons.length === 0 && (
              <div className="row-actions"><button type="button" className="btn-line" onClick={() => navigate(`/merge/${gone}/${keep}`)}>Keep the other one instead</button></div>
            )}
          </Section>
          {!c.refusal && (
            <>
              <WhatHappens c={c} />
              <AskForm c={c} picks={picks} rule={d} />
            </>
          )}
        </>
      )}
    </>
  );
}

/** One merge: waiting, approved, done or undone. */
export function MergePage({ id }: { id: string }) {
  const { data, err, reload, retry } = useData(() => api.merge(id), id, { keep: true, text: mergeText });
  // What the last step answered with, until the page is loaded again.
  const [after, setAfter] = useState<{ m: MergeOne; said: string } | null>(null);
  useEffect(() => setAfter(null), [id]);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (after) said.current?.focus(); }, [after]);
  const m = after?.m ?? data;
  const done = (x: MergeOne, text: string) => setAfter({ m: x, said: text });
  const refresh = () => { setAfter(null); reload(); };
  return (
    <>
      <div className="page-head">
        <h1>Record merge</h1>
        {m && (
          <p className="fresh">
            <strong>{m.keepName}</strong> · {m.ref && <>{m.ref} · </>}{STATE_LABEL[m.state]}{m.askedBy && <> · asked by {m.askedBy}, {shortDate(m.askedOn)}</>}{" "}
            <button type="button" className="link-btn" onClick={refresh}>Refresh</button>
          </p>
        )}
      </div>
      {after && <p className="notice-ok" role="status" tabIndex={-1} ref={said}>{after.said}</p>}
      {err && <LoadError err={err} retry={retry} />}
      {!m && !err && <p className="empty">Loading…</p>}
      {m && <One key={m.state} m={m} onDone={done} />}
    </>
  );
}

function One({ m, onDone }: { m: MergeOne; onDone: (m: MergeOne, said: string) => void }) {
  if (m.state === "merged") return <Merged m={m} onDone={onDone} />;
  if (m.state === "undone") return <UndoneView m={m} />;
  const c = m.compare;
  const again = m.goneId ? <a className="btn-line" href={`/merge/${m.keepId}/${m.goneId}`} onClick={onLink}>Look at the two records again</a> : null;
  const live = m.state === "waiting" || m.state === "approved" || m.state === "board";
  return (
    <>
      <Section id="where" title="Where it stands">
        {m.state === "waiting" && <p>Nothing has been merged. {m.stuck ? <>Nobody can approve merges yet, so it waits until someone can.</> : <>{m.own ? "It is waiting for approval, and you can approve it yourself." : `It is waiting for ${m.anyAdmin ? "an admin" : m.decider ?? "the approver"} to decide.`} <a className="go" href="/approvals" onClick={onLink}>Open Approvals</a></>}</p>}
        {m.state === "board" && <p>Nothing has been merged. The approver sent this to the board, so it waits for the board&rsquo;s recorded action.</p>}
        {m.state === "expired" && <p>It was approved, but the approval ran out before the merge was done. Nothing was merged.</p>}
        {m.state === "declined" && <p>It wasn&rsquo;t approved, so nothing was merged.</p>}
        {m.state === "withdrawn" && <p>The request was withdrawn, so nothing was merged.</p>}
        {m.state === "approved" && !m.changed && !c?.refusal && <p>{m.request?.decidedBy ? `Approved by ${m.request.decidedBy}` : "Approved"}{m.request?.decidedOn ? `, ${shortDate(m.request.decidedOn)}` : ""}. Nothing has been merged yet.{m.request?.expiresOn ? ` The approval lasts to ${dueDate(m.request.expiresOn)}.` : ""}</p>}
        <Asked m={m} />
        {live && m.changed && <p className="notice-plain">{changedText(m.state)}{m.state !== "board" && <> <a className="go" href="/approvals?show=mine" onClick={onLink}>Requests I made</a></>}</p>}
        {live && !m.changed && c?.refusal && <p className="notice-plain">{REFUSAL_TEXT[c.refusal]}</p>}
        {m.canMerge && !m.changed && c && !c.refusal && <MergeNow m={m} c={c} onDone={onDone} />}
        {m.state === "approved" && !m.canMerge && <p className="hint">The person who asked, or the person who decides merges, can carry it out.</p>}
        {(!live || m.changed) && again && <div className="row-actions">{again}</div>}
      </Section>
      {c && (
        <>
          <Matching c={c} />
          <Section id="side" title="Side by side"><CompareTable c={c} picks={{}} /></Section>
          {!c.refusal && <WhatHappens c={c} />}
        </>
      )}
    </>
  );
}

function Asked({ m }: { m: MergeOne }) {
  if (!m.request || (!m.request.reason && !m.request.note)) return null;
  return (
    <dl className="kv">
      {m.request.reason && <div><dt>Why it was asked</dt><dd className="details-text">{m.request.reason}</dd></div>}
      {m.request.note && <div><dt>Reason given</dt><dd className="details-text">{m.request.note}</dd></div>}
    </dl>
  );
}

function MergeNow({ m, c, onDone }: { m: MergeOne; c: Compare; onDone: (m: MergeOne, said: string) => void }) {
  const [sure, setSure] = useState(false);
  const { busy, err, go } = useStep();
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (sure) yes.current?.focus(); }, [sure]);
  const run = () => go(() => api.runMerge(m.id), (x) => onDone(x, `Merged. ${x.moved !== null ? `${n(x.moved, "record")} moved to` : "Everything is on"} ${x.keepName}'s record.`));
  return (
    <div className="merge-now">
      {!sure && <button type="button" className="btn-red" onClick={() => setSure(true)}>Merge these two records</button>}
      {sure && (
        <div className="notice-plain" role="group" aria-label="Confirm the merge">
          <p><strong>Merge now?</strong> The record added {fullDay(c.gone.added)} goes away and everything attached to it moves to the one added {fullDay(c.keep.added)}. A copy of both is saved first, and you can undo it from this page.</p>
          <div className="row-actions">
            <button type="button" className="btn-red" ref={yes} disabled={busy} onClick={run}>{busy ? "Merging…" : "Yes, merge them"}</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Not yet</button>
          </div>
        </div>
      )}
      {busy && <p className="hint" role="status">This can take up to a minute. Keep this page open.</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

function Merged({ m, onDone }: { m: MergeOne; onDone: (m: MergeOne, said: string) => void }) {
  return (
    <>
      <Section id="where" title="What happened">
        <p>{m.mergedBy ?? "Staff"} merged the two records on {shortDate(m.mergedOn)}.{m.moved !== null && <> {n(m.moved, "record")} moved to the one that stayed.</>} <PersonLink id={m.keepId} name={`Open ${m.keepName}`} /></p>
        {m.notesFull && <p className="hint">Some notes on the other record were too long to add. They are in the saved copy, and an undo brings them back.</p>}
        <Asked m={m} />
      </Section>
      <Section id="was" title="The two records before the merge"><RowsTable rows={m.rows} keepHead="Stayed" goneHead="Went away" chosen /></Section>
      {m.canUndo ? <UndoForm m={m} onDone={onDone} /> : (
        <Section id="undo" title="If this was a mistake"><p>The person who asked, the person who decides merges or a super admin can undo this merge from this page.</p></Section>
      )}
    </>
  );
}

function UndoForm({ m, onDone }: { m: MergeOne; onDone: (m: MergeOne, said: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, err, setErr, go } = useStep();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < REASON_MIN) return setErr(`Say why in at least ${REASON_MIN} characters.`);
    void go(() => api.undoMerge(m.id, reason.trim()), (x) => onDone(x, "Undone. They are two records again."));
  };
  return (
    <Section id="undo" title="If this was a mistake" hint="Undo brings the other record back with everything that was attached to it before the merge. Anything added since then stays on the record that was kept.">
      {!open && <button type="button" className="btn-line" onClick={() => setOpen(true)}>Undo this merge</button>}
      {open && (
        <form className="stack" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor={`${id}-r`}>Why are you undoing it?</label>
            <textarea id={`${id}-r`} rows={3} maxLength={UNDO_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} aria-required />
          </div>
          {err && <p className="error" role="alert">{err}</p>}
          {busy && <p className="hint" role="status">This can take up to a minute. Keep this page open.</p>}
          <div className="row-actions">
            <button type="submit" className="btn-red" disabled={busy}>{busy ? "Undoing…" : "Undo the merge"}</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setOpen(false)}>Leave it merged</button>
          </div>
        </form>
      )}
    </Section>
  );
}

function UndoneView({ m }: { m: MergeOne }) {
  const u = m.undo;
  return (
    <>
      <Section id="where" title="What happened">
        <p>The merge was undone{u?.by && <> by {u.by}</>}{u?.on && <> on {shortDate(u.on)}</>}. They are two records again: <PersonLink id={m.keepId} name={m.keepName} /> and <PersonLink id={m.goneId} name={m.goneName} />.{u && u.moved > 0 && <> {n(u.moved, "record")} went back.</>}</p>
        {u?.reason && <dl className="kv"><div><dt>Why it was undone</dt><dd className="details-text">{u.reason}</dd></div></dl>}
        {u?.remade && <p className="notice-plain">Salesforce had already emptied its recycle bin, so the other record was made again from the saved copy. It has a new record number, so old links to it no longer work.</p>}
        {u && (u.left.length > 0 || u.kept.length > 0 || u.notFilled.length > 0) && (
          <>
            <h3>To check by hand</h3>
            <ul className="plain">
              {u.left.map((x) => <li key={x.what}>{x.what}: {x.count} couldn&rsquo;t be moved back and {x.count === 1 ? "is" : "are"} still on {m.keepName}&rsquo;s record.</li>)}
              {u.kept.length > 0 && <li>Changed after the merge, so left as {u.kept.length === 1 ? "it is" : "they are"} on {m.keepName}&rsquo;s record: {u.kept.join(", ")}.</li>}
              {u.notFilled.length > 0 && <li>Left empty on the record that came back, because filling {u.notFilled.length === 1 ? "it" : "them"} would open a new follow-up: {u.notFilled.join(", ")}.</li>}
            </ul>
          </>
        )}
      </Section>
      <Section id="was" title="The two records"><RowsTable rows={m.rows} keepHead="First record" goneHead="Second record" /></Section>
    </>
  );
}

/** One slow step at a time, with its refusal in plain words. */
function useStep() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async <T,>(work: () => Promise<T>, then: (x: T) => void) => {
    setBusy(true);
    setErr(null);
    try {
      then(await work());
    } catch (e) {
      setErr(mergeText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, setErr, go };
}

function Matching({ c }: { c: Compare }) {
  if (c.why.length === 0) return null;
  return <p className="tags"><span className="small muted">What matches:</span>{c.why.map((w) => <span key={w} className="tag">{WHY_LABEL[w]}</span>)}</p>;
}

function Blocked({ c, swap }: { c: Compare; swap: () => void }) {
  if (!c.refusal) return null;
  const because = (c.refusal === "keep_other" ? c.goneReasons : []).map((r) => REASON_TEXT[r]);
  return (
    <div className="notice-plain">
      <p>{c.refusal === "keep_other" && because.length ? `The other record has to be the one that stays: ${because.join(", and ")}.` : REFUSAL_TEXT[c.refusal]}</p>
      {c.refusal === "both_in_use" && (
        <ul className="plain">
          <li>{c.keep.name}, added {fullDay(c.keep.added)}: {c.keepReasons.map((r) => REASON_TEXT[r]).join(", and ")}.</li>
          <li>{c.gone.name}, added {fullDay(c.gone.added)}: {c.goneReasons.map((r) => REASON_TEXT[r]).join(", and ")}.</li>
        </ul>
      )}
      {c.refusal === "already_asked" && c.openId && <p><a className="go" href={`/merge/${c.openId}`} onClick={onLink}>Open that request</a></p>}
      {c.refusal === "keep_other" && <button type="button" className="btn-line" onClick={swap}>Keep the other one instead</button>}
    </div>
  );
}

function WhatHappens({ c }: { c: Compare }) {
  const notes: ReactNode[] = c.warnings.map((w) => WARNING_TEXT[w]);
  if (c.carries.length > 0) notes.push(`The record that stays also gets: ${c.carries.join(", ")}.`);
  return (
    <Section id="what" title="What a merge does">
      <ul className="plain">
        <li>Everything attached to the other record moves to the one that stays. Its program status stays as it is.</li>
        {notes.map((t, k) => <li key={k}>{t}</li>)}
        <li>A copy of both records is saved first, and the merge can be undone.</li>
      </ul>
    </Section>
  );
}

const ACCOUNT_LABEL: Record<MergeSide["account"], string> = { none: "None", invited: "Invited", active: "Has an account", review: "Invitation waiting for staff" };

function facts(s: MergeSide): Record<string, string | null> {
  return {
    "Record added": fullDay(s.added) || null, "Came from": s.imported ? "October 2026 import" : s.source, "Program status": s.status, Participation: s.participation,
    "Research consent": s.consent, Volunteer: s.volunteer, "Contact limits": s.noContact.map((x) => NO_CONTACT_LABEL[x]).join(", ") || null,
    "App account": s.account === "none" ? null : ACCOUNT_LABEL[s.account],
  };
}

/** The two records, a row per fact. Rows where both have a different answer can be picked from. */
function CompareTable({ c, picks, onPick }: { c: Compare; picks: Partial<Record<PickKey, Side>>; onPick?: (k: PickKey, v: Side) => void }) {
  const a = facts(c.keep), b = facts(c.gone);
  const counts = COUNTS.filter((k) => c.keep.counts[k] || c.gone.counts[k]);
  const head = (s: MergeSide, label: string) => (
    <><span className="merge-role">{label}</span><PersonLink id={s.id} name={s.name} /></>
  );
  return (
    <table className="dtable merge-table">
      <thead><tr><th scope="col"><span className="sr-only">What</span></th><th scope="col">{head(c.keep, "Stays")}</th><th scope="col">{head(c.gone, "Goes away")}</th></tr></thead>
      <tbody>
        {c.rows.map((r) => <PickRow key={r.key} r={r} pick={picks[r.key] ?? r.pick} onPick={onPick && r.keep && r.gone && !r.same ? onPick : undefined} />)}
        {Object.keys(a).filter((k) => a[k] || b[k]).map((k) => <tr key={k}><th scope="row">{k}</th><td data-label="Stays">{a[k] ?? <Nothing />}</td><td data-label="Goes away">{b[k] ?? <Nothing />}</td></tr>)}
        {counts.map((k) => <tr key={k}><th scope="row">{COUNT_LABEL[k]}</th><td data-label="Stays">{c.keep.counts[k] ?? <Nothing />}</td><td data-label="Goes away">{c.gone.counts[k] ?? <Nothing />}</td></tr>)}
      </tbody>
    </table>
  );
}
const Nothing = () => <span className="muted">Nothing</span>;

function PickRow({ r, pick, onPick }: { r: MergeRow; pick: Side; onPick?: (k: PickKey, v: Side) => void }) {
  const id = useId();
  const cell = (side: Side, label: string) => {
    const v = value(r, side);
    if (!onPick || !v) return <td data-label={label}>{v ? <span className={pick === side ? "merge-kept" : "merge-left"}>{v}{pick === side && !r.same && r.keep && r.gone ? <span className="sr-only"> (picked)</span> : null}</span> : <Nothing />}</td>;
    return (
      <td data-label={label} className="pick-cell">
        <label className={`answer${pick === side ? " on" : ""}`}>
          <input type="radio" name={id} checked={pick === side} onChange={() => onPick(r.key, side)} aria-label={`${PICK_LABEL[r.key]}: ${v}`} />
          <span>{v}</span>
        </label>
      </td>
    );
  };
  return <tr><th scope="row">{PICK_LABEL[r.key]}</th>{cell("keep", "Stays")}{cell("gone", "Goes away")}</tr>;
}

/** Name and contact details of both records as they were at the merge. */
function RowsTable({ rows, keepHead, goneHead, chosen }: { rows: MergeRow[]; keepHead: string; goneHead: string; chosen?: boolean }) {
  return (
    <table className="dtable merge-table">
      <thead><tr><th scope="col"><span className="sr-only">What</span></th><th scope="col">{keepHead}</th><th scope="col">{goneHead}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row">{PICK_LABEL[r.key]}</th>
            {(["keep", "gone"] as const).map((s) => (
              <td key={s} data-label={s === "keep" ? keepHead : goneHead}>
                {value(r, s) ?? <Nothing />}{chosen && s === "gone" && r.pick === "gone" && value(r, s) && <span className="tag merge-used">Used</span>}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AskForm({ c, picks, rule }: { c: Compare; picks: Partial<Record<PickKey, Side>>; rule: MergePair }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const { busy, err, setErr, go } = useStep();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < REASON_MIN) return setErr(`Say how you know they're the same person, in at least ${REASON_MIN} characters.`);
    void go(() => api.askMerge({ keep: c.keep.id, gone: c.gone.id, picks, reason: reason.trim(), seen: c.seen }), (m) => navigate(`/merge/${m.id}`));
  };
  if (!rule.open) return (
    <Section id="ask" title="Ask for the merge"><p>Leadership hasn&rsquo;t turned record merges on yet, so this can&rsquo;t be sent. <a className="go" href="/approvals" onClick={onLink}>Open Approvals</a></p></Section>
  );
  return (
    <form className="panel stack" onSubmit={submit} noValidate aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Ask for the merge</h2>
      <p className="hint">{rule.own ? "You can approve it yourself once it is sent. Nothing is merged before that." : `${rule.stuck ? "Nobody can approve merges yet, so it will wait until someone can." : rule.anyAdmin ? "An admin has to approve it." : `${rule.decider ?? "The approver"} decides.`} You can’t approve your own request.`}</p>
      <div className="field">
        <label htmlFor={`${id}-r`}>How do you know they&rsquo;re the same person?</label>
        <p className="hint" id={`${id}-n`}>This stays with the request. Don&rsquo;t put health details here.</p>
        <textarea id={`${id}-r`} rows={3} maxLength={ASK_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={`${id}-n`} aria-required />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <button type="submit" className="btn-red" disabled={busy}>{busy ? "Sending…" : "Ask for approval"}</button>
    </form>
  );
}
