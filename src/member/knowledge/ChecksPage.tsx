import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../../legal/content";
import { onLink } from "../../lib/router";
import type { CheckAnswers, CheckChoiceKey, CheckQuestion, CheckReview, CheckSent, CheckTry, CheckWeek, MemberChecks } from "../../lib/knowledge-types";
import type { QuizQuestion } from "../../lib/training-types";
import { ApiError } from "../../lib/api";
import { memberApi, memberError } from "../api";
import { Message, longDay, useAction, useMemberRead } from "../parts";
import { Question, whenEt } from "../TrainingPage";

/**
 * Weekly checks: a few questions after each Resiliency session, with the right answer and why as soon as they send.
 * Seth, Dec 21 2026: required to finish the course where the class asks for them; members see "3 of 4 right".
 * Any score counts as done, and a check can be taken again whenever they like.
 */
export function ChecksPage({ week, onEnd }: { week?: number; onEnd: (why: string) => void }) {
  return week === undefined ? <WeekList onEnd={onEnd} /> : <WeekPage key={week} week={week} onEnd={onEnd} />;
}

function Problem({ problem, retry, what }: { problem: "off" | "down" | null; retry: () => void; what: string }) {
  if (problem === "off") return <p className="notice-plain">Your account is ready. Your weekly checks will show here soon.</p>;
  if (problem === "down") return <p className="error" role="alert">We can&rsquo;t show {what} right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  return null;
}

const rightText = (c: { right: number; total: number }) => `${c.right} of ${c.total} right`;

function weekState(w: CheckWeek): string {
  if (w.done && w.last) return `Done. ${rightText(w.last)}`;
  if (w.done) return "Done";
  if (w.open) return "Ready";
  return w.opensOn ? `Opens ${longDay(w.opensOn)}` : "Opens on the day of this session";
}

function Intro({ c }: { c: MemberChecks }) {
  return (
    <>
      <p>After each session, answer a few questions about that week. You&rsquo;ll see the right answers, and why, as soon as you send.</p>
      {c.required
        ? <p>Your class asks you to do every weekly check to finish the course. Any score counts, and you can take a check again whenever you like.</p>
        : <p>Any score is fine, and you can take a check again whenever you like.</p>}
    </>
  );
}

function WeekList({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.checks, onEnd);
  const c = r.data;
  return (
    <>
      <h1>Weekly checks</h1>
      {!c && !r.problem && <p className="empty">Loading…</p>}
      <Problem problem={r.problem} retry={r.retry} what="your weekly checks" />
      {c && !c.inClass && (
        <>
          <p className="notice-plain">Your weekly checks open once you&rsquo;re in a class. There&rsquo;s one after each session.</p>
          <p><a href="/member/course" onClick={onLink}>See what the course covers</a></p>
        </>
      )}
      {c?.inClass && c.total === 0 && <p className="notice-plain">Your weekly checks aren&rsquo;t ready yet. They&rsquo;ll show here soon.</p>}
      {c?.inClass && c.total > 0 && (
        <>
          <Intro c={c} />
          {c.required && c.finished && c.done < c.total && (
            <p className="notice-plain">Your class has finished. Do the {c.total - c.done === 1 ? "last weekly check" : `${c.total - c.done} weekly checks left`} to complete the course. Your certificate comes once they&rsquo;re done.</p>
          )}
          <section className="panel" aria-labelledby="weeks-h">
            <div className="panel-head">
              <h2 id="weeks-h">Weeks</h2>
              <span className="progress">{c.done} of {c.total} done</span>
            </div>
            <ol className="mods">
              {c.weeks.map((w) => (
                <li key={w.week} className={`mod mod-${w.done ? "done" : w.open ? "open" : "locked"}`}>
                  <span className="mod-mark" aria-hidden="true">{w.done ? "✓" : ""}</span>
                  <span className="mod-num">Week {w.week}</span>
                  <span className="mod-title">
                    {w.open || w.done ? <a href={`/member/checks/${w.week}`} onClick={onLink}>{w.title}</a> : w.title}
                  </span>
                  <span className="mod-state">{weekState(w)}</span>
                  <span className="mod-meta">{w.questions} questions</span>
                </li>
              ))}
            </ol>
          </section>
          <p className="hint after">Something here looks wrong? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </>
      )}
    </>
  );
}

/** What to say when a check can't be sent. Says what to do next. */
function checkError(e: unknown): string {
  if (e instanceof ApiError && e.code === "changed") return "This week's questions were just updated. Reload the page and answer them again.";
  if (e instanceof ApiError && e.code === "not_open") return "This check opens on the day of its session. Reload the page to see the date.";
  if (e instanceof ApiError && e.code === "bad_answer") return "Some answers couldn't be read. Check each question has one choice picked, then send again.";
  return memberError(e);
}

