import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../lib/api";
import { navigate, type MemberPage } from "../lib/router";
import type { MemberSessionInfo } from "../lib/types";
import { memberApi, memberError } from "./api";
import { Join, Reset, SignIn } from "./forms";
import { MemberFrame, Message, NoticesChanged, StillThere, useAction } from "./parts";
import { useStaySignedIn } from "./useStaySignedIn";
import { AccountPage } from "./AccountPage";
import { Apply } from "./Apply";
import { ClassPage } from "./ClassPage";
import { CoursePage } from "./CoursePage";
import { GraduatesPage } from "./GraduatesPage";
import { HomePage } from "./HomePage";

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
    // Signing in on the application page carries on with the application.
    if (page !== "apply") navigate("/member");
  }, [refresh, page]);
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
  if (page === "apply") return <Apply session={state.session} onEnd={end} refresh={refresh} />;
  return <SignedIn page={page} session={state.session} onEnd={end} refresh={refresh} />;
}

function GoHome() {
  useEffect(() => navigate("/member"), []);
  return <div className="boot" aria-busy="true" />;
}

const TITLES: Record<SignedInPage, string> = { home: "My steps", class: "My class", course: "The course", graduates: "Graduates", account: "Account" };
type SignedInPage = "home" | "class" | "course" | "graduates" | "account";

/** The signed-in pages share one frame, menu, sign-out warning and notices banner. */
function SignedIn({ page, session, onEnd, refresh }: { page: SignedInPage; session: MemberSessionInfo; onEnd: (why: string) => void; refresh: () => Promise<void> }) {
  const a = useAction(memberError);
  const { minutesLeft, stay } = useStaySignedIn(session.idleSeconds, onEnd);
  const signOut = useCallback(() => void a.run(async () => { await memberApi.signOut(); onEnd("out"); }), [a, onEnd]);

  return (
    <MemberFrame title={TITLES[page]} onSignOut={signOut} sample={session.sampleData} menu={page}>
      {session.noticesChanged && <NoticesChanged refresh={refresh} />}
      <Message msg={a.msg} />
      {page === "home" && <HomePage onEnd={onEnd} />}
      {page === "class" && <ClassPage onEnd={onEnd} />}
      {page === "course" && <CoursePage onEnd={onEnd} />}
      {page === "graduates" && <GraduatesPage onEnd={onEnd} />}
      {page === "account" && <AccountPage onEnd={onEnd} />}
      {minutesLeft !== null && <StillThere minutes={minutesLeft} onStay={stay} onOut={signOut} />}
    </MemberFrame>
  );
}
