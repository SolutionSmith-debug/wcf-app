import "../styles/workbook.css";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { onLink } from "../lib/router";
import { useAtHash } from "../lib/useAtHash";
import {
  THOUGHT_TOPICS, WORKBOOK_MAX, bySection, lessonHref, lessonName, lessonsOf, sharedFor,
  type EntryKind, type Side, type ThoughtTopic, type WorkbookEntry, type WorkbookPage, type WorkbookPrompt,
} from "../lib/workbook";
import { memberApi, memberError } from "./api";
import { Sure, SupportNote, useActs, whichDay } from "./forum-parts";
import { Message, useMemberRead } from "./parts";

type Slide = { n: number; title: string };
const MINE = "Only you can see this. WCF doesn’t read it.";
const THEIRS = "WCF reads this, with your name on it.";
/** Said beside every box WCF reads. Never when anyone will read it. */
const NOT_NOW = "Nobody reads it right away. If you need help now, call 988 and press 1.";

function bookError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "workbook_changed": return "WCF changed this question a moment ago. Your words are still in the box: copy them, then reload the page.";
      case "workbook_answered": return "WCF has already answered this, so it can’t be changed. Reload the page to read the answer, or ask a new question.";
      case "workbook_full": return "Your workbook is full. Remove something you don’t need, then try again.";
      case "bad_details": return `Write something first, and keep it under ${WORKBOOK_MAX.text.toLocaleString("en-US")} characters.`;
      case "not_found": return "This isn’t open any more. Reload the page.";
      case "slow_down": return "That’s a lot in a short time. Take a break and try again later.";
    }
  }
  return memberError(e);
}

/** One lesson's workbook: what WCF asks, what this member wrote, and the words in every box they haven't saved yet. */
export interface Book {
  side: Side; n: number; page: WorkbookPage | null; problem: "off" | "down" | null; retry: () => void; entries: WorkbookEntry[];
  busy: boolean; msg: { ok: boolean; text: string } | null; support: number;
  /** Which box the last answer belongs beside. */
  at: string;
  save: (at: string, v: { kind: EntryKind; topic?: ThoughtTopic | null; prompt?: WorkbookPrompt; entry?: WorkbookEntry; slide?: Slide | null; text: string }) => Promise<boolean>;
  remove: (at: string, e: WorkbookEntry) => Promise<boolean>;
  drafts: Map<string, string>;
}
export function useBook(side: Side, n: number, onEnd: (why: string) => void): Book {
  const get = useCallback(() => memberApi.workbookPage(side, n), [side, n]);
  const r = useMemberRead(get, onEnd);
  const [entries, setEntries] = useState<WorkbookEntry[]>([]);
  const [support, setSupport] = useState(0);
  const [at, setAt] = useState("");
  const drafts = useRef(new Map<string, string>());
  const { busy, msg, act } = useActs(bookError, onEnd);
  useEffect(() => {
    if (!r.data) return;
    setEntries(r.data.entries);
    // An answer on their screen has been seen. If this doesn't get through, it is still called new next time.
    if (r.data.entries.some((e) => e.fresh)) memberApi.workbookSeen(side, n).catch(() => undefined);
  }, [r.data, side, n]);
  const save: Book["save"] = (where, v) => {
    setAt(where);
    return act(async () => {
      const shared = v.entry ? v.entry.shared : sharedFor(v.kind, v.prompt ?? null);
      const done = await memberApi.workbookSave({ side, n, kind: v.kind, topic: v.topic ?? null, prompt: v.prompt?.ref ?? null, entry: v.entry?.ref ?? null, slide: v.slide ?? null, text: v.text, shared });
      setEntries((all) => (v.entry ? all.map((e) => (e.ref === v.entry!.ref ? done.entry : e)) : [done.entry, ...all]));
      if (done.support) setSupport((x) => x + 1);
      return v.entry ? "Saved." : v.kind === "Question" ? "Sent to WCF. The answer will show here." : shared ? "Saved, and WCF can read it." : "Saved. Only you can see it.";
    });
  };
  const remove: Book["remove"] = (where, e) => {
    setAt(where);
    return act(async () => {
      await memberApi.workbookRemove(e.ref);
      setEntries((all) => all.filter((x) => x.ref !== e.ref));
      return "Removed.";
    });
  };
  return { side, n, page: r.data, problem: r.problem, retry: r.retry, entries, busy, msg, support, at, save, remove, drafts: drafts.current };
}

function Down({ book }: { book: Book }) {
  if (book.problem !== "down") return null;
  return <p className="error" role="alert">We can&rsquo;t show your workbook right now. <button type="button" className="link-btn" onClick={book.retry}>Try again</button></p>;
}

