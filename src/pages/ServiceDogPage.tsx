import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError, errorText } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { referenceText } from "../lib/dog-review";
import { navigate, onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import type { DogApp, K9Data } from "../lib/types";
import { APPROVED, type StageRules } from "../lib/tools-types";
import { PersonLink, Section } from "../components/Section";
import { Filter } from "../components/Filter";

const REASON_MIN = 3;
const REASON_MAX = 500;

/** Service Dog: applications by stage and how long each has waited. Review stages can be moved from here, with a reason. */
export function ServiceDogPage({ stage }: { stage: string | null }) {
  const { data: loaded, err, reload, retry } = useData(() => api.k9(), "k9");
  // A stage move answers with the whole page, so it replaces what was loaded.
  const [fresh, setFresh] = useState<K9Data | null>(null);
  const [rules, setRules] = useState<StageRules | null>(null);
  const [said, setSaid] = useState("");
  const [moving, setMoving] = useState<string | null>(null);
  useEffect(() => {
    api.stageRules().then(setRules).catch(() => setRules(null));
  }, []);
  useEffect(() => { if (loaded) setFresh(null); }, [loaded]);
  const d = fresh ?? loaded;

  const head = (
    <div className="page-head">
      <h1>Service Dog</h1>
      <p className="fresh">Applications by stage, longest waiting first.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;
  if (!d.available) return <>{head}<p className="empty">Your Salesforce access doesn&rsquo;t include service dog applications.</p></>;

  const openStages = d.stages.filter((s) => !s.closed);
  const shown = (stage ? d.open.filter((a) => a.stage === stage) : d.open)
    .slice()
    .sort((a, b) => (b.daysWaiting ?? -1) - (a.daysWaiting ?? -1));
  const canMove = (a: DogApp) => !!rules?.canMove && rules.from.includes(a.stage) && rules.to.some((t) => t !== a.stage);
  const anyMove = !!rules?.canMove && shown.some(canMove);

  return (
    <>
      {head}
      <section className="panel" aria-labelledby="stages">
        <div className="panel-head"><h2 id="stages">Applications by stage</h2><span className="progress">{d.total} in all</span></div>
        <ul className="stage-bar">
          {d.stages.map((s) => (
            <li key={s.stage} className={s.closed ? "closed" : ""}><span className="stage-count">{s.count}</span><span className="stage-name">{s.stage}</span></li>
          ))}
        </ul>
      </section>

      <Filter label="Stage">
        <button type="button" className="chip" aria-pressed={!stage} onClick={() => navigate("/service-dog")}>All open</button>
        {openStages.map((s) => (
          <button key={s.stage} type="button" className="chip" aria-pressed={stage === s.stage} onClick={() => navigate(`/service-dog?stage=${encodeURIComponent(s.stage)}`)}>
            {s.stage} ({s.count})
          </button>
        ))}
      </Filter>

      <p className="sr-only" role="status">{said}</p>
      {said && <p className="ok" aria-hidden="true">{said}</p>}

      <Section id="open" title={stage ? stage : "Open applications"} count={shown.length}
        hint={anyMove ? "Move a submitted application to Interview or Board Review here. To approve one, press Review. The reason you give is kept on their record in Salesforce. Declining and removals stay in Salesforce." : undefined}>
        {shown.length === 0 ? <p className="empty">None at this stage.</p> : (
          <table className="dtable">
            <thead>
              <tr>
                <th scope="col">Applicant</th><th scope="col">Stage</th><th scope="col">Submitted</th><th scope="col">Waiting</th><th scope="col">Fee</th><th scope="col">Outreach</th><th scope="col">References</th><th scope="col"><span className="sr-only">Review</span></th>
                {anyMove && <th scope="col"><span className="sr-only">Move</span></th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <Fragment key={a.id}>
                  <AppRow a={a} outreach={d.outreachAvailable} move={anyMove ? (canMove(a) ? () => { setSaid(""); setMoving(a.id); } : null) : undefined} open={moving === a.id} />
                  {moving === a.id && rules && (
                    <tr className="move-row">
                      <td colSpan={anyMove ? 9 : 8}>
                        <MoveForm a={a} to={rules.to.filter((t) => t !== a.stage && t !== APPROVED)}
                          onCancel={() => setMoving(null)}
                          onMoved={(next, msg) => { setMoving(null); setFresh(next); setSaid(msg); }}
                          onStale={(msg) => { setMoving(null); setSaid(msg); reload(); }} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  );
}

function AppRow({ a, outreach, move, open }: { a: DogApp; outreach: boolean; move?: (() => void) | null; open: boolean }) {
  const fee = a.feeWaived ? "Waived" : a.feePaid ? "Paid" : "Not yet";
  return (
    <tr>
      <td data-label="Applicant"><PersonLink id={a.personId} name={a.name} /> <span className="muted small">{a.ref}</span></td>
      <td data-label="Stage">{a.stage}</td>
      <td data-label="Submitted">{a.submittedOn ? shortDate(a.submittedOn) : "Not yet"}</td>
      <td data-label="Waiting">{a.daysWaiting === null ? "–" : `${a.daysWaiting} day${a.daysWaiting === 1 ? "" : "s"}`}</td>
      <td data-label="Fee">{fee}</td>
      <td data-label="Outreach">{!outreach ? "–" : a.outreachStatus ? `${a.outreachStatus}${a.owner ? ` · ${a.owner}` : ""}` : "None yet"}</td>
      <td data-label="References">{referenceText(a.references)}{a.references !== null && a.references.concern > 0 && <> <span className="tag tag-miss">Concern</span></>}</td>
      <td className="move-cell"><a className="link-btn" href={`/service-dog/application/${a.id}`} onClick={onLink}>Review<span className="sr-only"> {a.name}&rsquo;s application</span></a></td>
      {move !== undefined && (
        <td className="move-cell">
          {move && !open && <button type="button" className="link-btn" onClick={move}>Move stage<span className="sr-only">: {a.name}</span></button>}
        </td>
      )}
    </tr>
  );
}

/** Moving an application to its next step, with a reason. With APPROVED alone it is the yes: what that opens is said before the button. */
export function MoveForm(props: { a: Pick<DogApp, "id" | "name" | "stage">; to: string[]; onCancel: () => void; onMoved: (d: K9Data, msg: string) => void; onStale: (msg: string) => void }) {
  const { a, to } = props;
  const [target, setTarget] = useState(to[0] ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null), why = useRef<HTMLTextAreaElement>(null);
  const id = useId(), yes = target === APPROVED;
  useEffect(() => { (first.current ?? why.current)?.focus(); }, []);

  const r = reason.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (r.length < REASON_MIN) { setErr(`Write a reason (at least ${REASON_MIN} characters).`); return; }
    setBusy(true);
    setErr(null);
    try {
      const next = await api.moveStage(a.id, target, r);
      props.onMoved(next, yes ? `Approved ${a.name}’s application. The training lessons are open to them in the app now. Nobody was emailed, so let them know.`
        : `Moved ${a.name} to ${target}. The reason is on their record in Salesforce.`);
    } catch (x) {
      if (x instanceof ApiError && x.code === "bad_state") {
        props.onStale(`${a.name} was moved by someone else just now, or is no longer in review. The list is up to date.`);
        return;
      }
      setErr(errorText(x));
      setBusy(false);
    }
  };

  return (
    <form className="move-form" onSubmit={save} aria-labelledby={`${id}-l`}>
      <fieldset>
        <legend id={`${id}-l`}>{yes ? `Approve ${a.name}’s application` : `Move ${a.name} from ${a.stage} to`}</legend>
        {yes ? <p>This opens the rest of their Service dog menu in the app: the training lessons right away, and My dog and the Training log once a dog is placed with them. Nobody is emailed. Taking it back is done in Salesforce.</p> : <div className="radios">
          {to.map((t, k) => (
            <label key={t} className={target === t ? "on" : ""}>
              <input ref={k === 0 ? first : undefined} type="radio" name={`${id}-to`} value={t} checked={target === t} onChange={() => setTarget(t)} />
              {t}
            </label>
          ))}
        </div>}
        <label className="note" htmlFor={`${id}-r`}>
          Reason (required, kept on their record in Salesforce)
          <textarea ref={why} id={`${id}-r`} rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)}
            aria-describedby={`${id}-n`} required minLength={REASON_MIN} />
        </label>
        <p id={`${id}-n`} className="hint">{reason.length} of {REASON_MAX} characters.{yes ? "" : " The applicant isn’t emailed about this move."}</p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="inline-form">
          <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : yes ? "Approve" : `Move to ${target}`}</button>
          <button type="button" className="btn-line" onClick={props.onCancel} disabled={busy}>Cancel</button>
        </div>
      </fieldset>
    </form>
  );
}
