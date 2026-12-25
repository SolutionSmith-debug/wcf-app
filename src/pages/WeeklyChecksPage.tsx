import "../styles/events.css";
import "../styles/weekly-checks.css";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { etTime, timeOfDay, todayEt, yesClass } from "../lib/format";
import { navigate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import type { CheckChoiceKey, CheckReview, CheckTry } from "../lib/knowledge-types";
import { Section, PersonLink } from "../components/Section";
import {
  CHOICE_MAX, LETTERS, MAX_QUESTIONS, STEM_MAX, WHY_MAX, problemsIn, tidy, weekSummary,
  type ClassScores, type DraftField, type Mark, type QuestionDraft, type ScorePerson, type StaffQuestion, type StaffWeek,
} from "../lib/weekly-checks";
import {
  addQuestion, approveWeek, checksErrorText, getQuestions, getScores, getTries, hideWeek, saveQuestion, turnQuestion,
} from "../lib/weekly-checks-api";
import { PageTabs } from "../components/PageTabs";

/**
 * Weekly checks (staff): the questions after each Resiliency session, and how participants did. Seth, Dec 23 2026:
 * "see the questions, edit them, add new ones or remove, and also see participant scores". For the Weekly checks role.
 * Any admin without it can read the questions and approve or hide a week, and that is all this page offers them.
 * These are course quizzes: assessment scores live elsewhere and stay with the score viewer.
 */
export function WeeklyChecksPage({ tab, week, cohort }: { tab: "questions" | "scores"; week: number | null; cohort: string | null }) {
  // Known once the questions have loaded: until then, and on the Scores tab, both tabs show.
  const [editor, setEditor] = useState(true);
  return (
    <>
      <div className="page-head">
        <h1>Weekly checks</h1>
        <p className="fresh">The questions after each Resiliency session{editor && ", and how participants did"}.</p>
      </div>
      {editor && (
        <PageTabs label="Weekly checks" tabs={[
          { href: "/weekly-checks", label: "Questions", on: tab === "questions" },
          { href: "/weekly-checks?tab=scores", label: "Scores", on: tab === "scores" },
        ]} />
      )}
      {tab === "questions" ? <Questions picked={week} onRole={setEditor} /> : <Scores cohort={cohort} />}
    </>
  );
}

// ── questions ────────────────────────────────────────────────────────────────

function weekState(w: StaffWeek): string {
  // My work counts these two kinds (WCF_AppWeeklyChecks.toApprove). "Hidden" is a week someone approved and took back.
  if (!w.approvedAt) return "To approve";
  if (!w.shown) return "Hidden";
  return w.changed ? "Changed" : "Approved";
}

function Questions({ picked, onRole }: { picked: number | null; onRole: (editor: boolean) => void }) {
  const { data: d, err, reload, retry } = useData(getQuestions, "weekly-questions", { keep: true, text: checksErrorText });
  const [saved, setSaved] = useState<Record<number, StaffWeek>>({});
  // Opened without a week: the first one to approve, and it stays there once approved, so its message can be read.
  const first = useRef<number | null>(null);
  // A fresh read replaces what the last change answered with.
  useEffect(() => {
    setSaved({});
    if (d) onRole(d.editor);
  }, [d, onRole]);
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const weeks = d.weeks.map((w) => saved[w.week] ?? w);
  if (weeks.length === 0) return <p className="notice-plain">The weekly checks aren&rsquo;t loaded in this Salesforce yet.</p>;
  first.current ??= (weeks.find((x) => ["To approve", "Changed"].includes(weekState(x))) ?? weeks[0]).week;
  const w = weeks.find((x) => x.week === (picked ?? first.current)) ?? weeks[0];
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
      <div className="wc-weeks" role="group" aria-label="Choose a week">
        {weeks.map((x) => (
          <button key={x.week} type="button" className="chip" aria-pressed={x.week === w.week} onClick={() => navigate(`/weekly-checks?week=${x.week}`)}>
            <strong>Week {x.week}</strong>
            <span>{weekState(x)}</span>
          </button>
        ))}
      </div>
      <Week key={w.week} w={w} editor={d.editor} onChange={(next) => setSaved((s) => ({ ...s, [next.week]: next }))} onStale={reload} />
    </>
  );
}

