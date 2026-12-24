import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { api, SIGNED_OUT_EVENT } from "./lib/api";
import { navigate, useRoute, type Route } from "./lib/router";
import { useIdleLogout } from "./lib/useIdleLogout";
import type { SessionInfo } from "./lib/types";
import { MyTrackContext } from "./lib/my-track";
import { PageGuard } from "./components/PageGuard";
import { LoginPage } from "./pages/LoginPage";

// Loaded only when asked for: a member's phone never downloads the staff pages, or staff the member pages.
const loadStaffPages = () => import("./StaffPages");
const StaffPages = lazy(loadStaffPages);
const MemberApp = lazy(() => import("./member/MemberApp"));
const TagPage = lazy(() => import("./tag/TagPage"));
const LegalPage = lazy(() => import("./pages/LegalPage"));

const boot = <div className="boot" aria-busy="true" />;

type State = { kind: "loading" } | { kind: "out"; reason: string | null } | { kind: "in"; session: SessionInfo };

export function App() {
  const route = useRoute();
  // Members and staff are separate sign-ins, so a member page never asks about a staff session.
  return (
    <PageGuard at={location.pathname}>
      <Suspense fallback={boot}>
        {route.name === "tag" ? <TagPage /> : route.name === "member" ? <MemberApp page={route.page} n={route.n} event={route.event} tab={route.tab} lift={route.lift} mine={route.mine} view={route.view} command={route.command} athlete={route.athlete} /> : <StaffApp route={route} />}
      </Suspense>
    </PageGuard>
  );
}

function StaffApp({ route }: { route: Exclude<Route, { name: "member" | "tag" }> }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  const notice = route.name === "legal";
  useEffect(() => {
    // The staff pages download while Salesforce answers, not after. A failed download is caught when they are shown.
    if (!notice) loadStaffPages().catch(() => undefined);
  }, [notice]);

  useEffect(() => {
    api.session()
      .then((session) => setState({ kind: "in", session }))
      .catch(() => setState({ kind: "out", reason: null }));
  }, []);

  useEffect(() => {
    const on = (e: Event) => setState({ kind: "out", reason: (e as CustomEvent<string>).detail ?? null });
    window.addEventListener(SIGNED_OUT_EVENT, on);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, on);
  }, []);

  const signOut = useCallback(async (reason: string | null = null) => {
    try {
      await api.logout();
    } catch {
      /* the cookie is cleared server-side either way */
    }
    setState({ kind: "out", reason });
    navigate("/login");
  }, []);

  const onIdle = useCallback(() => void signOut("idle"), [signOut]);
  // Nobody touches the slide show while people talk. It holds a week's slides and nothing about a person, so it stays up;
  // the sign-in itself still ends on time, and every other page takes itself down.
  const slides = route.name === "present" || route.name === "slideshow";
  useIdleLogout(state.kind === "in" && !slides ? state.session.idleSeconds : 0, onIdle);

  // The notices are public: readable before signing in, and without waiting for the session check.
  if (route.name === "legal") return <LegalPage doc={route.doc} signedIn={state.kind === "in"} />;

  if (state.kind === "loading") return boot;

  if (state.kind === "out" || route.name === "login") {
    if (state.kind === "in" && route.name === "login") {
      navigate("/");
      return null;
    }
    const reason = route.name === "login" ? route.error : state.kind === "out" ? state.reason : null;
    const back = route.name === "login" ? "/" : location.pathname + location.search;
    return <LoginPage reason={reason} returnTo={back} />;
  }

  return (
    <MyTrackContext.Provider value={state.session.mine}>
      <StaffPages session={state.session} route={route} onSignOut={() => void signOut()} />
    </MyTrackContext.Provider>
  );
}
