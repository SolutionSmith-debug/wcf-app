import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { onLink } from "../lib/router";
import type { QuizAnswers, QuizQuestion, ReviewItem, TrainingCard, TrainingModule, TrainingTry } from "../lib/training-types";
import { memberApi, memberError } from "./api";
import { LessonView } from "./Lesson";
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
  if (m.passed && m.ackNeeded && !m.ackSigned) return "Passed. Sign the acknowledgment to finish";
  if (m.retakeAt) return `You can take the quiz again ${whenEt(m.retakeAt)}`;
  return m.lastTry ? "Ready for another try" : "Ready to start";
}

const passMarkText = (m: TrainingCard) => (m.passMark >= 100 ? "Every answer must be right to pass" : `Pass mark ${m.passMark}%`);

/** Training: every module, in order, and where the handler stands in each. */
export function TrainingPage({ n, onEnd }: { n?: number; onEnd: (why: string) => void }) {
  return n === undefined ? <ModuleList onEnd={onEnd} /> : <ModulePage key={n} n={n} onEnd={onEnd} />;
}

function Problem({ problem, retry, what }: { problem: "off" | "down" | null; retry: () => void; what: string }) {
  if (problem === "off") return <p className="notice-plain">Your account is ready. Your training will show here soon.</p>;
  if (problem === "down") return <p className="error" role="alert">We can&rsquo;t show {what} right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  return null;
}

function ModuleList({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.training, onEnd);
  const t = r.data;
  const done = t?.modules.filter((m) => m.state === "done").length ?? 0;
  return (
    <>
      <h1>Training</h1>
      {!t && !r.problem && <p className="empty">Loading…</p>}
      <Problem problem={r.problem} retry={r.retry} what="your training" />
      {t && !t.handler && (
        <p className="notice-plain">Handler training opens once you&rsquo;re matched with a service dog. Someone from WCF will let you know when it&rsquo;s time.</p>
      )}
      {t?.handler && t.modules.length === 0 && <p className="notice-plain">Your modules aren&rsquo;t ready yet. They&rsquo;ll show here soon.</p>}
      {t?.handler && t.modules.length > 0 && (
        <>
          <p>Work through the modules in order. Module 0 is about safety and always comes first. Each module has a lesson to go through, then a short quiz to check what you learned.</p>
          <section className="panel" aria-labelledby="mods-h">
            <div className="panel-head">
              <h2 id="mods-h">Modules</h2>
              <span className="progress">{done} of {t.modules.length} done</span>
            </div>
            <ol className="mods">
              {t.modules.map((m) => (
                <li key={m.number} className={`mod mod-${m.state}`}>
                  <span className="mod-mark" aria-hidden="true">{m.state === "done" ? "✓" : ""}</span>
                  <span className="mod-num">Module {m.number}</span>
                  <span className="mod-title">
                    {m.state === "locked" ? m.title : <a href={`/member/training/${m.number}`} onClick={onLink}>{m.title}</a>}
                  </span>
                  <span className="mod-state">{stateText(m)}</span>
                  <span className="mod-meta">
                    {[m.questions ? `${m.questions} questions` : null, m.minutes ? `about ${m.minutes} minutes` : null].filter(Boolean).join(", ")}
                  </span>
                </li>
              ))}
            </ol>
          </section>
          {t.packet && (
            <section className="panel" aria-labelledby="packet-h">
              <div className="panel-head"><h2 id="packet-h">Everything in one file</h2></div>
              <p>All the modules in one PDF, to print or read offline. It also has the quiz questions, without the answers.</p>
              <p className="packet">
                <a className="btn-line" href={`/api/member/training/0/file/${t.packet.f}`} download>Download the full packet</a>
                <span className="row-meta">PDF, {size(t.packet.bytes)}</span>
              </p>
            </section>
          )}
          <p className="hint after">Questions about the material? Ask your trainer, or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </>
      )}
    </>
  );
}

