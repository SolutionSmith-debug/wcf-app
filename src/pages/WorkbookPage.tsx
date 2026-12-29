import "../styles/workbook.css";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { PageTabs } from "../components/PageTabs";
import { PersonLink, Section } from "../components/Section";
import { monthDay } from "../lib/format";
import { navigate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import {
  SIDE_LABEL, SIDES, WORKBOOK_MAX, lessonName, lessonsOf, missingOn, promptProblems, saidByLesson,
  type Faq, type Missing, type PromptWords, type Side, type StaffEntry, type StaffPrompt, type StaffQuestion, type StaffThought,
} from "../lib/workbook";
import { answerQuestion, getNotes, getPrompts, getQuestions, getSaid, getTabs, putWith, removeFaq, saveFaq, savePrompt, movedOn, turnPrompt, workbookError } from "../lib/workbook-api";

export type WorkbookTab = "questions" | "said" | "notes" | "faq" | "prompts";
const TABS: { key: WorkbookTab; label: string }[] = [
  { key: "questions", label: "Questions" }, { key: "said", label: "What they said" }, { key: "notes", label: "Notes" }, { key: "faq", label: "Questions we get" }, { key: "prompts", label: "Prompts" },
];
const href = (tab: WorkbookTab, side: Side | null) => {
  const q = new URLSearchParams({ ...(tab === "questions" ? {} : { tab }), ...(side ? { side } : {}) }).toString();
  return `/workbook${q ? `?${q}` : ""}`;
};

/**
 * Workbook questions (staff): what members ask and say in the class and dog lessons, together in one place, the questions WCF
 * keeps getting, and the prompts members answer (Seth and A.J., Dec 24 2026). The class side is for the Class planning role, the
 * dogs' side for the Handler training role, and any admin keeps the prompts. Notes are for super
 * admins, community moderators and whoever works on that side (Seth, Dec 24 2026); each look is logged, and the member's own page says that staff can read them.
 */
export function WorkbookPage({ tab, side }: { tab: WorkbookTab; side: Side | null }) {
  const { data: mine, err, retry } = useData(getTabs, "workbook-tabs", { text: workbookError });
  const tabs = TABS.filter(({ key }) => mine && (key === "notes" ? mine.notes.length : mine.sides.length || (key === "prompts" && mine.admin)));
  const now = tabs.find((t) => t.key === tab)?.key ?? tabs[0]?.key;
  return (
    <>
      <div className="page-head">
        <h1>Workbook questions</h1>
        <p className="fresh">What members ask, say and write down in their lessons.</p>
      </div>
      {!mine && <Waiting err={err} retry={retry} />}
      {tabs.length > 0 && <PageTabs label="Workbook questions" tabs={tabs.map((t) => ({ href: href(t.key, side), label: t.label, on: t.key === now }))} />}
      {now === "questions" ? <Questions side={side} /> : now === "said" || now === "notes" ? <Said key={now} tab={now} side={side} /> : now === "faq" ? <Common side={side} /> : now === "prompts" ? <Prompts side={side} /> : null}
    </>
  );
}

/** Class or dogs, for someone who works on both. */
function Sides({ sides, side, tab }: { sides: Side[]; side: Side | null; tab: WorkbookTab }) {
  if (sides.length < 2) return null;
  return (
    <Filter label="Lessons">
      {[null, ...SIDES].map((s) => <button key={s ?? "all"} type="button" className="chip" aria-pressed={side === s} onClick={() => navigate(href(tab, s))}>{s ? SIDE_LABEL[s] : "All"}</button>)}
    </Filter>
  );
}
const Waiting = ({ err, retry }: { err: string | null; retry: (() => void) | null }) => (err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>);

/** What the last change did. It takes the focus, since the button that was pressed often goes away. */
function Done({ text }: { text: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) ref.current?.focus(); }, [text]);
  return text ? <p ref={ref} tabIndex={-1} className="notice-ok" role="status">{text}</p> : null;
}
/** One change at a time, with what went wrong kept beside what was being changed. onMoved: someone else changed it first, so the page is read again and says so. */
function useChange(onMoved?: (why: string) => void) {
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setBad(null);
    try { await work(); } catch (e) { if (onMoved && movedOn(e)) onMoved(workbookError(e)); else setBad(workbookError(e)); } finally { setBusy(false); }
  };
  return { busy, run, problem: bad && <p className="error" role="alert">{bad}</p> };
}
const Lines = ({ text }: { text: string }) => <p className="book-text">{text}</p>;