/** What happened to the box or the entry it stands beside. */
function Said({ book, at }: { book: Book; at: string }) {
  if (book.at !== at) return null;
  return <><Message msg={book.msg} near />{book.support > 0 && <SupportNote key={book.support} />}</>;
}

/** One box. at names it, so words not saved yet are still there after a look at another slide. */
function Box({ book, at, label, hint, was = "", button, hold = false, onSave, onCancel }: {
  book: Book; at: string; label: string; hint: string; was?: string; button: string; hold?: boolean; onSave: (text: string) => Promise<boolean>; onCancel?: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(() => book.drafts.get(at) ?? was);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const left = WORKBOOK_MAX.text - text.trim().length;
  const type = (v: string) => { setText(v); book.drafts.set(at, v); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (hold || !text.trim() || left < 0 || book.busy) return;
    void onSave(text.trim()).then((ok) => {
      if (!ok) return;
      book.drafts.delete(at);
      setText("");
      onCancel?.();
    });
  };
  return (
    <form className="book-box" onSubmit={submit}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea ref={ref} id={id} rows={4} value={text} maxLength={WORKBOOK_MAX.text * 2} aria-describedby={`${id}-h`} onChange={(e) => type(e.target.value)} />
        <p className="hint" id={`${id}-h`}>{hint}{left < 200 ? ` ${left >= 0 ? `${left} characters left.` : `${-left} characters too long.`}` : ""}</p>
      </div>
      <div className="search-row">
        <button type="submit" className="btn-red" disabled={book.busy || hold || !text.trim() || left < 0}>{book.busy ? "Saving…" : button}</button>
        {onCancel && <button type="button" className="link-btn" onClick={() => { book.drafts.delete(at); onCancel(); }}>Cancel</button>}
      </div>
    </form>
  );
}

const WAYS = [
  { kind: "Note", name: "Take a note", label: "Your note", button: "Save my note", hint: MINE },
  { kind: "Question", name: "Ask a question", label: "Your question", button: "Send my question", hint: `${THEIRS} The answer shows here. ${NOT_NOW}` },
  { kind: "Thought", name: "Say what you think", label: "In your words", button: "Send", hint: `${THEIRS} It helps WCF make the lesson better. ${NOT_NOW}` },
] as const;

/** Take a note, ask a question, or say what you think. One box at a time. */
function Writer({ book, slide, labelledBy }: { book: Book; slide: Slide | null; labelledBy: string }) {
  const place = slide ? `s${slide.n}` : "all";
  const [open, setOpen] = useState<EntryKind | null>(() => WAYS.find((w) => book.drafts.get(`${place}-${w.kind}`))?.kind ?? null);
  const [topic, setTopic] = useState<ThoughtTopic | null>(null);
  const way = WAYS.find((w) => w.kind === open), about = useId();
  return (
    <div className="book-write">
      <div className="quick" role="group" aria-labelledby={labelledBy}>
        {WAYS.map((w) => <button key={w.kind} type="button" className="chip" aria-pressed={open === w.kind} onClick={() => setOpen(open === w.kind ? null : w.kind)}>{w.name}</button>)}
      </div>
      <Said book={book} at={place} />
      {way?.kind === "Thought" && (
        <>
          <p className="book-about" id={about}>What is it about?</p>
          <div className="quick" role="group" aria-labelledby={about}>
            {THOUGHT_TOPICS.map((t) => <button key={t} type="button" className="chip" aria-pressed={topic === t} onClick={() => setTopic(t)}>{t.replace("'", "’")}</button>)}
          </div>
        </>
      )}
      {way && (
        <Box key={way.kind} book={book} at={`${place}-${way.kind}`} label={way.label} hint={way.hint} button={way.button} hold={way.kind === "Thought" && !topic}
          onSave={(text) => book.save(place, { kind: way.kind, topic: way.kind === "Thought" ? topic : null, slide, text })} onCancel={() => { setOpen(null); setTopic(null); }} />
      )}
    </div>
  );
}

/** Something they wrote, with who can read it, WCF's answer, and a way to change or remove it. */
function Entry({ book, e, where = false, plain = false }: { book: Book; e: WorkbookEntry; where?: boolean; plain?: boolean }) {
  const [doing, setDoing] = useState<"edit" | "remove" | null>(null);
  const at = `e-${e.ref}`, name = e.kind === "Thought" ? (e.topic ?? "Something else").replace("'", "’") : e.kind;
  return (
    <li className="book-entry">
      <p className="book-meta">
        {!plain && <strong>{name}</strong>}
        <span>{whichDay(`${e.on}T12:00:00`)}</span>
        {where && e.slide && <span>Slide {e.slide.n}{e.slide.title && `: ${e.slide.title}`}</span>}
        <span className="book-who">{e.shared ? "WCF can read this" : "Only you"}</span>
      </p>
      {doing === "edit" ? (
        <Box book={book} at={`${at}-edit`} was={e.text} label="Change your words" hint={e.shared ? THEIRS : MINE} button="Save"
          onSave={(text) => book.save(at, { kind: e.kind, topic: e.topic, entry: e, slide: e.slide, text })} onCancel={() => setDoing(null)} />
      ) : <p className="book-text">{e.text}</p>}
      {e.answered && (
        <div className="book-answer">
          <p className="book-meta"><strong>WCF&rsquo;s answer</strong>{e.fresh && <span className="tag">New</span>}</p>
          <p className="book-text">{e.answer ?? "WCF answered this one in person or in class."}</p>
        </div>
      )}
      {e.kind === "Question" && !e.answered && <p className="hint">Not answered yet.</p>}
      {doing === null && (
        <p className="book-do">
          {!e.answered && <button type="button" className="link-btn" disabled={book.busy} onClick={() => setDoing("edit")}>Change<span className="sr-only"> this {name.toLowerCase()}</span></button>}
          <button type="button" className="link-btn" disabled={book.busy} onClick={() => setDoing("remove")}>Remove<span className="sr-only"> this {name.toLowerCase()}</span></button>
        </p>
      )}
      {doing === "remove" && (
        <Sure label="Remove this" busy={book.busy} yes="Remove it" no="Keep it" onYes={() => void book.remove("list", e)} onNo={() => setDoing(null)}>
          Remove this for good?{e.shared && " WCF won’t be able to read it any more either."}
        </Sure>
      )}
      <Said book={book} at={at} />
    </li>
  );
}

function Entries({ book, list, where, empty }: { book: Book; list: WorkbookEntry[]; where?: boolean; empty?: string }) {
  return (
    <>
      <Said book={book} at="list" />
      {list.length === 0 ? empty && <p className="empty">{empty}</p> : <ul className="book-list">{list.map((e) => <Entry key={e.ref} book={book} e={e} where={where} />)}</ul>}
    </>
  );
}

/** One question or exercise from WCF: its box, then what they wrote. */
function Prompt({ book, p }: { book: Book; p: WorkbookPrompt }) {
  const [open, setOpen] = useState(() => book.drafts.has(`p-${p.ref}`));
  const mine = book.entries.filter((e) => e.prompt === p.ref), at = `p-${p.ref}`;
  return (
    <li className="book-prompt">
      <h3>{p.text}</h3>
      {p.help && p.help.split(/\n+/).map((x, i) => <p key={i} className="book-help">{x}</p>)}
      <Said book={book} at={at} />
      {(mine.length === 0 || p.again) && (open ? (
        <Box book={book} at={at} label="Your answer" hint={p.shared ? `${THEIRS} ${NOT_NOW}` : MINE} button="Save my answer"
          onSave={(text) => book.save(at, { kind: "Answer", prompt: p, text })} onCancel={() => setOpen(false)} />
      ) : (
        <p><button type="button" className="btn-line" onClick={() => setOpen(true)}>{mine.length ? "Write another" : "Write your answer"}<span className="sr-only">: {p.text}</span></button></p>
      ))}
      {mine.length > 0 && <ul className="book-list">{mine.map((e) => <Entry key={e.ref} book={book} e={e} plain />)}</ul>}
    </li>
  );
}

/** How many of a section's questions have an answer. One that repeats counts once. */
const answered = (book: Book, prompts: WorkbookPrompt[]) => prompts.filter((p) => book.entries.some((e) => e.prompt === p.ref)).length;

/** A module's lesson, with its workbook where that is switched on. Only for a module that is open to them. */
export function WithBook({ n, onEnd, children }: { n: number; onEnd: (why: string) => void; children: (book: Book) => ReactNode }) {
  return children(useBook("dogs", n, onEnd));
}

/** A dog module: right under each slide, what this member writes about that slide. */
export function SlideNotes({ book, slide }: { book: Book; slide: Slide }) {
  if (book.problem === "off" || (!book.page && !book.problem)) return null;
  const here = book.entries.filter((e) => e.kind !== "Answer" && e.slide?.n === slide.n);
  return (
    <section className="panel" aria-labelledby="slide-book-h">
      <div className="panel-head"><h2 id="slide-book-h">Your notes on this slide</h2></div>
      <Down book={book} />
      {book.page && <><Writer book={book} slide={slide} labelledBy="slide-book-h" /><Entries book={book} list={here} /></>}
    </section>
  );
}

/** A dog module's whole workbook, folded: WCF's questions, and everything they wrote on any slide. */
export function ModuleBook({ book, lesson }: { book: Book; lesson: boolean }) {
  const news = book.entries.some((e) => e.fresh);
  const [open, setOpen] = useState(!lesson || location.hash === "#book-h");
  useEffect(() => { if (news) setOpen(true); }, [news]);
  useAtHash(book.page !== null);
  if (!book.page) return lesson || book.problem === "off" ? null : <Down book={book} />;
  const { prompts } = book.page, wrote = book.entries.filter((e) => e.kind !== "Answer" || !e.prompt);
  return (
    <section className="panel book-all" aria-labelledby="book-h">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary><h2 id="book-h" tabIndex={-1}>Your Module {book.n} workbook</h2><span className="progress">{[prompts.length > 0 && `${answered(book, prompts)} of ${prompts.length} questions answered`, wrote.length > 0 && `${wrote.length} ${wrote.length === 1 ? "note" : "notes"}`].filter(Boolean).join(", ") || "Nothing written yet"}</span></summary>
        {bySection(prompts).map((s) => (
          <div key={s.section ?? ""} className="book-part">
            {s.section && <p className="book-section">{s.section}</p>}
            <ul className="book-prompts">{s.prompts.map((p) => <Prompt key={p.ref} book={book} p={p} />)}</ul>
          </div>
        ))}
        <div className="book-part">
          <p className="book-section" id="book-wrote">Everything you wrote</p>
          {!lesson && <Writer book={book} slide={null} labelledBy="book-wrote" />}
          <Entries book={book} list={wrote} where empty={lesson ? "What you write under a slide shows here too." : undefined} />
        </div>
      </details>
    </section>
  );
}

/** One week of the Resiliency workbook: /member/class/workbook/<week>. */
export function WeekBookPage({ week, onEnd }: { week: number; onEnd: (why: string) => void }) {
  const book = useBook("class", week, onEnd);
  const sections = useMemo(() => bySection(book.page?.prompts ?? []), [book.page]);
  const wrote = book.entries.filter((e) => e.kind !== "Answer" || !e.prompt);
  return (
    <>
      <h1>Week {week} workbook</h1>
      {book.page?.title && <p className="lede">{book.page.title}</p>}
      <nav className="book-weeks" aria-label="Weeks">
        {lessonsOf("class").map((w) => <a key={w} href={lessonHref("class", w)} onClick={onLink} className="chip" aria-current={w === week ? "page" : undefined}><span className="sr-only">Week </span>{w}</a>)}
      </nav>
      {!book.page && !book.problem && <p className="empty">Loading…</p>}
      {book.problem === "off" && <p className="notice-plain">Your workbook will open here soon.</p>}
      <Down book={book} />
      {book.page && (
        <>
          <section className="panel" aria-labelledby="write-h">
            <div className="panel-head"><h2 id="write-h">Notes and questions</h2></div>
            <Writer book={book} slide={null} labelledBy="write-h" />
            <Entries book={book} list={wrote} empty="Write here during class or after. Your notes stay yours." />
          </section>
          {sections.map((s, i) => (
            <section key={s.section ?? ""} className="panel" aria-labelledby={`part-${i}`}>
              <div className="panel-head"><h2 id={`part-${i}`}>{s.section ?? "Questions to think about"}</h2><span className="progress">{answered(book, s.prompts)} of {s.prompts.length} answered</span></div>
              <ul className="book-prompts">{s.prompts.map((p) => <Prompt key={p.ref} book={book} p={p} />)}</ul>
            </section>
          ))}
        </>
      )}
    </>
  );
}

/** On My class: a way into each week, and where an answer is waiting. */
export function WorkbookPanel({ onEnd, pdf }: { onEnd: (why: string) => void; pdf: ReactNode }) {
  const places = useMemberRead(memberApi.workbook, onEnd).data?.places.filter((p) => p.side === "class") ?? [];
  const news = places.filter((p) => p.news > 0);
  return (
    <section className="panel" aria-labelledby="book-h">
      <div className="panel-head"><h2 id="book-h">Your workbook</h2></div>
      <p>Take notes, answer each week&rsquo;s questions and ask WCF anything. Pick a week.</p>
      {news.map((p) => <p key={p.n} className="notice-plain"><a href={lessonHref("class", p.n)} onClick={onLink}>WCF answered your question in {lessonName("class", p.n)}</a></p>)}
      <nav className="book-weeks" aria-label="Workbook weeks">
        {lessonsOf("class").map((w) => {
          const wrote = places.some((p) => p.n === w && p.written > 0);
          return <a key={w} href={lessonHref("class", w)} onClick={onLink} className="chip"><span className="sr-only">Week </span>{w}{wrote && <><span aria-hidden="true">&nbsp;✓</span><span className="sr-only">, you wrote here</span></>}</a>;
        })}
      </nav>
      {pdf}
    </section>
  );
}
