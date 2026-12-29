import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { Icon } from "../components/Icon";
import { PageTabs } from "../components/PageTabs";
import { monthDay } from "../lib/format";
import { navigate, onLink, onLinkUp, type ModuleView } from "../lib/router";
import { slidesOpen } from "../lib/slides-seen";
import { canDoNow, nextModule, savedTry, signLeft } from "../lib/training-next";
import type { QuizAnswers, QuizQuestion, ReviewItem, TrainingCard, TrainingModule, TrainingTry } from "../lib/training-types";
import { memberApi, trainingError } from "./api";
import { LessonView } from "./Lesson";
import { keepSlidesSeen, slidesSeen } from "./slides-kept";
import { ModuleBook, SlideNotes, WithBook, type Book } from "./Workbook";
import { Message, longDay, useAction, useMemberRead } from "./parts";

/** "Tuesday, December 22 at 3:00 PM ET". */
export function whenEt(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const time = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return `${longDay(day)} at ${time} ET`;
}
const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : null);

function stateText(m: TrainingCard): string {
  if (m.state === "done") return "Done";
  if (m.state === "locked") return m.lockedBy !== null ? `Opens after Module ${m.lockedBy}` : "Not open yet";
  if (m.state === "waiting") return "Your trainer is marking your written answers";
  if (signLeft(m)) return "Passed. Sign the acknowledgment to finish";
  if (m.retakeAt) return `You can take the quiz again ${whenEt(m.retakeAt)}`;
  return m.lastTry ? "Try the quiz again" : "Start here";
}

const passMarkText = (m: TrainingCard) => (m.passMark >= 100 ? "Every answer must be right to pass" : `Pass mark ${m.passMark}%`);

const sizeUp = (m: TrainingCard) => [m.questions ? `${m.questions} questions` : null, m.minutes ? `about ${m.minutes} minutes` : null].filter(Boolean).join(", ");

/**
 * Training: every module, in order, and where the handler stands in each. A module is one path: its slides, then its quiz, then signing.
 * drafts: the 3D dog's draft lessons can be seen here (worker/dog-lessons.ts), so they get a tab too.
 * book: they can write in the lessons here (worker/workbook.ts).
 */
export function TrainingPage({ n, view, drafts, book, onEnd }: { n?: number; view?: ModuleView; drafts: boolean; book: boolean; onEnd: (why: string) => void }) {
  return n === undefined ? <ModuleList drafts={drafts} onEnd={onEnd} /> : <ModulePage key={n} n={n} view={view} book={book} onEnd={onEnd} />;
}

/** Training's tabs, for a dog handler. The 3D dog has one only where its drafts can be seen. */
export function TrainingTabs({ on, drafts }: { on: "modules" | "one" | "dog"; drafts: boolean }) {
  return (
    <PageTabs label="Training lessons" tabs={[
      { href: "/member/training", label: "Modules", on: on === "modules" },
      { href: "/member/one-on-one", label: "One-on-one", on: on === "one" },
      ...(drafts ? [{ href: "/member/dog-lessons", label: "3D dog (draft)", on: on === "dog" }] : []),
    ]} />
  );
}

function Problem({ problem, retry, what }: { problem: "off" | "down" | null; retry: () => void; what: string }) {
  if (problem === "off") return <p className="notice-plain">Your account is ready. Your training will show here soon.</p>;
  if (problem === "down") return <p className="error" role="alert">We can&rsquo;t show {what} right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  return null;
}

/** The one thing to do next, in the black box. */
function NextForYou({ m }: { m: TrainingCard }) {
  const t = m.lastTry?.status === "not-passed" ? m.lastTry : null;
  return (
    <section className="coming" aria-labelledby="next-h">
      <h2 id="next-h">Next for you</h2>
      <p className="coming-what">Module {m.number}: {m.title}</p>
      <p>{stateText(m)}{canDoNow(m) && !signLeft(m) && sizeUp(m) ? ` · ${sizeUp(m)}` : ""}</p>
      {t && canDoNow(m) && <p className="coming-small">Last try: {t.points} of {t.possible} points, {t.needed} needed.</p>}
      <a className="btn-red" href={`/member/training/${m.number}`} onClick={onLink}><Icon name="malinois" />Open Module {m.number}</a>
    </section>
  );
}

