import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { PageTabs } from "../components/PageTabs";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError } from "../lib/api";
import { titleClass } from "../lib/format";
import {
  CHECKIN_TABS, TOTAL_QUESTIONS, answered, blanks, checkinHref, emptyAnswers, emptyIntake, intakeMissing, phoneOk,
  type Answers, type CheckinSection, type CheckinTab, type Intake, type MemberCheckin, type ScaleKey,
} from "../lib/checkin";
import { onLinkUp } from "../lib/router";
import { memberApi, memberError } from "./api";
import { isSignedOut } from "./keep-page";
import { Check, Message, useMemberRead } from "./parts";
import { LessonPage, PastTab } from "./PastCheckins";
import { SupportWords } from "./SupportWords";
import { useFormTime } from "./useFormTime";

type Open = Extract<MemberCheckin, { state: "open" }>;
type Page = { kind: "consent" } | { kind: "about" } | { kind: "section"; section: CheckinSection } | { kind: "review" };

/** Answers are kept a little while after the last one, so a long part isn't lost if the tab closes. */
const QUIET_SAVE_MS = 20_000;

/**
 * "Check-in": the Resiliency intake and every follow-up, one part per page. Answers so far are kept in Salesforce on every
 * page turn, so a member can stop and come back. Handing in makes the same record the website forms make. The form never shows a
 * score. After a high-risk check-in they read the words approved for that (SupportWords), and nothing else on that screen.
 *
 * Past results, progress and the lessons are tabs beside it (Seth, Dec 29 2026: "It shouldn't just be displayed right there. It
 * should have tabs"; PastCheckins.tsx). A check-in half filled in stays on the page, hidden, while another tab is open.
 */
export function CheckinPage({ tab, lesson, book, onEnd }: { tab: CheckinTab; lesson?: string; book: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.checkin, onEnd);
  const past = useMemberRead(memberApi.pastCheckins, onEnd);
  const items = useMemberRead(memberApi.progress, onEnd).data?.items ?? [];
  const [done, setDone] = useState<{ label: string; support: boolean } | null>(null);
  const d = r.data;
  // The tabs come before the first question is shown, so nothing moves under someone's finger. Once a form is up it stays up:
  // taken down and put back, it would start again from the answers it first opened with.
  const settled = useRef(false);
  if (past.data !== null || past.problem !== null) settled.current = true;
  const ready = settled.current;
  if (done) return done.support ? <Support label={done.label} /> : <HandedIn label={done.label} />;
  if (d?.state === "received" && d.support) return <Support label={d.label} />;

  const { checkins = [], lessons = [] } = past.data ?? {};
  const has: Record<CheckinTab, boolean> = { "": true, results: checkins.length > 0, progress: items.length > 0, lessons: lessons.length > 0 };
  const tabs = CHECKIN_TABS.filter((t) => has[t.key] || t.key === tab);
  const row = tabs.length > 1 && <PageTabs label="Check-in" tabs={tabs.map((t) => ({ href: checkinHref(t.key), label: t.label, on: t.key === tab }))} />;
  return (
    <>
      {tab === "" && (!d || !ready || d.state !== "open") && <><h1>Check-in</h1>{row}</>}
      <div hidden={tab !== ""}>
        {(!d || !ready) && !r.problem && <p className="empty">Loading…</p>}
        {r.problem === "off" && <p className="notice-plain">Check-ins will open here soon. Until then, WCF will email you a link to each one.</p>}
        {r.problem === "down" && (
          <p className="error" role="alert">We can&rsquo;t open your check-in right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
        )}
        {ready && d?.state === "none" && (
          <p className="notice-plain">You don&rsquo;t have a check-in to fill in right now. WCF will email you when your next one opens, and it will be here.</p>
        )}
        {ready && d?.state === "unavailable" && (
          <p className="notice-plain">Your check-in can&rsquo;t open here right now. Please try again later. If it keeps happening, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        )}
        {ready && d?.state === "received" && <p className="notice-ok">Thank you. WCF has your {d.label.toLowerCase()}. There&rsquo;s nothing more to do for this one.</p>}
        {ready && d?.state === "open" && <CheckinForm c={d} tabs={tab === "" && row} shown={tab === ""} onDone={(support) => setDone({ label: d.label, support })} onGone={r.retry} />}
      </div>
      {tab !== "" && (lesson !== undefined ? <LessonPage read={past} lesson={lesson} book={book} />
        : <><h1>Check-in</h1>{row}<PastTab tab={tab} read={past} items={items} /></>)}
    </>
  );
}

