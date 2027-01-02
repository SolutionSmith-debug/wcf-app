import "../styles/dog-review.css";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, errorText } from "../lib/api";
import {
  CONTACT_DAYS_BACK, CONTACT_METHODS, CONTACT_NOTE_MAX, CONTACT_OUTCOMES, NEEDS_NOTE, OUTCOME_LIST, countReferences, healthFilesText, referenceText,
  type AnswerRow, type AnswerSection, type ContactMethod, type ContactOutcome, type DogHealth, type DogReview, type ReviewFile, type ReviewReference,
} from "../lib/dog-review";
import { addDays, shortDate, timeOfDay, todayEt } from "../lib/format";
import { APPROVED, CLOSED, type StageRules } from "../lib/tools-types";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { PersonLink, Section } from "../components/Section";
import { MoveForm, moveWord, movesOf, stageName } from "./ServiceDogPage";

/** One service dog application: what they answered, their files, and where contacting each reference stands. */
export function DogReviewPage({ id }: { id: string }) {
  const { data: loaded, err, reload, retry } = useData<DogReview>(() => api.dogReview(id), id, { keep: true });
  // Recording a contact answers with the whole application, so it replaces what was loaded.
  const [fresh, setFresh] = useState<DogReview | null>(null);
  useEffect(() => { setFresh(null); }, [loaded]);
  const d = fresh ?? loaded;
  const [rules, setRules] = useState<StageRules | null>(null);
  const [moving, setMoving] = useState<"step" | "approve" | null>(null);
  const [said, setSaid] = useState("");
  // Counts the contacts saved. A second "Saved for" the same reference is the same words as the first, and it still has
  // to be moved to and read out: the form it came from is gone, so otherwise the keyboard is left on nothing.
  const [saves, setSaves] = useState(0);
  const saidRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { api.stageRules().then(setRules).catch(() => setRules(null)); }, []);
  useEffect(() => { if (said) saidRef.current?.focus(); }, [said, saves]);

  if (err) return <><h1>Application review</h1><LoadError err={err} retry={retry} /></>;
  if (!d) return <><h1>Application review</h1><p className="empty">Loading…</p></>;

  const counts = d.referencesAvailable && d.logAvailable ? countReferences(d.references) : null;
  const open = movesOf(rules, d.stage);
  // Approving has a button of its own (Seth, Dec 31 2026): it opens the dog pages for them in the app.
  const to = open.filter((t) => t !== APPROVED), mayApprove = open.includes(APPROVED);
  return (
    <>
      <div className="page-head">
        <h1>Application review</h1>
        <p className="fresh"><PersonLink id={d.personId} name={d.name} /> · {d.ref}. Updated {timeOfDay(d.asOf)}.</p>
      </div>
      {said && <p ref={saidRef} tabIndex={-1} className="ok" role="status">{said}</p>}

      <Section id="where" title="Where it stands">
        <dl className="facts">
          <div><dt>Stage</dt><dd>{stageName(d.stage)}</dd></div>
          <div><dt>Submitted</dt><dd>{d.submittedOn ? shortDate(d.submittedOn) : "Not yet"}</dd></div>
          <div><dt>Fee</dt><dd>{d.feeWaived ? "Waived" : d.feePaid ? "Paid" : "Not yet"}</dd></div>
          <div><dt>References</dt><dd>{referenceText(counts)}</dd></div>
        </dl>
        {counts !== null && counts.concern > 0 && <p><span className="tag tag-miss">Concern</span> {counts.concern === 1 ? "One reference has" : `${counts.concern} references have`} a concern to discuss.</p>}
        {d.stage === CLOSED && <p className="muted">It is off the working lists. Why it was closed is on the person&rsquo;s page, with the date.</p>}
        {d.stage === APPROVED && <p className="muted">The training lessons are open to them in the app. My dog and the Training log start once a dog is placed with them.</p>}
        {open.length > 0 && !moving && (
          <p className="dr-move">
            {mayApprove && <button type="button" className="btn-red" onClick={() => { setSaid(""); setMoving("approve"); }}>Approve</button>}
            {to.length > 0 && <button type="button" className="btn-line" onClick={() => { setSaid(""); setMoving("step"); }}>{moveWord(d.stage)}</button>}
          </p>
        )}
        {moving && (
          <MoveForm key={moving} a={d} to={moving === "approve" ? [APPROVED] : to} onCancel={() => setMoving(null)}
            onMoved={(_, msg) => { setMoving(null); setSaid(msg); reload(); }}
            onStale={(msg) => { setMoving(null); setSaid(msg); reload(); }} />
        )}
      </Section>

      <Section id="references" title="References" count={d.references.length} available={d.referencesAvailable}
        hint={d.canLog ? "Record every call, email or text, even when nobody answers. The newest entry is where that reference stands." : undefined}>
        {!d.logAvailable && <p className="notice-plain">Your Salesforce access doesn&rsquo;t include the contact log, so it isn&rsquo;t shown here. It comes with the WCF Service Dog Reviewer permission set.</p>}
        {d.references.length === 0 ? <p className="empty">No references on this application.</p> : (
          <ul className="dr-refs">
            {d.references.map((r) => <Reference key={r.id} r={r} d={d} onSaved={(next, msg) => { setFresh(next); setSaid(msg); setSaves((n) => n + 1); }} />)}
          </ul>
        )}
      </Section>

      <Section id="files" title="Files" count={d.files.length} hint="Files open in Salesforce, in a new tab. They came from outside WCF: if one asks you to sign in, download something or turn something on, close it.">
        {d.files.length === 0 ? <p className="empty">{d.healthFiles ? "No other files on this application." : "No files on this application."}</p> : <Files files={d.files} />}
        {d.healthFiles > 0 && <p className="muted">{healthFilesText(d.healthFiles, d.healthAvailable)}</p>}
      </Section>

      <Section id="answers" title="Answers" hint="Questions they left blank, or weren't asked, aren't shown.">
        {d.sections.length === 0 && <p className="empty">No answers you can see on this application.</p>}
        <Answers sections={d.sections} />
        {d.dogs.length > 0 && (
          <details className="dr-section" open>
            <summary><h3>Dogs at home</h3></summary>
            {d.dogs.map((g, n) => (
              <Rows key={n} rows={[["Name", g.name], ["Breed", g.breed], ["Age", g.age], ["Weight in pounds", g.weight], ["Temperament", g.temperament]]
                .flatMap(([label, value]) => (value ? [{ label: label!, value, kind: "text" as const }] : []))} />
            ))}
          </details>
        )}
      </Section>

      {d.healthAvailable && <Health key={d.id} id={d.id} />}
    </>
  );
}

