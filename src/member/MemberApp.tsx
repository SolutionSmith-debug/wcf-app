import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { CantCheck } from "../components/PageGuard";
import { navigate, type BoardPlace, type MemberPage, type ModuleView } from "../lib/router";
import type { BoardMe } from "../lib/board-meetings";
import type { FeedingTab } from "../lib/feeding";
import type { FitnessTab } from "../lib/fitness";
import type { LiftPlace } from "../lib/lifting";
import type { MinePlace } from "../lib/member-workouts";
import type { HandlerInfo } from "../lib/handler";
import { forgetSaves } from "../lib/save-once";
import type { MemberSessionInfo } from "../lib/types";
import type { MemberMe } from "../lib/member-events";
import { memberApi, memberError } from "./api";
import type { BoardRead } from "./SupporterHome";
import { forgetDrafts, keepOwnDrafts } from "./book-drafts";
import { Join, Reset, SignIn } from "./forms";
import { MemberFrame, Message, NoticesChanged, StillThere, useAction, useMemberRead } from "./parts";
import { useStaySignedIn } from "./useStaySignedIn";
import { useMe, usePlace } from "./useWho";
import { AccountPage } from "./AccountPage";
import { Apply } from "./Apply";
import type { CheckinTab } from "../lib/checkin";
import { CheckinPage } from "./CheckinPage";
import { CertificatePage } from "./CertificatePage";
import { ClassPage } from "./ClassPage";
import { DogLessonsPage } from "./DogLessonsPage";
import { DogHealthPage } from "./DogHealthPage";
import { DogPage } from "./DogPage";
import { DogTagPage } from "./DogTagPage";
import { DogFoodPage } from "./DogFoodPage";
import { DogFeedingPage } from "./DogFeedingPage";
import { BloodWorkPage } from "./BloodWorkPage";
import { FeedbackPage } from "./FeedbackPage";
import { BookPage } from "./BookPage";
import { FitnessPage } from "./FitnessPage";
import { EventsPage } from "./Events";
import { FromWcfPage } from "./FromWcfPage";
import { PracticePage } from "./PracticePage";
import { ForumPage } from "./ForumPage";
import { GraduatesPage } from "./GraduatesPage";
import { HoursLinkPage } from "./HoursLinkPage";
import { StopRemindersPage } from "./StopRemindersPage";
import { HomePage } from "./HomePage";
import { MessagesPage } from "./MessagesPage";
import { NearbyPage } from "./NearbyPage";
import { PhotoPage } from "./PhotoPage";
import { OneOnOnePage } from "./OneOnOnePage";
import { PassPage } from "./PassPage";
import { GivingPage } from "./GivingPage";
import { ImpactPage } from "./ImpactPage";
import { SignUp } from "./SignUp";
import { ShopPage, forgetCart } from "./ShopPage";
import { SponsorPage } from "./SponsorPage";
import { SupporterHome } from "./SupporterHome";
import { TrainingPage } from "./TrainingPage";
import { OutreachPage } from "./OutreachPage";
import { VolunteerPage } from "./Volunteer";
import { WorkbookPages } from "./Workbook";
import { ChecksPage } from "./knowledge/ChecksPage";

type State = { kind: "loading" } | { kind: "down" } | { kind: "out"; ended: string | null } | { kind: "in"; session: MemberSessionInfo };

