import "../styles/workbook.css";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { onLink } from "../lib/router";
import { useAtHash } from "../lib/useAtHash";
import {
  BOOK_HREF, READ_BY, THOUGHT_TOPICS, WORKBOOK_MAX, bySection, entryInput, everyWeek, lessonHref, lessonName, lessonsOf,
  type EntryBox, type EntryKind, type Side, type ThoughtTopic, type WorkbookEntry, type WorkbookPage, type WorkbookPrompt,
} from "../lib/workbook";
import { memberApi, memberError } from "./api";
import { draftsOf, type Drafts } from "./book-drafts";
import { Sure, SupportNote, useActs, whichDay } from "./forum-parts";
import { Message, useMemberRead } from "./parts";
import { BranchCues, CarriedForward, WeekCheck, useSession } from "./WeekParts";
import { BookFrontPage, ReadPanel, WholeBookPage } from "./WorkbookGuide";

type Slide = { n: number; title: string };
/** Once at the top, never under a box (Seth, Dec 24 2026). */
const ReadBy = () => <p className="book-readby">{READ_BY}</p>;

function bookError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "workbook_changed": return "This page changed a moment ago. Your words are still in the box: copy them, then reload the page.";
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
  /** The entries, and the one just removed still in its place, so "Removed." shows where it was. */
  rows: WorkbookEntry[]; gone: string | null;
  busy: boolean; msg: { ok: boolean; text: string } | null; support: number;
  /** Which box the last answer belongs beside. */
  at: string;
  save: (at: string, v: EntryBox) => Promise<boolean>;
  remove: (at: string, e: WorkbookEntry) => Promise<boolean>;
  drafts: Drafts;
}
export function useBook(side: Side, n: number, onEnd: (why: string) => void): Book {
  const get = useCallback(() => memberApi.workbookPage(side, n), [side, n]);
  const r = useMemberRead(get, onEnd);
  const [rows, setRows] = useState<WorkbookEntry[]>([]);
  const [gone, setGone] = useState<string | null>(null);
  const entries = useMemo(() => rows.filter((e) => e.ref !== gone), [rows, gone]);
  const [support, setSupport] = useState(0);
  const [at, setAt] = useState("");
  const { busy, msg, act } = useActs(bookError);
  useEffect(() => {
    if (!r.data) return;
    setRows(r.data.entries);
    setGone(null);
    // An answer on their screen has been seen. If this doesn't get through, it is still called new next time.
    if (r.data.entries.some((e) => e.fresh)) memberApi.workbookSeen(side, n).catch(() => undefined);
  }, [r.data, side, n]);
  const save: Book["save"] = (where, v) => {
    setAt(where);
    return act(async () => {
      const done = await memberApi.workbookSave(entryInput(side, n, v));
      setRows((all) => (v.entry ? all.map((e) => (e.ref === v.entry!.ref ? done.entry : e)) : [done.entry, ...all]));
      if (done.support) setSupport((x) => x + 1);
      return v.entry ? "Saved." : v.kind === "Question" ? "Sent to WCF. The answer will show here." : v.kind === "Thought" ? "Sent to WCF." : "Saved.";
    });
  };
  const remove: Book["remove"] = (where, e) => {
    setAt(where);
    return act(async () => {
      await memberApi.workbookRemove(e.ref);
      setRows((all) => all.filter((x) => x.ref !== gone));
      setGone(e.ref);
      return "Removed.";
    });
  };
  return { side, n, page: r.data, problem: r.problem, retry: r.retry, entries, rows, gone, busy, msg, support, at, save, remove, drafts: useMemo(() => draftsOf(`${side}-${n}`), [side, n]) };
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

/** One box. at names it, so words not saved yet are still there after a look at another slide. still: it was open before anyone asked for it, so it leaves the focus where it is. */
function Box({ book, at, label, was = "", button, hold = false, still = false, onSave, onDone, onCancel }: {
  book: Book; at: string; label: string; was?: string; button: string; hold?: boolean; still?: boolean; onSave: (text: string) => Promise<boolean>; onDone?: () => void; onCancel?: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(() => book.drafts.get(at) ?? was);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!still) ref.current?.focus({ preventScroll: true }); }, []);
  const left = WORKBOOK_MAX.text - text.trim().length;
  const type = (v: string) => { setText(v); book.drafts.set(at, v); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (hold || !text.trim() || left < 0 || book.busy) return;
    void onSave(text.trim()).then((ok) => {
      if (!ok) return;
      book.drafts.delete(at);
      setText("");
      (onDone ?? onCancel)?.();
    });
  };
  return (
    <form className="book-box" onSubmit={submit}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea ref={ref} id={id} rows={4} value={text} maxLength={WORKBOOK_MAX.text * 2} aria-describedby={left < 200 ? `${id}-h` : undefined} onChange={(e) => type(e.target.value)} />
        {left < 200 && <p className="hint" id={`${id}-h`}>{left >= 0 ? `${left} characters left.` : `${-left} characters too long.`}</p>}
      </div>
      <div className="search-row">
        <button type="submit" className="btn-red" disabled={book.busy || hold || !text.trim() || left < 0}>{book.busy ? "Saving…" : button}</button>
        {onCancel && <button type="button" className="link-btn" onClick={() => { book.drafts.delete(at); onCancel(); }}>Cancel</button>}
      </div>
    </form>
  );
}