function Head({ e, lesson = true }: { e: StaffEntry; lesson?: boolean }) {
  return (
    <p className="book-meta">
      <strong><PersonLink id={e.personId} name={e.person ?? "A participant"} /></strong>
      {lesson && <span>{lessonName(e.side, e.n)}{e.title && `: ${e.title}`}</span>}
      {e.slide && <span>Slide {e.slide.n}{e.slide.title && `: ${e.slide.title}`}</span>}
      <span>{monthDay(e.on)}</span>
    </p>
  );
}

// ── questions ────────────────────────────────────────────────────────────────

function Questions({ side }: { side: Side | null }) {
  const { data: d, err, reload, retry } = useData(getQuestions, "workbook-questions", { keep: true, text: workbookError });
  const [changed, setChanged] = useState<Record<string, StaffQuestion>>({});
  const [faqs, setFaqs] = useState<Faq[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  useEffect(() => { setChanged({}); setFaqs(null); }, [d]);
  if (!d) return <Waiting err={err} retry={retry} />;
  const all = d.questions.map((q) => changed[q.id] ?? q).filter((q) => !side || q.side === side);
  const open = all.filter((q) => !q.answered), closed = all.filter((q) => q.answered);
  const newer = missingOn(d.missing.open, side), older = missingOn(d.missing.done, side);
  const props = {
    faqs: faqs ?? d.faqs,
    onNow: (now: { question: StaffQuestion; faqs: Faq[] }, text: string) => { setChanged((c) => ({ ...c, [now.question.id]: now.question })); setFaqs(now.faqs); setMoved(null); setDone(text); },
    onNew: (text: string) => { setMoved(null); setDone(text); reload(); },
    onMoved: (why: string) => { setDone(null); setMoved(why); reload(); },
  };
  return (
    <>
      <Sides sides={d.sides} side={side} tab="questions" />
      {err && <LoadError err={err} retry={retry} />}
      <Done text={done} />
      {moved && <p className="error" role="alert">{moved}</p>}
      <Section id="wb-open" title="To answer" count={open.length + newer} hint="The longest wait is first. The member sees your answer in their lesson, never your name.">
        {open.length === 0 ? <p className="empty">Every question has an answer.</p> : <ul className="book-list">{open.map((q) => <Question key={q.id} q={q} {...props} />)}</ul>}
        {newer > 0 && <p className="hint">{newer.toLocaleString("en-US")} newer {newer === 1 ? "question isn\u2019t" : "questions aren\u2019t"} listed: {newer === 1 ? "it shows" : "they show"} here as you answer these.</p>}
      </Section>
      <Section id="wb-closed" title="Answered" count={closed.length + older} fold="Read or change an answer">
        <FirstRows rows={closed} what="answered questions">{(shown) => <ul className="book-list">{shown.map((q) => <Question key={q.id} q={q} {...props} />)}</ul>}</FirstRows>
        {older > 0 && <p className="hint">{older.toLocaleString("en-US")} older {older === 1 ? "one isn\u2019t" : "ones aren\u2019t"} listed.</p>}
      </Section>
    </>
  );
}

interface QuestionProps { q: StaffQuestion; faqs: Faq[]; onNow: (now: { question: StaffQuestion; faqs: Faq[] }, text: string) => void; onNew: (text: string) => void; onMoved: (why: string) => void }
function Question({ q, faqs, onNow, onNew, onMoved }: QuestionProps) {
  const [doing, setDoing] = useState<"answer" | "group" | null>(null);
  const { busy, run, problem } = useChange(onMoved);
  const fits = faqs.filter((f) => f.side === null || f.side === q.side), mine = faqs.find((f) => f.id === q.faq);
  const answer = (text: string | null) => run(async () => {
    const now = await answerQuestion(q, text);
    setDoing(null);
    onNow(now, text ? "Sent. The member sees it in their lesson." : "Marked as answered in person.");
  });
  return (
    <li className="book-entry">
      <Head e={q} />
      <Lines text={q.text} />
      {q.answered && doing !== "answer" && (
        <div className="book-answer">
          <p className="book-meta"><strong>{q.answer ? "Answer" : "Answered in person"}</strong><span>{[q.answeredBy, q.answeredOn && monthDay(q.answeredOn)].filter(Boolean).join(", ")}</span></p>
          {q.answer && <Lines text={q.answer} />}
        </div>
      )}
      {mine && <p className="hint">Put with &ldquo;{mine.question}&rdquo;, asked {times(mine.asked)}.</p>}
      {problem}
      {doing === "answer" && <Answer q={q} faqs={fits.filter((f) => f.answer)} first={mine?.answer ?? null} busy={busy} onSend={(t) => void answer(t)} onCancel={() => setDoing(null)} />}
      {doing === "group" && <Group q={q} faqs={fits} onNow={onNow} onNew={onNew} onMoved={onMoved} onClose={() => setDoing(null)} />}
      {doing === null && (
        <div className="row-actions">
          <button type="button" className="btn-line" disabled={busy} onClick={() => setDoing("answer")}>{q.answer ? "Change the answer" : "Write an answer"}</button>
          <button type="button" className="link-btn" disabled={busy} onClick={() => setDoing("group")}>{mine ? "Move to another common question" : "We get this a lot"}</button>
          {!q.answered && <button type="button" className="link-btn" disabled={busy} onClick={() => void answer(null)}>Answered in person</button>}
        </div>
      )}
    </li>
  );
}
const times = (n: number) => (n === 1 ? "once" : `${n} times`);

/** first: the answer agreed for the common question this one was put with. It is only a start: nothing goes out until it is sent. */
function Answer({ q, faqs, first, busy, onSend, onCancel }: { q: StaffQuestion; faqs: Faq[]; first: string | null; busy: boolean; onSend: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(q.answer ?? first ?? "");
  const id = useId();
  return (
    <form className="book-box" onSubmit={(e: FormEvent) => { e.preventDefault(); if (text.trim()) onSend(text.trim()); }}>
      {faqs.length > 0 && (
        <div className="field">
          <label htmlFor={`${id}-f`}>Start from an answer you already have</label>
          <select id={`${id}-f`} value="" onChange={(e) => { const f = faqs.find((x) => x.id === e.target.value); if (f?.answer) setText(f.answer); }}>
            <option value="">Choose a question</option>
            {faqs.map((f) => <option key={f.id} value={f.id}>{f.question}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor={id}>Your answer</label>
        <textarea id={id} rows={4} maxLength={WORKBOOK_MAX.answer} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="hint">The member reads this. It never shows who wrote it.</p>
      </div>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send the answer"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Put a question with one WCF keeps getting, or start a new one from it. */
function Group({ q, faqs, onNow, onNew, onMoved, onClose }: QuestionProps & { onClose: () => void }) {
  const [pick, setPick] = useState(q.faq ?? (faqs.length ? "" : "new"));
  const [words, setWords] = useState(q.text.replace(/\s+/g, " ").slice(0, WORKBOOK_MAX.question));
  const { busy, run, problem } = useChange(onMoved);
  const id = useId();
  const save = () => run(async () => {
    if (pick === "new") {
      await saveFaq({ id: null, side: q.side, question: words, answer: q.answer, link: q.id });
      onNew("Added to Questions we get.");
    } else onNow(await putWith(q, pick || null), pick ? "Put with that question." : "Taken off the common question.");
    onClose();
  });
  return (
    <form className="book-box" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(); }}>
      <div className="field">
        <label htmlFor={id}>Which common question is it?</label>
        <select id={id} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">{q.faq ? "None: take it off" : "Choose one"}</option>
          <option value="new">A new one</option>
          {faqs.map((f) => <option key={f.id} value={f.id}>{f.question}</option>)}
        </select>
      </div>
      {pick === "new" && (
        <div className="field">
          <label htmlFor={`${id}-w`}>The question, in your words</label>
          <input id={`${id}-w`} value={words} maxLength={WORKBOOK_MAX.question} onChange={(e) => setWords(e.target.value)} />
          <p className="hint">Leave out names and anything personal. Only staff see this list.</p>
        </div>
      )}
      {problem}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy || pick === (q.faq ?? "") || (pick === "new" && !words.trim())}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="link-btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

// ── what they said ───────────────────────────────────────────────────────────

type Wrote = { sides: Side[]; rows: StaffThought[]; missing: Missing };
const readSaid = async (): Promise<Wrote> => { const d = await getSaid(); return { ...d, rows: d.said }; };
const readNotes = async (): Promise<Wrote> => { const d = await getNotes(); return { ...d, rows: d.notes }; };

/** By lesson: thoughts and the answers WCF asked to hear about, or notes and every other answer. */
function Said({ tab, side }: { tab: "said" | "notes"; side: Side | null }) {
  const { data: d, err, retry } = useData(tab === "said" ? readSaid : readNotes, `workbook-${tab}`, { text: workbookError });
  if (!d) return <Waiting err={err} retry={retry} />;
  const rows = d.rows.filter((s) => !side || s.side === side), groups = saidByLesson(rows), older = missingOn(d.missing, side);
  return (
    <>
      <Sides sides={d.sides} side={side} tab={tab} />
      {tab === "notes" && <p className="hint">Notes and worksheet answers. Members are told that staff can read them. Each time this page is opened, it is logged.</p>}
      {older > 0 && <p className="hint">These are the newest {rows.length.toLocaleString("en-US")}. {older.toLocaleString("en-US")} older {older === 1 ? "one isn\u2019t" : "ones aren\u2019t"} listed, and the numbers below leave {older === 1 ? "it" : "them"} out.</p>}
      {groups.length === 0 && older === 0 && <p className="notice-plain">Nobody has written anything here yet.</p>}
      {groups.map((g) => (
        <Section key={g.key} id={`wb-${g.key}`} title={`${lessonName(g.side, g.n)}${g.title ? `: ${g.title}` : ""}`} count={g.rows.length}>
          {g.topics.length > 0 && <ul className="book-counts">{g.topics.map((t) => <li key={t.topic}><b>{t.count}</b> {t.topic.replace("'", "’")}</li>)}</ul>}
          <FirstRows rows={g.rows} what="entries" first={8}>
            {(shown) => (
              <ul className="book-list">
                {shown.map((s) => <li key={s.id} className="book-entry"><Head e={s} lesson={false} /><p className="book-topic">{(s.topic ?? s.asked ?? s.kind).replace("'", "’")}</p><Lines text={s.text} /></li>)}
              </ul>
            )}
          </FirstRows>
        </Section>
      ))}
    </>
  );
}

// ── questions we get ─────────────────────────────────────────────────────────

function Common({ side }: { side: Side | null }) {
  const { data: d, err, retry } = useData(getQuestions, "workbook-common", { text: workbookError });
  const [now, setNow] = useState<Faq[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!d) return <Waiting err={err} retry={retry} />;
  const list = (now ?? d.faqs).filter((f) => !side || !f.side || f.side === side);
  const onDone = (faqs: Faq[], text: string) => { setNow(faqs); setDone(text); setAdding(false); };
  return (
    <>
      <Sides sides={d.sides} side={side} tab="faq" />
      <Done text={done} />
      <Section id="wb-faq" title="Questions we get" count={list.length} hint="The most asked first. Only staff see this list. To add to a count, open a member’s question and choose “We get this a lot”.">
        {list.length === 0 && <p className="empty">Nothing here yet.</p>}
        <ul className="book-list">{list.map((f) => <CommonRow key={f.id} f={f} sides={d.sides} onDone={onDone} />)}</ul>
        {adding ? <FaqForm f={null} sides={d.sides} onDone={onDone} onCancel={() => setAdding(false)} />
          : <p className="book-add"><button type="button" className="btn-line" onClick={() => setAdding(true)}>Add a question</button></p>}
      </Section>
    </>
  );
}

function CommonRow({ f, sides, onDone }: { f: Faq; sides: Side[]; onDone: (faqs: Faq[], text: string) => void }) {
  const [doing, setDoing] = useState<"edit" | "remove" | null>(null);
  const { busy, run, problem } = useChange();
  if (doing === "edit") return <li className="book-entry"><FaqForm f={f} sides={sides} onDone={(x, t) => { setDoing(null); onDone(x, t); }} onCancel={() => setDoing(null)} /></li>;
  return (
    <li className="book-entry">
      <p className="book-meta"><span>Asked <b className="book-count">{f.asked}</b> {f.asked === 1 ? "time" : "times"}</span>{f.side && <span>{SIDE_LABEL[f.side]}</span>}{f.lastOn && <span>Last on {monthDay(f.lastOn)}</span>}</p>
      <h3 className="book-q">{f.question}</h3>
      {f.answer ? <Lines text={f.answer} /> : <p className="hint">No answer agreed yet.</p>}
      {problem}
      {doing === "remove" ? (
        <div className="row-actions">
          <span>Take it off the list? Members&rsquo; own questions stay.</span>
          <button type="button" className="btn-stop" disabled={busy} onClick={() => void run(async () => { const r = await removeFaq(f.id); onDone(r.faqs, "Taken off the list."); })}>Take it off</button>
          <button type="button" className="link-btn" onClick={() => setDoing(null)}>Keep it</button>
        </div>
      ) : (
        <div className="row-actions">
          <button type="button" className="link-btn" onClick={() => setDoing("edit")}>Change<span className="sr-only">: {f.question}</span></button>
          <button type="button" className="link-btn" onClick={() => setDoing("remove")}>Take off<span className="sr-only">: {f.question}</span></button>
        </div>
      )}
    </li>
  );
}

function FaqForm({ f, sides, onDone, onCancel }: { f: Faq | null; sides: Side[]; onDone: (faqs: Faq[], text: string) => void; onCancel: () => void }) {
  const [side, setSide] = useState<Side | "">(f?.side ?? "");
  const [question, setQuestion] = useState(f?.question ?? "");
  const [answer, setAnswer] = useState(f?.answer ?? "");
  const { busy, run, problem } = useChange();
  const id = useId();
  const save = () => run(async () => {
    const r = await saveFaq({ id: f?.id ?? null, side: side || null, question, answer: answer.trim() || null, link: null });
    onDone(r.faqs, f ? "Saved." : "Added.");
  });
  return (
    <form className="book-box" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(); }}>
      <div className="field"><label htmlFor={`${id}-q`}>Question</label><input id={`${id}-q`} value={question} maxLength={WORKBOOK_MAX.question} onChange={(e) => setQuestion(e.target.value)} /></div>
      <div className="field"><label htmlFor={`${id}-a`}>The answer to give</label><textarea id={`${id}-a`} rows={4} value={answer} maxLength={WORKBOOK_MAX.answer} onChange={(e) => setAnswer(e.target.value)} /></div>
      <SidePick id={`${id}-s`} side={side} sides={sides} onPick={setSide} />
      {problem}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy || !question.trim()}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function SidePick({ id, side, sides, onPick }: { id: string; side: Side | ""; sides: Side[]; onPick: (s: Side | "") => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>Lessons</label>
      <select id={id} value={side} onChange={(e) => onPick(e.target.value as Side | "")}>
        <option value="">Class and dog training</option>
        {sides.map((s) => <option key={s} value={s}>{SIDE_LABEL[s]}</option>)}
      </select>
    </div>
  );
}

// ── prompts ──────────────────────────────────────────────────────────────────

/** Where a prompt shows: "Every week", "Module 3", or every lesson on both sides. */
const whereOf = (p: Pick<StaffPrompt, "side" | "n">): string =>
  p.side === null ? "Every week and module" : p.n === null ? (p.side === "class" ? "Every week" : "Every module") : lessonName(p.side, p.n);

function Prompts({ side }: { side: Side | null }) {
  const { data: d, err, reload, retry } = useData(getPrompts, "workbook-prompts", { keep: true, text: workbookError });
  const [done, setDone] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!d) return <Waiting err={err} retry={retry} />;
  const list = d.prompts.filter((p) => !side || !p.side || p.side === side);
  const groups = [...new Set(list.map(whereOf))].map((where) => ({ where, rows: list.filter((p) => whereOf(p) === where) }))
    .sort((a, b) => rank(a.rows[0]!) - rank(b.rows[0]!));
  const onDone = (text: string) => { setMoved(null); setDone(text); setAdding(false); reload(); };
  const onMoved = (why: string) => { setDone(null); setMoved(why); reload(); };
  return (
    <>
      <Sides sides={["class", "dogs"]} side={side} tab="prompts" />
      {err && <LoadError err={err} retry={retry} />}
      <Done text={done} />
      {moved && <p className="error" role="alert">{moved}</p>}
      <p className="hint">Questions and exercises members see in their workbook. A new one stays hidden until {d.admin ? "you show it" : "an admin shows it"}.</p>
      {d.admin && (adding ? <Section id="wb-new" title="New prompt"><PromptForm p={null} onDone={onDone} onCancel={() => setAdding(false)} /></Section>
        : <p className="book-add"><button type="button" className="btn-line" onClick={() => { setDone(null); setAdding(true); }}>Add a prompt</button></p>)}
      {groups.length === 0 && <p className="notice-plain">No prompts yet.</p>}
      {groups.map((g) => (
        <Section key={`${g.where}-${g.rows[0]!.side}`} id={`wb-p-${rank(g.rows[0]!)}`} title={`${g.where}${g.rows[0]!.side && g.rows[0]!.n === null ? `, ${SIDE_LABEL[g.rows[0]!.side].toLowerCase()}` : ""}`} count={g.rows.length} fold={[...new Set(g.rows.map((p) => p.section ?? "No heading"))].join(", ")}>
          <ul className="book-list">{g.rows.map((p) => <PromptRow key={p.id} p={p} admin={d.admin} onDone={onDone} onMoved={onMoved} />)}</ul>
        </Section>
      ))}
    </>
  );
}
const rank = (p: StaffPrompt): number => (p.side === "class" ? 0 : p.side === "dogs" ? 100 : 200) + (p.n === null ? 0 : p.n + 1);

function PromptRow({ p, admin, onDone, onMoved }: { p: StaffPrompt; admin: boolean; onDone: (text: string) => void; onMoved: (why: string) => void }) {
  const [doing, setDoing] = useState<"edit" | "remove" | null>(null);
  const { busy, run, problem } = useChange(onMoved);
  const turn = (to: "show" | "hide" | "remove", text: string) => void run(async () => { await turnPrompt(p, to); onDone(text); });
  const name = <span className="sr-only">: {p.text}</span>;
  if (doing === "edit") return <li className="book-entry"><PromptForm p={p} onDone={(t) => { setDoing(null); onDone(t); }} onMoved={onMoved} onCancel={() => setDoing(null)} /></li>;
  return (
    <li className="book-entry">
      <p className="book-meta">
        <strong>{p.shown ? "Shown" : "Hidden"}</strong>
        <span>{p.shared ? "Answers go to What they said" : "Answers go to Notes"}</span>
        {p.again && <span>Can be answered again</span>}
        {p.answers > 0 && <span>{p.answers} {p.answers === 1 ? "answer" : "answers"}</span>}
      </p>
      {p.section && <p className="book-topic">{p.section}</p>}
      <h3 className="book-q">{p.text}</h3>
      {p.help && <p className="book-text book-help">{p.help}</p>}
      {problem}
      {admin && (doing === "remove" ? (
        <div className="row-actions">
          <button type="button" className="btn-stop" disabled={busy} onClick={() => turn("remove", "Deleted.")}>Delete it</button>
          <button type="button" className="link-btn" onClick={() => setDoing(null)}>Keep it</button>
        </div>
      ) : (
        <div className="row-actions">
          {p.shown ? <button type="button" className="btn-line" disabled={busy} onClick={() => turn("hide", "Hidden. What members already wrote stays in their workbook.")}>Hide{name}</button>
            : <button type="button" className="btn-line" disabled={busy} onClick={() => turn("show", "Members can see it now.")}>Show to members{name}</button>}
          <button type="button" className="link-btn" disabled={busy} onClick={() => setDoing("edit")}>Change{name}</button>
          {!p.shown && !p.used && <button type="button" className="link-btn" disabled={busy} onClick={() => setDoing("remove")}>Delete{name}</button>}
        </div>
      ))}
    </li>
  );
}

function PromptForm({ p, onDone, onMoved, onCancel }: { p: StaffPrompt | null; onDone: (text: string) => void; onMoved?: (why: string) => void; onCancel: () => void }) {
  const [v, setV] = useState<PromptWords>(() => (p ? { side: p.side, n: p.n, section: p.section, text: p.text, help: p.help, shared: p.shared, again: p.again, order: p.order }
    : { side: "class", n: null, section: null, text: "", help: null, shared: false, again: false, order: 100 }));
  const { busy, run, problem } = useChange(onMoved);
  const [tried, setTried] = useState(false);
  const id = useId(), wrong = promptProblems(v);
  const set = (x: Partial<PromptWords>) => setV((was) => ({ ...was, ...x }));
  const save = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!wrong.length) void run(async () => { await savePrompt(p, v); onDone(p ? "Saved." : "Added. Members see it once you show it."); });
  };
  return (
    <form className="book-box" onSubmit={save}>
      <SidePick id={`${id}-s`} side={v.side ?? ""} sides={["class", "dogs"]} onPick={(s) => set({ side: s || null, n: null })} />
      {v.side && (
        <div className="field">
          <label htmlFor={`${id}-n`}>{v.side === "class" ? "Week" : "Module"}</label>
          <select id={`${id}-n`} value={v.n ?? ""} onChange={(e) => set({ n: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">{v.side === "class" ? "Every week" : "Every module"}</option>
            {lessonsOf(v.side).map((n) => <option key={n} value={n}>{lessonName(v.side!, n)}</option>)}
          </select>
        </div>
      )}
      <div className="field"><label htmlFor={`${id}-t`}>Question</label><textarea id={`${id}-t`} rows={2} value={v.text} maxLength={WORKBOOK_MAX.prompt} onChange={(e) => set({ text: e.target.value })} /></div>
      <div className="field"><label htmlFor={`${id}-h`}>Explanation, if it needs one</label><textarea id={`${id}-h`} rows={3} value={v.help ?? ""} maxLength={WORKBOOK_MAX.help} onChange={(e) => set({ help: e.target.value || null })} /></div>
      <div className="field"><label htmlFor={`${id}-c`}>Heading</label><input id={`${id}-c`} value={v.section ?? ""} maxLength={WORKBOOK_MAX.section} aria-describedby={`${id}-ch`} onChange={(e) => set({ section: e.target.value || null })} /><p className="hint" id={`${id}-ch`}>Prompts with the same heading show together.</p></div>
      <div className="field"><label htmlFor={`${id}-o`}>Place in the list</label><input id={`${id}-o`} type="number" min={1} max={999} value={Number.isNaN(v.order) ? "" : v.order} onChange={(e) => set({ order: e.target.valueAsNumber })} /></div>
      <label className="check" htmlFor={`${id}-r`}><input id={`${id}-r`} type="checkbox" checked={v.shared} onChange={(e) => set({ shared: e.target.checked })} /><span>Show the answers under What they said. Otherwise they are under Notes.</span></label>
      <label className="check" htmlFor={`${id}-g`}><input id={`${id}-g`} type="checkbox" checked={v.again} onChange={(e) => set({ again: e.target.checked })} /><span>Members can answer it more than once.</span></label>
      {tried && wrong.length > 0 && <div className="error" role="alert">{wrong.map((w) => <p key={w}>{w}</p>)}</div>}
      {problem}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
