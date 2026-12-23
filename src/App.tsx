import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { api, SIGNED_OUT_EVENT } from "./lib/api";
import { navigate, useRoute, type Route } from "./lib/router";
import { useIdleLogout } from "./lib/useIdleLogout";
import type { SessionInfo } from "./lib/types";
import { MyTrackContext } from "./lib/my-track";
import { Shell } from "./components/Shell";
import { LoginPage } from "./pages/LoginPage";
import { HomePage } from "./pages/HomePage";
import { WorkPage } from "./pages/WorkPage";
import { PersonPage } from "./pages/PersonPage";
import { LegalPage } from "./pages/LegalPage";
import { PeoplePage } from "./pages/PeoplePage";
import { ResiliencyPage } from "./pages/ResiliencyPage";
import { TeamsPage } from "./pages/TeamsPage";
import { ServiceDogPage } from "./pages/ServiceDogPage";
import { HandlerPracticePage } from "./pages/HandlerPracticePage";
import { HandlerUploadsPage } from "./pages/HandlerUploadsPage";
import { SummaryPage } from "./pages/SummaryPage";
import { SystemsPage } from "./pages/SystemsPage";
import { StaffAccessPage } from "./pages/StaffAccessPage";
import { MenuPage } from "./pages/MenuPage";
import { AgentsPage } from "./pages/AgentsPage";
import { ConnectAgentPage } from "./pages/ConnectAgentPage";
import { TrainingStaffPage } from "./pages/TrainingStaffPage";
import { DonorPagesPage } from "./pages/DonorPagesPage";
import { WeeklyChecksPage } from "./pages/WeeklyChecksPage";
import { ApprovalsPage } from "./pages/ApprovalsPage";
import { MergePage, MergePairPage } from "./pages/MergePage";
import { BoardPage } from "./pages/BoardPage";
import { BoardCyclePage } from "./pages/BoardCyclePage";
import { BoardRosterPage } from "./pages/BoardRosterPage";
import { BoardRegisterPage } from "./pages/BoardRegisterPage";
import { TimePage } from "./pages/TimePage";
import { FinancesPage } from "./pages/FinancesPage";
import { StorePage } from "./pages/StorePage";
import { DropOffPage } from "./pages/DropOffPage";
import { ProgressPage } from "./pages/ProgressPage";
import { DogReviewPage } from "./pages/DogReviewPage";
import { CommunityReviewPage } from "./pages/CommunityReviewPage";
import { AlertsPage } from "./pages/AlertsPage";
import { AlertSettingsPage } from "./pages/AlertSettingsPage";
import { DevelopmentHead, DevelopmentPage } from "./pages/DevelopmentPage";
import { GivingDonorPage, GivingListPage, ThankYousPage } from "./pages/GivingPages";
import { GeographyPage } from "./pages/GeographyPage";
import { CheckInListPage, CheckInEventPage } from "./pages/CheckInPage";
import { VolunteersPage } from "./pages/VolunteersPage";

const ScanPage = lazy(() => import("./pages/ScanPage"));
import { WebsiteEventsPage } from "./pages/WebsiteEventsPage";
import { AppEventsPage } from "./pages/AppEventsPage";
import { EventSignupsEventPage, EventSignupsPage, EventSignupsPersonPage } from "./pages/EventSignupsPage";

const MemberApp = lazy(() => import("./member/MemberApp"));

type State = { kind: "loading" } | { kind: "out"; reason: string | null } | { kind: "in"; session: SessionInfo };

export function App() {
  const route = useRoute();
  // Members and staff are separate sign-ins, so a member page never asks about a staff session.
  if (route.name === "member") return <Suspense fallback={<div className="boot" aria-busy="true" />}><MemberApp page={route.page} n={route.n} /></Suspense>;
  return <StaffApp route={route} />;
}