const WAYS = [
  { kind: "Note", name: "Take a note", label: "Your note", button: "Save my note" },
  { kind: "Question", name: "Ask a question", label: "Your question", button: "Send my question" },
  { kind: "Thought", name: "Say what you think", label: "In your words", button: "Send" },
] as const;

/** Take a note, ask a question, or say what you think. One box at a time. ready: the note box is open from the start, for someone told to write a thing down. */
function Writer({ book, slide, labelledBy, ready = false }: { book: Book; slide: Slide | null; labelledBy: string; ready?: boolean }) {
  const place = slide ? `s${slide.n}` : "all", rest: EntryKind | null = ready ? "Note" : null;
  const [open, setOpen] = useState<EntryKind | null>(() => WAYS.find((w) => book.drafts.get(`${place}-${w.kind}`))?.kind ?? rest);
  const [topic, setTopic] = useState<ThoughtTopic | null>(null);
  const [touched, setTouched] = useState(false);
  const way = WAYS.find((w) => w.kind === open), about = useId();
  const go = (kind: EntryKind | null) => { setTouched(kind !== null && kind !== rest); setOpen(kind ?? rest); };
  return (
    <div className="book-write">
      <div className="quick" role="group" aria-labelledby={labelledBy}>
        {WAYS.map((w) => <button key={w.kind} type="button" className="chip" aria-pressed={open === w.kind} onClick={() => { setTouched(true); setOpen(open === w.kind ? rest : w.kind); }}>{w.name}</button>)}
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
        <Box key={way.kind} book={book} at={`${place}-${way.kind}`} label={way.label} button={way.button} hold={way.kind === "Thought" && !topic}
          still={ready && !touched} onSave={(text) => book.save(place, { kind: way.kind, topic: way.kind === "Thought" ? topic : null, slide, text })}
          onDone={() => { go(null); setTopic(null); }} onCancel={way.kind === rest ? undefined : () => { go(null); setTopic(null); }} />
      )}
    </div>
  );
}

/** Something they wrote, WCF's answer, and a way to change or remove it. spot: which list this is, since a module's page shows an entry in two. */
function Entry({ book, e, spot, where = false, plain = false }: { book: Book; e: WorkbookEntry; spot: string; where?: boolean; plain?: boolean }) {
  const [doing, setDoing] = useState<"edit" | "remove" | null>(null);
  // An answer can't be changed once WCF took its question down: Salesforce refuses it.
  const fixed = e.answered || (e.kind === "Answer" && !e.prompt);
  const at = `${spot}-e-${e.ref}`, name = e.kind === "Thought" ? (e.topic ?? "Something else").replace("'", "’") : e.kind;
  return (
    <li className="book-entry">
      <p className="book-meta">
        {!plain && <strong>{name}</strong>}
        <span>{whichDay(`${e.on}T12:00:00`)}</span>
        {where && e.slide && <span>Slide {e.slide.n}{e.slide.title && `: ${e.slide.title}`}</span>}
      </p>
      {doing === "edit" ? (
        <Box book={book} at={`e-${e.ref}-edit`} was={e.text} label="Change your words" button="Save"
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
          {!fixed && <button type="button" className="link-btn" disabled={book.busy} onClick={() => setDoing("edit")}>Change<span className="sr-only"> this {name.toLowerCase()}</span></button>}
          <button type="button" className="link-btn" disabled={book.busy} onClick={() => setDoing("remove")}>Remove<span className="sr-only"> this {name.toLowerCase()}</span></button>
        </p>
      )}
      {doing === "remove" && (
        <Sure label="Remove this" busy={book.busy} yes="Remove it" no="Keep it" onYes={() => void book.remove(at, e)} onNo={() => setDoing(null)}>
          Remove this for good? WCF won&rsquo;t be able to read it any more either.
        </Sure>
      )}
      <Said book={book} at={at} />
    </li>
  );
}