function HandedIn({ label }: { label: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <>
      <h1 ref={ref} tabIndex={-1}>Thank you</h1>
      <p className="notice-ok" role="status">WCF has your {label.toLowerCase()}.</p>
      <p>
        Some of these questions are about hard things. If they stirred something up, you don&rsquo;t have to wait: <a href="tel:988">call 988</a> and
        press 1, or <a href="sms:838255">text 838255</a>, any time. To talk with someone at WCF, choose &ldquo;Ask WCF to call me&rdquo; on My steps.
      </p>
      <p><a className="go" href="/member" onClick={onLinkUp}>Go to My steps</a></p>
    </>
  );
}

/** After a high-risk check-in: the approved words, first and whole. Nothing here says which answers led to it. */
function Support({ label }: { label: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <>
      <h1 ref={ref} tabIndex={-1} className={titleClass(label)}>{label}</h1>
      <SupportWords />
      <p>WCF has your {label.toLowerCase()}.</p>
      <p><a className="go" href="/member" onClick={onLinkUp}>Go to My steps</a></p>
    </>
  );
}

function CheckinForm({ c, onDone, onGone, tabs, shown }: { c: Open; tabs: ReactNode; shown: boolean; onDone: (support: boolean) => void; onGone: () => void }) {
  const pages = useMemo<Page[]>(() => [
    ...(c.intake ? [{ kind: "consent" } as const, { kind: "about" } as const] : []),
    ...c.sections.map((section) => ({ kind: "section", section }) as const),
    { kind: "review" } as const,
  ], [c]);
  const [step, setStep] = useState(() => Math.min(c.draft?.step ?? 0, pages.length - 1));
  const [answers, setAnswers] = useState<Answers>(() => c.draft?.answers ?? emptyAnswers());
  const [intake, setIntake] = useState<Intake>(() => c.draft?.intake ?? emptyIntake());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(c.draft ? { ok: true, text: "Welcome back. Your answers so far are saved, so you can pick up where you left off." } : null);
  const [tried, setTried] = useState(false);
  const [reminded, setReminded] = useState<number | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const dirty = useRef(false);
  /** The words about being signed out, while they show. */
  const outSaid = useRef<string | null>(null);
  const latest = useRef({ step, answers, intake });
  latest.current = { step, answers, intake };

  const consent = c.consent;
  const page = pages[step];
  // How long each part took, never an answer (the member privacy notice says so).
  const time = useFormTime(c.wave, page.kind === "section" ? page.section.key : page.kind, shown);

  /** Keep the answers so far. Quiet: a failed save never stops them, the next one carries everything. */
  const keep = useCallback(async (at: number): Promise<"ok" | "gone" | "failed" | "out"> => {
    const v = latest.current;
    dirty.current = false; // an answer picked while this is on its way marks it again
    try {
      await memberApi.saveCheckin("draft", { wave: c.wave, step: at, answers: v.answers, intake: c.intake ? v.intake : null });
      // Signed in again in another tab: those words are no longer true.
      const old = outSaid.current;
      outSaid.current = null;
      if (old) setMsg((m) => (m?.text === old ? null : m));
      return "ok";
    } catch (e) {
      dirty.current = true;
      if (isSignedOut(e)) {
        // Said once by the quiet saves: the message takes the keyboard's place when it appears.
        const text = outSaid.current = memberError(e);
        setMsg((m) => (m?.text === text ? m : { ok: false, text }));
        return "out";
      }
      if (e instanceof ApiError && e.code === "not_open") return "gone";
      return "failed";
    }
  }, [c.wave, c.intake]);

  // A quiet save a little after the last answer, and one more when they leave the page.
  useEffect(() => {
    const t = window.setInterval(() => { if (dirty.current && !busy) void keep(latest.current.step); }, QUIET_SAVE_MS);
    return () => window.clearInterval(t);
  }, [keep, busy]);
  useEffect(() => () => { if (dirty.current) void keep(latest.current.step); }, [keep]);

  // A new page: its heading is read out and the page starts at the top.
  useEffect(() => {
    if (!moved.current) return;
    head.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  const answer = (key: ScaleKey, i: number, v: number) => {
    dirty.current = true;
    setAnswers((a) => ({ ...a, [key]: a[key].map((x, k) => (k === i ? v : x)) }));
  };
  const changeIntake = (p: Partial<Intake>) => {
    dirty.current = true;
    setIntake((x) => ({ ...x, ...p }));
  };

  const go = async (to: number) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await keep(to);
    setBusy(false);
    if (r === "gone") return onGone();
    // Signed out: earlier pages can still be looked at and copied from, but going on would only lose more.
    if (r === "out" && to > step) return;
    moved.current = true;
    setTried(false);
    setReminded(null);
    if (r !== "out") setMsg(r === "failed" ? { ok: false, text: "We couldn't save your answers just now. They are still here, and we'll try again on the next page." } : null);
    setStep(to);
  };

  /** What stops them going on from this page (only the intake's own questions). */
  const missing = page.kind === "consent" ? intakeMissing(intake, false).filter((x) => x === "agree" || x === "research")
    : page.kind === "about" && consent ? intakeMissing(intake, consent.needPhone).filter((x) => x === "veteran" || x === "phone")
      : [];

  const next = () => {
    if (missing.length) {
      setTried(true);
      window.setTimeout(() => document.getElementById(`ck-err-${missing[0]}`)?.focus(), 0);
      return;
    }
    if (page.kind === "section" && blanks(answers, page.section.key).length && reminded !== step) {
      setReminded(step);
      return;
    }
    void go(step + 1);
  };

  const later = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await keep(step);
    setBusy(false);
    if (r === "gone") return onGone();
    if (r !== "out") setMsg(r === "ok" ? { ok: true, text: "Saved. Come back to Check-in any time to finish." } : { ok: false, text: "We couldn't save just now. Please try again in a minute." });
  };

  const handIn = async () => {
    if (busy) return;
    if (c.intake && consent) {
      const gap = intakeMissing(intake, consent.needPhone);
      if (gap.length) { void go(gap[0] === "agree" || gap[0] === "research" ? 0 : 1).then(() => setTried(true)); return; }
    }
    setBusy(true);
    setMsg(null);
    try {
      const saved = await memberApi.saveCheckin("submit", { wave: c.wave, step, answers, intake: c.intake ? intake : null });
      dirty.current = false;
      time.finish();
      onDone(saved.support === true);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.code === "not_open") return onGone();
      setMsg({ ok: false, text: memberError(e) });
    }
  };

  /** The blanks they were reminded about on this page. None once they answer them, so the reminder goes and the button is "Next" again. */
  const left = page.kind === "section" && reminded === step ? blanks(answers, page.section.key) : [];
  const title = page.kind === "consent" ? consent!.title : page.kind === "about" ? "About you" : page.kind === "section" ? page.section.title : "Hand it in";
  const isLast = page.kind === "review";
  return (
    <div className="checkin">
      <h1 className={titleClass(c.label)}>{c.label}</h1>
      {tabs}
      <p className="ck-progress">Part {step + 1} of {pages.length}</p>
      <div className="ck-bar" aria-hidden="true"><span style={{ width: `${Math.round(((step + 1) / pages.length) * 100)}%` }} /></div>
      <Message msg={msg} />
      <h2 ref={head} tabIndex={-1} className="ck-title">{title}</h2>
      <div className="ck-page">
        {page.kind === "consent" && consent && <ConsentPage consent={consent} intake={intake} change={changeIntake} tried={tried} />}
        {page.kind === "about" && consent && <AboutPage consent={consent} intake={intake} change={changeIntake} tried={tried} />}
        {page.kind === "section" && <SectionPage s={page.section} values={answers[page.section.key]} pick={(i, v) => answer(page.section.key, i, v)} />}
        {page.kind === "review" && <Review c={c} answers={answers} pages={pages} jump={(i) => void go(i)} />}
      </div>
      {left.length > 0 && <BlankNote numbers={left} />}
      <div className="ck-nav">
        {isLast
          ? <button type="button" className="btn-red" disabled={busy} onClick={() => void handIn()}>{busy ? "Handing in…" : "Hand in my check-in"}</button>
          : <button type="button" className="btn-red" disabled={busy} onClick={next}>{left.length ? "Go on anyway" : "Next"}</button>}
        {step > 0 && <button type="button" className="btn-back quiet" disabled={busy} onClick={() => void go(step - 1)}>Back</button>}
        {!isLast && <button type="button" className="link-btn" disabled={busy} onClick={() => void later()}>Save and finish later</button>}
      </div>
    </div>
  );
}

