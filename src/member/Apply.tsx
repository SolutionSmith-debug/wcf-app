import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { dollars, easternToday, isQuestion, problems, questions, shows, type Answer, type Answers, type FormDef, type Problem, type Section } from "../lib/form";
import { shortDate, timeOfDay, titleClass } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import type { AppWindow, ApplicationData, ApplicationView, MemberSessionInfo } from "../lib/types";
import { useCameBack } from "../lib/useCameBack";
import { CONTACT_EMAIL } from "../legal/links";
import { memberApi, memberError, problemsIn } from "./api";
import { isSignedOut } from "./keep-page";
import { Field, FileField, GroupField, NoteBox, Rich } from "./fields";
import { MemberFrame, Message, NoticesChanged, StillThere, useAction } from "./parts";
import { DOG_FORM } from "../lib/form-time";
import { useFormTime } from "./useFormTime";
import { useStaySignedIn } from "./useStaySignedIn";
import { useMe, usePlace } from "./useWho";

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
const idOf = (key: string) => `q-${key}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A member's own service dog application: load it, then show the part that fits where it stands. */
export function Apply({ session, onEnd, refresh }: { session: MemberSessionInfo; onEnd: (why: string) => void; refresh: () => Promise<void> }) {
  const [data, setData] = useState<ApplicationData | null>(null);
  /** Counts loads, so a fresh load starts a fresh editor. */
  const [round, setRound] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [news, setNews] = useState<string | null>(null);
  const out = useAction(memberError);
  const { minutesLeft, cant, stay } = useStaySignedIn(session.idleSeconds, onEnd);
  // For the menu beside it. Without an answer nothing about a program shows there; the application itself never waits.
  const who = useMe(onEnd), place = usePlace(who.me?.program === true);
  // Saves whatever is on screen. Set by the editor.
  const beforeOut = useRef<() => Promise<unknown>>(async () => undefined);

  const load = useCallback(() => {
    setProblem(null);
    memberApi.application().then((d) => { setData(d); setRound((n) => n + 1); }).catch((e) => {
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      setProblem(e instanceof ApiError && e.code === "not_connected" ? "off" : "down");
    });
  }, [onEnd]);
  useEffect(load, [load]);

  const merge = useCallback((v: ApplicationView, text: string | null = null) => {
    setNews(text);
    setData((d) => (d ? { ...d, status: v.status, answers: v.answers, files: v.files, savedOn: v.savedOn, rev: v.rev, sentOn: v.sentOn } : d));
  }, []);
  const signOut = useCallback(() => {
    void out.run(async () => {
      await beforeOut.current().catch(() => undefined);
      await memberApi.signOut();
      onEnd("out");
    });
  }, [out, onEnd]);

  // The privacy notice covers health answers and uploads, so it comes before the form.
  if (session.noticesChanged) {
    return (
      <MemberFrame title="My application" onSignOut={signOut} sample={session.sampleData} shared={session.sharedAccount} menu="apply" program={who.me?.program === true} place={place}>
        <h1>Before you carry on</h1>
        <Message msg={out.msg} />
        <NoticesChanged version={session.notices} refresh={refresh} />
        {minutesLeft !== null && <StillThere minutes={minutesLeft} cant={cant} msg={out.msg} onStay={stay} onOut={signOut} />}
      </MemberFrame>
    );
  }
  return (
    <MemberFrame title="My application" onSignOut={signOut} sample={session.sampleData} shared={session.sharedAccount} menu="apply" program={who.me?.program === true} place={place}>
      <Message msg={out.msg} />
      {!data && !problem && <p className="empty" role="status">Loading…</p>}
      {problem === "off" && <><h1>Application</h1><p className="notice-plain">Applications aren&rsquo;t open here yet. Questions? Email <Mail />.</p></>}
      {problem === "down" && <><h1>Application</h1><p className="error" role="alert">We can&rsquo;t open your application right now. Anything you saved is safe. <button type="button" className="link-btn" onClick={load}>Try again</button></p></>}
      {data?.status === "submitted" && <Sent on={data.sentOn} />}
      {data?.status === "paying" && <Paying form={data.form} onChange={merge} onEnd={onEnd} />}
      {data && (data.status === "draft" || data.status === "none") && <Editor key={round} data={data} news={news} onChange={merge} beforeOut={beforeOut} reload={load} />}
      {minutesLeft !== null && <StillThere minutes={minutesLeft} cant={cant} msg={out.msg} onStay={stay} onOut={signOut} />}
    </MemberFrame>
  );
}

function Heading({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [children]);
  return <h1 ref={ref} tabIndex={-1} className={titleClass(children)}>{children}</h1>;
}

function Sent({ on }: { on: string | null }) {
  return (
    <>
      <Heading>We have your application</Heading>
      <p className="notice-ok">{on ? `It reached us on ${shortDate(on)}. ` : ""}There&rsquo;s nothing more to send.</p>
      <p>WCF will be in touch about the next step. Need to change something, or have a question? Email <Mail />.</p>
      <p><a className="btn-red" href="/member" onClick={onLink}>Go to my page</a></p>
    </>
  );
}

/** Back from the card page, or still on the way to it. */
function Paying({ form, onChange, onEnd }: { form: FormDef; onChange: (v: ApplicationView, news?: string | null) => void; onEnd: (why: string) => void }) {
  const [at, setAt] = useState<{ kind: "checking" } | { kind: "open"; url: string | null; cents: number } | { kind: "stuck"; listed: boolean } | { kind: "trouble"; text: string }>({ kind: "checking" });
  const ask = useCallback(async (how: "finishPayment" | "unlockApplication") => {
    setAt({ kind: "checking" });
    try {
      const r = await memberApi[how]();
      if (r.pay === "open") return setAt({ kind: "open", url: r.url, cents: r.cents ?? form.fee.cents });
      if (r.pay === "stuck") return setAt({ kind: "stuck", listed: r.listed === true });
      onChange(r, r.pay === "sent" ? null : "You haven't been charged. Your application is open again, just as you left it.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      setAt({ kind: "trouble", text: memberError(e) });
    }
  }, [onChange, onEnd, form]);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void ask("finishPayment");
  }, [ask]);

  if (at.kind === "checking") return <><Heading>Checking your payment</Heading><p role="status">One moment. Please keep this page open.</p></>;
  if (at.kind === "stuck") {
    return (
      <>
        <Heading>Your payment went through</Heading>
        <p className="notice-plain" role="alert">Your application hasn&rsquo;t saved yet. That&rsquo;s a problem on our side, and nothing you typed is lost. Please don&rsquo;t pay again or start over.</p>
        <p>We keep trying, and it goes in by itself once the problem is fixed.{at.listed ? " WCF staff have it on their list too." : ""} Questions? Email <Mail />.</p>
        <button type="button" className="btn-red" onClick={() => void ask("finishPayment")}>Check again</button>
      </>
    );
  }
  if (at.kind === "trouble") {
    return (
      <>
        <Heading>We couldn&rsquo;t check your payment</Heading>
        <p className="error" role="alert">{at.text}</p>
        <p>If you already paid, you don&rsquo;t need to pay again. We keep checking, and your application goes in by itself.</p>
        <button type="button" className="btn-red" onClick={() => void ask("finishPayment")}>Check again</button>
      </>
    );
  }
  return (
    <>
      <Heading>{at.url ? "Your fee isn't paid yet" : "Your payment is going through"}</Heading>
      {at.url ? (
        <>
          <p>You haven&rsquo;t been charged, and your application hasn&rsquo;t been sent. It&rsquo;s saved, and it goes in as soon as the {dollars(at.cents)} fee is paid.</p>
          <div className="search-row">
            <a className="btn-red" href={at.url}>Go to the card page</a>
            <button type="button" className="btn-line" onClick={() => void ask("unlockApplication")}>Change my application first</button>
          </div>
        </>
      ) : (
        <><p>Your bank is still working on it. Your application goes in by itself once the payment clears.</p><button type="button" className="btn-line" onClick={() => void ask("finishPayment")}>Check again</button></>
      )}
    </>
  );
}

const SAVE_AFTER_MS = 6000, RETRY_MS = 20_000;
const stepIn = (search: string): number | null => {
  const n = Number(new URLSearchParams(search).get("step"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

function Editor({ data, news, onChange, beforeOut, reload }: {
  data: ApplicationData; news: string | null; onChange: (v: ApplicationView, news?: string | null) => void;
  beforeOut: { current: () => Promise<unknown> }; reload: () => void;
}) {
  const { form } = data, today = useMemo(() => easternToday(), []);
  const [answers, setAnswers] = useState<Answers>(() => {
    if (Object.keys(data.answers).length) return data.answers;
    // A first visit starts with what WCF already knows.
    const known: Answers = {};
    for (const k of ["firstName", "lastName", "phone"] as const) if (data.me[k] && questions(form).some((q) => q.key === k)) known[k] = data.me[k];
    return known;
  });
  const [files, setFiles] = useState(data.files);
  const [saved, setSaved] = useState<{ kind: "idle" | "saving" | "failed"; at: string | null; /** Signed out: what to do about it. */ out?: string }>({ kind: "idle", at: data.savedOn });
  const fileKeys = useMemo(() => new Set(files.map((f) => f.slot)), [files]);
  const left = useMemo(() => problems(form, answers, fileKeys, today), [form, answers, fileKeys, today]);

  // ── saving: one thing at a time, in order ──
  const latest = useRef(answers), kept = useRef(JSON.stringify(answers)), line = useRef<Promise<unknown>>(Promise.resolve());
  latest.current = answers;
  // The newest saved copy wins (Seth, Dec 28 2026). Once another window has saved a newer one, this one saves nothing more.
  const here = useRef<AppWindow>({ tab: crypto.randomUUID(), seen: data.rev });
  const [older, setOlder] = useState(false), stopped = useRef(false);
  const stop = useCallback(() => { stopped.current = true; setOlder(true); }, []);
  const send = useCallback(<T,>(work: (w: AppWindow) => Promise<T>): Promise<T> => {
    const next = line.current.catch(() => undefined).then(async () => {
      if (stopped.current) throw new ApiError(409, "changed");
      try {
        const r = await work(here.current);
        if (r && typeof r === "object" && "rev" in r) here.current.seen = (r as unknown as ApplicationView).rev;
        return r;
      } catch (e) {
        if (e instanceof ApiError && e.code === "changed") stop();
        throw e;
      }
    });
    line.current = next;
    return next;
  }, [stop]);
  const save = useCallback(() => send(async (w) => {
    const now = JSON.stringify(latest.current);
    if (now === kept.current) return;
    setSaved((s) => ({ ...s, kind: "saving" }));
    try {
      const r = await memberApi.saveApplication(latest.current, w);
      kept.current = now;
      w.seen = r.rev;
      setSaved({ kind: "idle", at: r.savedOn });
    } catch (e) {
      setSaved((s) => ({ ...s, kind: "failed", out: isSignedOut(e) ? memberError(e) : undefined }));
      throw e;
    }
  }), [send]);
  useEffect(() => {
    if (older || JSON.stringify(answers) === kept.current) return;
    const t = window.setTimeout(() => void save().catch(() => undefined), saved.kind === "failed" ? RETRY_MS : SAVE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [answers, save, saved, older]);
  useEffect(() => {
    beforeOut.current = save;
    const quietly = () => { if (document.visibilityState === "hidden") void save().catch(() => undefined); };
    const leaving = (e: BeforeUnloadEvent) => { if (!stopped.current && JSON.stringify(latest.current) !== kept.current) e.preventDefault(); };
    document.addEventListener("visibilitychange", quietly);
    window.addEventListener("beforeunload", leaving);
    return () => {
      document.removeEventListener("visibilitychange", quietly);
      window.removeEventListener("beforeunload", leaving);
      beforeOut.current = async () => undefined;
      void save().catch(() => undefined);
    };
  }, [save, beforeOut]);

  // ── which part is showing ──
  const review = form.sections.length + 1;
  const [step, setStep] = useState<number>(() => {
    const asked = stepIn(location.search);
    if (asked) return Math.min(asked, review);
    if (data.status !== "draft") return 1;
    const first = form.sections.findIndex((s) => left.some((p) => p.section === s.key));
    return first < 0 ? review : first + 1;
  });
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const on = () => { if (location.pathname === "/member/apply") setStep(Math.min(stepIn(location.search) ?? 1, review)); };
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, [review]);
  const check = (n: number) => setChecked((c) => new Set(c).add(n));
  const go = (n: number, withCheck = false) => {
    void save().catch(() => undefined);
    if (withCheck) check(n);
    navigate(`/member/apply?step=${n}`);
  };

  const set = (key: string, v: Answer | undefined) => setAnswers((a) => {
    const { [key]: _old, ...rest } = a;
    return v === undefined ? rest : { ...rest, [key]: v };
  });
  const section = form.sections[step - 1] as Section | undefined;
  // How long each part took, never an answer (the member privacy notice says so).
  const time = useFormTime(DOG_FORM, section?.key ?? "review");
  const parts = (
    <details className="parts">
      <summary>All parts of the application</summary>
      <ol>
        {form.sections.map((s, i) => {
          const n = left.filter((p) => p.section === s.key).length;
          return <li key={s.key}><button type="button" className="link-btn" aria-current={i + 1 === step ? "step" : undefined} onClick={() => go(i + 1)}>{s.title}</button> <span className="row-meta">{n ? `${n} to finish` : "Finished"}</span></li>;
        })}
        <li><button type="button" className="link-btn" aria-current={step === review ? "step" : undefined} onClick={() => go(review)}>Check and send</button></li>
      </ol>
    </details>
  );

  return (
    <>
      <p className="progress">{form.title}: part {step} of {review}</p>
      <div className="bar" aria-hidden="true"><span style={{ width: `${(step / review) * 100}%` }} /></div>
      <Heading>{section?.title ?? "Check and send"}</Heading>
      {news && <p className="notice-plain" role="status">{news}</p>}
      {older && (
        <div className="error" role="alert">
          <p>Your application was changed in another window, and that newer copy is the one we keep. Nothing from this window is saved now. If you typed something here that you need, copy it first.</p>
          <button type="button" className="btn-line" onClick={reload}>Open the newest copy</button>
        </div>
      )}
      {!older && <p className={saved.kind === "failed" ? "error" : "hint"} role={saved.kind === "failed" ? "alert" : undefined}>
        {saved.kind === "failed" ? <>{saved.out ?? "Your latest answers aren’t saved yet. We’ll keep trying."} <button type="button" className="link-btn" onClick={() => void save().catch(() => undefined)}>Try now</button></>
          : saved.kind === "saving" ? "Saving…" : saved.at ? `Saved ${shortDate(saved.at)}, ${timeOfDay(saved.at)}` : "We save your answers as you go."}
      </p>}
      {parts}
      {section ? (
        <Part key={section.key} form={form} section={section} answers={answers} files={files} email={data.me.email} left={left.filter((p) => p.section === section.key)} checked={checked.has(step)}
          set={set} send={send} onFiles={(v) => { setFiles(v.files); setSaved({ kind: "idle", at: v.savedOn }); }}
          onCheck={() => check(step)} onNext={() => go(step + 1)} onBack={step > 1 ? () => go(step - 1) : undefined} />
      ) : (
        <Review form={form} answers={answers} left={left} canPay={data.canPay} hasDraft={data.status === "draft" || saved.at !== null} go={go} save={save} onChange={onChange} reload={reload} onSent={time.finish}
          submit={() => send((w) => memberApi.submitApplication(w))} discard={() => send(async (w) => { await memberApi.discardApplication(w); kept.current = JSON.stringify(latest.current); })} />
      )}
    </>
  );
}

/** What still needs fixing in this part, with a link to each question. */
function Summary({ left }: { left: Problem[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div ref={ref} tabIndex={-1} className="error" role="group" aria-labelledby="left-h">
      <h2 id="left-h">{count(left.length, "answer needs", "answers need")} finishing</h2>
      <ul>
        {left.map((p) => (
          <li key={p.key}><a href={`#${idOf(p.key)}`} onClick={(e) => { e.preventDefault(); const el = document.getElementById(idOf(p.key)); el?.focus(); el?.scrollIntoView({ block: "center" }); }}><Rich text={p.label} /></a>: {p.text}</li>
        ))}
      </ul>
    </div>
  );
}