/** The member side: its own sign-in, its own pages. */
export default function MemberApp({ page: at, n, all, event, tab, lift, mine, view, command, athlete, post, checkin, lesson, look, feed, board }: { page: MemberPage; n?: number; all?: boolean; event?: string; tab?: FitnessTab; lift?: LiftPlace; mine?: MinePlace; view?: ModuleView; command?: string; athlete?: string; post?: string; checkin?: CheckinTab; lesson?: string; look?: boolean; feed?: FeedingTab; board?: BoardPlace }) {
  // The leaderboard has a line in the menu, but it is a page of Fitness (readPath gives "fitness").
  const page = at === "leaderboard" ? "fitness" : at;
  const [state, setState] = useState<State>({ kind: "loading" });

  const refresh = useCallback(async () => {
    const session = await memberApi.session();
    setState({ kind: "in", session });
  }, []);
  /** Opens the app for whoever is signed in now. refresh, above, only asks again about the person this page belongs to. */
  const enter = useCallback(async () => {
    const session = await memberApi.openSession();
    setState({ kind: "in", session });
    return session;
  }, []);
  const check = useCallback(() => {
    setState({ kind: "loading" });
    enter().catch((e) => {
      const out = e instanceof ApiError && (e.status === 401 || e.code === "not_set_up");
      setState(out ? { kind: "out", ended: e.code === "idle" || e.code === "expired" ? e.code : null } : { kind: "down" });
    });
  }, [enter]);
  useEffect(check, [check]);

  // "Sign out" ends the sign-in for every tab of this browser, but only the tab it was pressed in knew. Another tab kept its
  // page on the screen, for anyone at that computer to read, until someone touched it or its own 30 minutes ran out. So the
  // tabs tell each other: a signed-in tab that hears it asks the server, and shows the sign-in page if the sign-in is over.
  // Nothing is kept: the tabs only say "someone signed out", in this browser.
  const signedIn = useRef(false), tabs = useRef<BroadcastChannel | null>(null);
  signedIn.current = state.kind === "in";
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const t = new BroadcastChannel("wcf-member-signed-out");
    t.onmessage = () => {
      if (!signedIn.current) return;
      memberApi.session().catch((e: unknown) => { if (e instanceof ApiError && e.status === 401) setState({ kind: "out", ended: e.code === "someone_else" ? e.code : null }); });
    };
    tabs.current = t;
    return () => { tabs.current = null; t.close(); };
  }, []);

  /** Where a quiet sign-out found them, and whose page it was: the same person comes back to it (Seth, Dec 28 2026). In this page's memory only. */
  const left = useRef<{ mark: string; path: string } | null>(null);
  const mark = useRef<string | null>(null);
  if (state.kind === "in") mark.current = state.session.page;

  // Unsaved workbook words outlast a quiet sign-out, for the same person. Any other end of a sign-in, in whichever tab, drops them.
  const quiet = state.kind === "out" && (state.ended === "idle" || state.ended === "expired");
  useEffect(() => { if (state.kind === "out" && !quiet) forgetDrafts(); }, [state.kind, quiet]);

  const onIn = useCallback(async () => {
    const was = left.current;
    left.current = null;
    const now = await enter();
    if (was && was.mark === now.page) return navigate(was.path);
    // Signing in on the application page carries on with the application, and on the check-in page with the check-in: an email's button opens it.
    if (page !== "apply" && page !== "checkin") navigate("/member");
  }, [enter, page]);
  const end = useCallback((why: string) => {
    if (why === "out" || why === "everywhere") tabs.current?.postMessage("out");
    // More than one call can find the sign-in over: only the first is still on the page.
    if (signedIn.current) left.current = (why === "idle" || why === "expired") && mark.current ? { mark: mark.current, path: location.pathname + location.search } : null;
    signedIn.current = false;
    setState({ kind: "out", ended: why === "unauthenticated" ? null : why });
    navigate("/member/signin");
  }, []);

  // Creating an account and resetting a password work whether or not someone is signed in here.
  if (page === "join") return <Join onIn={onIn} />;
  if (page === "signup") return <SignUp onIn={onIn} />;
  // A volunteer's own link works without an account, signed in or not.
  if (page === "hours") return <HoursLinkPage />;
  // So does the link that stops the reminders to create an account.
  if (page === "stopReminders") return <StopRemindersPage />;
  if (page === "reset") return <Reset onIn={onIn} />;
  if (state.kind === "loading") return <div className="boot" aria-busy="true" />;
  if (state.kind === "out") return <SignIn ended={state.ended} onIn={onIn} applying={page === "apply"} />;
  if (state.kind === "down") return page === "signin" ? <SignIn ended={null} onIn={onIn} /> : <CantCheck onRetry={check} />;
  if (page === "signin") return <GoHome />;
  return <SignedIn page={page} n={n} all={all} event={event} tab={tab} lift={lift} mine={mine} view={view} command={command} athlete={athlete} post={post} checkin={checkin} lesson={lesson} look={look} feed={feed} board={board} session={state.session} onEnd={end} refresh={refresh} />;
}

function GoHome() {
  useEffect(() => navigate("/member"), []);
  return <div className="boot" aria-busy="true" />;
}

