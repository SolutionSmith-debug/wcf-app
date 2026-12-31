import { useEffect, useRef, useState } from "react";
import { OpForm } from "../OpForm";
import { announce } from "../../lib/announce";
import { fullDay, shortDate } from "../../lib/format";
import { copied, isStale, lengthOf, type GrantAnswer, type GrantAnswerSave, type GrantRow } from "../../lib/grant-answers";
import { grantApi, grantErrorText } from "../../lib/grant-answers-api";
import { CopyButton } from "./CopyButton";
import { answerFields } from "./fields";

const chars = (t: string): string => `${lengthOf(t).toLocaleString("en-US")} characters`;

/** Where an answer comes from, and the day it was true. */
export const SourceLine = ({ a, more }: { a: GrantAnswer; more?: string }) => (
  <p className="row-meta">{[a.source, a.asOf && `as of ${shortDate(a.asOf)}`].filter(Boolean).join(", ")}{more && ` · ${more}`}</p>
);
/** What someone left for whoever fills in a form. */
export const NoteLine = ({ a }: { a: GrantAnswer }) => (a.note ? <p className="ga-note"><strong>Note:</strong> {a.note}</p> : null);

/** start: opens with its form ready, for a question picked from the ones without an answer. */
export function AnswerRow({ r, today, start = false, onSaved, onGone }: { r: GrantRow; today: string; start?: boolean; onSaved: (a: GrantAnswer) => void; onGone: (key: string) => void }) {
  const [edit, setEdit] = useState(start), [said, setSaid] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const { a, label } = r, out = a?.answer ? copied(r.kind, a.answer) : null;
  // The button that opened it is gone, so the keyboard goes on from here.
  useEffect(() => { if (start) change.current?.focus({ preventScroll: true }); }, [start]);
  const saved = (x: GrantAnswer) => { onSaved(x); setEdit(false); setSaid(true); change.current?.focus({ preventScroll: true }); };
  return (
    <li className="ga-row">
      <div className="ga-q"><h3>{label}</h3>{r.hint && <p className="row-meta">{r.hint}</p>}</div>
      <div className="ga-copy">{out !== null && <CopyButton text={out} what={label} />}</div>
      <div className="ga-a">
        {out === null ? <p className="ga-none">{r.part === "each" ? "Write this for each grant." : "No answer yet"}</p> : (
          <>
            <p className="ga-text">{out}{r.kind === "date" && <span className="muted"> ({fullDay(a!.answer)})</span>}</p>
            {a!.short && <div className="ga-short"><p className="sub-h">Shorter, {chars(a!.short)}</p><p className="ga-text">{a!.short}</p><p><CopyButton text={a!.short} what={`: ${label}`}>Copy the shorter one</CopyButton></p></div>}
            <SourceLine a={a!} more={r.kind === "text" ? chars(out) : undefined} />
          </>
        )}
        {a && (a.check || isStale(a, today)) && out !== null && <p>{a.check && <span className="tag tag-miss">Check first</span>}{isStale(a, today) && <span className="tag">Over a year old</span>}</p>}
        {a && <NoteLine a={a} />}
        {said && !edit && <p className="ok">Saved.</p>}
      </div>
      <div className="ga-do">
        <button ref={change} type="button" className="link-btn" aria-expanded={edit} onClick={() => { setEdit(!edit); setSaid(false); }}>{out === null ? "Answer" : "Change"}<span className="sr-only"> {label}</span></button>
      </div>
      {edit && (
        <div className="ep-edit ga-edit">
          <OpForm fields={answerFields(r.kind)} initial={a ? a : { asOf: today }} submit="Save" red text={grantErrorText}
            run={(b) => grantApi.save({ short: null, ...(b as Partial<GrantAnswerSave>), key: r.key, part: r.part, question: label, seen: a?.id ?? null } as GrantAnswerSave)} onDone={(d) => saved(d.answer)} />
          <button type="button" className="link-btn" onClick={() => setEdit(false)}>Cancel</button>
          {a && <Earlier r={r} />}
          {a && r.own && <TakeOff r={r} a={a} onGone={onGone} />}
        </div>
      )}
    </li>
  );
}

/** What the answer said before. Nothing here is ever changed. */
export function Earlier({ r }: { r: Pick<GrantRow, "key" | "label" | "kind"> }) {
  const [open, setOpen] = useState(false), [list, setList] = useState<GrantAnswer[] | null>(null), [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open || list) return;
    let live = true;
    setErr(null);
    grantApi.earlier(r.key).then((d) => live && setList(d.answers)).catch((e: unknown) => live && setErr(grantErrorText(e)));
    return () => { live = false; };
  }, [open, list, r.key]);
  return (
    <details className="ga-earlier" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Earlier answers<span className="sr-only"> to {r.label}</span></summary>
      {err && <p className="error" role="alert">{err}</p>}
      {!list && !err && <p className="empty">Loading…</p>}
      {list?.length === 0 && <p className="empty">This is the first one.</p>}
      {list && list.length > 0 && <ul className="ga-old">{list.map((x) => (
        <li key={x.id}><p className="ga-text">{x.answer ? copied(r.kind, x.answer) : "No answer"}</p><p className="row-meta">Saved {shortDate(x.changedOn)}{x.changedBy && ` by ${x.changedBy}`}{x.source && `, from ${x.source}`}</p></li>
      ))}</ul>}
    </details>
  );
}

function TakeOff({ r, a, onGone }: { r: GrantRow; a: GrantAnswer; onGone: (key: string) => void }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const go = () => {
    setBusy(true);
    setErr(null);
    grantApi.takeOff(r.key, a.id).then(() => { announce(`${r.label} is off the list.`); onGone(r.key); }).catch((e: unknown) => { setErr(grantErrorText(e)); setBusy(false); });
  };
  return (
    <div className="ga-off">
      {!sure ? <button type="button" className="link-btn" onClick={() => setSure(true)}>Take this question off the list</button> : (
        <div className="row-actions" role="group" aria-label={`Take off: ${r.label}`}>
          <button type="button" className="btn-stop" disabled={busy} onClick={go}>Take it off</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