function Answers({ sections }: { sections: AnswerSection[] }) {
  return <>{sections.map((s) => (
    <details key={s.title} className="dr-section" open>
      <summary><h3>{s.title}</h3></summary>
      <Rows rows={s.rows} />
    </details>
  ))}</>;
}

function Rows({ rows }: { rows: AnswerRow[] }) {
  return <dl className="dr-rows">{rows.map((r, n) => <div key={n}><dt>{r.label}</dt><dd>{shown(r)}</dd></div>)}</dl>;
}

function shown(r: AnswerRow): ReactNode {
  if (r.kind === "date") return shortDate(r.value);
  if (r.kind === "tel") return <a className="link-btn" href={`tel:${r.value.replace(/[^\d+]/g, "")}`}>{r.value}</a>;
  if (r.kind === "email") return <a className="link-btn" href={`mailto:${encodeURIComponent(r.value).replace("%40", "@")}`}>{r.value}</a>;
  return r.value;
}

const Files = ({ files }: { files: ReviewFile[] }) => <ul className="dr-files">{files.map((f) => <li key={f.id}><FileLink f={f} /></li>)}</ul>;
const size = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
function FileLink({ f }: { f: ReviewFile }) {
  const about = [f.type, f.size ? size(f.size) : null].filter(Boolean).join(", ");
  return (
    <>
      {f.url ? <a className="link-btn" href={f.url} target="_blank" rel="noopener noreferrer">{f.title}<span className="sr-only"> (new tab)</span></a> : <span>{f.title}</span>}
      {about && <span className="muted small"> {about}</span>}
    </>
  );
}

function Reference({ r, d, onSaved }: { r: ReviewReference; d: DogReview; onSaved: (next: DogReview, msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); window.setTimeout(() => button.current?.focus(), 0); };
  return (
    <li>
      <div className="dr-ref-head">
        <h3>{r.name}</h3>
        {d.logAvailable && <span className={r.status === NEEDS_NOTE ? "tag tag-miss" : "tag"}>{r.status ?? "Not contacted yet"}</span>}
      </div>
      <p className="muted">
        {[r.relationship, r.years && `known ${r.years} year${r.years === "1" ? "" : "s"}`, r.last && `last in contact: ${r.last}`].filter(Boolean).join(" · ")}
      </p>
      <p className="dr-reach">
        {r.phone && <a className="link-btn" href={`tel:${r.phone.replace(/[^\d+]/g, "")}`}>{r.phone}</a>}
        {r.email && <a className="link-btn" href={`mailto:${encodeURIComponent(r.email).replace("%40", "@")}`}>{r.email}</a>}
        {r.letter && <span>Letter: <FileLink f={r.letter} /></span>}
      </p>
      {r.log.length > 0 && (
        <ol className="dr-log" aria-label={`Contact log for ${r.name}`}>
          {r.log.map((c) => (
            <li key={c.id}>
              <strong>{c.outcome}</strong> <span className="muted small">{shortDate(c.on)} · {c.method}{c.by ? ` · ${c.by}` : ""}</span>
              {c.note && <p>{c.note}</p>}
            </li>
          ))}
        </ol>
      )}
      {d.canLog && !open && (
        <button ref={button} type="button" className="btn-line" onClick={() => setOpen(true)}>Record a contact<span className="sr-only"> with {r.name}</span></button>
      )}
      {open && <ContactForm r={r} onCancel={close} onSaved={(next) => { setOpen(false); onSaved(next, `Saved for ${r.name}.`); }} />}
    </li>
  );
}

