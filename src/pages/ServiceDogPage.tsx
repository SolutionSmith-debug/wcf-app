import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError, errorText } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { referenceText } from "../lib/dog-review";
import { navigate, onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import type { DogApp, K9Data } from "../lib/types";
import { APPROVED, CLOSED, CLOSE_WHY, STAGE_TO, STARTED, movesFrom, type CloseWhy, type StageRules } from "../lib/tools-types";
import { PersonLink, Section } from "../components/Section";
import { Filter } from "../components/Filter";

const REASON_MIN = 3;
const REASON_MAX = 500;

/** What staff read for a stage: Salesforce says Withdrawn for one that was closed. */
export const stageName = (s: string) => (s === CLOSED ? "Closed" : s);
const WHY: Record<CloseWhy, { pick: string; about: string; row: string }> = {
  resolved: { pick: "Resolved", about: "Nothing more to do on it.", row: "resolved" },
  unreached: { pick: "Couldn’t reach them", about: "Say how and when you tried.", row: "couldn’t reach them" },
  deleted: { pick: "Delete it", about: "A duplicate, a test or not a real application.", row: "deleted" },
};
/** What this person can do with one application here: the stages it can go to, closing included. */
export const movesOf = (rules: StageRules | null, stage: string): string[] =>
  rules?.canMove && rules.from.includes(stage) ? movesFrom(stage).filter((t) => rules.to.includes(t)) : [];

/** Service Dog: applications by stage and how long each has waited. Any of them can be moved forward or back, closed or put back from here, with a note. */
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

  const openStages = d.stages.filter((s) => !s.closed), doneStages = d.stages.filter((s) => s.closed && s.count > 0);
  const shown = (stage ? [...d.open, ...d.closed].filter((a) => a.stage === stage) : d.open)
    .slice()
    .sort((a, b) => (b.daysWaiting ?? -1) - (a.daysWaiting ?? -1));
  // Approving has its own button on the application, so it never counts as a move here.
  const moves = (a: DogApp) => movesOf(rules, a.stage).filter((t) => t !== APPROVED);
  const anyMove = shown.some((a) => moves(a).length > 0);

  return (
    <>
      {head}
      <section className="panel" aria-labelledby="stages">
        <div className="panel-head"><h2 id="stages">Applications by stage</h2><span className="progress">{d.total} in all</span></div>
        <ul className="stage-bar">
          {d.stages.map((s) => (
            <li key={s.stage} className={s.closed ? "closed" : ""}><span className="stage-count">{s.count}</span><span className="stage-name">{stageName(s.stage)}</span></li>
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
      {doneStages.length > 0 && (
        <Filter label="Done">
          {doneStages.map((s) => (
            <button key={s.stage} type="button" className="chip" aria-pressed={stage === s.stage} onClick={() => navigate(`/service-dog?stage=${encodeURIComponent(s.stage)}`)}>
              {stageName(s.stage)} ({s.count})
            </button>
          ))}
        </Filter>
      )}

      <p className="sr-only" role="status">{said}</p>
      {said && <p className="ok" aria-hidden="true">{said}</p>}

      <Section id="open" title={stage ? stageName(stage) : "Open applications"} count={shown.length}
        hint={!anyMove ? undefined : stage === CLOSED ? "Closed applications stay in Salesforce with everything in them. Put one back if it was closed by mistake."
          : "Move an application forward or back, or close an old one. Nobody is emailed. Your note is kept on their record in Salesforce. To approve one, press Review. Declining is done in Salesforce."}>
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
                  <AppRow a={a} outreach={d.outreachAvailable} move={anyMove ? (moves(a).length ? () => { setSaid(""); setMoving(a.id); } : null) : undefined} open={moving === a.id} />
                  {moving === a.id && rules && (
                    <tr className="move-row">
                      <td colSpan={anyMove ? 9 : 8}>
                        <MoveForm a={a} to={moves(a)}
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
      <td data-label="Stage">{stageName(a.stage)}{a.stage === CLOSED && a.why && <span className="muted small">: {WHY[a.why].row}</span>}</td>
      <td data-label="Submitted">{a.submittedOn ? shortDate(a.submittedOn) : "Not yet"}</td>
      <td data-label="Waiting">{a.daysWaiting === null ? "–" : `${a.daysWaiting} day${a.daysWaiting === 1 ? "" : "s"}`}</td>
      <td data-label="Fee">{fee}</td>
      <td data-label="Outreach">{!outreach ? "–" : a.outreachStatus ? `${a.outreachStatus}${a.owner ? ` · ${a.owner}` : ""}` : "None yet"}</td>
      <td data-label="References">{referenceText(a.references)}{a.references !== null && a.references.concern > 0 && <> <span className="tag tag-miss">Concern</span></>}</td>
      <td className="move-cell"><a className="link-btn" href={`/service-dog/application/${a.id}`} onClick={onLink}>Review<span className="sr-only"> {a.name}&rsquo;s application</span></a></td>
      {move !== undefined && (
        <td className="move-cell">
          {move && !open && <button type="button" className="link-btn" onClick={move}>{moveWord(a.stage)}<span className="sr-only">: {a.name}</span></button>}
        </td>
      )}
    </tr>
  );
}

/** What the button that opens the form says: what can be done from there. */
export const moveWord = (stage: string) => (stage === CLOSED ? "Put back" : stage === STARTED ? "Close" : stage === APPROVED || stage === "Declined" ? "Move stage" : "Move or close");

/**
 * Moving an application forward or back, or closing it, with a note (Seth, Jan 2 2027). With APPROVED alone it is the yes: what that opens
 * is said before the button.
 */
export function MoveForm(props: { a: Pick<DogApp, "id" | "name" | "stage">; to: string[]; onCancel: () => void; onMoved: (d: K9Data, msg: string) => void; onStale: (msg: string) => void }) {
  const { a, to } = props;
  const yes = to.length === 1 && to[0] === APPROVED;
  const order = (s: string) => (STAGE_TO as readonly string[]).indexOf(s);
  const steps = to.filter((t) => t !== CLOSED), closes = to.includes(CLOSED), back = a.stage === CLOSED || a.stage === "Declined";
  // The next step is picked to start with. Going back, closing and putting back are always the person's own pick.
  const [pick, setPick] = useState(yes ? APPROVED : (!back && steps.find((t) => order(t) > order(a.stage))) || "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null), why = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useEffect(() => { (first.current ?? why.current)?.focus(); }, []);

  const closing = CLOSE_WHY.find((w) => `close:${w}` === pick);
  const r = reason.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!pick) { setErr(steps.length ? "Pick where it goes." : "Pick why you are closing it."); return; }
    if (r.length < REASON_MIN) { setErr(`Write a note (at least ${REASON_MIN} characters).`); return; }
    setBusy(true);
    setErr(null);
    try {
      const next = await api.moveStage(a.id, closing ? CLOSED : pick, r, closing);
      props.onMoved(next, yes ? `Approved ${a.name}’s application. The training lessons are open to them in the app now. Nobody was emailed, so let them know.`
        : closing ? `Closed ${a.name}’s application (${WHY[closing].row}). Nobody was emailed. It is under Closed if you need it back.`
        : `Moved ${a.name} to ${pick}. Nobody was emailed. Your note is on their record in Salesforce.`);
    } catch (x) {
      if (x instanceof ApiError && x.code === "bad_state") {
        props.onStale(`${a.name}’s application was moved by someone else just now. The list is up to date.`);
        return;
      }
      setErr(x instanceof ApiError && x.code === "removed" ? "Someone took this person out of the program in Salesforce. Reinstate them there first."
        : x instanceof ApiError && x.code === "would_email" ? "They never started Resiliency, so Application Submitted would email them about it. Pick another stage."
        : errorText(x));
      setBusy(false);
    }
  };
  const choice = (value: string, words: string, about: string | null, ref: boolean) => (
    <label key={value} className={pick === value ? "on" : ""}>
      <input ref={ref ? first : undefined} type="radio" name={`${id}-to`} value={value} checked={pick === value} onChange={() => { setPick(value); setErr(null); }} />
      <span>{words}{about && <span className="muted small"> {about}</span>}</span>
    </label>
  );

  return (
    <form className="move-form" onSubmit={save} aria-labelledby={`${id}-l`} noValidate>
      <fieldset>
        <legend id={`${id}-l`}>{yes ? `Approve ${a.name}’s application` : back ? `Put back ${a.name}’s application` : `${a.name} is at ${a.stage}`}</legend>
        {yes && <p>This opens the rest of their Service dog menu in the app: the training lessons right away, and My dog and the Training log once a dog is placed with them. Nobody is emailed. Moving it back to an earlier stage closes them again.</p>}
        {!yes && steps.length > 0 && (
          <div role="radiogroup" aria-labelledby={`${id}-m`}>
            <p id={`${id}-m`} className="move-label">{back ? "Put it back to" : "Move it to"}</p>
            <div className="radios">{steps.map((t, k) => choice(t, t, back || order(t) > order(a.stage) ? null : "(back)", k === 0))}</div>
          </div>
        )}
        {a.stage === APPROVED && !yes && <p>Moving it back closes the training lessons for them in the app, unless a dog is placed with them.</p>}
        {closes && (
          <div role="radiogroup" aria-labelledby={`${id}-c`}>
            <p id={`${id}-c`} className="move-label">{steps.length ? "Or close it" : "Close it"}</p>
            <div className="radios">{CLOSE_WHY.map((w, k) => choice(`close:${w}`, WHY[w].pick, WHY[w].about, k === 0 && steps.length === 0))}</div>
          </div>
        )}
        {closing && <p>It comes off the working lists, and their service dog follow-ups close with it, so the &ldquo;We tried to reach you&rdquo; emails stop. Nothing is erased: everything stays in Salesforce, and you can put it back. This doesn&rsquo;t stop them from applying again.</p>}
        {a.stage === CLOSED && <p>Follow-ups that closed with it stay closed.</p>}
        <label className="note" htmlFor={`${id}-r`}>
          Note (required, kept on their record in Salesforce)
          <textarea ref={why} id={`${id}-r`} rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)}
            aria-describedby={`${id}-n`} required minLength={REASON_MIN} />
        </label>
        <p id={`${id}-n`} className="hint">{reason.length} of {REASON_MAX} characters.{yes ? "" : " Nobody is emailed."}</p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="inline-form">
          <button type="submit" className={closing ? "btn-stop" : "btn-red"} disabled={busy}>{busy ? "Saving…" : yes ? "Approve" : closing ? "Close application" : pick ? `Move to ${pick}` : back ? "Put it back" : steps.length ? "Move" : "Close application"}</button>
          <button type="button" className="btn-line" onClick={props.onCancel} disabled={busy}>Cancel</button>
        </div>
      </fieldset>
    </form>
  );
}
