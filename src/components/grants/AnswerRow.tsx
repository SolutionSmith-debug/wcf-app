import { useEffect, useRef, useState } from "react";
import { OpForm } from "../OpForm";
import { announce } from "../../lib/announce";
import { fullDay, shortDate } from "../../lib/format";
import { copied, isConfirmed, lengthOf, type GrantAnswer, type GrantAnswerSave, type GrantRow, type LiveAnswer } from "../../lib/grant-answers";
import { grantApi, grantErrorText } from "../../lib/grant-answers-api";
import { CopyButton } from "./CopyButton";
import { answerFields } from "./fields";

const chars = (t: string): string => `${lengthOf(t).toLocaleString("en-US")} characters`;

/** Where a typed answer comes from, the day it was true, and whether someone at WCF has said it is right. */
export const SourceLine = ({ a, more, today }: { a: GrantAnswer; more?: string; today: string }) => (
  <>
    <p className="row-meta">{[a.source, a.asOf && `as of ${shortDate(a.asOf)}`].filter(Boolean).join(", ")}{more && ` · ${more}`}</p>
    <p className="row-meta">{!a.confirmed ? "Nobody has confirmed it yet" : `${isConfirmed(a, today) ? "Confirmed" : "Last confirmed"} ${shortDate(a.changedOn)}${a.changedBy ? ` by ${a.changedBy}` : ""}`}</p>
  </>
);
/** What someone left for whoever uses the answer. */
export const NoteLine = ({ a }: { a: GrantAnswer }) => (a.note ? <p className="ga-note"><strong>Note:</strong> {a.note}</p> : null);
/** Two sources that say different things. Both stay: a person at WCF settles it. */
export const OffLines = ({ off }: { off: string[] }) => (off.length ? <div className="ga-note"><p><strong>These don&rsquo;t agree.</strong></p>{off.map((t) => <p key={t}>{t}</p>)}</div> : null);
export const LiveLine = ({ live }: { live: Pick<LiveAnswer, "source" | "day" | "note"> }) => (
  <>
    <p className="row-meta">{live.source}</p>
    <p><span className="tag">Updates by itself</span> <span className="row-meta">{fullDay(live.day)}</span></p>
    {live.note && <p className="row-meta">{live.note}</p>}
  </>
);

/** "It's right": today's day and who looked, on an answer that stays as it is. */
export function ItsRight({ a, what, onSaved }: { a: GrantAnswer; what: string; onSaved: (a: GrantAnswer) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const go = () => {
    setBusy(true);
    setErr(null);
    grantApi.confirm(a).then((d) => { announce(`${what}: confirmed today.`); onSaved(d.answer); }).catch((e: unknown) => { setErr(grantErrorText(e)); setBusy(false); });
  };
  return <><button type="button" className="link-btn" disabled={busy} onClick={go}>It&rsquo;s right<span className="sr-only">: {what}</span></button>{err && <p className="error" role="alert">{err}</p>}</>;
}

/** start: opens with its form ready, for a question picked from the ones without an answer. */
export function AnswerRow({ r, today, start = false, onSaved, onGone }: { r: GrantRow; today: string; start?: boolean; onSaved: (a: GrantAnswer) => void; onGone: (key: string) => void }) {
  const [edit, setEdit] = useState(start), [said, setSaid] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const { a, label, live } = r, typed = a?.answer ? copied(r.kind, a.answer) : null, out = live?.answer ?? typed;
  // The button that opened it is gone, so the keyboard goes on from here.
  useEffect(() => { if (start) change.current?.focus({ preventScroll: true }); }, [start]);
  const saved = (x: GrantAnswer) => { onSaved(x); setEdit(false); setSaid(true); change.current?.focus({ preventScroll: true }); };
  const right = a && typed !== null && !edit && !isConfirmed(a, today) && <ItsRight key={a.id} a={a} what={live ? `${label}, typed by hand` : label} onSaved={saved} />;
  const flag = a?.check && typed !== null && <p><span className="tag tag-miss">Check first</span></p>;
  return (
    <li className="ga-row">
      <div className="ga-q"><h3>{label}</h3>{r.hint && <p className="row-meta">{r.hint}</p>}</div>
      <div className="ga-copy">{out !== null && <CopyButton text={out} what={label} />}</div>
      <div className="ga-a">
        {out === null && <p className="ga-none">{r.waiting ? "Counting…" : "No answer yet"}</p>}
        {live && <><p className="ga-text">{live.answer}</p><LiveLine live={live} /></>}
        {live && typed !== null && (
          <div className="ga-short"><p className="sub-h">Typed by hand</p><p className="ga-text">{typed}</p><SourceLine a={a!} today={today} />{flag}<div className="ga-typed"><CopyButton text={typed} what={`: ${label}, typed by hand`}>Copy the typed one</CopyButton>{right}</div></div>
        )}
        {!live && typed !== null && (
          <>
            <p className="ga-text">{typed}{r.kind === "date" && <span className="muted"> ({fullDay(a!.answer)})</span>}</p>
            {a!.short && <div className="ga-short"><p className="sub-h">Shorter, {chars(a!.short)}</p><p className="ga-text">{a!.short}</p><p><CopyButton text={a!.short} what={`: ${label}`}>Copy the shorter one</CopyButton></p></div>}
            <SourceLine a={a!} more={r.kind === "text" ? chars(typed) : undefined} today={today} />
            {flag}
          </>
        )}
        <OffLines off={r.off} />
        {a && <NoteLine a={a} />}
        {said && !edit && <p className="ok">Saved.</p>}
      </div>
      <div className="ga-do">
        {!live && right}
        <button ref={change} type="button" className="link-btn" aria-expanded={edit} onClick={() => { setEdit(!edit); setSaid(false); }}>{typed !== null ? (live ? "Change the typed one" : "Change") : live ? "Type one" : "Add it"}<span className="sr-only"> {label}</span></button>
      </div>
      {edit && (
        <div className="ep-edit ga-edit">
          <OpForm fields={answerFields(r.kind)} initial={a ? a : { asOf: today }} submit="Save" red text={grantErrorText}
            run={(b) => { const s = b as Partial<GrantAnswerSave>; return grantApi.save({ short: null, ...s, confirmed: !!s.answer && !s.check, key: r.key, part: r.part, question: label, seen: a?.id ?? null } as GrantAnswerSave); }} onDone={(d) => saved(d.answer)} />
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