function ModulePage({ n, onEnd }: { n: number; onEnd: (why: string) => void }) {
  const get = useCallback(() => memberApi.trainingModule(n), [n]);
  const r = useMemberRead(get, onEnd);
  const [result, setResult] = useState<TrainingTry | null>(null);
  const d = r.data;
  const m = d?.module;
  return (
    <>
      <p className="back"><a href="/member/training" onClick={onLink}>All modules</a></p>
      <h1>Module {n}</h1>
      {!d && !r.problem && <p className="empty">Loading…</p>}
      <Problem problem={r.problem} retry={r.retry} what="this module" />
      {d && m && (
        <>
          <p className="lede">{m.title}</p>
          <p className="lede-sub">{stateText(m)}</p>
          {m.summary && <p className="wrap">{m.summary}</p>}
          {result && <ResultBox t={result} m={m} />}
          {m.state === "locked" ? (
            <p className="notice-plain">This module opens once you finish Module {m.lockedBy ?? 0}. Your trainer can also open it for you.</p>
          ) : (
            <>
              {d.lesson && <LessonView lesson={d.lesson} n={n} toQuiz={d.canTry && !!d.quiz} />}
              <Reading d={d} n={n} />
              {d.ack && <Acknowledgment n={n} ack={d.ack} onSigned={r.retry} />}
              {d.ackSignedOn && <p className="notice-ok">You signed the acknowledgment on {longDay(d.ackSignedOn, true)}.</p>}
              {d.canTry && d.quiz ? (
                <Quiz n={n} m={m} questions={d.quiz} onDone={(t) => { setResult(t); r.retry(); }} />
              ) : (
                !result && <QuizStatus m={m} />
              )}
              {d.tries.length > 0 && <Tries tries={d.tries} />}
              {d.review && d.review.length > 0 && <Review items={d.review} />}
            </>
          )}
        </>
      )}
    </>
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
          <p>{d.lesson ? "The same material as the lesson, as files." : d.module.passed ? "Keep these for when you need them." : "Read these before you take the quiz."}</p>
          <ul className="rows">
            {d.files.map((f) => (
              <li key={f.f}>
                {f.kind === "PDF" ? (
                  <a href={`/api/member/training/${n}/file/${f.f}`} download>{f.name}<span className="sr-only">, PDF, downloads</span></a>
                ) : (
                  <a href={`/api/member/training/${n}/file/${f.f}`} target="_blank" rel="noopener">{f.name}<span className="sr-only">, picture, opens in a new tab</span></a>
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
  const a = useAction(memberError);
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
    <section className="panel" aria-labelledby="ack-h">
      <div className="panel-head"><h2 id="ack-h">Acknowledgment</h2></div>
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

function QuizStatus({ m }: { m: TrainingCard }) {
  let text: string;
  if (m.passed) text = "You passed this quiz. Your answers, with the right ones, are below.";
  else if (m.state === "waiting") text = "Your trainer is marking your written answers. Your result will show here.";
  else if (m.retakeAt) text = `You can take the quiz again ${whenEt(m.retakeAt)}. Use the time to go over the lesson.`;
  else if (m.questions === 0) text = "The quiz for this module isn't ready yet.";
  else text = "The quiz isn't open right now.";
  return (
    <section className="panel" aria-labelledby="quiz-h">
      <div className="panel-head"><h2 id="quiz-h">Quiz</h2></div>
      <p>{text}</p>
    </section>
  );
}

function Quiz({ n, m, questions, onDone }: { n: number; m: TrainingCard; questions: QuizQuestion[]; onDone: (t: TrainingTry) => void }) {
  const [answers, setAnswers] = useState<QuizAnswers>({});
  const [missing, setMissing] = useState<number[]>([]);
  const [started, setStarted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const a = useAction(memberError);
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
      const r = await memberApi.submitQuiz(n, answers);
      onDone(r.try);
    });
  };
  return (
    <section className="panel" aria-labelledby="quiz-h">
      <div className="panel-head">
        <h2 id="quiz-h" tabIndex={-1}>Quiz</h2>
        <span className="progress">{questions.length} questions, {total} points</span>
      </div>
      <p>{passMarkText(m)}. {m.passMark < 100 ? `You need ${Math.ceil((total * m.passMark) / 100)} of ${total} points.` : ""} If you don&rsquo;t pass, you can try again a day later.</p>
      {questions.some((q) => q.type === "written") && <p className="hint">Your trainer marks the written answers, so those results take a little longer.</p>}
      {!started && (
        <>
          <p>The quiz checks what you learned in this module. Go through the lesson first.</p>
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
          <label key={c.key} className={`choice${value === c.key ? " on" : ""}`}>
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
  if (t.status === "passed") return `Passed, ${pts}`;
  if (t.status === "to-mark") return `Waiting for your trainer. ${t.points} of ${t.possible} points so far, before the written answers`;
  return `Not passed, ${pts} (${t.needed} needed)`;
}

/** What just happened, read out and moved to. */
function ResultBox({ t, m }: { t: TrainingTry; m: TrainingCard }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus(); }, [t]);
  return (
    <section ref={ref} tabIndex={-1} className={`result result-${t.status}`} aria-labelledby="result-h" role="status">
      <h2 id="result-h">{t.status === "passed" ? "You passed" : t.status === "to-mark" ? "Answers sent" : "Not passed this time"}</h2>
      {t.status === "passed" && (
        <p>
          You got {t.points} of {t.possible} points.{" "}
          {m.ackNeeded && !m.ackSigned ? "Sign the acknowledgment on this page to finish the module." : "The right answers are below."}
        </p>
      )}
      {t.status === "to-mark" && (
        <p>Your trainer will mark your written answers. So far you have {t.points} of {t.possible} points from the other questions, and you need {t.needed}. Your result will show on this page.</p>
      )}
      {t.status === "not-passed" && (
        <>
          <p>You got {t.points} of {t.possible} points. You need {t.needed} to pass. You can try again in a day.</p>
          {t.toReview.length > 0 && <ToReview topics={t.toReview} />}
        </>
      )}
    </section>
  );
}

function ToReview({ topics }: { topics: string[] }) {
  return (
    <>
      <p>Go over these parts of the lesson before your next try:</p>
      <ul className="plain-list">{topics.map((s) => <li key={s}>{s}</li>)}</ul>
    </>
  );
}

function Tries({ tries }: { tries: TrainingTry[] }) {
  const last = tries[0];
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
      {last.status === "not-passed" && last.toReview.length > 0 && <ToReview topics={last.toReview} />}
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
