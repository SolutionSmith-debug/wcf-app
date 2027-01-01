import { Suspense, lazy } from "react";
import { navigate } from "./lib/router";
import { opens, type StaffRoute } from "./lib/page-access";
import type { SessionInfo } from "./lib/types";
import { NotSaid, NotYours } from "./components/NotYours";
import { Shell } from "./components/Shell";
import { CalendarPage } from "./pages/CalendarPage";
import { HomePage } from "./pages/HomePage";
import { OutreachVolunteerPage } from "./pages/OutreachVolunteerPage";
import { RegistrationPage } from "./pages/RegistrationPage";
import { RegistrationsPage } from "./pages/RegistrationsPage";
import { RoadmapItemPage } from "./pages/RoadmapItemPage";
import { RoadmapPage } from "./pages/RoadmapPage";
import { RoadmapWorkbookPage } from "./pages/RoadmapWorkbookPage";
import { TeamChatPage } from "./pages/TeamChatPage";
import { WorkPage } from "./pages/WorkPage";
import { PersonPage } from "./pages/PersonPage";
import { PeoplePage } from "./pages/PeoplePage";
import { ResiliencyPage } from "./pages/ResiliencyPage";
import { TeamsPage } from "./pages/TeamsPage";
import { ClassSetupPage } from "./pages/ClassSetupPage";
import { NextClassPage } from "./pages/NextClassPage";
import { ClassNotesPage } from "./pages/ClassNotesPage";
import { ClassPeoplePage } from "./pages/ClassPeoplePage";
import { ClassPersonPage } from "./pages/ClassPersonPage";
import { RunClassPage } from "./pages/RunClassPage";
import { ClassRecordPage } from "./pages/ClassRecordPage";
import { ClassRecordsPage } from "./pages/ClassRecordsPage";
import { ClassSlidesPage } from "./pages/ClassSlidesPage";
import { MissionBriefPage } from "./pages/MissionBriefPage";
import { PresentPage, SlideShowPage } from "./pages/PresentPage";
import { FormTimePage } from "./pages/FormTimePage";
import { ServiceDogPage } from "./pages/ServiceDogPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { DogsPage } from "./pages/DogsPage";
import { DogFeedingPage } from "./pages/DogFeedingPage";
import { DogProfilePage } from "./pages/DogProfilePage";
import { HandlerPracticePage } from "./pages/HandlerPracticePage";
import { HandlerUploadsPage } from "./pages/HandlerUploadsPage";
import { FeedbackPage } from "./pages/FeedbackPage";
import { SocialPage } from "./pages/SocialPage";
import { SocialChatPage } from "./pages/SocialChatPage";
import { SummaryPage } from "./pages/SummaryPage";
import { SystemsPage } from "./pages/SystemsPage";
import { StaffAccessPage } from "./pages/StaffAccessPage";
import { MenuPage } from "./pages/MenuPage";
import { AgentsPage } from "./pages/AgentsPage";
import { ConnectAgentPage } from "./pages/ConnectAgentPage";
import { TrainingSessionPage } from "./pages/TrainingSessionPage";
import { TrainingSessionsPage } from "./pages/TrainingSessionsPage";
import { TrainingStaffPage } from "./pages/TrainingStaffPage";
import { DogLessonsPage } from "./pages/DogLessonsPage";
import { DonorPagesPage } from "./pages/DonorPagesPage";
import { SponsorSharePage } from "./pages/SponsorSharePage";
import { FitnessPage } from "./pages/FitnessPage";
import { WorkbookPage } from "./pages/WorkbookPage";
import { WeeklyChecksPage } from "./pages/WeeklyChecksPage";
import { ApprovalsPage } from "./pages/ApprovalsPage";
import { MergePage, MergePairPage } from "./pages/MergePage";
import { BoardHomePage } from "./pages/BoardHomePage";
import { BoardMeetingPage } from "./pages/BoardMeetingPage";
import { BoardItemPage } from "./pages/BoardItemPage";
import { BoardPage } from "./pages/BoardPage";
import { BoardCyclePage } from "./pages/BoardCyclePage";
import { BoardRosterPage } from "./pages/BoardRosterPage";
import { BoardRegisterPage } from "./pages/BoardRegisterPage";
import { TimePage } from "./pages/TimePage";
import { FinancesPage } from "./pages/FinancesPage";
import { ShopProductsPage } from "./pages/ShopProductsPage";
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
import { EventPlanPage } from "./pages/EventPlanPage";
import { LargeEventPage, LargeEventsPage } from "./pages/LargeEventsPage";
import { WebsiteEventsPage } from "./pages/WebsiteEventsPage";
import { BloodWorkPage, PersonBloodWorkPage } from "./pages/BloodWorkPage";
import { MarketingPage } from "./pages/MarketingPage";
import { AppEventsPage } from "./pages/AppEventsPage";
import { EventSignupsEventPage, EventSignupsPage, EventSignupsPersonPage } from "./pages/EventSignupsPage";