const TITLES: Record<SignedInPage, string> = { home: "My steps", apply: "My application", class: "My class", workbook: "Your workbook", checkin: "Check-in", checks: "Weekly checks", graduates: "Alumni", help: "Help near you", book: "Book a time", feedback: "Feedback", community: "Community", board: "Board", messages: "Messages", fromWcf: "Messages from WCF", dogFood: "Dog food", dogFeeding: "Feeding tracker", labs: "Blood work", dog: "My dog", dogHealth: "Health and travel", practice: "Training log", fitness: "Fitness", training: "Training lessons", oneOnOne: "One-on-one training", dogLessons: "Training lessons", dogTag: "Emergency patch", account: "Account", certificate: "Your certificate", photo: "Your photo", pass: "Volunteer pass", events: "Events", volunteer: "Volunteer", outreach: "Outreach", giving: "My giving", impact: "Where the money goes", sponsor: "Sponsor", shop: "Shop" };
type SignedInPage = "home" | "apply" | "class" | "workbook" | "checkin" | "checks" | "graduates" | "help" | "book" | "feedback" | "community" | "messages" | "fromWcf" | "dog" | "dogHealth" | "dogFood" | "dogFeeding" | "labs" | "practice" | "fitness" | "training" | "oneOnOne" | "dogLessons" | "dogTag" | "account" | "certificate" | "photo" | "pass" | "events" | "volunteer" | "outreach" | "giving" | "impact" | "sponsor" | "shop" | "board";
/** Pages every account has. The rest are for people WCF has in a program. The application is one: anyone may apply, and it never waits for that answer. */
const EVERYONE: readonly SignedInPage[] = ["home", "apply", "events", "volunteer", "outreach", "giving", "impact", "sponsor", "shop", "help", "book", "feedback", "fitness", "account", "photo", "pass", "fromWcf", "board"];

const NOT_ON_BOARD: BoardMe = { onBoard: false, mine: [] };
const notOnBoard = (): Promise<BoardMe> => Promise.resolve(NOT_ON_BOARD);
/** Loaded only for the few people who open it. */
const BoardPages = lazy(() => import("./BoardPages"));

const NO_DOG: HandlerInfo = { handler: false, dogs: [] };

