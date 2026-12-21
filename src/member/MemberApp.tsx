import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { shortDate } from "../lib/format";
import { navigate, onLink, type MemberPage } from "../lib/router";
import type { MemberHome, MemberSessionInfo } from "../lib/types";
import { CONTACT_EMAIL } from "../legal/content";
import { memberApi, memberError } from "./api";
import { Join, Reset, SignIn } from "./forms";
import { MemberFrame, Message, useAction } from "./parts";
import { useStaySignedIn } from "./useStaySignedIn";

type State = { kind: "loading" } | { kind: "out"; ended: string | null } | { kind: "in"; session: MemberSessionInfo };

/** The member side: its own sign-in, its own pages. */
export default function MemberApp({ page }: { page: MemberPage }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  const refresh = useCallback(async () => {
    const session = await memberApi.session();
    setState({ kind: "in", session });
  }, []);
  useEffect(() => {
    refresh().catch((e) => setState({ kind: "out", ended: e instanceof ApiError && (e.code === "idle" || e.code === "expired") ? e.code : null }));
  }, [refresh]);

  const onIn = useCallback(async () => {
    await refresh();
    navigate("/member");
  }, [refresh]);
  const end = useCallback((why: string) => {
    setState({ kind: "out", ended: why === "unauthenticated" ? null : why });
    navigate("/member/signin");
  }, []);

  // Creating an account and resetting a password work whether or not someone is signed in here.
  if (page === "join") return <Join onIn={onIn} />;
  if (page === "reset") return <Reset onIn={onIn} />;
  if (state.kind === "loading") return <div className="boot" aria-busy="true" />;
  if (state.kind === "out") return <SignIn ended={state.ended} onIn={onIn} />;
  if (page === "signin") return <GoHome />;
  return <Home session={state.session} onEnd={end} refresh={refresh} />;
}

function GoHome() {
  useEffect(() => navigate("/member"), []);
  return <div className="boot" aria-busy="true" />;
}

function Home({ session, onEnd, refresh }: { session: MemberSessionInfo; onEnd: (why: string) => void; refresh: () => Promise<void> }) {
  const [data, setData] = useState<MemberHome | null>(null);
  const [problem, setProblem] = useState<"off" | "down" | null>(null);
  const a = useAction(memberError);
  const { minutesLeft, stay } = useStaySignedIn(session.idleSeconds, onEnd);

  const load = useCallback(() => {
    setProblem(null);
    memberApi.home().then(setData).catch((e) => {
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      setProblem(e instanceof ApiError && e.code === "not_connected" ? "off" : "down");
    });
  }, [onEnd]);
  useEffect(load, [load]);

  const signOut = useCallback(() => void a.run(async () => { await memberApi.signOut(); onEnd("out"); }), [a, onEnd]);

  return (
    <MemberFrame title="My page" onSignOut={signOut} sample={session.sampleData}>
      <h1>{data?.firstName ? `Hello, ${data.firstName}` : "Hello"}</h1>
      {session.noticesChanged && (
        <section className="notice-plain" aria-label="Changed notices">
          <p>We changed our <a href="/member/terms" target="_blank" rel="noopener">terms<span className="sr-only"> (opens in a new tab)</span></a> or <a href="/member/privacy" target="_blank" rel="noopener">privacy notice<span className="sr-only"> (opens in a new tab)</span></a> since you last agreed to them. Please read what&rsquo;s new.</p>
          <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.acceptNotices(); await refresh(); })}>I&rsquo;ve read them and agree</button>
        </section>
      )}
      {!data && !problem && <p className="empty">Loading…</p>}
      {problem === "off" && <p className="notice-plain">Your account is ready. Your program steps will show here soon.</p>}
      {problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your steps right now. <button type="button" className="link-btn" onClick={load}>Try again</button></p>
      )}
      {data && data.tracks.length === 0 && <p className="notice-plain">There&rsquo;s nothing to show here yet. WCF will be in touch with your next step.</p>}
      {data?.tracks.map((t) => (
        <section key={t.key} className="panel" aria-labelledby={`t-${t.key}`}>
          <div className="panel-head">
            <h2 id={`t-${t.key}`}>{t.label}</h2>
            <span className="progress">{t.steps.filter((s) => s.done).length} of {t.steps.length} done</span>
          </div>
          <ol className="steps">
            {t.steps.map((s, k) => (
              <li key={k} className={s.done ? "done" : "todo"}>
                <span className="mark" aria-hidden="true">{s.done ? "✓" : ""}</span>
                <span className="step-label">{s.label}<span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span></span>
                <span className="step-note">{shortDate(s.date)}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}

      <section className="panel" aria-labelledby="acct">
        <div className="panel-head"><h2 id="acct">Your account</h2></div>
        <Message msg={a.msg} />
        <p><a href="/member/reset" onClick={onLink}>Change your password</a></p>
        <p>Lost a phone, or used a shared computer? Sign out everywhere, and every device will need a new emailed code.</p>
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.signOutEverywhere(); onEnd("everywhere"); })}>Sign out on every device</button>
        <p className="hint after">Questions, or something here looks wrong? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </section>
      {minutesLeft !== null && <StillThere minutes={minutesLeft} onStay={stay} onOut={signOut} />}
    </MemberFrame>
  );
}

function StillThere({ minutes, onStay, onOut }: { minutes: number; onStay: () => void; onOut: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="still" aria-labelledby="still-h" aria-describedby="still-p" onCancel={(e) => { e.preventDefault(); onStay(); }}>
      <h2 id="still-h">Are you still there?</h2>
      <p id="still-p">To keep your information private, you&rsquo;ll be signed out in about {minutes} minute{minutes === 1 ? "" : "s"}.</p>
      <div className="search-row">
        <button type="button" className="btn-red" onClick={onStay}>Stay signed in</button>
        <button type="button" className="btn-line" onClick={onOut}>Sign out now</button>
      </div>
    </dialog>
  );
}