const ScanPage = lazy(() => import("./pages/ScanPage"));

/**
 * Every signed-in staff page, in the staff frame. App.tsx loads this file only for staff, so a member's phone never
 * downloads it. A new staff page gets its import and its line here, and says whose it is in src/lib/page-access.ts: a page that isn't this
 * person's is never put on the screen, however they got to its address, so it asks for nothing.
 * onAsk: asks again who this is, while Salesforce hasn't said (asking: the app is still doing that by itself).
 */
export default function StaffPages({ session, route, onSignOut, asking, onAsk }: {
  session: SessionInfo; route: StaffRoute; onSignOut: () => void; asking: boolean; onAsk: () => void;
}) {
  const may = opens(session.mine, route);
  if (may !== "yes") return <Shell session={session} route={route} onSignOut={onSignOut}>{may === "no" ? <NotYours /> : <NotSaid checking={asking} onRetry={onAsk} />}</Shell>;
  // The two windows of a slide show fill the screen: no menu, and nothing else that could end up on a Zoom call.
  if (route.name === "present") return <PresentPage week={route.week} />;
  if (route.name === "slideshow") return <SlideShowPage week={route.week} />;
  return (
    <Shell session={session} route={route} onSignOut={onSignOut}>
      {route.name === "home" && (session.mine.track === "facilitator" ? <ClassPeoplePage cohort={null} home /> : <HomePage name={session.user.name} org={session.org} />)}
      {route.name === "teamChat" && <TeamChatPage show={route.show} />}
      {route.name === "work" && <WorkPage filter={route.filter} track={route.track} />}
      {route.name === "person" && <PersonPage id={route.id} />}
      {route.name === "people" && <PeoplePage stage={route.stage} account={route.account} cohort={route.cohort} />}
      {route.name === "resiliency" && <ResiliencyPage cohort={route.cohort} />}
      {route.name === "teams" && <TeamsPage cohort={route.cohort} />}
      {route.name === "nextClass" && <NextClassPage cohort={route.cohort} />}
      {route.name === "classSetup" && <ClassSetupPage cohort={route.cohort} fresh={route.fresh} />}
      {route.name === "classNotes" && <ClassNotesPage key={route.cohort} cohort={route.cohort} />}
      {route.name === "classPeople" && <ClassPeoplePage cohort={route.cohort} />}
      {route.name === "classPerson" && <ClassPersonPage key={route.id} id={route.id} />}
      {route.name === "runClass" && <RunClassPage cohort={route.cohort} />}
      {route.name === "classRecords" && <ClassRecordsPage cohort={route.cohort} view={route.view} />}
      {route.name === "classRecord" && <ClassRecordPage key={`${route.cohort}/${route.week}/${route.again}`} cohort={route.cohort} week={route.week} again={route.again} />}
      {route.name === "missionBrief" && <MissionBriefPage key={route.cohort} cohort={route.cohort} week={route.week} />}
      {route.name === "classSlides" && <ClassSlidesPage key={route.week} week={route.week} />}
      {route.name === "formTime" && <FormTimePage />}
      {route.name === "dropoff" && <DropOffPage since={route.since} program={route.program} />}
      {route.name === "progress" && <ProgressPage group={route.group} area={route.area} point={route.point} />}
      {route.name === "k9" && <ServiceDogPage stage={route.stage} />}
      {route.name === "dogReview" && <DogReviewPage key={route.id} id={route.id} />}
      {route.name === "dogs" && <DogsPage tab={route.tab} />}
      {route.name === "documents" && <DocumentsPage tab={route.tab} />}
      {route.name === "dogFeeding" && <DogFeedingPage key={route.id} id={route.id} tab={route.tab} />}
      {route.name === "dog" && <DogProfilePage key={route.id} id={route.id} />}
      {route.name === "handlerUploads" && <HandlerUploadsPage show={route.show} />}
      {route.name === "handlerPractice" && <HandlerPracticePage weeks={route.weeks} />}
      {route.name === "summary" && <SummaryPage program={route.program} days={route.days} />}
      {route.name === "systems" && <SystemsPage tab={route.tab} />}
      {route.name === "staffAccess" && <StaffAccessPage tab={route.tab} />}
      {route.name === "calendar" && <CalendarPage tab={route.tab} view={route.view} day={route.day} />}
      {route.name === "feedback" && <FeedbackPage tab={route.tab} />}
      {route.name === "social" && <SocialPage tab={route.tab} />}
      {route.name === "socialChat" && <SocialChatPage key={route.id} id={route.id} />}
      {route.name === "registrations" && <RegistrationsPage kind={route.kind} />}
      {route.name === "registration" && <RegistrationPage key={route.id} id={route.id} />}
      {route.name === "roadmap" && <RoadmapPage tab={route.tab} />}
      {route.name === "roadmapItem" && <RoadmapItemPage key={route.id} id={route.id} />}
      {route.name === "roadmapWorkbook" && <RoadmapWorkbookPage />}
      {route.name === "training" && <TrainingStaffPage />}
      {route.name === "trainingSessions" && <TrainingSessionsPage />}
      {route.name === "trainingSession" && <TrainingSessionPage key={route.id} id={route.id} />}
      {route.name === "dogLessons" && <DogLessonsPage />}
      {route.name === "donorPages" && <DonorPagesPage tab={route.tab} />}
      {route.name === "sponsorShare" && <SponsorSharePage />}
      {route.name === "fitness" && <FitnessPage tab={route.tab} event={route.event} list={route.list} />}
      {route.name === "labs" && <BloodWorkPage />}
      {route.name === "personLabs" && <PersonBloodWorkPage key={route.id} id={route.id} />}
      {route.name === "workbook" && <WorkbookPage tab={route.tab} side={route.side} n={route.n} />}
      {route.name === "weeklyChecks" && <WeeklyChecksPage tab={route.tab} week={route.week} cohort={route.cohort} />}
      {route.name === "mergePair" && <MergePairPage keep={route.keep} gone={route.gone} />}
      {route.name === "merge" && <MergePage id={route.id} />}
      {route.name === "approvals" && <ApprovalsPage show={route.show} />}
      {route.name === "board" && <BoardHomePage tab={route.tab} />}
      {route.name === "boardMeeting" && <BoardMeetingPage key={route.id} id={route.id} tab={route.tab} />}
      {route.name === "boardItem" && <BoardItemPage key={route.id} id={route.id} />}
      {route.name === "boardReviews" && <BoardPage />}
      {route.name === "boardCycle" && <BoardCyclePage key={route.id} id={route.id} />}
      {route.name === "boardRoster" && <BoardRosterPage />}
      {route.name === "boardRegister" && <BoardRegisterPage />}
      {route.name === "time" && <TimePage week={route.week} />}
      {route.name === "finance" && <FinancesPage view={route.view} period={route.period} source={route.source} months={route.months} />}
      {route.name === "store" && (route.tab === "products" ? <ShopProductsPage /> : <StorePage />)}
      {route.name === "forum" && <CommunityReviewPage tab={route.tab} />}
      {route.name === "alerts" && <AlertsPage area={route.area} />}
      {route.name === "alertSettings" && <AlertSettingsPage />}
      {route.name === "development" && <DevelopmentPage view={route.view} period={route.period} />}
      {route.name === "giving" && <><DevelopmentHead view="giving" /><GivingListPage year={route.year} /></>}
      {route.name === "givingDonor" && <GivingDonorPage key={route.id} id={route.id} />}
      {route.name === "thankYous" && <><DevelopmentHead view="thanks" /><ThankYousPage /></>}
      {route.name === "geography" && <GeographyPage show={route.show} level={route.level} months={route.months} state={route.state} county={route.county} />}
      {route.name === "checkin" && <CheckInListPage />}
      {route.name === "checkinEvent" && <CheckInEventPage id={route.id} />}
      {route.name === "checkinScan" && <Suspense fallback={<p className="empty">Opening the scanner…</p>}><ScanPage id={route.id} /></Suspense>}
      {route.name === "volunteers" && <VolunteersPage {...route} />}
      {route.name === "outreachVolunteer" && <OutreachVolunteerPage key={route.id} id={route.id} />}
      {route.name === "websiteEvents" && <WebsiteEventsPage />}
      {route.name === "marketing" && <MarketingPage period={route.period} />}
      {route.name === "appEvents" && <AppEventsPage />}
      {route.name === "eventSignups" && <EventSignupsPage />}
      {route.name === "eventSignupsEvent" && <EventSignupsEventPage id={route.id} />}
      {route.name === "eventSignupsPerson" && <EventSignupsPersonPage id={route.id} />}
      {route.name === "largeEvents" && <LargeEventsPage />}
      {route.name === "largeEvent" && <LargeEventPage key={route.id} id={route.id} view={route.view} event={route.event} />}
      {route.name === "eventPlan" && <EventPlanPage key={route.id} id={route.id} view={route.view} />}
      {route.name === "menu" && <MenuPage person={session.profiles ? session.user.name : null} />}
      {route.name === "agents" && <AgentsPage connect={route.connect} />}
      {route.name === "connectAgent" && <ConnectAgentPage request={route.request} />}
      {route.name === "notfound" && (
        <div className="panel">
          <h1>Page not found</h1>
          <p><a className="go" href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>Go to Home</a></p>
        </div>
      )}
    </Shell>
  );
}