/** The signed-in pages share one frame, menu, sign-out warning and notices banner. */
function SignedIn({ page, n, all, event, tab, lift, mine, view, command, athlete, post, checkin, lesson, look, feed, board, session, onEnd, refresh }: { page: SignedInPage; n?: number; all?: boolean; event?: string; tab?: FitnessTab; lift?: LiftPlace; mine?: MinePlace; view?: ModuleView; command?: string; athlete?: string; post?: string; checkin?: CheckinTab; lesson?: string; look?: boolean; feed?: FeedingTab; board?: BoardPlace; session: MemberSessionInfo; onEnd: (why: string) => void; refresh: () => Promise<void> }) {
  const a = useAction(memberError);
  const { minutesLeft, cant, stay } = useStaySignedIn(session.idleSeconds, onEnd);
  // The application saves what is on the screen first. Everything else is saved with its own button.
  const beforeOut = useRef<() => Promise<unknown>>(async () => undefined);
  const signOut = useCallback(() => void a.run(async () => { await beforeOut.current().catch(() => undefined); await memberApi.signOut(); onEnd("out"); }), [a, onEnd]);
  // Dog handlers get more pages. Asked once per visit. Any trouble leaves those pages out of the menu, and one opened
  // directly says to try again: never that their dog isn't placed with them, which nobody checked.
  const dog = useMemberRead(memberApi.handler, onEnd);
  const [changed, setHandler] = useState<HandlerInfo | null>(null);
  const handler = changed ?? dog.data ?? (dog.problem === "off" ? NO_DOG : null);
  const dogDown = !handler && dog.problem === "down" && (page === "dog" || page === "dogHealth" || page === "dogFood" || page === "dogFeeding" || page === "practice" || page === "oneOnOne" || page === "dogLessons");

  // On WCF's board or not, and what waits on them there. Asked once per visit, and only where board members' pages are switched on.
  // Trouble leaves the line out of the menu; the page itself still opens and says what is wrong.
  const seat = useMemberRead(session.boardOpen ? memberApi.boardMe : notOnBoard, onEnd);
  // What they did on the board's pages changes what waits on them: asked again as they leave them.
  const { retry: askBoard } = seat, wasBoard = useRef(false);
  useEffect(() => { if (wasBoard.current && page !== "board") askBoard(); wasBoard.current = page === "board"; }, [page]);

  // The service dog area of the menu (Seth, Dec 31 2026): "the only thing visible should be the application. Until they submit the application and get it
  // approved, then the rest of the dog dropdown unlocks." Someone with a dog has no application line. Whether they have one waits for the answer, so a
  // handler never sees that line come and go. When it can't be read, the application is what shows.
  const apply = session.applyOpen && (handler ? !handler.handler : dog.problem === "down");

  // The next person to sign in here starts with an empty cart, nothing left from a save and nobody's unsaved words.
  useEffect(() => { keepOwnDrafts(); return () => { forgetCart(); forgetSaves(); }; }, []);

  // In a program or not: which home and menu they get. Asked once per visit. Without an answer nothing about a program shows.
  const who = useMe(onEnd);
  // Starting or sending the application changes that (sent, they are in a program): asked again as they leave its page.
  const askWho = who.retry, wasApply = useRef(false);
  useEffect(() => { if (wasApply.current && page !== "apply") askWho(); wasApply.current = page === "apply"; }, [page]);
  const place = usePlace(who.me?.program === true);
  const supporter = who.me?.program === false;
  const lost = supporter && !EVERYONE.includes(page);
  useEffect(() => { if (lost) navigate("/member"); }, [lost]);
  // A program page asked for directly waits for the answer. The pages everyone has don't.
  const waiting = !who.me && (page === "home" || !EVERYONE.includes(page));

  return (
    <MemberFrame title={page === "home" && supporter ? "Home" : TITLES[page]} onSignOut={signOut} sample={session.sampleData} shared={session.sharedAccount} menu={page === "dogLessons" || page === "oneOnOne" ? "training" : page === "dogTag" ? "dog" : page === "fitness" && tab === "leaderboard" ? "leaderboard" : page === "dogHealth" || page === "dogFood" || page === "dogFeeding" ? "dog" : page} handler={handler?.handler === true} approved={handler?.approved === true} apply={apply} applying={who.me?.application != null} community={session.communityOpen} fitness={session.fitnessOpen} labs={session.labsOpen} shop={session.shopOpen} book={session.workbookOpen} times={session.bookingOpen} board={seat.data?.onBoard === true} outreach={who.me?.outreach === true} program={who.me?.program === true} place={place}>
      {session.noticesChanged && <NoticesChanged version={session.notices} refresh={refresh} />}
      <Message msg={a.msg} />
      {waiting || lost || dogDown ? (who.down || dogDown ? (
        <p className="error" role="alert">We can&rsquo;t show this page right now. <button type="button" className="link-btn" onClick={() => { if (who.down) who.retry(); if (dogDown) dog.retry(); }}>Try again</button></p>
      ) : <p className="empty">Loading…</p>) : (
        <Pages page={page} n={n} all={all} event={event} tab={tab} lift={lift} mine={mine} view={view} command={command} athlete={athlete} post={post} checkin={checkin} lesson={lesson} look={look} feed={feed} board={board} seat={seat} session={session} onEnd={onEnd} me={who.me} handler={handler} setHandler={setHandler} dog={dog} beforeOut={beforeOut} />
      )}
      {minutesLeft !== null && <StillThere minutes={minutesLeft} cant={cant} msg={a.msg} onStay={stay} onOut={signOut} />}
    </MemberFrame>
  );
}