function Part({ form, section, answers, files, email, left, checked, set, send, onFiles, onCheck, onNext, onBack }: {
  form: FormDef; section: Section; answers: Answers; files: ApplicationView["files"]; email: string; left: Problem[]; checked: boolean;
  set: (key: string, v: Answer | undefined) => void; send: <T>(work: (w: AppWindow) => Promise<T>) => Promise<T>; onFiles: (v: ApplicationView) => void;
  onCheck: () => void; onNext: () => void; onBack?: () => void;
}) {
  // Pressing Next with something missing shows what, and gives a way past it for now.
  const [tries, setTries] = useState(0);
  const errors = useMemo(() => new Map(checked ? left.map((p) => [p.key, p.text]) : []), [checked, left]);
  const next = () => {
    if (!left.length) return onNext();
    onCheck();
    setTries((n) => n + 1);
  };
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); next(); }} onKeyDown={(e) => {
      // Enter in the waiver code box checks the code. Anywhere else it is "Save and continue".
      const check = e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.closest(".field")?.querySelector<HTMLButtonElement>(".waiver-check");
      if (!check) return;
      e.preventDefault();
      check.click();
    }}>
      {checked && left.length > 0 && <Summary key={tries} left={left} />}
      {section.items.map((item, i) => {
        if (!shows(form, item, answers)) return null;
        if (item.type === "note") return <NoteBox key={i} note={item} />;
        const id = idOf(item.key);
        if (item.type === "group") return <GroupField key={item.key} g={item} id={id} rows={(answers[item.key] as Record<string, string>[] | undefined) ?? []} errors={errors} onChange={(rows) => set(item.key, rows)} />;
        if (item.type === "file") return <FileField key={item.key} q={item} id={id} have={files.find((f) => f.slot === item.key)} error={errors.get(item.key)} send={send} onDone={onFiles} />;
        if (item.type === "fixed") return <div key={item.key} className="field"><p className="fixed-label">{item.label}</p><p className="wrap">{email || "Not on file"}</p><p className="hint">This comes from your account. To change it, email <Mail />.</p></div>;
        return (
          <Field key={item.key} q={item} id={id} value={answers[item.key]} error={errors.get(item.key)} onChange={(v) => set(item.key, v)}>
            {item.key === "waiverCode" && <Waiver code={typeof answers.waiverCode === "string" ? answers.waiverCode : ""} />}
          </Field>
        );
      })}
      <div className="search-row">
        <button type="submit" className="btn-red">Save and continue</button>
        {onBack && <button type="button" className="btn-back quiet" onClick={onBack}>Back</button>}
        {checked && left.length > 0 && <button type="button" className="btn-line" onClick={onNext}>Finish this part later</button>}
      </div>
    </form>
  );
}