function ContactForm({ r, onCancel, onSaved }: { r: ReviewReference; onCancel: () => void; onSaved: (next: DogReview) => void }) {
  const id = useId();
  const today = todayEt();
  const [on, setOn] = useState(today);
  const [method, setMethod] = useState<ContactMethod>("Phone");
  const [outcome, setOutcome] = useState<ContactOutcome | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!outcome) { setErr("Pick what happened."); return; }
    if (outcome === NEEDS_NOTE && !note.trim()) { setErr("Write what the concern is."); return; }
    setBusy(true);
    setErr(null);
    try {
      onSaved(await api.logReferenceContact(r.id, { on, method, outcome, note: note.trim() }));
    } catch (x) {
      setErr(x instanceof ApiError && x.code === "forbidden" ? "Your Salesforce access doesn't include adding to the contact log." : errorText(x));
      setBusy(false);
    }
  };

  return (
    <form className="move-form" onSubmit={save} aria-labelledby={`${id}-l`}>
      <fieldset>
        <legend id={`${id}-l`}>Record a contact with {r.name}</legend>
        <div className="field">
          <label htmlFor={`${id}-d`}>Day</label>
          <input ref={first} id={`${id}-d`} type="date" className="dr-day" value={on} min={addDays(today, -CONTACT_DAYS_BACK)} max={today} required onChange={(e) => setOn(e.target.value)} />
        </div>
        <Choices name={`${id}-m`} legend="How" options={CONTACT_METHODS} value={method} onPick={setMethod} />
        <Choices name={`${id}-o`} legend="What happened" options={OUTCOME_LIST} value={outcome} onPick={(o) => { setOutcome(o); setErr(null); }} hint={(o) => CONTACT_OUTCOMES[o]} />
        <label className="note" htmlFor={`${id}-n`}>
          Note {outcome === NEEDS_NOTE ? "(required)" : "(optional)"}
          <textarea id={`${id}-n`} rows={3} maxLength={CONTACT_NOTE_MAX} value={note} onChange={(e) => { setNote(e.target.value); setErr(null); }} aria-describedby={`${id}-h`} />
        </label>
        <p id={`${id}-h`} className="hint">Kept in Salesforce with your name. Leave out anything about the applicant&rsquo;s health.</p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="inline-form">
          <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="btn-line" onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </fieldset>
    </form>
  );
}

function Choices<T extends string>(p: { name: string; legend: string; options: readonly T[]; value: T | ""; onPick: (v: T) => void; hint?: (v: T) => string }) {
  return (
    <div role="radiogroup" aria-label={p.legend}>
      <p className="dr-legend" aria-hidden="true">{p.legend}</p>
      <div className={p.hint ? "radios many" : "radios"}>
        {p.options.map((o) => (
          <label key={o} className={p.value === o ? "on" : ""}>
            <input type="radio" name={p.name} value={o} checked={p.value === o} onChange={() => p.onPick(o)} />
            <span>{o}{p.hint && <span className="muted small dr-means"> {p.hint(o)}</span>}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** Loaded only when asked for: each opening is in the activity log. Gone again when hidden or when the page is left. */
function Health({ id }: { id: string }) {
  const [h, setH] = useState<DogHealth | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setErr(null);
    try { setH(await api.dogHealth(id)); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Section id="health" title="Health and disability answers" hint="Private to the people who review applications. Each time they, or one of the files with them, are opened, the activity log keeps your name and the time.">
      {err && <p className="error" role="alert">{err}</p>}
      <button type="button" className="btn-line" disabled={busy} aria-expanded={h !== null} onClick={() => (h ? setH(null) : void open())}>
        {h ? "Hide health answers" : busy ? "Opening…" : "Show health answers"}
      </button>
      {h && (h.sections.length ? <Answers sections={h.sections} /> : <p className="empty" role="status">No health answers on this application.</p>)}
      {h && h.files.length > 0 && (
        <details className="dr-section" open>
          <summary><h3>Files</h3></summary>
          <p className="muted small">They open in Salesforce, in a new tab. If one asks you to sign in or download something, close it.</p>
          <Files files={h.files} />
        </details>
      )}
    </Section>
  );
}