/** Runs one change. Gives back what went wrong, or null when it is done. id: the question it is about. */
type Act = (work: () => Promise<{ week: StaffWeek }>, done: string, id?: string) => Promise<string | null>;

function Week({ w, editor, onChange, onStale }: { w: StaffWeek; editor: boolean; onChange: (w: StaffWeek) => void; onStale: () => void }) {
  const [done, setDone] = useState<string | null>(null);
  const [stopped, setStopped] = useState<{ id: string; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const doneRef = useRef<HTMLParagraphElement>(null);
  // The button that was pressed often goes away with its question, so the result takes the focus.
  useEffect(() => { if (done) doneRef.current?.focus(); }, [done]);
  const act: Act = async (work, text, id) => {
    setDone(null);
    setStopped(null);
    try {
      onChange((await work()).week);
      setDone(text);
      return null;
    } catch (e) {
      const why = checksErrorText(e);
      if (id) setStopped({ id, text: why });
      onStale();   // show how things stand now, whatever stopped it
      return why;
    }
  };
  // A question says what stopped it itself, unless someone else just took it off this list.
  const gone = stopped && !w.questions.some((q) => q.id === stopped.id) ? stopped.text : null;
  const full = w.questions.length >= MAX_QUESTIONS;
  return (
    <>
      <Section id="wc-week" title={`Week ${w.week}: ${w.title}`}>
        {done && <p ref={doneRef} tabIndex={-1} className="notice-ok" role="status">{done}</p>}
        {gone && <p className="error" role="alert">{gone}</p>}
        <Standing w={w} act={act} />
      </Section>
      <Section id="wc-questions" title="Questions" count={w.questions.length}
        hint={editor
          ? `${w.shown ? "Members see a change as soon as you save it." : "Members see these once you approve the week."} Anyone who already did this week stays done, and their past answers keep the words they were asked.`
          : `${w.shown ? "Members see these now." : "Members see these once you approve the week."} To have one changed, ask someone with the Weekly checks role.`}>
        {w.questions.length === 0 && <p className="empty">No questions yet.</p>}
        <ol className="wc-list">
          {w.questions.map((q, i) => <li key={q.id}><QuestionRow q={q} place={i + 1} w={w} editor={editor} act={act} /></li>)}
        </ol>
        {!editor ? null : adding
          ? <QuestionForm title={`New question for Week ${w.week}`} onCancel={() => setAdding(false)}
              onSave={async (draft) => {
                const bad = await act(() => addQuestion(w.week, draft), `Question added to Week ${w.week}.`);
                if (!bad) setAdding(false);
                return bad;
              }} />
          : full ? <p className="hint">A week can have {MAX_QUESTIONS} questions at most.</p>
          : <button type="button" className="btn-line" onClick={() => setAdding(true)}>Add a question</button>}
      </Section>
      {editor && w.removed.length > 0 && (
        <Section id="wc-removed" title="Removed questions" count={w.removed.length} hint="Members don't see these. Nothing is deleted, so you can put one back.">
          <ul className="wc-list">
            {w.removed.map((q) => <li key={q.id}><Removed q={q} week={w.week} act={act} /></li>)}
          </ul>
        </Section>
      )}
    </>
  );
}

/** Whether members see the week and who approved it, with the one or two things to do about it. */
function Standing({ w, act }: { w: StaffWeek; act: Act }) {
  const [ask, setAsk] = useState(false);
  const { busy, err, run } = useRun();
  const by = w.approvedBy ? ` by ${w.approvedBy}` : "";
  const when = w.approvedAt ? etTime(w.approvedAt) : "";
  const current = w.shown && w.approvedAt !== null && !w.changed;
  return (
    <>
      <p>
        <strong>{w.shown ? "Shown to members." : "Hidden from members."}</strong>{" "}
        {!w.approvedAt ? "Nobody has approved these questions yet."
          : w.changed ? <>The questions changed since they were approved{by} ({when}).</>
          : <>Approved{by}, {when}.</>}
      </p>
      {err && <p className="error" role="alert">{err}</p>}
      {ask ? (
        <Confirm text={`Members will stop seeing the Week ${w.week} check. Classes that have to do every check won't wait for this one. Scores already sent in are kept.`}
          yes="Hide this week" busy={busy} onNo={() => setAsk(false)}
          onYes={() => run(async () => {
            const bad = await act(() => hideWeek(w), `Week ${w.week} is hidden from members.`);
            if (!bad) setAsk(false);
            return bad;
          })} />
      ) : (
        <div className="search-row">
          {!current && w.questions.length > 0 && (
            <button type="button" className="btn-red" disabled={busy}
              onClick={() => run(() => act(() => approveWeek(w), w.shown ? `Week ${w.week} approved.` : `Week ${w.week} approved. Members can see it from its session date.`))}>
              {w.shown ? "Approve these questions" : "Approve and show to members"}
            </button>
          )}
          {w.shown && <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk(true)}>Hide from members</button>}
        </div>
      )}
    </>
  );
}