const WAIVER: Record<string, string> = {
  valid: "Code accepted. The application fee is waived, so no payment is needed.",
  used: "That code has already been used. Ask WCF for another, or clear it and pay the fee.",
  expired: "That code has run out. Ask WCF for another, or clear it and pay the fee.",
  invalid: "We don't recognize that code. Check it, or clear it and pay the fee.",
  limit: "Too many tries. Please wait an hour, or clear the code and pay the fee.",
};
function Waiver({ code }: { code: string }) {
  const [said, setSaid] = useState<{ code: string; ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const look = async () => {
    setBusy(true);
    try {
      const { waiver } = await memberApi.checkWaiver(code);
      setSaid({ code, ok: waiver === "valid", text: WAIVER[waiver] ?? WAIVER.invalid });
    } catch (e) {
      setSaid({ code, ok: false, text: memberError(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn-line start waiver-check" disabled={busy || !code.trim()} onClick={() => void look()}>Check this code</button>
      <p role="status" className={said?.code === code ? (said.ok ? "notice-ok" : "notice-plain") : "sr-only"}>{said?.code === code ? said.text : ""}</p>
    </>
  );
}

function Review({ form, answers, left, canPay, hasDraft, go, save, submit: sendIt, discard, onChange, reload, onSent }: {
  form: FormDef; answers: Answers; left: Problem[]; canPay: boolean; hasDraft: boolean; go: (n: number, withCheck?: boolean) => void; save: () => Promise<unknown>; submit: () => Promise<ApplicationView & { url?: string }>; discard: () => Promise<unknown>;
  onChange: (v: ApplicationView, news?: string | null) => void; reload: () => void; onSent: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const code = typeof answers.waiverCode === "string" ? answers.waiverCode.trim() : "", waived = code !== "";
  const codePart = form.sections.findIndex((s) => s.items.some((x) => "key" in x && x.key === "waiverCode")) + 1;
  // A code WCF doesn't take must not read as "nothing to pay". If it can't be checked now, sending checks it.
  const [checked, setChecked] = useState<string | null>(null);
  useEffect(() => {
    if (!code) return;
    let live = true;
    memberApi.checkWaiver(code).then((r) => { if (live) setChecked(r.waiver); }).catch(() => undefined);
    return () => { live = false; };
  }, [code]);
  const refused = waived && checked !== null && checked !== "valid" && checked !== "limit";
  const total = form.fee.cents + (answers.coverFee === true ? form.fee.coverCents : 0);
  const parts = form.sections.map((s, i) => ({ n: i + 1, title: s.title, left: left.filter((p) => p.section === s.key).length, asks: s.items.some((x) => x.type === "group" || isQuestion(x)) })).filter((p) => p.asks);

  // Back from Stripe's page without paying: ask how things stand, or the button to pay stays switched off.
  useCameBack(() => { if (busy) reload(); });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setSaid(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiError && (e.code === "paying" || e.code === "already")) return reload();
      if (e instanceof ApiError && e.code === "changed") return setBusy(false);   // said at the top of the page
      const found = problemsIn(e);
      setSaid(found.length ? `${memberError(e)} Look at: ${found.slice(0, 5).map((p) => p.label).join("; ")}` : memberError(e));
      setBusy(false);
    }
  };
  const submit = () => run(async () => {
    await save();
    const r = await sendIt();
    onSent();
    if (r.url) return location.assign(r.url);
    onChange(r);
  });

  return (
    <div className="stack">
      <ul className="rows">
        {parts.map((p) => (
          <li key={p.n}>
            <span className="plink">{p.title}</span>
            <span className="row-meta">{p.left ? `${p.left} to finish` : "Finished"}</span>
            <button type="button" className="link-btn" onClick={() => go(p.n, p.left > 0)}>{p.left ? "Finish" : "Look again"}<span className="sr-only">: {p.title}</span></button>
          </li>
        ))}
      </ul>
      <section aria-labelledby="fee-h">
        <h2 id="fee-h">The fee</h2>
        {refused && <p className="notice-plain" role="alert">{WAIVER[checked] ?? WAIVER.invalid}</p>}
        {refused && <p><button type="button" className="btn-line" onClick={() => go(codePart)}>Change or clear the code</button></p>}
        {!refused && <p>{waived ? checked === "valid" ? WAIVER.valid : "You entered a waiver code. We check it when you send, and if it's accepted there is nothing to pay." : `${dollars(total)} by card${answers.coverFee === true ? ", including the card processing fee" : ""}. You pay on Stripe's secure page, and your application goes in as soon as you've paid.`}</p>}
        {!waived && !canPay && <p className="notice-plain">Card payments aren&rsquo;t switched on here yet.</p>}
      </section>
      {said && <p className="error" role="alert">{said}</p>}
      {left.length > 0
        ? <p className="notice-plain">{count(left.length, "answer needs", "answers need")} finishing before you can send this. Everything you&rsquo;ve done is saved.</p>
        : <button type="button" className="btn-red" disabled={busy || refused || (!waived && !canPay)} onClick={() => void submit()}>{waived ? "Send my application" : `Pay ${dollars(total)} and send`}</button>}
      {hasDraft && (
        <section className="discard" aria-labelledby="discard-h">
          <h2 id="discard-h">Start over</h2>
          {sure ? (
            <>
              <p role="alert">Delete all your answers and files? This can&rsquo;t be undone.</p>
              <div className="search-row">
                <button type="button" className="btn-stop" disabled={busy} onClick={() => void run(async () => { await discard(); navigate("/member/apply"); reload(); })}>Yes, delete them</button>
                <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep them</button>
              </div>
            </>
          ) : <button type="button" className="btn-line" onClick={() => setSure(true)}>Delete my answers</button>}
        </section>
      )}
    </div>
  );
}