function ModuleList({ drafts, onEnd }: { drafts: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.training, onEnd);
  const t = r.data;
  const done = t?.modules.filter((m) => m.state === "done").length ?? 0;
  const next = t ? nextModule(t.modules) : null;
  return (
    <>
      <h1>Training lessons</h1>
      {t?.handler && <TrainingTabs on="modules" drafts={drafts} />}
      {!t && !r.problem && <p className="empty">Loading…</p>}
      <Problem problem={r.problem} retry={r.retry} what="your training" />
      {t && !t.handler && (
        <p className="notice-plain">Handler training opens once you&rsquo;re matched with a service dog. Someone from WCF will let you know when it&rsquo;s time.</p>
      )}
      {t?.handler && t.modules.length === 0 && <p className="notice-plain">Your modules aren&rsquo;t ready yet. They&rsquo;ll show here soon.</p>}
      {t?.handler && t.modules.length > 0 && (
        <>
          {next && <NextForYou m={next} />}
          {done === t.modules.length && <p className="notice-ok">You&rsquo;ve finished every module. Open any of them to go over it again.</p>}
          <section className="panel" aria-labelledby="mods-h">
            <div className="panel-head">
              <h2 id="mods-h">All modules</h2>
              <span className="progress">{done} of {t.modules.length} done</span>
            </div>
            <p>Module 0 is about safety and comes first. Each one has a lesson, then a short quiz to check what you learned.</p>
            <ol className="mods train-mods">
              {t.modules.map((m) => (
                <li key={m.number} className={`mod mod-${m.state}${m === next && canDoNow(m) ? " mod-now" : ""}`}>
                  <span className="mod-mark" aria-hidden="true">{m.state === "done" ? "✓" : m.state === "locked" ? <Icon name="lock" size={18} /> : ""}</span>
                  <span className="mod-num">Module {m.number}</span>
                  <span className="mod-title">
                    {m.state === "locked" ? m.title : <a className="go" href={`/member/training/${m.number}`} onClick={onLink}>{m.title}</a>}
                  </span>
                  <span className="mod-state">{stateText(m)}</span>
                </li>
              ))}
            </ol>
            {t.packet && (
              <p className="packet">
                <a className="go" href={`/api/member/training/0/file/${t.packet.f}`} download>Download the full packet</a>
                <span className="row-meta">PDF, {size(t.packet.bytes)}. Every module in one file, with the quiz questions but not the answers.</span>
              </p>
            )}
          </section>
          <p className="hint after">Questions about the material? Ask your trainer, or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </>
      )}
    </>
  );
}

interface PathStep { view: ModuleView; name: string; state: string; open: boolean }