/** Shown once when they move on with questions blank. Blanks are allowed, as on the website form. */
function BlankNote({ numbers }: { numbers: number[] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const list = numbers.length === 1 ? `question ${numbers[0]}`
    : numbers.length <= 5 ? `questions ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`
      : `${numbers.length} questions`;
  return (
    <p ref={ref} tabIndex={-1} role="alert" className="notice-plain">
      You left {list} blank. Answering every question gives the truest picture of how you&rsquo;re doing. You can answer {numbers.length === 1 ? "it" : "them"} now, or choose &ldquo;Go on anyway&rdquo;.
    </p>
  );
}

function Paragraphs({ list }: { list: string[] }) {
  return <>{list.map((p, i) => <p key={i}>{p}</p>)}</>;
}

function FieldError({ id, show, children }: { id: string; show: boolean; children: ReactNode }) {
  return show ? <p id={id} tabIndex={-1} className="error" role="alert">{children}</p> : null;
}

function YesNo({ name, value, yes, no, onPick }: { name: string; value: "yes" | "no" | null; yes: string; no: string; onPick: (v: "yes" | "no") => void }) {
  return (
    <div className="ck-choices">
      {([["yes", yes], ["no", no]] as const).map(([v, label]) => (
        <label key={v} className={`answer${value === v ? " on" : ""}`}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onPick(v)} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

type IntakeProps = { consent: NonNullable<Open["consent"]>; intake: Intake; change: (p: Partial<Intake>) => void; tried: boolean };

function ConsentPage({ consent, intake, change, tried }: IntakeProps) {
  return (
    <div className="ck-text">
      <Paragraphs list={consent.paragraphs} />
      <FieldError id="ck-err-agree" show={tried && !intake.agree}>Check the box to agree before you go on.</FieldError>
      <Check checked={intake.agree} onChange={(v) => change({ agree: v })}>{consent.agree}</Check>
      <h3>{consent.researchTitle}</h3>
      <Paragraphs list={consent.research} />
      <fieldset className="q">
        <legend>Your answer about research use</legend>
        <FieldError id="ck-err-research" show={tried && !intake.research}>Choose yes or no. Either answer is fine.</FieldError>
        <YesNo name="ck-research" value={intake.research} yes={consent.researchYes} no={consent.researchNo} onPick={(v) => change({ research: v })} />
      </fieldset>
    </div>
  );
}

function AboutPage({ consent, intake, change, tried }: IntakeProps) {
  const id = useId();
  const badPhone = tried && consent.needPhone && !(intake.phone && phoneOk(intake.phone));
  return (
    <div className="stack">
      <fieldset className="q">
        <legend>{consent.veteran}</legend>
        <FieldError id="ck-err-veteran" show={tried && !intake.veteran}>Choose yes or no.</FieldError>
        <YesNo name="ck-veteran" value={intake.veteran} yes="Yes" no="No" onPick={(v) => change({ veteran: v, ...(v === "no" ? { branches: [] } : {}) })} />
      </fieldset>
      {intake.veteran === "yes" && consent.branches.length > 0 && (
        <fieldset className="q">
          <legend>{consent.branch} <span className="hint-inline">(choose any that fit)</span></legend>
          <div className="ck-choices">
            {consent.branches.map((b) => (
              <Check key={b} checked={intake.branches.includes(b)} onChange={(on) => change({ branches: on ? [...intake.branches, b] : intake.branches.filter((x) => x !== b) })}>{b}</Check>
            ))}
          </div>
        </fieldset>
      )}
      {consent.needPhone && (
        <div className="field">
          <label htmlFor={`${id}-phone`}>{consent.phone}</label>
          <p className="hint" id={`${id}-hint`}>WCF doesn&rsquo;t have a phone number for you yet. Include the area code.</p>
          <FieldError id="ck-err-phone" show={badPhone}>Type a phone number with its area code, like 555 123 4567.</FieldError>
          <input id={`${id}-phone`} type="tel" name="tel" autoComplete="tel" inputMode="tel" maxLength={30} value={intake.phone ?? ""}
            aria-describedby={`${id}-hint${badPhone ? " ck-err-phone" : ""}`} aria-invalid={badPhone || undefined}
            onChange={(e) => change({ phone: e.target.value || null })} />
        </div>
      )}
    </div>
  );
}

function SectionPage({ s, values, pick }: { s: CheckinSection; values: (number | null)[]; pick: (i: number, v: number) => void }) {
  const done = values.filter((v) => v !== null).length;
  return (
    <>
      {s.about && <p>{s.about}</p>}
      <p className="ck-ask">{s.ask}</p>
      <p className="hint">{done} of {s.items.length} answered</p>
      <ol className="ck-questions">
        {s.items.map((q, i) => (
          <li key={i}>
            <fieldset className="q">
              <legend><span className="q-n">{i + 1}.</span> {q}</legend>
              <div className={`ck-choices${s.choices.length <= 6 ? ` cols-${s.choices.length}` : ""}`}>
                {s.choices.map((ch) => (
                  <label key={ch.value} className={`answer${values[i] === ch.value ? " on" : ""}`}>
                    <input type="radio" name={`${s.key}-${i + 1}`} value={ch.value} checked={values[i] === ch.value} onChange={() => pick(i, ch.value)} />
                    <span>{ch.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
    </>
  );
}

function Review({ c, answers, pages, jump }: { c: Open; answers: Answers; pages: Page[]; jump: (step: number) => void }) {
  const n = answered(answers);
  const gaps = pages.flatMap((p, i) => (p.kind === "section" ? [{ i, title: p.section.title, blank: blanks(answers, p.section.key).length }] : [])).filter((x) => x.blank > 0);
  return (
    <div className="ck-text">
      <p>You answered <strong>{n} of {TOTAL_QUESTIONS}</strong> questions.</p>
      {gaps.length > 0 && (
        <>
          <p>Questions left blank:</p>
          <ul className="ck-gaps">
            {gaps.map((g) => (
              <li key={g.i}><button type="button" className="link-btn" onClick={() => jump(g.i)}>{g.title}: {g.blank} blank</button></li>
            ))}
          </ul>
          <p>You can still hand it in with blanks.</p>
        </>
      )}
      <p>Once you hand it in, your answers can&rsquo;t be changed here.</p>
      {c.consent?.privacy && <p className="hint">{c.consent.privacy}</p>}
    </div>
  );
}
