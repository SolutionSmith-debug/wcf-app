import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AnsweredPart } from "../lib/class-people";
import { peopleApi, peopleErrorText } from "../lib/class-people-api";
import { ScoresTable } from "./ScoresTable";

export const SCORES_HINT = "Scores don\u2019t say how someone is today. Keep them inside WCF. Each time you open them, it\u2019s written to the app\u2019s activity log.";

/**
 * One person's scores or answers in the class dashboard (Seth, Dec 28 2026). Nothing loads until its button is pressed, one
 * person at a time, and the Worker logs each look. Never printed.
 */
function Shown<T>({ name, label, hide, load, children }: { name: string; label: string; hide: string; load: () => Promise<T>; children: (d: T) => ReactNode }) {
  const [data, setData] = useState<T | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const box = useId(), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const press = () => {
    setErr(null);
    if (data) { setData(null); return; }
    setBusy(true);
    load().then((d) => { if (here.current) setData(d); }).catch((e: unknown) => { if (here.current) setErr(peopleErrorText(e)); }).finally(() => { if (here.current) setBusy(false); });
  };
  return (
    <>
      <button type="button" className="btn-line cp-show" aria-expanded={data !== null} aria-controls={data ? box : undefined} disabled={busy} onClick={press}>
        {busy ? "Loading\u2026" : data ? hide : label}<span className="sr-only"> for {name}</span>
      </button>
      {err && <p className="error cp-open" role="alert">{err}</p>}
      {data && <div id={box} className="cp-open scores-panel">{children(data)}</div>}
    </>
  );
}

/** all: every check-in they have done, not the newest intake alone. */
export function ClassScores({ id, name, all = false, label }: { id: string; name: string; all?: boolean; label: string }) {
  return (
    <Shown name={name} label={label} hide="Hide scores" load={() => (all ? peopleApi.checkins(id) : peopleApi.intake(id))}>
      {(d) => (d.rows.length === 0 ? <p className="empty">No scores on file.</p> : <ScoresTable rows={d.rows} name={name} />)}
    </Shown>
  );
}

export function IntakeAnswers({ id, name }: { id: string; name: string }) {
  return (
    <Shown name={name} label="Show intake answers" hide="Hide answers" load={() => peopleApi.answers(id)}>
      {(d) => (d.parts.length === 0 ? <p className="empty">No intake on file.</p> : d.parts.map((p) => <Part key={p.key} p={p} />))}
    </Shown>
  );
}

function Part({ p }: { p: AnsweredPart }) {
  return (
    <section className="cp-part">
      <h3>{p.title ?? "Part of the intake"}</h3>
      {p.ask && <p className="hint">{p.ask}</p>}
      <ol>
        {p.items.map((i) => (
          <li key={i.n}>
            <span>{i.text ?? "The wording of this question isn\u2019t in Salesforce."}</span>
            <strong>{i.value === null ? "Left blank" : i.label ?? `Answer ${i.value}`}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
