import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { onLink, type Route } from "../lib/router";
import { forgetSaves } from "../lib/save-once";
import { TRACK_LABEL, offered, type MyTrack, type TrackKey } from "../lib/tracks";
import type { SessionInfo } from "../lib/types";
import { LegalFooter } from "./LegalFooter";
import { ANNOUNCER_ID } from "../lib/announce";
import { AlertBell } from "./AlertBell";
import { ChatBell } from "./ChatBell";
import { QuickFind } from "./QuickFind";
import { Icon } from "./Icon";
import { OwnMenu } from "./OwnMenu";
import { BackButton } from "./BackButton";
import { JumpTo } from "./Section";
import { staffMark, titleMark } from "../lib/marks";
import { PART_TITLE, menuLine, partTitle } from "../lib/menu-parts";
import { staffPageLabel, staffParent } from "../lib/back";
import { useMenuHidden } from "../lib/useMenuHidden";
import type { MenuGroup } from "../lib/own-menu";
import { staffMenu } from "../lib/useOwnMenu";

/** only: a page inside another for everyone else, in the menu itself for this one track. part: the line opens one program's part of the page (menu-parts.ts). */
type NavItem = { href: string; label: string; route: Route["name"]; part?: string; only?: TrackKey };
/**
 * The staff menu, in groups. The same groups show beside the page on a computer and on the phone's More page.
 * Grouped by what the work is for, so a page is found by its heading rather than by reading two dozen links.
 * This is WCF's order. Each person folds, pins and moves it their own way (OwnMenu), so an id here is kept in their browser: don't rename one.
 */
export const NAV: { id: string; label: string | null; items: NavItem[] }[] = [
  { id: "top", label: null, items: [
    { href: "/", label: "Home", route: "home" },
    { href: "/resiliency/run", label: "Run a class", route: "runClass", only: "facilitator" },
    { href: "/team-chat", label: "Team chat", route: "teamChat" },
    { href: "/calendar", label: "Calendar", route: "calendar" },
    { href: "/social", label: "Social messages", route: "social" },
    { href: "/alerts", label: "Alerts", route: "alerts" },
    { href: "/summary", label: "Summaries", route: "summary" },
    { href: "/time", label: "My time", route: "time" },
    { href: "/feedback", label: "Feedback", route: "feedback" },
  ] },
  { id: "programs", label: "Both programs", items: [
    { href: "/people", label: "Participants", route: "people" },
    { href: "/fitness", label: "Member fitness", route: "fitness" },
    { href: "/blood-work", label: "Blood work", route: "labs" },
  ] },
  { id: "resiliency", label: "Resiliency program", items: [
    { href: "/resiliency", label: "Resiliency", route: "resiliency" },
    { href: "/drop-off?program=class", label: "Where people drop off", route: "dropoff" },
    { href: "/progress", label: "Participant progress", route: "progress" },
    { href: "/weekly-checks", label: "Weekly checks", route: "weeklyChecks" },
    { href: "/workbook?side=class", label: "Workbook questions", route: "workbook" },
    { href: "/documents?tab=resiliency", label: PART_TITLE.documents, route: "documents" },
  ] },
  { id: "dogs", label: "Service dog program", items: [
    { href: "/service-dog", label: "Service Dog", route: "k9" },
    { href: "/service-dog/dogs", label: "Dogs", route: "dogs" },
    { href: "/service-dog/uploads", label: "Handler uploads", route: "handlerUploads" },
    { href: "/service-dog/practice", label: "Handler training logs", route: "handlerPractice" },
    { href: "/training", label: "Handler training", route: "training" },
    { href: "/dog-lessons", label: "3D dog lessons", route: "dogLessons" },
    { href: "/workbook?side=dogs", label: PART_TITLE.dogQuestions, route: "workbook", part: "dogQuestions" },
    { href: "/drop-off?program=dogs", label: PART_TITLE.dogDropoff, route: "dropoff", part: "dogDropoff" },
    { href: "/documents?tab=dogs", label: PART_TITLE.dogDocuments, route: "documents", part: "dogDocuments" },
  ] },
  { id: "community", label: "Community", items: [
    { href: "/member-community", label: "Member community", route: "forum" },
    { href: "/volunteers", label: "Volunteers", route: "volunteers" },
    { href: "/large-events", label: "Large events", route: "largeEvents" },
    { href: "/event-signups", label: "Event sign-ups", route: "eventSignups" },
    { href: "/check-in", label: "Event check-in", route: "checkin" },
    { href: "/app-events", label: "App events", route: "appEvents" },
    { href: "/website-events", label: "Website events", route: "websiteEvents" },
    { href: "/ads", label: "Ads and website results", route: "marketing" },
    { href: "/documents?tab=community", label: PART_TITLE.communityDocuments, route: "documents", part: "communityDocuments" },
  ] },
  { id: "money", label: "Fundraising & finance", items: [
    { href: "/development", label: "Development", route: "development" },
    { href: "/donor-pages", label: "Donor pages", route: "donorPages" },
    { href: "/sponsor-share", label: "Photos for sponsors", route: "sponsorShare" },
    { href: "/store", label: "Shop", route: "store" },
    { href: "/finance", label: "Finances", route: "finance" },
  ] },
  { id: "org", label: "Organization", items: [
    { href: "/roadmap", label: "Executive roadmap", route: "roadmap" },
    { href: "/approvals", label: "Approvals", route: "approvals" },
    { href: "/board", label: "Board", route: "board" },
    { href: "/state-registrations", label: "State registrations", route: "registrations" },
    { href: "/systems", label: "Systems & Governance", route: "systems" },
    { href: "/staff-access", label: "Staff access", route: "staffAccess" },
    { href: "/agents", label: "AI agents", route: "agents" },
  ] },
];
/** Pages the quick search can open. */
const PAGES = NAV.flatMap((g) => g.items);
/** The menu for this person: on a track, only the pages it offers, and no group left empty. */
export const menuFor = (mine: MyTrack): typeof NAV =>
  NAV.map((g) => ({ ...g, items: g.items.filter((x) => (!x.only || x.only === mine.track) && offered(mine, x.part ?? x.route)) })).filter((g) => g.items.length > 0);