function StaffApp({ route }: { route: Exclude<Route, { name: "member" }> }) {
  const [state, setState] = useState<State>({ kind: "loading" });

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
  useIdleLogout(state.kind === "in" ? state.session.idleSeconds : 0, onIdle);

  // The notices are public: readable before signing in, and without waiting for the session check.
  if (route.name === "legal") return <LegalPage doc={route.doc} signedIn={state.kind === "in"} />;

  if (state.kind === "loading") return <div className="boot" aria-busy="true" />;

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
    <Shell session={state.session} route={route} onSignOut={() => void signOut()}>
      {route.name === "home" && <HomePage name={state.session.user.name} org={state.session.org} />}
      {route.name === "work" && <WorkPage filter={route.filter} track={route.track} />}
      {route.name === "person" && <PersonPage id={route.id} />}
      {route.name === "people" && <PeoplePage />}
      {route.name === "resiliency" && <ResiliencyPage cohort={route.cohort} />}
      {route.name === "teams" && <TeamsPage cohort={route.cohort} />}
      {route.name === "dropoff" && <DropOffPage since={route.since} />}
      {route.name === "progress" && <ProgressPage group={route.group} area={route.area} point={route.point} />}
      {route.name === "k9" && <ServiceDogPage stage={route.stage} />}
      {route.name === "dogReview" && <DogReviewPage key={route.id} id={route.id} />}
      {route.name === "handlerUploads" && <HandlerUploadsPage show={route.show} />}
      {route.name === "handlerPractice" && <HandlerPracticePage weeks={route.weeks} />}
      {route.name === "summary" && <SummaryPage program={route.program} days={route.days} />}
      {route.name === "systems" && <SystemsPage />}
      {route.name === "staffAccess" && <StaffAccessPage />}
      {route.name === "training" && <TrainingStaffPage />}
      {route.name === "donorPages" && <DonorPagesPage tab={route.tab} />}
      {route.name === "weeklyChecks" && <WeeklyChecksPage tab={route.tab} week={route.week} cohort={route.cohort} />}
      {route.name === "mergePair" && <MergePairPage keep={route.keep} gone={route.gone} />}
      {route.name === "merge" && <MergePage id={route.id} />}
      {route.name === "approvals" && <ApprovalsPage show={route.show} />}
      {route.name === "board" && <BoardPage />}
      {route.name === "boardCycle" && <BoardCyclePage key={route.id} id={route.id} />}
      {route.name === "boardRoster" && <BoardRosterPage />}
      {route.name === "boardRegister" && <BoardRegisterPage />}
      {route.name === "time" && <TimePage week={route.week} />}
      {route.name === "finance" && <FinancesPage view={route.view} period={route.period} source={route.source} months={route.months} />}
      {route.name === "store" && <StorePage />}
      {route.name === "forum" && <CommunityReviewPage />}
      {route.name === "alerts" && <AlertsPage area={route.area} />}
      {route.name === "alertSettings" && <AlertSettingsPage />}
      {route.name === "development" && <DevelopmentPage view={route.view} period={route.period} />}
      {route.name === "giving" && <><DevelopmentHead view="giving" /><GivingListPage key={route.year} year={route.year} /></>}
      {route.name === "givingDonor" && <><DevelopmentHead view="giving" /><GivingDonorPage key={route.id} id={route.id} /></>}
      {route.name === "thankYous" && <><DevelopmentHead view="thanks" /><ThankYousPage /></>}
      {route.name === "geography" && <GeographyPage show={route.show} level={route.level} months={route.months} />}
      {route.name === "checkin" && <CheckInListPage />}
      {route.name === "checkinEvent" && <CheckInEventPage id={route.id} />}
      {route.name === "checkinScan" && <Suspense fallback={<p className="empty">Opening the scanner…</p>}><ScanPage id={route.id} /></Suspense>}
      {route.name === "volunteers" && <VolunteersPage {...route} />}
      {route.name === "websiteEvents" && <WebsiteEventsPage />}
      {route.name === "appEvents" && <AppEventsPage />}
      {route.name === "eventSignups" && <EventSignupsPage tab={route.tab} />}
      {route.name === "eventSignupsEvent" && <EventSignupsEventPage id={route.id} />}
      {route.name === "eventSignupsPerson" && <EventSignupsPersonPage id={route.id} />}
      {route.name === "menu" && <MenuPage />}
      {route.name === "agents" && <AgentsPage connect={route.connect} />}
      {route.name === "connectAgent" && <ConnectAgentPage request={route.request} />}
      {route.name === "notfound" && (
        <div className="panel">
          <h1>Page not found</h1>
          <p><a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>Go to Home</a></p>
        </div>
      )}
    </Shell>
    </MyTrackContext.Provider>
  );
}