function useRun() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setErr(null);
    const bad = await work();
    setBusy(false);
    setErr(bad);
  };
  return { busy, err, run: (work: () => Promise<string | null>) => void run(work), clear: () => setErr(null) };
}

function Confirm({ text, yes, busy, onYes, onNo }: { text: string; yes: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="notice-plain" ref={ref} tabIndex={-1} role="group" aria-label={yes}>
      <p>{text}</p>
      <div className="search-row">
        <button type="button" className={yesClass(yes)} disabled={busy} onClick={onYes}>{busy ? "Saving…" : yes}</button>
        <button type="button" className="link-btn" onClick={onNo}>Cancel</button>
      </div>
    </div>
  );
}

/** A question the way staff read it: every choice, the right one marked, and why. */
function QuestionView({ q }: { q: Pick<StaffQuestion, "stem" | "choices" | "right" | "why"> }) {
  return (
    <>
      <p className="q-stem wc-text">{q.stem}</p>
      <ul className="wc-choices">
        {q.choices.map((c) => (
          <li key={c.key} className={c.key === q.right ? "wc-right" : undefined}>
            <span className="wc-key">{c.key}.</span> <span>{c.text}</span>
            {c.key === q.right && <span className="tag">Right answer</span>}
          </li>
        ))}
      </ul>
      <p className="wc-text"><strong>Why:</strong> {q.why ?? "Not written yet."}</p>
    </>
  );
}

function Changed({ q }: { q: StaffQuestion }) {
  if (!q.changedAt) return null;
  return <p className="row-meta">Last changed{q.changedBy ? ` by ${q.changedBy}` : ""}, {etTime(q.changedAt)}</p>;
}

function QuestionRow({ q, place, w, editor, act }: { q: StaffQuestion; place: number; w: StaffWeek; editor: boolean; act: Act }) {
  const [mode, setMode] = useState<"read" | "edit" | "remove">("read");
  const { busy, err, run, clear } = useRun();
  const name = `question ${place}`;
  if (mode === "edit") {
    return (
      <QuestionForm title={`Edit ${name}`} start={q} onCancel={() => setMode("read")}
        onSave={async (draft) => {
          const bad = await act(() => saveQuestion(q, draft), `Question ${place} saved.`, q.id);
          if (!bad) setMode("read");
          return bad;
        }} />
    );
  }
  return (
    <>
      <h3 className="wc-num">Question {place}</h3>
      <QuestionView q={q} />
      <Changed q={q} />
      {err && <p className="error" role="alert">{err}</p>}
      {!editor ? null : mode === "remove" ? (
        <Confirm text={`Take ${name} out of Week ${w.week}? Past scores don't change, and you can put it back later.`} yes="Remove it" busy={busy}
          onNo={() => { setMode("read"); clear(); }}
          onYes={() => run(() => act(() => turnQuestion(q, "remove"), `Question ${place} removed from Week ${w.week}.`, q.id))} />
      ) : (
        <div className="search-row">
          <button type="button" className="btn-line" onClick={() => { clear(); setMode("edit"); }}>Edit<span className="sr-only"> {name}</span></button>
          <button type="button" className="btn-line" onClick={() => { clear(); setMode("remove"); }}>Remove<span className="sr-only"> {name}</span></button>
        </div>
      )}
    </>
  );
}

function Removed({ q, week, act }: { q: StaffQuestion; week: number; act: Act }) {
  const { busy, err, run } = useRun();
  return (
    <>
      <QuestionView q={q} />
      <Changed q={q} />
      {err && <p className="error" role="alert">{err}</p>}
      <button type="button" className="btn-line" disabled={busy} onClick={() => run(() => act(() => turnQuestion(q, "restore"), `Question put back in Week ${week}.`))}>
        Put back<span className="sr-only">: {q.stem}</span>
      </button>
    </>
  );
}