/** The menu as OwnMenu takes it. Every link there is, and the ones this person is offered. */
const asGroups = (nav: typeof NAV): MenuGroup[] => nav.map((g) => ({ ...g, items: g.items.map((x) => ({ id: x.part ?? x.route, href: x.href, label: x.label })) }));
export const EVERY_PAGE = asGroups(NAV);
export const ownGroups = (mine: MyTrack): MenuGroup[] => asGroups(menuFor(mine));
/** Pages reached from the phone's More tab: everything without a tab of its own (Alerts and Team chat are in the header). */
const UNDER_MORE = new Set<Route["name"]>(PAGES.map((x) => x.route).filter((r) => r !== "home" && r !== "approvals" && r !== "people" && r !== "alerts" && r !== "teamChat" && r !== "runClass"));

// No names in the title: it ends up in browser history on shared devices.
const TITLES: Partial<Record<Route["name"], string>> = {
  home: "Home", teamChat: "Team chat", calendar: "Calendar", social: "Social messages", socialChat: "Social message", feedback: "Feedback", work: "Everything waiting", person: "Person", mergePair: "Two records side by side", merge: "Record merge", people: "Participants", resiliency: "Resiliency", teams: "Resiliency teams", classSetup: "Set up a class", nextClass: "Next class", classNotes: "Class notes", classPeople: "Class dashboard", classPerson: "One person in a class", runClass: "Run a class", missionBrief: "Mission Brief", classSlides: "Class slides", classRecords: "Class records", classRecord: "Class record", formTime: "Time on forms", k9: "Service Dog", dogReview: "Application review", dogs: "Dogs", dog: "One dog", documents: "Documents", dogFeeding: "A dog’s feeding", handlerUploads: "Handler uploads",
  summary: "Summaries", systems: "Systems & Governance", staffAccess: "Staff access", training: "Handler training", trainingSessions: "One-on-one sessions", trainingSession: "One-on-one session", dogLessons: "3D dog lessons", weeklyChecks: "Weekly checks", workbook: "Workbook questions", time: "My time", finance: "Finances", store: "Shop", menu: "Menu", agents: "AI agents", connectAgent: "Connect an AI agent", notfound: "Page not found",
  approvals: "Approvals", board: "Board", boardMeeting: "Board meeting", boardItem: "Review item", boardReviews: "Board reviews", boardCycle: "Board review", boardRoster: "Board roster", boardRegister: "Governance register",
  registrations: "State registrations", registration: "State registration", roadmap: "Executive roadmap", roadmapItem: "Executive roadmap", roadmapWorkbook: "Bring in a workbook",
  alerts: "Alerts", alertSettings: "Alerts and reports settings",
  development: "Development", giving: "Giving histories", givingDonor: "Giving history", thankYous: "Donor thank-yous", geography: "Donor Geography", handlerPractice: "Handler training logs",
  checkin: "Event check-in", checkinEvent: "Event check-in", checkinScan: "Scan passes", volunteers: "Volunteers", outreachVolunteer: "Outreach volunteer",
  dropoff: "Where people drop off", progress: "Participant progress", websiteEvents: "Website events", appEvents: "App events", marketing: "Ads and website results", donorPages: "Donor pages", sponsorShare: "Photos for sponsors", fitness: "Member fitness", labs: "Blood work", personLabs: "Blood work", eventSignups: "Event sign-ups", eventSignupsEvent: "Event sign-ups", eventSignupsPerson: "Event sign-ups", largeEvents: "Large events", largeEvent: "Large event", eventPlan: "Event", forum: "Member community",
};

