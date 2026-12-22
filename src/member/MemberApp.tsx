import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { navigate, type MemberPage } from "../lib/router";
import type { HandlerInfo } from "../lib/handler";
import type { MemberSessionInfo } from "../lib/types";
import { memberApi, memberError } from "./api";
import { Join, Reset, SignIn } from "./forms";
import { MemberFrame, Message, useAction } from "./parts";
import { useStaySignedIn } from "./useStaySignedIn";
import { AccountPage } from "./AccountPage";
import { CheckinPage } from "./CheckinPage";
import { CertificatePage } from "./CertificatePage";
import { ClassPage } from "./ClassPage";
import { CoursePage } from "./CoursePage";
import { DogPage } from "./DogPage";
import { PracticePage } from "./PracticePage";
import { GraduatesPage } from "./GraduatesPage";
import { HomePage } from "./HomePage";
import { NearbyPage } from "./NearbyPage";
import { PhotoPage } from "./PhotoPage";
import { PassPage } from "./PassPage";
import { TrainingPage } from "./TrainingPage";
import { ChecksPage } from "./knowledge/ChecksPage";

type State = { kind: "loading" } | { kind: "out"; ended: string | null } | { kind: "in"; session: MemberSessionInfo };

/** The member side: its own sign-in, its own pages. */
export default function MemberApp({ page, n }: { page: MemberPage; n?: number }) {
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
  // A new account goes straight on to adding a photo (Seth, Dec 21 2026), which they can put off with "Not now".
  const [joined, setJoined] = useState(false);
  const onJoined = useCallback(async () => {
    setJoined(true);
    await refresh();
    navigate("/member/photo");
  }, [refresh]);
  const end = useCallback((why: string) => {
    setState({ kind: "out", ended: why === "unauthenticated" ? null : why });
    navigate("/member/signin");
  }, []);

  // Creating an account and resetting a password work whether or not someone is signed in here.
  if (page === "join") return <Join onIn={onJoined} />;
  if (page === "reset") return <Reset onIn={onIn} />;
  if (state.kind === "loading") return <div className="boot" aria-busy="true" />;
  if (state.kind === "out") return <SignIn ended={state.ended} onIn={onIn} />;
  if (page === "signin") return <GoHome />;
  return <SignedIn page={page} n={n} session={state.session} onEnd={end} refresh={refresh} joined={joined} />;
}

function GoHome() {
  useEffect(() => navigate("/member"), []);
  return <div className="boot" aria-busy="true" />;
}

const TITLES: Record<SignedInPage, string> = { home: "My steps", class: "My class", checkin: "Check-in", course: "The course", checks: "Weekly checks", graduates: "Graduates", help: "Help near you", dog: "My dog", practice: "Practice log", training: "Training", account: "Account", certificate: "Your certificate", photo: "Your photo", pass: "Volunteer pass" };
type SignedInPage = "home" | "class" | "checkin" | "course" | "checks" | "graduates" | "help" | "dog" | "practice" | "training" | "account" | "certificate" | "photo" | "pass";

/** The signed-in pages share one frame, menu, sign-out warning and notices banner. */
function SignedIn({ page, n, session, onEnd, refresh, joined }: { page: SignedInPage; n?: number; session: MemberSessionInfo; onEnd: (why: string) => void; refresh: () => Promise<void>; joined: boolean }) {
  const a = useAction(memberError);
  const { minutesLeft, stay } = useStaySignedIn(session.idleSeconds, onEnd);
  const signOut = useCallback(() => void a.run(async () => { await memberApi.signOut(); onEnd("out"); }), [a, onEnd]);
  // Dog handlers get more pages. Asked once per visit; any trouble just leaves those pages out of the menu.
  const [handler, setHandler] = useState<HandlerInfo | null>(null);
  useEffect(() => {
    let live = true;
    memberApi.handler().then((h) => { if (live) setHandler(h); }).catch(() => { if (live) setHandler({ handler: false, dogs: [] }); });
    return () => { live = false; };
  }, []);

  return (
    <MemberFrame title={TITLES[page]} onSignOut={signOut} sample={session.sampleData} menu={page} handler={handler?.handler === true}>
      {session.noticesChanged && (
        <section className="notice-plain" aria-label="Changed notices">
          <p>We changed our <a href="/member/terms" target="_blank" rel="noopener">terms<span className="sr-only"> (opens in a new tab)</span></a> or <a href="/member/privacy" target="_blank" rel="noopener">privacy notice<span className="sr-only"> (opens in a new tab)</span></a> since you last agreed to them. Please read what&rsquo;s new.</p>
          <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.acceptNotices(); await refresh(); })}>I&rsquo;ve read them and agree</button>
        </section>
      )}
      <Message msg={a.msg} />
      {page === "home" && <HomePage onEnd={onEnd} handler={handler?.handler === true} reminders={handler?.reminders} />}
      {page === "class" && <ClassPage onEnd={onEnd} />}
      {page === "checkin" && <CheckinPage onEnd={onEnd} />}
      {page === "course" && <CoursePage onEnd={onEnd} />}
      {page === "checks" && <ChecksPage week={n} onEnd={onEnd} />}
      {page === "graduates" && <GraduatesPage onEnd={onEnd} />}
      {page === "help" && <NearbyPage onEnd={onEnd} />}
      {page === "dog" && <DogPage info={handler} onEnd={onEnd} onChanged={setHandler} />}
      {page === "practice" && <PracticePage info={handler} onEnd={onEnd} />}
      {page === "training" && <TrainingPage n={n} onEnd={onEnd} />}
      {page === "account" && <AccountPage onEnd={onEnd} />}
      {page === "certificate" && <CertificatePage onEnd={onEnd} />}
      {page === "photo" && <PhotoPage welcome={joined} onEnd={onEnd} />}
      {page === "pass" && <PassPage onEnd={onEnd} />}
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