function Pages({ page, n, all, event, tab, lift, mine, view, command, athlete, post, checkin, lesson, look, feed, board, seat, session, onEnd, me, handler, setHandler, dog, beforeOut }: {
  page: SignedInPage; n?: number; all?: boolean; event?: string; tab?: FitnessTab; lift?: LiftPlace; mine?: MinePlace; view?: ModuleView; command?: string; athlete?: string; post?: string; checkin?: CheckinTab; lesson?: string; look?: boolean; feed?: FeedingTab; board?: BoardPlace; seat: BoardRead; session: MemberSessionInfo; onEnd: (why: string) => void; me: MemberMe | null; handler: HandlerInfo | null; setHandler: (h: HandlerInfo) => void; dog: { problem: "off" | "down" | null; retry: () => void }; beforeOut: { current: () => Promise<unknown> };
}) {
  const supporter = me?.program === false;
  return (
    <>
      {page === "home" && (supporter ? <SupporterHome firstName={me.firstName} outreach={me.outreach} onEnd={onEnd} applyOpen={session.applyOpen} application={me.application} board={seat} times={session.bookingOpen} />
        : <HomePage onEnd={onEnd} dog={handler} dogDown={!handler && dog.problem === "down"} onDogRetry={dog.retry} applyOpen={session.applyOpen} started={me?.application === "started"} community={session.communityOpen} book={session.workbookOpen} board={seat} times={session.bookingOpen} outreach={me?.outreach === true} />)}
      {page === "board" && <Suspense fallback={<p className="empty">Loading…</p>}><BoardPages at={board ?? { at: "board", tab: "meetings" }} open={session.boardOpen} onEnd={onEnd} /></Suspense>}
      {page === "apply" && <Apply session={session} onEnd={onEnd} beforeOut={beforeOut} />}
      {page === "events" && <EventsPage show={event} onEnd={onEnd} />}
      {page === "volunteer" && <VolunteerPage onEnd={onEnd} />}
      {page === "outreach" && <OutreachPage onEnd={onEnd} program={me?.program === true} />}
      {page === "impact" && <ImpactPage onEnd={onEnd} />}
      {page === "sponsor" && <SponsorPage onEnd={onEnd} />}
      {page === "shop" && <ShopPage onEnd={onEnd} />}
      {page === "class" && <ClassPage book={session.workbookOpen} onEnd={onEnd} />}
      {page === "workbook" && <WorkbookPages week={n} all={all} onEnd={onEnd} />}
      {page === "checkin" && <CheckinPage tab={checkin ?? ""} lesson={lesson} book={session.workbookOpen} onEnd={onEnd} />}
      {page === "checks" && <ChecksPage week={n} onEnd={onEnd} />}
      {page === "graduates" && <GraduatesPage onEnd={onEnd} community={session.communityOpen} book={session.workbookOpen} />}
      {page === "help" && <NearbyPage />}
      {page === "book" && <BookPage open={session.bookingOpen} onEnd={onEnd} />}
      {page === "feedback" && <FeedbackPage onEnd={onEnd} home={supporter ? "Home" : "My steps"} />}
      {page === "community" && <ForumPage post={post} onEnd={onEnd} fitness={session.fitnessOpen} />}
      {page === "messages" && <MessagesPage onEnd={onEnd} fitness={session.fitnessOpen} />}
      {page === "fromWcf" && <FromWcfPage onEnd={onEnd} program={me?.program === true} />}
      {page === "dog" && <DogPage info={handler} patch={session.tagOpen} food={session.foodOpen} onEnd={onEnd} onChanged={setHandler} />}
      {page === "dogHealth" && <DogHealthPage info={handler} onEnd={onEnd} />}
      {page === "dogFeeding" && <DogFeedingPage info={handler} tab={feed ?? "log"} onEnd={onEnd} />}
      {page === "dogFood" && <DogFoodPage info={handler} guide={session.foodOpen} look={look === true} onEnd={onEnd} />}
      {page === "labs" && <BloodWorkPage open={session.labsOpen} onEnd={onEnd} />}
      {page === "practice" && <PracticePage info={handler} command={command} onEnd={onEnd} />}
      {page === "fitness" && <FitnessPage tab={tab ?? ""} athlete={athlete} send={event} lift={lift} mine={mine} community={session.communityOpen} onEnd={onEnd} />}
      {page === "training" && <TrainingPage n={n} view={view} drafts={session.dogLessonsOpen} book={session.workbookOpen} onEnd={onEnd} />}
      {page === "oneOnOne" && <OneOnOnePage info={handler} drafts={session.dogLessonsOpen} onEnd={onEnd} />}
      {page === "dogLessons" && <DogLessonsPage info={handler} open={session.dogLessonsOpen} onEnd={onEnd} />}
      {page === "dogTag" && <DogTagPage open={session.tagOpen} onEnd={onEnd} />}
      {page === "account" && <AccountPage onEnd={onEnd} supporter={supporter} />}
      {page === "certificate" && <CertificatePage onEnd={onEnd} />}
      {page === "photo" && <PhotoPage onEnd={onEnd} supporter={supporter} />}
      {page === "pass" && <PassPage onEnd={onEnd} />}
      {page === "giving" && <GivingPage onEnd={onEnd} />}
    </>
  );
}