/** A page by its name in plain words, for Feedback: never whose record it was. */
export const staffPageName = (r: Route, track: TrackKey | null): string => { const n = partTitle(r, track) ?? staffPageLabel(r, TITLES); return n[0].toUpperCase() + n.slice(1); };

/** Hands a shared login to the next person: they give their own PIN, with no second Salesforce sign-in. */
export function SwitchPerson() {
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState(false);
  const go = async () => {
    setBusy(true);
    setWrong(false);
    try {
      await api.profileLeave();
      forgetSaves();
      // The whole page is loaded again, so nothing this person had open stays in it.
      location.assign("/");
    } catch {
      setBusy(false);
      setWrong(true);
    }
  };
  return (
    <>
      <button type="button" className="link-btn" disabled={busy} onClick={() => void go()}>{wrong ? "Try again: switch person" : "Switch person"}</button>
      {wrong && <span className="sr-only" role="alert">That didn&rsquo;t work. Try again, or choose Sign out.</span>}
    </>
  );
}

export function Shell(props: { session: SessionInfo; route: Route; onSignOut: () => void; children: ReactNode }) {
  const { session, route } = props;
  const page = route.name === "person" ? `person/${route.id}` : route.name === "classPerson" ? `class/${route.id}` : route.name === "classRecord" ? `record/${route.cohort}/${route.week}/${route.again}` : route.name === "personLabs" ? `labs/${route.id}` : route.name === "boardCycle" || route.name === "boardMeeting" || route.name === "boardItem" ? `board/${route.id}` : route.name === "checkinEvent" ? `checkin/${route.id}` : route.name === "dogReview" ? `application/${route.id}` : route.name === "trainingSession" ? `session/${route.id}` : route.name === "dog" ? `dog/${route.id}` : route.name === "dogFeeding" ? `feeding/${route.id}` : route.name === "givingDonor" ? `giving/${route.id}` : route.name === "socialChat" ? `social/${route.id}`
    : route.name === "eventSignupsEvent" || route.name === "eventSignupsPerson" ? `${route.name}/${route.id}`
    : route.name === "eventPlan" ? `events/${route.id}/${route.view}` : route.name === "largeEvent" ? `large/${route.id}/${route.view}`
    : route.name === "roadmapItem" ? `roadmap/${route.id}` : route.name === "mergePair" ? `merge/${route.keep}/${route.gone}` : route.name === "merge" ? `merge/${route.id}` : route.name;
  const shown = useRef(page);

  const title = partTitle(route, session.mine.track) ?? TITLES[route.name] ?? "Team Room";
  useEffect(() => {
    document.title = `${title} · WCF Team Room`;
    return () => { document.title = "WCF"; };
  }, [title]);

  // Links here don't reload the page, so move focus to the new page's content ourselves.
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [page]);

  const BOARD: Route["name"][] = ["board", "boardMeeting", "boardItem", "boardReviews", "boardCycle", "boardRoster", "boardRegister"];
  // Pages that sit inside another section: the team builder and running a class in Resiliency, one event and its scanner in Event check-in,
  // one application in Service Dog, one-on-one sessions in Handler training, one dog in Dogs, giving histories, thank-yous and the donor map in Development, one person and merging two records in Participants,
  // one event or person in Event sign-ups, with its door and costs, and one large event in Large events. The full list of work opens from Home.
  const mine = session.mine, facilitator = mine.track === "facilitator";
  // Someone who only runs classes has the class dashboard as Home and Run a class in the menu itself.
  const forFacilitator: Partial<Record<Route["name"], Route["name"]>> = { classPeople: "home", classPerson: "home", classNotes: "home", runClass: "runClass", classSlides: "runClass", missionBrief: "runClass", classRecords: "runClass", classRecord: "runClass" };
  const current = facilitator && forFacilitator[route.name] ? forFacilitator[route.name]! : BOARD.includes(route.name) ? "board" : ["teams", "nextClass", "classSetup", "classNotes", "classPeople", "classPerson", "formTime", "runClass", "classSlides", "missionBrief", "classRecords", "classRecord"].includes(route.name) ? "resiliency" : route.name === "dogReview" ? "k9" : route.name === "trainingSessions" || route.name === "trainingSession" ? "training" : route.name === "dog" || route.name === "dogFeeding" ? "dogs" : route.name === "checkinEvent" || route.name === "checkinScan" ? "checkin"
    : route.name === "giving" || route.name === "givingDonor" || route.name === "thankYous" || route.name === "geography" ? "development"
    : route.name === "person" || route.name === "mergePair" || route.name === "merge" ? "people"
    : route.name === "eventSignupsEvent" || route.name === "eventSignupsPerson" || route.name === "eventPlan" ? "eventSignups" : route.name === "largeEvent" ? "largeEvents"
    : route.name === "work" ? "home" : route.name === "registration" ? "registrations" : route.name === "roadmapItem" || route.name === "roadmapWorkbook" ? "roadmap" : route.name === "alertSettings" ? "alerts" : route.name === "connectAgent" ? "agents" : route.name;
  const at = (n: Route["name"]) => (current === n ? "page" : undefined);
  // The menu's own line for it: a page both programs use has one for each.
  const line = current === route.name ? menuLine(route, mine.track) : current;
  // Someone on a track is offered their own track's pages (src/lib/tracks.ts). Salesforce decides what opens.
  const groups = menuFor(mine);

  const menu = useMenuHidden();
  const [arranging, setArranging] = useState(false);
  // The menu beside the page scrolls on its own, so bring the current page's link into view when the page changes or the menu comes back.
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = side.current?.querySelector<HTMLElement>("#side-list");
    const link = nav?.querySelector<HTMLElement>('a[aria-current="page"], .om-h.within');
    if (!nav || !link) return;
    const top = link.offsetTop;
    if (top < nav.scrollTop + 40 || top + link.offsetHeight > nav.scrollTop + nav.clientHeight - 40) nav.scrollTop = Math.max(0, top - nav.clientHeight / 2);
  }, [line, menu.hidden]);
  return (
    <div className="shell">
      {/* Not a plain #main link: the browser's own step would make the Back button forget how the page above was left. */}
      <JumpTo className="skip cut" id="main">Skip to content</JumpTo>
      <header className="top">
        <a href="/" onClick={onLink} className="brand" aria-label="WCF Team Room, Home">
          <img src="/brand-white.png" alt="Warriors Choice Foundation" width="292" height="38" />
          <span className="brand-room">Team Room</span>
        </a>
        <div className={session.profiles ? "top-right with-switch" : "top-right"}>
          {!facilitator && <QuickFind pages={groups.flatMap((g) => g.items)} />}
          <ChatBell route={route} />
          {!facilitator && <AlertBell route={route} />}
          <span className="org" title="Which Salesforce org this app is reading">{session.org}</span>
          <span className="who">{session.user.name}{mine.track && <span className="who-track">{TRACK_LABEL[mine.track]}</span>}</span>
          {session.profiles && <span className="top-switch"><SwitchPerson /></span>}
          <button type="button" className="link-btn" onClick={props.onSignOut}>Sign out</button>
        </div>
      </header>
      {session.sampleData && (
        <div className="sample" role="region" aria-label="Sample data notice">Sample data. These people are made up and nothing here is saved to Salesforce.</div>
      )}
      <div className={menu.hidden ? "body menu-hidden" : arranging ? "body menu-arranging" : "body"}>
        <nav ref={side} className="side" aria-label="Main">
          <OwnMenu mark={staffMark} store={staffMenu} every={EVERY_PAGE} groups={ownGroups(mine)} current={line} arranging={arranging} onArrange={setArranging} fold={menu} listId="side-list" />
        </nav>
        <main id="main" tabIndex={-1} {...titleMark(staffMark(route.name))}>
          <BackButton parent={staffParent(route, mine.track)} />
          {props.children}
          <div id={ANNOUNCER_ID} className="sr-only" role="status" aria-live="polite" />
          <LegalFooter />
        </main>
      </div>
      <nav className="tabs" aria-label="Main">
        <a href="/" onClick={onLink} aria-current={at("home")}><Icon name="home" size={22} />Home</a>
        {facilitator ? (
          <>
            <a href="/resiliency/run" onClick={onLink} aria-current={at("runClass")}><Icon name="peak" size={22} />Run a class</a>
            <a href="/workbook" onClick={onLink} aria-current={at("workbook")}><Icon name="chat" size={22} />Questions</a>
          </>
        ) : (
          <>
            <a href="/people" onClick={onLink} aria-current={at("people")}><Icon name="people" size={22} />Participants</a>
            <a href="/approvals" onClick={onLink} aria-current={at("approvals")}><Icon name="check" size={22} />Approvals</a>
          </>
        )}
        <a href="/menu" onClick={onLink} aria-current={route.name === "menu" || (UNDER_MORE.has(current) && !(facilitator && current === "workbook")) ? "page" : undefined}><Icon name="more" size={22} />More</a>
      </nav>
    </div>
  );
}