/** pick: which of the entries this list holds. Where one was just removed, the words that say so stand in its place until the next change. */
export function Entries({ book, spot, pick, where, plain, empty }: { book: Book; spot: string; pick: (e: WorkbookEntry) => boolean; where?: boolean; plain?: boolean; empty?: string }) {
  const said = (e: WorkbookEntry) => book.msg !== null && book.at === `${spot}-e-${e.ref}`;
  const list = book.rows.filter((e) => pick(e) && (e.ref !== book.gone || said(e)));
  return (
    <>
      {empty && !book.entries.some(pick) && <p className="empty">{empty}</p>}
      {list.length > 0 && (
        <ul className="book-list">
          {list.map((e) => (e.ref === book.gone ? <li key={e.ref} className="book-entry"><Message msg={book.msg} near /></li> : <Entry key={e.ref} book={book} e={e} spot={spot} where={where} plain={plain} />))}
        </ul>
      )}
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
        <Box book={book} at={at} label="Your answer" button="Save my answer"
          onSave={(text) => book.save(at, { kind: "Answer", prompt: p, text })} onCancel={() => setOpen(false)} />
      ) : (
        <p><button type="button" className="btn-line" onClick={() => setOpen(true)}>{mine.length ? "Write another" : "Write your answer"}<span className="sr-only">: {p.text}</span></button></p>
      ))}
      <Entries book={book} spot={at} pick={(e) => e.prompt === p.ref} plain />
    </li>
  );
}

/** How many of a section's questions have an answer. One that repeats counts once. */
const answered = (book: Book, prompts: WorkbookPrompt[]) => prompts.filter((p) => book.entries.some((e) => e.prompt === p.ref)).length;

/** A module's lesson, with its workbook where that is switched on. Only for a module that is open to them. */
export function WithBook({ n, onEnd, children }: { n: number; onEnd: (why: string) => void; children: (book: Book) => ReactNode }) {
  return children(useBook("dogs", n, onEnd));
}

/** Everything but the answers that stand under their own question. */
const loose = (e: WorkbookEntry) => e.kind !== "Answer" || !e.prompt;

