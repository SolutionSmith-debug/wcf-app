import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, SIGNED_OUT_EVENT } from "./lib/api";
import { navigate, useRoute, type Route } from "./lib/router";
import { useIdleLogout } from "./lib/useIdleLogout";
import { iconSide, setSideIcon } from "./lib/icon-side";
import { setStaffPageMark } from "./lib/page-mark";
import { forgetSaves } from "./lib/save-once";
import type { SessionInfo } from "./lib/types";
import { MyTrackContext } from "./lib/my-track";
import { CantCheck, PageGuard } from "./components/PageGuard";
import { LoginPage } from "./pages/LoginPage";

// Loaded only when asked for: a member's phone never downloads the staff pages, or staff the member pages.
const loadStaffPages = () => import("./StaffPages");
const StaffPages = lazy(loadStaffPages);
const MemberApp = lazy(() => import("./member/MemberApp"));
const TagPage = lazy(() => import("./tag/TagPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
const RealWcfPage = lazy(() => import("./pages/RealWcfPage"));
const PhoneIconPage = lazy(() => import("./pages/PhoneIconPage"));

const boot = <div className="boot" aria-busy="true" />;

/** How often the app asks by itself what a sign-in opens, when Salesforce didn't say. */
const ASKS = 3;

type State = { kind: "loading" } | { kind: "down" } | { kind: "out"; reason: string | null; back?: string } | { kind: "in"; session: SessionInfo };

export function App() {
  const route = useRoute();
  // An icon added to a phone from here opens this side of the app.
  const side = iconSide(route);
  useEffect(() => setSideIcon(side), [side]);
  // Members and staff are separate sign-ins, so a member page never asks about a staff session.
  return (
    <PageGuard at={location.pathname}>
      <Suspense fallback={boot}>
        {route.name === "tag" ? <TagPage /> : route.name === "member" ? <MemberApp page={route.page} n={route.n} all={route.all} event={route.event} tab={route.tab} lift={route.lift} mine={route.mine} view={route.view} command={route.command} athlete={route.athlete} post={route.post} checkin={route.checkin} lesson={route.lesson} look={route.look} feed={route.feed} board={route.board} /> : <StaffApp route={route} />}
      </Suspense>
    </PageGuard>
  );
}

function StaffApp({ route }: { route: Exclude<Route, { name: "member" | "tag" }> }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  const notice = route.name === "legal" || route.name === "realWcf" || route.name === "phoneIcon";
  useEffect(() => {
    // The staff pages download while Salesforce answers, not after. A failed download is caught when they are shown.
    if (!notice) loadStaffPages().catch(() => undefined);
  }, [notice]);

  const check = useCallback(() => {
    setState({ kind: "loading" });
    api.session()
      .then((session) => {
        setStaffPageMark(session.needsProfile ? null : session.page);
        setState({ kind: "in", session });
      })
      .catch((e) => setState(e instanceof ApiError && e.status === 401 ? { kind: "out", reason: null } : { kind: "down" }));
  }, []);
  useEffect(check, [check]);

  useEffect(() => {
    const on = (e: Event) => {
      const why = (e as CustomEvent<string>).detail ?? null;
      // The Salesforce sign-in still stands: someone else is using it now, or nobody has given their PIN yet. Ask who it is.
      if (why === "profile_needed" || why === "someone_else") check();
      else setState({ kind: "out", reason: why });
    };
    window.addEventListener(SIGNED_OUT_EVENT, on);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, on);
  }, [check]);

  // Salesforce didn't say in time what this sign-in opens: ask again a few times by ourselves. Pages that are everyone's are open meanwhile, and stay as they are.
  const [asks, setAsks] = useState(0);
  const unread = state.kind === "in" && !state.session.needsProfile && state.session.mine.unread === true;
  useEffect(() => {
    if (!unread || asks >= ASKS) return;
    const t = setTimeout(() => {
      api.session()
        .then((session) => setState((s) => (s.kind === "in" && s.session.page === session.page ? { kind: "in", session } : s)))
        .catch(() => undefined)
        .finally(() => setAsks((n) => n + 1));
    }, 1500 * (asks + 1));
    return () => clearTimeout(t);
  }, [unread, asks]);

  // Nothing left from a save stays for the next person to sign in.
  useEffect(() => { if (state.kind === "out") forgetSaves(); }, [state.kind]);

  // Whose page this was, for coming back to it: after a quiet sign-out the same person lands where they were, anyone else at Home.
  const whose = useRef<string | null>(null);
  if (state.kind === "in" && !state.session.needsProfile) whose.current = state.session.page;

  const signOut = useCallback(async (reason: string | null = null) => {
    const back = reason === "idle" ? location.pathname + location.search : undefined;
    try {
      await api.logout();
    } catch {
      /* the cookie is cleared server-side either way */
    }
    if (!back) whose.current = null;
    setState({ kind: "out", reason, back });
    navigate("/login");
  }, []);

  const onIdle = useCallback(() => void signOut("idle"), [signOut]);
  // Nobody touches the slide show while people talk. It holds a week's slides and nothing about a person, so it stays up;
  // the sign-in itself still ends on time, and every other page takes itself down.
  const slides = route.name === "present" || route.name === "slideshow";
  useIdleLogout(state.kind === "in" && !slides ? state.session.idleSeconds : 0, onIdle);

  // The notices are public: readable before signing in, and without waiting for the session check.
  if (route.name === "legal") return <LegalPage doc={route.doc} signedIn={state.kind === "in"} />;
  if (route.name === "realWcf") return <RealWcfPage signedIn={state.kind === "in"} />;
  if (route.name === "phoneIcon") return <PhoneIconPage member={route.member} phone={route.phone} signedIn={state.kind === "in"} />;

  if (state.kind === "loading") return boot;

  if (state.kind === "out" || route.name === "login") {
    if (state.kind === "in" && route.name === "login") {
      navigate("/");
      return null;
    }
    // The address says why only when Salesforce sent someone back here. Signing out after 30 quiet minutes also goes to
    // /login, with its reason kept in the page: without it the sign-in page said nothing about what happened.
    // "expired" in the address is Salesforce's own sign-in taking too long. From the app itself it is the 12-hour limit,
    // and someone on Home when that comes has "/" to go back to as well, so only where the word came from tells them apart.
    const asked = route.name === "login" ? route.error : null;
    const reason = asked === "expired" ? "expired_state" : asked ?? (state.kind === "out" ? state.reason : null);
    const back = route.name === "login" ? (state.kind === "out" && state.back) || "/" : location.pathname + location.search;
    return <LoginPage reason={reason} returnTo={back} whose={whose.current} />;
  }

  if (state.kind === "down") return <CantCheck onRetry={check} />;

  if (state.session.needsProfile) return <ProfilePage was={whose.current} sample={state.session.sampleData} onSignOut={() => void signOut()} />;

  return (
    <MyTrackContext.Provider value={state.session.mine}>
      <StaffPages session={state.session} route={route} onSignOut={() => void signOut()} asking={asks < ASKS} onAsk={() => setAsks(0)} />
    </MyTrackContext.Provider>
  );
}