const TYPES = [["mc", "Multiple choice"], ["tf", "True or false"]] as const;

function QuestionForm({ title, start, onSave, onCancel }: { title: string; start?: StaffQuestion; onSave: (d: QuestionDraft) => Promise<string | null>; onCancel: () => void }) {
  const id = useId();
  const [opened] = useState(start?.version);
  const [type, setType] = useState<"mc" | "tf">(start?.type ?? "mc");
  const [stem, setStem] = useState(start?.stem ?? "");
  const [choices, setChoices] = useState<string[]>(() => LETTERS.map((k) => (start?.type === "mc" ? start.choices.find((c) => c.key === k)?.text : undefined) ?? ""));
  const [right, setRight] = useState<CheckChoiceKey | "">(start?.right ?? "");
  const [why, setWhy] = useState(start?.why ?? "");
  const [problems, setProblems] = useState<Partial<Record<DraftField, string>>>({});
  const { busy, err, run } = useRun();
  const headRef = useRef<HTMLHeadingElement>(null);
  const errRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { headRef.current?.focus(); }, []);
  const count = Object.keys(problems).length;
  useEffect(() => { if (count) errRef.current?.focus(); }, [problems, count]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const d = tidy({ type, stem, choices, right: right as CheckChoiceKey, why });
    const found = problemsIn(d);
    setProblems(found);
    if (Object.keys(found).length === 0) run(() => onSave(d));
  };
  const said = (f: DraftField) => (problems[f] ? <p id={`${id}-${f}-e`} className="field-error">{problems[f]}</p> : null);
  const bad = (f: DraftField) => (problems[f] ? { "aria-invalid": true, "aria-describedby": `${id}-${f}-e` } as const : {});
  const rightBox = (k: CheckChoiceKey, label: string) => (
    <label className="answer wc-pick"><input type="radio" name={`${id}-right`} checked={right === k} onChange={() => setRight(k)} /> <span>{label}</span></label>
  );
  return (
    <form className="wc-form stack" onSubmit={submit} noValidate>
      <h3 ref={headRef} tabIndex={-1}>{title}</h3>
      {count > 0 && <p ref={errRef} tabIndex={-1} className="error" role="alert">{count === 1 ? "One thing needs fixing" : `${count} things need fixing`} before this can be saved. See below.</p>}
      <fieldset className="field">
        <legend>Kind of question</legend>
        <div className="wc-row">
          {TYPES.map(([k, label]) => (
            <label key={k} className="answer wc-pick"><input type="radio" name={`${id}-type`} checked={type === k} onChange={() => { setType(k); if (k === "tf" && right !== "A" && right !== "B") setRight(""); }} /> <span>{label}</span></label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-stem`}>{type === "tf" ? "Statement" : "Question"}</label>
        <textarea id={`${id}-stem`} rows={3} maxLength={STEM_MAX} value={stem} onChange={(e) => setStem(e.target.value)} {...bad("stem")} />
        {said("stem")}
      </div>
      {type === "tf" ? (
        <fieldset className="field" {...(problems.right ? { "aria-describedby": `${id}-right-e` } : {})}>
          <legend>Right answer</legend>
          <div className="wc-row">{rightBox("A", "True")}{rightBox("B", "False")}</div>
          {said("right")}
        </fieldset>
      ) : (
        <fieldset className="field" {...(problems.choices || problems.right ? { "aria-describedby": [problems.choices && `${id}-choices-e`, problems.right && `${id}-right-e`].filter(Boolean).join(" ") } : {})}>
          <legend>Choices</legend>
          <p className="hint">Write two to four, and pick the right one.</p>
          {LETTERS.map((k, i) => (
            <div key={k} className="wc-choice">
              <label htmlFor={`${id}-${k}`}>{k}{i > 1 && <span className="hint-inline"> (optional)</span>}</label>
              <input id={`${id}-${k}`} type="text" maxLength={CHOICE_MAX} value={choices[i]} onChange={(e) => setChoices((x) => x.map((v, n) => (n === i ? e.target.value : v)))} />
              <label className="answer wc-pick"><input type="radio" name={`${id}-right`} checked={right === k} onChange={() => setRight(k)} /> <span>Right<span className="sr-only"> answer is {k}</span></span></label>
            </div>
          ))}
          {said("choices")}
          {said("right")}
        </fieldset>
      )}
      <div className="field">
        <label htmlFor={`${id}-why`}>Why it&rsquo;s right</label>
        <p className="hint" id={`${id}-why-h`}>Members read this after they answer.</p>
        <textarea id={`${id}-why`} rows={3} maxLength={WHY_MAX} value={why} onChange={(e) => setWhy(e.target.value)} {...(problems.why ? { "aria-invalid": true, "aria-describedby": `${id}-why-h ${id}-why-e` } : { "aria-describedby": `${id}-why-h` })} />
        {said("why")}
      </div>
      {start && opened !== start.version && (
        <div className="notice-plain">
          <p><strong>How it reads now.</strong> Someone else changed this question. Saving puts your version in its place.</p>
          <QuestionView q={start} />
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="search-row">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save question"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// ── scores ───────────────────────────────────────────────────────────────────

function Scores({ cohort }: { cohort: string | null }) {
  const id = useId();
  const { data: d, err, retry } = useData(() => getScores(cohort), `weekly-scores:${cohort ?? ""}`, { text: checksErrorText });
  if (err) return <LoadError err={err} retry={retry} />;
  if (!d) return <p className="empty">Loading…</p>;
  if (d.classes.length === 0) return <p className="notice-plain">There are no classes you can see yet.</p>;
  return (
    <>
      <div className="field wc-class">
        <label htmlFor={id}>Class</label>
        <select id={id} value={d.picked?.id ?? ""} onChange={(e) => { if (e.target.value) navigate(`/weekly-checks?tab=scores&cohort=${encodeURIComponent(e.target.value)}`); }}>
          {!d.picked && <option value="">Choose a class</option>}
          {d.classes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status ? ` (${c.status.toLowerCase()})` : ""}</option>)}
        </select>
      </div>
      {d.picked && <ClassTable key={d.picked.id} c={d.picked} asOf={d.asOf} />}
    </>
  );
}

/** "Jan 6": every column of the table has one, so no year. */
const dayMonth = (ymd: string | null) => (ymd ? new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");
const rightOf = (m: { right: number; total: number }) => `${m.right} of ${m.total}`;

function ClassTable({ c, asOf }: { c: ClassScores; asOf: string | null }) {
  const [open, setOpen] = useState<{ p: ScorePerson; week: number; from: HTMLElement } | null>(null);
  // A hidden week is worth a column only when someone did it.
  const weeks = c.weeks.filter((w) => w.shown || c.people.some((p) => p.marks.some((m) => m.week === w.week)));
  const offered = c.weeks.filter((w) => w.shown);
  const others = c.people.filter((p) => !p.own);
  const doneOf = (p: ScorePerson) => p.marks.filter((m) => offered.some((w) => w.week === m.week)).length;
  const finished = others.filter((p) => offered.length > 0 && doneOf(p) === offered.length).length;
  const today = todayEt();
  const close = () => { open?.from.focus(); setOpen(null); };
  return (
    <>
      <Section id="wc-class" title={c.name}>
        <dl className="facts">
          <div><dt>People</dt><dd>{c.people.length}</dd></div>
          <div><dt>Did every check</dt><dd>{finished} of {others.length}</dd></div>
          <div><dt>Needed to finish the course</dt><dd>{c.required ? "Yes" : "No"}</dd></div>
        </dl>
        <p className="hint">
          {c.required ? "Certificates in this class wait until every check is done, with any score." : "Certificates in this class don't wait for these checks."}{" "}
          These are course quizzes, not assessments.{asOf && <> Updated {timeOfDay(asOf)}.</>}
        </p>
      </Section>
      <Section id="wc-scores" title="Scores" hint="How many were right on the latest try. Open a score to see the answers. After a try, members see the right answers, so a second try is usually higher.">
        {c.people.length === 0 ? <p className="empty">No one enrolled yet.</p> : weeks.length === 0 ? <p className="empty">No week is shown to members yet.</p> : (
          <table className="dtable wc-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                {weeks.map((w) => <th key={w.week} scope="col">Week {w.week}{!w.shown && " (hidden)"}</th>)}
                <th scope="col">Done</th>
              </tr>
            </thead>
            <tbody>
              {c.people.map((p) => (
                <tr key={p.enrollmentId}>
                  <th scope="row" data-label="Name">{p.own ? p.name : <PersonLink id={p.personId} name={p.name} />}</th>
                  {p.own ? <td colSpan={weeks.length + 1} className="muted wc-own">This is your own record. Another staff member can see these scores.</td> : (
                    <>
                      {weeks.map((w) => {
                        const m = p.marks.find((x) => x.week === w.week);
                        const later = !!w.opensOn && w.opensOn > today;
                        return (
                          <td key={w.week} data-label={`Week ${w.week}`}>
                            {m ? <Score m={m} name={p.name} pressed={open?.p.enrollmentId === p.enrollmentId && open.week === w.week} onOpen={(from) => setOpen({ p, week: w.week, from })} />
                              : <span className="muted">{later ? <>Opens {dayMonth(w.opensOn)}</> : "Not done"}</span>}
                          </td>
                        );
                      })}
                      <td data-label="Done">{doneOf(p)} of {offered.length}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" data-label="">Class</th>
                {weeks.map((w) => {
                  const s = weekSummary(others, w.week);
                  return (
                    <td key={w.week} data-label={`Week ${w.week}`}>
                      <span>{s.done} of {others.length} done</span>
                      {s.firstTryPercent !== null && <span className="wc-sub">{s.firstTryPercent}% right on first tries</span>}
                    </td>
                  );
                })}
                <td data-label="Did every check">{finished} of {others.length}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </Section>
      {open && <Answers key={`${open.p.enrollmentId}:${open.week}`} p={open.p} week={open.week} title={c.weeks.find((w) => w.week === open.week)?.title ?? ""} onClose={close} />}
    </>
  );
}

function Score({ m, name, pressed, onOpen }: { m: Mark; name: string; pressed: boolean; onOpen: (from: HTMLElement) => void }) {
  return (
    <>
      <button type="button" className="link-btn wc-score" aria-expanded={pressed} onClick={(e) => onOpen(e.currentTarget)}>
        <span className="sr-only">{name}, week {m.week}: </span>{rightOf(m.last)}
      </button>
      {m.tries > 1 && <span className="wc-sub">{m.tries} tries, first {rightOf(m.first)}</span>}
    </>
  );
}

function Answers({ p, week, title, onClose }: { p: ScorePerson; week: number; title: string; onClose: () => void }) {
  const { data: d, err, retry } = useData(() => getTries(p.enrollmentId, week), `tries:${p.enrollmentId}:${week}`, { text: checksErrorText });
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView({ block: "start" }); }, []);
  let body: ReactNode = <p className="empty">Loading…</p>;
  if (err) body = <LoadError err={err} retry={retry} />;
  else if (d) body = d.tries.length === 0 ? <p className="empty">No tries yet.</p> : d.tries.map((t, i) => <Try key={i} t={t} n={d.tries.length - i} only={d.tries.length === 1} open={i === 0} />);
  return (
    <section className="panel" aria-labelledby="wc-answers">
      <div className="panel-head">
        <h2 id="wc-answers" ref={ref} tabIndex={-1}>{p.name}, Week {week}</h2>
        <button type="button" className="link-btn" onClick={onClose}>Close<span className="sr-only"> these answers</span></button>
      </div>
      <p className="hint">{title}. Each try shows the questions as they read that day.</p>
      {body}
    </section>
  );
}

const textOf = (q: CheckReview, key: CheckChoiceKey | null) => {
  const c = q.choices.find((x) => x.key === key);
  return c ? `${c.key}. ${c.text}` : "No answer";
};

function Try({ t, n, only, open }: { t: CheckTry; n: number; only: boolean; open: boolean }) {
  return (
    <details className="wc-try" open={open}>
      <summary><strong>{only ? "" : `Try ${n}: `}{t.right} of {t.total} right</strong>{t.at && <span className="row-meta"> {etTime(t.at)}</span>}</summary>
      <ol className="review">
        {t.review.map((q) => (
          <li key={q.n}>
            <p className="q-stem">{q.stem}</p>
            <p><strong>Answered:</strong> {textOf(q, q.yours)} <span className={q.correct ? "tag" : "tag tag-miss"}>{q.correct ? "Right" : "Not right"}</span></p>
            {!q.correct && <p><strong>Right answer:</strong> {textOf(q, q.right)}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}