/** A dog module: right under each slide, what this member writes about that slide. */
export function SlideNotes({ book, slide }: { book: Book; slide: Slide }) {
  if (book.problem === "off" || (!book.page && !book.problem)) return null;
  return (
    <section className="panel" aria-labelledby="slide-book-h">
      <div className="panel-head"><h2 id="slide-book-h">Your notes on this slide</h2></div>
      <Down book={book} />
      {book.page && <><ReadBy /><Writer book={book} slide={slide} labelledBy="slide-book-h" /><Entries book={book} spot={`s${slide.n}`} pick={(e) => e.kind !== "Answer" && e.slide?.n === slide.n} /></>}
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
  const { prompts } = book.page, wrote = book.entries.filter(loose);
  return (
    <section className="panel book-all" aria-labelledby="book-h">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary><h2 id="book-h" tabIndex={-1}>Your Module {book.n} workbook</h2><span className="progress">{[prompts.length > 0 && `${answered(book, prompts)} of ${prompts.length} questions answered`, wrote.length > 0 && `${wrote.length} ${wrote.length === 1 ? "note" : "notes"}`].filter(Boolean).join(", ") || "Nothing written yet"}</span></summary>
        <ReadBy />
        {bySection(prompts).map((s) => (
          <div key={s.section ?? ""} className="book-part">
            {s.section && <p className="book-section">{s.section}</p>}
            <ul className="book-prompts">{s.prompts.map((p) => <Prompt key={p.ref} book={book} p={p} />)}</ul>
          </div>
        ))}
        <div className="book-part">
          <p className="book-section" id="book-wrote">Everything you wrote</p>
          {!lesson && <Writer book={book} slide={null} labelledBy="book-wrote" />}
          <Entries book={book} spot="all" pick={loose} where empty={lesson ? "What you write under a slide shows here too." : undefined} />
        </div>
      </details>
    </section>
  );
}

/** The class workbook: its front page, one week of it, or all of it on one page. */
export function WorkbookPages({ week, all, onEnd }: { week?: number; all?: boolean; onEnd: (why: string) => void }) {
  return all ? <WholeBookPage onEnd={onEnd} /> : week === undefined ? <BookFrontPage onEnd={onEnd} /> : <WeekBookPage key={week} week={week} onEnd={onEnd} />;
}

/** One week of the Resiliency workbook: /member/class/workbook/<week>. In a running class the note box comes first; for someone who finished, what the week teaches does. */
function WeekBookPage({ week, onEnd }: { week: number; onEnd: (why: string) => void }) {
  const book = useBook("class", week, onEnd), session = useSession(week, onEnd);
  // Once both are known, so the note box is never pushed down from under a thumb.
  const page = session.ready ? book.page : null;
  const every = page?.prompts.filter(everyWeek) ?? [];
  const read = page && <ReadPanel id="teach-h" title="What this week teaches" items={page.reading} />;
  useAtHash(page !== null);
  return (
    <>
      <h1>Week {week} workbook</h1>
      {page?.title && <p className="lede">{page.title}</p>}
      <nav className="book-weeks" aria-label="Weeks">
        {lessonsOf("class").map((w) => <a key={w} href={lessonHref("class", w)} onClick={onLink} className="chip" aria-current={w === week ? "page" : undefined}><span className="sr-only">Week </span>{w}</a>)}
      </nav>
      {!page && !book.problem && <p className="empty">Loading…</p>}
      {book.problem === "off" && <p className="notice-plain">Your workbook will open here soon.</p>}
      <Down book={book} />
      {page && (
        <>
          {session.line}
          <ReadBy />
          {session.finished && read}
          <section className="panel" aria-labelledby="write-h">
            <div className="panel-head"><h2 id="write-h">Notes and questions</h2></div>
            <Writer book={book} slide={null} labelledBy="write-h" ready={!session.finished} />
            <Entries book={book} spot="week" pick={loose} />
          </section>
          {!session.finished && read}
          <CarriedForward rows={page.carried} />
          <BranchCues page={page} />
          {bySection(page.prompts.filter((p) => !everyWeek(p))).map((s, i) => (
            <section key={s.section ?? ""} className="panel" aria-labelledby={`part-${i}`}>
              <div className="panel-head"><h2 id={`part-${i}`}>{s.section ?? "Questions to think about"}</h2><span className="progress">{answered(book, s.prompts)} of {s.prompts.length} answered</span></div>
              <ul className="book-prompts">{s.prompts.map((p) => <Prompt key={p.ref} book={book} p={p} />)}</ul>
            </section>
          ))}
          {bySection(every).map((s, i) => (
            <details key={s.section ?? ""} className="panel fold">
              <summary><span className="fold-head"><h2 id={`every-${i}`}>{s.section ?? "Every week"}</h2><span className="fold-said">{answered(book, s.prompts)} of {s.prompts.length} answered</span></span></summary>
              <div className="fold-body"><ul className="book-prompts">{s.prompts.map((p) => <Prompt key={p.ref} book={book} p={p} />)}</ul></div>
            </details>
          ))}
          <WeekCheck week={week} onEnd={onEnd} />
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
      <p>What each week teaches, your notes and answers, and your questions for WCF. Pick a week.</p>
      {news.map((p) => <p key={p.n} className="notice-plain"><a className="go" href={lessonHref("class", p.n)} onClick={onLink}>WCF answered your question in {lessonName("class", p.n)}</a></p>)}
      <nav className="book-weeks" aria-label="Workbook weeks">
        {lessonsOf("class").map((w) => {
          const wrote = places.some((p) => p.n === w && p.written > 0);
          return <a key={w} href={lessonHref("class", w)} onClick={onLink} className="chip"><span className="sr-only">Week </span>{w}{wrote && <><span aria-hidden="true">&nbsp;✓</span><span className="sr-only">, you wrote here</span></>}</a>;
        })}
      </nav>
      <p><a className="go" href={BOOK_HREF} onClick={onLink}>Open the whole workbook</a></p>
      {pdf}
    </section>
  );
}