function WeekPage({ week, onEnd }: { week: number; onEnd: (why: string) => void }) {
  const get = useCallback(() => memberApi.check(week), [week]);
  const r = useMemberRead(get, onEnd);
  const [sent, setSent] = useState<CheckSent | null>(null);
  const [again, setAgain] = useState(false);
  const d = r.data;
  const shown: CheckTry | null = sent?.try ?? d?.last ?? null;
  const showForm = !!d && d.week.open && d.quiz.length > 0 && (!shown || again);
  return (
    <>
      <p className="back"><a href="/member/checks" onClick={onLink}>All weeks</a></p>
      <h1>Week {week} check</h1>
      {!d && !r.problem && <p className="empty">Loading…</p>}
      <Problem problem={r.problem} retry={r.retry} what="this check" />
      {d && (
        <>
          <p className="lede">{d.week.title}</p>
          <p className="lede-sub">{d.week.done || sent ? "Done" : d.week.open ? "Ready" : weekState(d.week)}</p>
          {!d.week.open && !shown && (
            <p className="notice-plain">This check opens {d.week.opensOn ? longDay(d.week.opensOn) : "on the day of this session"}, the day of your Week {week} session.</p>
          )}
          {sent && !again && <Result s={sent} week={week} />}
          {showForm && (
            <CheckForm week={week} version={d.version} questions={d.quiz} focus={again} onSent={(s) => { setSent(s); setAgain(false); }} />
          )}
          {shown && !again && (
            <>
              {!sent && <p>Your last try{shown.at ? `, ${whenEt(shown.at)}` : ""}: <strong>{rightText(shown)}</strong>.</p>}
              <Review items={shown.review} />
              {d.week.open && d.quiz.length > 0 && (
                <p><button type="button" className="btn-line" onClick={() => setAgain(true)}>Take this check again</button></p>
              )}
              <p><a href="/member/checks" onClick={onLink}>Back to all weeks</a></p>
            </>
          )}
        </>
      )}
    </>
  );
}

/** What just happened, read out and moved to. */
function Result({ s, week }: { s: CheckSent; week: number }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus(); }, [s]);
  return (
    <section ref={ref} tabIndex={-1} className="result result-passed" aria-labelledby="result-h" role="status">
      <h2 id="result-h">Week {week} done</h2>
      <p>You got {rightText(s.try)}. The right answers, and why, are below.</p>
      <p>{s.done} of {s.total} weekly checks done.{s.required && s.done >= s.total ? " That's every one. Thank you." : ""}</p>
    </section>
  );
}

/** The shared quiz question needs a few more fields than a weekly check has. */
const asQuiz = (q: CheckQuestion): QuizQuestion => ({ n: q.n, type: q.type, section: null, stem: q.stem, points: 1, choices: q.choices });

function CheckForm({ week, version, questions, focus, onSent }: { week: number; version: string | null; questions: CheckQuestion[]; focus: boolean; onSent: (s: CheckSent) => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  // Taking a check again replaces the answers on screen, so move to the questions.
  useEffect(() => { if (focus) head.current?.focus(); }, [focus]);
  const [answers, setAnswers] = useState<CheckAnswers>({});
  const [missing, setMissing] = useState<number[]>([]);
  const a = useAction(checkError);
  const set = (n: number, v: string) => {
    setAnswers((x) => ({ ...x, [n]: v as CheckChoiceKey }));
    setMissing((x) => x.filter((k) => k !== n));
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    const gaps = questions.filter((q) => !answers[q.n]).map((q) => q.n);
    setMissing(gaps);
    if (gaps.length) {
      const which = gaps.map((g) => `question ${questions.findIndex((q) => q.n === g) + 1}`).join(", ");
      a.setMsg({ ok: false, text: `Answer every question before you send. ${gaps.length === 1 ? "One question still needs" : `${gaps.length} questions still need`} an answer: ${which}.` });
      return;
    }
    void a.run(async () => onSent(await memberApi.sendCheck(week, version, answers)));
  };
  return (
    <section className="panel" aria-labelledby="check-h">
      <div className="panel-head">
        <h2 id="check-h" ref={head} tabIndex={-1}>Questions</h2>
        <span className="progress">{questions.length} questions</span>
      </div>
      <form onSubmit={send} noValidate>
        <ol className="quiz">
          {questions.map((q, i) => (
            <li key={q.n}>
              <Question q={asQuiz(q)} index={i + 1} count={questions.length} value={answers[q.n] ?? ""} missing={missing.includes(q.n)} onChange={(v) => set(q.n, v)} />
            </li>
          ))}
        </ol>
        <Message msg={a.msg} />
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Sending…" : "Send my answers"}</button>
      </form>
    </section>
  );
}

function choiceText(item: CheckReview, key: string | null): string {
  if (!key) return "No answer";
  const c = item.choices.find((x) => x.key === key);
  return c ? `${key}. ${c.text}` : key;
}

function Review({ items }: { items: CheckReview[] }) {
  return (
    <section className="panel" aria-labelledby="review-h">
      <div className="panel-head"><h2 id="review-h">Answers</h2></div>
      <ol className="review">
        {items.map((it) => (
          <li key={it.n}>
            <p className="q-stem">{it.stem}</p>
            <p><strong>Your answer:</strong> {choiceText(it, it.yours)} <span className={it.correct ? "tag" : "tag tag-miss"}>{it.correct ? "Right" : "Not right"}</span></p>
            {!it.correct && <p><strong>Right answer:</strong> {choiceText(it, it.right)}</p>}
            {it.why && <p><strong>Why:</strong> {it.why}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A line on My steps: how many weekly checks are done, and the one to do next. Nothing when they aren't in a class. */
export function ChecksNote({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.checks, onEnd);
  const c = r.data;
  if (!c?.inClass || c.total === 0) return null;
  const next = c.weeks.find((w) => w.open && !w.done);
  return (
    <section className="panel" aria-labelledby="checks-note-h">
      <div className="panel-head">
        <h2 id="checks-note-h">Weekly checks</h2>
        <span className="progress">{c.done} of {c.total} done</span>
      </div>
      {next && <p>Week {next.week}&rsquo;s check is ready: {next.title}.</p>}
      {!next && c.done < c.total && <p>Each check opens on the day of its session.</p>}
      {c.required && c.finished && c.done < c.total && <p>Do the rest to complete the course. Your certificate comes once they&rsquo;re done.</p>}
      <p><a href={next ? `/member/checks/${next.week}` : "/member/checks"} onClick={onLink}>{next ? `Take the Week ${next.week} check` : "See your weekly checks"}</a></p>
    </section>
  );
}