/** The parts of a module in order, under its title. One that isn't open yet has a lock, and says what opens it. */
function ModulePath({ n, on, steps }: { n: number; on: ModuleView; steps: PathStep[] }) {
  return (
    <nav className="mod-path" aria-label={`Module ${n}`}>
      <ol>
        {steps.map((s, i) => {
          const text = <><b>{i + 1}. {s.name}</b><span className="tab-state">{!s.open && <Icon name="lock" size={14} />}{s.state}</span></>;
          return (
            <li key={s.view}>
              {s.open ? <a href={`/member/training/${n}?tab=${s.view}`} onClick={onLink} aria-current={on === s.view ? "step" : undefined}>{text}</a> : <span className="mod-path-off">{text}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function quizState(d: TrainingModule): string {
  const m = d.module;
  if (m.passed) return "Passed";
  if (m.state === "waiting") return "Being marked";
  if (m.retakeAt) return `Again ${monthDay(dayOf(m.retakeAt)!)}`;
  if (m.lastTry) return "Try again";
  return m.questions ? `${m.questions} questions` : "Not ready";
}

/** Opens another part of the module and moves to its heading: the button that was pressed is gone with the part it was in. */
function goTo(n: number, view: ModuleView) {
  navigate(`/member/training/${n}?tab=${view}`);
  requestAnimationFrame(() => document.getElementById(`${view}-h`)?.focus({ preventScroll: true }));
}

function ModulePage({ n, view, book, onEnd }: { n: number; view?: ModuleView; book: boolean; onEnd: (why: string) => void }) {
  const get = useCallback(() => memberApi.trainingModule(n), [n]);
  const r = useMemberRead(get, onEnd);
  const [result, setResult] = useState<TrainingTry | null>(null);
  // Picked once, so signing or passing doesn't move them to another part.
  const first = useRef<ModuleView | null>(null);
  const d = r.data;
  const m = d?.module;
  const signs = !!d && (d.module.ackNeeded || !!d.ack || !!d.ackSignedOn);
  const [seen, setSeen] = useState(() => slidesSeen(n));
  const onSeen = useCallback((count: number) => setSeen((x) => Math.max(x, count)), []);
  const slides = d?.lesson?.steps.length ?? 0;
  // Once a quiz was sent, the slides are done: they can look at any of them, and another try doesn't start with all of them again.
  const sent = !!m && !!d && (m.passed || m.state === "waiting" || d.tries.length > 0);
  const quizOpen = sent || seen >= slides;
  const signOpen = !!m && !!d && (m.passed || !!d.ackSignedOn || m.questions === 0);
  useEffect(() => { if (slides) keepSlidesSeen(n, sent ? 0 : Math.min(seen, slides)); }, [n, sent, seen, slides]);
  if (d && !first.current) first.current = signs && signLeft(d.module) ? "sign" : "lesson";
  const asked = view ?? first.current ?? "lesson";
  const on = (asked === "sign" && !(signs && signOpen)) || (asked === "quiz" && !quizOpen) ? "lesson" : asked;
  const reading = (b: Book | null) => !d || !m ? null : (
    <>
      {d.lesson ? (
        <LessonView lesson={d.lesson} href={`/member/training/${n}`} open={slidesOpen(slides, seen, sent)} onSeen={onSeen} onQuiz={m.passed ? undefined : () => goTo(n, "quiz")}
          under={b ? (slide) => <SlideNotes key={slide.n} book={b} slide={slide} /> : undefined} after={<Reading d={d} n={n} />} />
      ) : (
        <>
          <Reading d={d} n={n} />
          {!m.passed && <button type="button" className="btn-red" onClick={() => goTo(n, "quiz")}>Go to the quiz</button>}
        </>
      )}
      {b && <ModuleBook book={b} lesson={d.lesson !== null} />}
    </>
  );
  return (
    <>
      <h1>Module {n}</h1>
      {!d && !r.problem && <p className="empty">Loading…</p>}
      <Problem problem={r.problem} retry={r.retry} what="this module" />
      {d && m && (
        <>
          <p className="lede">{m.title}</p>
          {m.summary && (!d.lesson || m.state === "locked") && <p className="wrap">{m.summary}</p>}
          {m.state === "locked" ? (
            <p className="notice-plain">This module opens once you finish Module {m.lockedBy ?? 0}. Your trainer can also open it for you.</p>
          ) : (
            <>
              <ModulePath n={n} on={on} steps={[
                { view: "lesson", name: d.lesson ? "Slides" : "Reading", open: true, state: !d.lesson ? (d.files.length ? "To read" : "Not ready") : quizOpen ? "All seen" : `${slidesOpen(slides, seen, false)} of ${slides} seen` },
                { view: "quiz", name: "Quiz", open: quizOpen, state: quizOpen ? quizState(d) : "After the slides" },
                ...(signs ? [{ view: "sign" as const, name: "Sign", open: signOpen, state: d.ackSignedOn ? `Signed ${monthDay(d.ackSignedOn)}` : signOpen ? "Needed" : "After you pass" }] : []),
              ]} />
              {/* Every part stays on the page, so answers typed in the quiz are still there after another look at the slides. */}
              <div hidden={on !== "lesson"}>
                {book ? <WithBook n={n} onEnd={onEnd}>{(b) => reading(b)}</WithBook> : reading(null)}
              </div>
              {quizOpen && <div hidden={on !== "quiz"}>
                {result && <ResultBox t={result} onSign={signs && !d.ackSignedOn ? () => goTo(n, "sign") : undefined} />}
                {d.canTry && d.quiz ? (
                  <Quiz n={n} m={m} last={d.tries[0]} tries={d.tries.length} questions={d.quiz} onDone={(t) => { setResult(t); r.retry(); }} />
                ) : (
                  !result && <QuizStatus m={m} last={d.tries[0]} />
                )}
                {d.tries.length > 0 && <Tries tries={d.tries} />}
                {d.review && d.review.length > 0 && <Review items={d.review} />}
              </div>}
              {signs && signOpen && (
                <div hidden={on !== "sign"}>
                  {d.ack ? <Acknowledgment n={n} ack={d.ack} onSigned={r.retry} /> : (
                    <section className="panel" aria-labelledby="sign-h">
                      <div className="panel-head"><h2 id="sign-h" tabIndex={-1}>Acknowledgment</h2></div>
                      <p>{d.ackSignedOn ? `You signed the acknowledgment on ${longDay(d.ackSignedOn, true)}.` : "The acknowledgment for this module isn’t ready yet."}</p>
                      {m.state === "done" && <p><a className="btn-line" href="/member/training" onClick={onLinkUp}>See your next module</a></p>}
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/** What to go over before another try. */
function LastTry({ t }: { t: TrainingTry }) {
  return (
    <div className="last-try">
      <p><strong>Last try: {t.points} of {t.possible} points, {t.needed} needed.</strong> {t.toReview.length > 0 && "Before you try again, go over these again:"}</p>
      {t.toReview.length > 0 && <ul className="plain-list">{t.toReview.map((s) => <li key={s}>{s}</li>)}</ul>}
    </div>
  );
}

function size(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

function Reading({ d, n }: { d: TrainingModule; n: number }) {
  if (d.lesson && d.files.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="read-h">
      <div className="panel-head"><h2 id="read-h">{d.lesson ? "To print or keep" : "Reading"}</h2></div>
      {d.files.length === 0 ? (
        <p className="empty">Your trainer will share the reading for this module.</p>
      ) : (
        <>
          <p>{d.lesson ? "The same material as the slides, as files." : d.module.passed ? "Keep these for when you need them." : "Read these before you take the quiz."}</p>
          <ul className="rows">
            {d.files.map((f) => (
              <li key={f.f}>
                {f.kind === "PDF" ? (
                  <a className="go" href={`/api/member/training/${n}/file/${f.f}`} download>{f.name}<span className="sr-only">, PDF, downloads</span></a>
                ) : (
                  <a className="go" href={`/api/member/training/${n}/file/${f.f}`} target="_blank" rel="noopener">{f.name}<span className="sr-only">, picture, opens in a new tab</span></a>
                )}
                <span className="row-meta">{f.kind}, {size(f.bytes)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Acknowledgment({ n, ack, onSigned }: { n: number; ack: { text: string; version: string }; onSigned: () => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const a = useAction(trainingError);
  const sign = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      a.setMsg({ ok: false, text: "Type your full name to sign." });
      return;
    }
    void a.run(async () => {
      await memberApi.signAck(n, name, ack.version);
      onSigned();
    });
  };
  return (
    <section className="panel" aria-labelledby="sign-h">
      <div className="panel-head"><h2 id="sign-h" tabIndex={-1}>Acknowledgment</h2></div>
      <p>Read this, then type your name to sign it. {n === 0 ? "Module 1 opens once you pass the quiz and sign." : ""}</p>
      <div className="ack-text">{ack.text}</div>
      <form className="stack" onSubmit={sign} noValidate>
        <Message msg={a.msg} />
        <div className="field">
          <label htmlFor={id}>Your full name</label>
          <input id={id} type="text" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button type="submit" className="btn-red" disabled={a.busy}>Sign</button>
      </form>
    </section>
  );
}

function QuizStatus({ m, last }: { m: TrainingCard; last?: TrainingTry }) {
  let text: string;
  if (m.passed) text = "You passed this quiz. Your answers, with the right ones, are below.";
  else if (m.state === "waiting") text = "Your trainer is marking your written answers. Your result will show here.";
  else if (m.retakeAt) text = `You can take the quiz again ${whenEt(m.retakeAt)}.`;
  else if (m.questions === 0) text = "The quiz for this module isn't ready yet.";
  else text = "The quiz isn't open right now.";
  return (
    <section className="panel" aria-labelledby="quiz-h">
      <div className="panel-head"><h2 id="quiz-h" tabIndex={-1}>Quiz</h2></div>
      {m.retakeAt && last?.status === "not-passed" && <LastTry t={last} />}
      <p>{text}</p>
    </section>
  );
}

function Quiz({ n, m, last, tries, questions, onDone }: { n: number; m: TrainingCard; last?: TrainingTry; tries: number; questions: QuizQuestion[]; onDone: (t: TrainingTry) => void }) {
  const [answers, setAnswers] = useState<QuizAnswers>({});
  const [missing, setMissing] = useState<number[]>([]);
  const [started, setStarted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const a = useAction(trainingError);
  const total = questions.reduce((s, q) => s + q.points, 0);
  // The button they pressed is gone once the questions show, so move to them.
  useEffect(() => { if (started) form.current?.focus(); }, [started]);
  const set = (q: number, v: string) => {
    setAnswers((x) => ({ ...x, [q]: v }));
    setMissing((x) => x.filter((k) => k !== q));
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    const gaps = questions.filter((q) => !(answers[q.n] ?? "").trim()).map((q) => q.n);
    setMissing(gaps);
    if (gaps.length) {
      a.setMsg({ ok: false, text: `Answer every question before you send. ${gaps.length === 1 ? "One question still needs" : `${gaps.length} questions still need`} an answer: ${gaps.map((g) => `question ${g}`).join(", ")}.` });
      return;
    }
    void a.run(async () => {
      try {
        onDone((await memberApi.submitQuiz(n, answers)).try);
      } catch (e) {
        // The answers may have been saved and only the reply lost. If a new try is there, that is their result.
        const now = await memberApi.trainingModule(n).catch(() => null), saved = now ? savedTry(last, tries, now.tries) : null;
        if (!saved) throw e;
        onDone(saved);
      }
    });
  };
  return (
    <section className="panel" aria-labelledby="quiz-h">
      <div className="panel-head">
        <h2 id="quiz-h" tabIndex={-1}>Quiz</h2>
        <span className="progress">{questions.length} questions, {total} points</span>
      </div>
      {last?.status === "not-passed" && <LastTry t={last} />}
      <p>{passMarkText(m)}. {m.passMark < 100 ? `You need ${Math.ceil((total * m.passMark) / 100)} of ${total} points.` : ""} If you don&rsquo;t pass, you can try again a day later.</p>
      {questions.some((q) => q.type === "written") && <p className="hint">Your trainer marks the written answers, so those results take a little longer.</p>}
      {!started && (
        <>
          <p>Your answers are saved only when you send them, so finish it in one go.</p>
          <button type="button" className="btn-red" onClick={() => setStarted(true)}>Start the quiz</button>
        </>
      )}
      <form ref={form} tabIndex={-1} aria-labelledby="quiz-h" className="quiz-form" hidden={!started} onSubmit={send} noValidate>
        <ol className="quiz">
          {questions.map((q, i) => (
            <li key={q.n}>
              <Question q={q} index={i + 1} count={questions.length} value={answers[q.n] ?? ""} missing={missing.includes(q.n)} onChange={(v) => set(q.n, v)} />
            </li>
          ))}
        </ol>
        <Message msg={a.msg} />
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Sending…" : "Send my answers"}</button>
      </form>
    </section>
  );
}

/** One question: radio buttons for a choice, a text box for a written answer. Shared with the Resiliency knowledge checks. */
export function Question({ q, index, count, value, missing, onChange }: { q: QuizQuestion; index: number; count: number; value: string; missing: boolean; onChange: (v: string) => void }) {
  const id = useId();
  const head = (
    <>
      <span className="q-num">Question {index} of {count}{q.points > 1 ? `, ${q.points} points` : ""}</span>
      <span className="q-stem">{q.stem}</span>
    </>
  );
  if (q.type === "written") {
    return (
      <div className={`q${missing ? " q-missing" : ""}`}>
        <label htmlFor={id} className="q-head">{head}</label>
        <p className="hint" id={`${id}-h`}>In your own words. Up to 4,000 characters.{missing ? " This question needs an answer." : ""}</p>
        <textarea id={id} rows={5} maxLength={4000} value={value} aria-describedby={`${id}-h`} aria-invalid={missing || undefined} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  return (
    <fieldset className={`q${missing ? " q-missing" : ""}`} aria-describedby={missing ? `${id}-m` : undefined}>
      <legend className="q-head">{head}</legend>
      {missing && <p className="q-need" id={`${id}-m`}>This question needs an answer.</p>}
      <div className="choices">
        {q.choices.map((c) => (
          <label key={c.key} className={`answer${value === c.key ? " on" : ""}`}>
            <input type="radio" name={id} value={c.key} checked={value === c.key} onChange={() => onChange(c.key)} />
            <span><span className="choice-key">{c.key}.</span> {c.text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function tryLine(t: TrainingTry): string {
  const pts = `${t.points} of ${t.possible} points`;
  if (t.status === "passed") return pts;
  if (t.status === "to-mark") return `${pts} so far, before the written answers`;
  return `${pts}, ${t.needed} needed`;
}

/** What just happened, read out and moved to. */
function ResultBox({ t, onSign }: { t: TrainingTry; onSign?: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus(); }, [t]);
  return (
    <section ref={ref} tabIndex={-1} className={`result result-${t.status}`} aria-labelledby="result-h" role="status">
      <h2 id="result-h">{t.status === "passed" ? "You passed" : t.status === "to-mark" ? "Answers sent" : "Not passed this time"}</h2>
      {t.status === "passed" && (
        <p>
          You got {t.points} of {t.possible} points.{" "}
          {onSign ? "Sign the acknowledgment to finish the module." : "The right answers are below."}
        </p>
      )}
      {t.status === "passed" && onSign && <button type="button" className="btn-red" onClick={onSign}>Go to Sign</button>}
      {t.status === "to-mark" && (
        <p>Your trainer will mark your written answers. So far you have {t.points} of {t.possible} points from the other questions, and you need {t.needed}. Your result will show on this page.</p>
      )}
      {t.status === "not-passed" && (
        <>
          <p>You can try again in a day.</p>
          <LastTry t={t} />
        </>
      )}
    </section>
  );
}

function Tries({ tries }: { tries: TrainingTry[] }) {
  return (
    <section className="panel" aria-labelledby="tries-h">
      <div className="panel-head"><h2 id="tries-h">Your tries</h2><span className="progress">{tries.length === 5 ? "Latest 5" : tries.length}</span></div>
      <ul className="rows">
        {tries.map((t, i) => (
          <li key={`${t.at}-${i}`}>
            <span className="tag">{t.status === "passed" ? "Passed" : t.status === "to-mark" ? "Marking" : "Not passed"}</span>
            <span>{tryLine(t)}</span>
            <span className="row-meta">{longDay(dayOf(t.at))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function choiceText(item: ReviewItem, key: string | null): string {
  if (!key) return "No answer";
  const c = item.choices.find((x) => x.key === key);
  return c ? `${key}. ${c.text}` : key;
}

function Review({ items }: { items: ReviewItem[] }) {
  return (
    <section className="panel" aria-labelledby="review-h">
      <div className="panel-head"><h2 id="review-h">Answers</h2></div>
      <p className="hint">From the try you passed, with the right answers.</p>
      <ol className="review">
        {items.map((it) => (
          <li key={it.n}>
            <p className="q-stem">{it.stem}</p>
            {it.type === "written" ? (
              <>
                <p><strong>Your answer:</strong> <span className="wrap pre">{it.yours ?? "No answer"}</span></p>
                <p><strong>Points:</strong> {it.got ?? 0} of {it.points}</p>
              </>
            ) : (
              <>
                <p><strong>Your answer:</strong> {choiceText(it, it.yours)} <span className={it.correct ? "tag" : "tag tag-miss"}>{it.correct ? "Right" : "Not right"}</span></p>
                {!it.correct && <p><strong>Right answer:</strong> {choiceText(it, it.right)}</p>}
                {it.explanation && <p className="hint">{it.explanation}</p>}
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
