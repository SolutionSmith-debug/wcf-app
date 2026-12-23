import { useEffect, useRef, type ReactNode } from "react";
import { onLink, type Route } from "../lib/router";
import { TRACK_LABEL, offered, pageLabel } from "../lib/tracks";
import type { SessionInfo } from "../lib/types";
import { LegalFooter } from "./LegalFooter";
import { ANNOUNCER_ID } from "../lib/announce";
import { AlertBell } from "./AlertBell";
import { QuickFind } from "./QuickFind";

/** Built sections, in blueprint order. */
export const SECTIONS: { href: string; label: string; route: Route["name"] }[] = [
  { href: "/summary", label: "Summaries", route: "summary" },
  { href: "/people", label: "People & Intake", route: "people" },
  { href: "/resiliency", label: "Resiliency", route: "resiliency" },
  { href: "/weekly-checks", label: "Weekly checks", route: "weeklyChecks" },
  { href: "/service-dog", label: "Service Dog", route: "k9" },
  { href: "/service-dog/uploads", label: "Handler uploads", route: "handlerUploads" },
  { href: "/service-dog/practice", label: "Handler practice", route: "handlerPractice" },
  { href: "/training", label: "Handler training", route: "training" },
  { href: "/approvals", label: "Approvals", route: "approvals" },
  { href: "/board", label: "Board review", route: "board" },
  { href: "/member-community", label: "Member community", route: "forum" },
  { href: "/store", label: "Store orders", route: "store" },
  { href: "/finance", label: "Finance", route: "finance" },
  { href: "/development", label: "Development", route: "development" },
  { href: "/donor-geography", label: "Donor Geography", route: "geography" },
  { href: "/check-in", label: "Event check-in", route: "checkin" },
  { href: "/volunteers", label: "Volunteers", route: "volunteers" },
  { href: "/website-events", label: "Website events", route: "websiteEvents" },
  { href: "/systems", label: "Systems & Governance", route: "systems" },
  { href: "/staff-access", label: "Staff access", route: "staffAccess" },
];
export const COMING = ["Community & Events"];
/** Pages the quick search can open. */
const PAGES: typeof SECTIONS = [{ href: "/", label: "Home", route: "home" }, { href: "/work", label: "My work", route: "work" }, { href: "/alerts", label: "Alerts", route: "alerts" }, ...SECTIONS];

// No names in the title: it ends up in browser history on shared devices.
const TITLES: Partial<Record<Route["name"], string>> = {
  home: "Home", work: "My work", person: "Person", people: "People & Intake", resiliency: "Resiliency", teams: "Resiliency teams", k9: "Service Dog", dogReview: "Application review", handlerUploads: "Handler uploads",
  summary: "Summaries", systems: "Systems & Governance", staffAccess: "Staff access", training: "Handler training", weeklyChecks: "Weekly checks", time: "My time", finance: "Finance", store: "Store orders", menu: "Menu", agents: "AI agents", connectAgent: "Connect an AI agent", notfound: "Page not found",
  approvals: "Approvals", board: "Board review", boardCycle: "Board review", boardRoster: "Board roster", boardRegister: "Governance register",
  alerts: "Alerts", alertSettings: "Alerts and reports settings",
  development: "Development", giving: "Giving histories", givingDonor: "Giving history", thankYous: "Donor thank-yous", geography: "Donor Geography", handlerPractice: "Handler practice",
  checkin: "Event check-in", checkinEvent: "Event check-in", checkinScan: "Scan passes", volunteers: "Volunteers",
  websiteEvents: "Website events", forum: "Member community",
};

export function Shell(props: { session: SessionInfo; route: Route; onSignOut: () => void; children: ReactNode }) {
  const { session, route } = props;
  const page = route.name === "person" ? `person/${route.id}` : route.name === "boardCycle" ? `board/${route.id}` : route.name === "checkinEvent" ? `checkin/${route.id}` : route.name === "dogReview" ? `application/${route.id}` : route.name === "givingDonor" ? `giving/${route.id}` : route.name;
  const shown = useRef(page);

  useEffect(() => {
    document.title = `${TITLES[route.name] ?? "Staff app"} · WCF`;
    return () => { document.title = "WCF"; };
  }, [route.name]);

  // Links here don't reload the page, so move focus to the new page's content ourselves.
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [page]);

  const BOARD: Route["name"][] = ["board", "boardCycle", "boardRoster", "boardRegister"];
  // Pages that sit inside another section: the team builder in Resiliency, one event and its scanner in Event check-in,
  // giving histories and thank-yous in Development, one application in Service Dog.
  const current = BOARD.includes(route.name) ? "board" : route.name === "teams" ? "resiliency" : route.name === "dogReview" ? "k9" : route.name === "checkinEvent" || route.name === "checkinScan" ? "checkin"
    : route.name === "giving" || route.name === "givingDonor" || route.name === "thankYous" ? "development" : route.name;
  const at = (n: Route["name"]) => (current === n ? "page" : undefined);
  // Someone on a track is offered their own track's pages (src/lib/tracks.ts). Salesforce decides what opens.
  const mine = session.mine;
  const pick = (xs: typeof SECTIONS) => xs.filter((x) => offered(mine, x.route)).map((x) => ({ ...x, label: pageLabel(mine, x.route, x.label) }));
  const sections = pick(SECTIONS);
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a href="/" onClick={onLink} className="brand" aria-label="WCF Home">
          <img src="/brand-white.png" alt="Warriors Choice Foundation" width="292" height="38" />
        </a>
        <div className="top-right">
          <QuickFind pages={pick(PAGES)} />
          <AlertBell route={route} />
          <span className="org" title="Which Salesforce org this app is reading">{session.org}</span>
          <span className="who">{session.user.name}{mine.track && <span className="who-track">{TRACK_LABEL[mine.track]}</span>}</span>
          <button type="button" className="link-btn" onClick={props.onSignOut}>Sign out</button>
        </div>
      </header>
      <div className="redbar" aria-hidden="true" />
      {session.sampleData && (
        <div className="sample" role="region" aria-label="Sample data notice">Sample data. These people are made up and nothing here is saved to Salesforce.</div>
      )}
      <div className="body">
        <nav className="side" aria-label="Main">
          <a href="/" onClick={onLink} aria-current={at("home")}>Home</a>
          <a href="/work" onClick={onLink} aria-current={at("work")}>My work</a>
          <a href="/alerts" onClick={onLink} aria-current={route.name === "alerts" || route.name === "alertSettings" ? "page" : undefined}>Alerts</a>
          <a href="/time" onClick={onLink} aria-current={at("time")}>My time</a>
          {sections.map((x) => (
            <a key={x.href} href={x.href} onClick={onLink} aria-current={at(x.route)}>{x.label}</a>
          ))}
          <a href="/agents" onClick={onLink} aria-current={route.name === "agents" || route.name === "connectAgent" ? "page" : undefined}>AI agents</a>
          {!mine.track && <div className="soon-head">Coming next</div>}
          {!mine.track && COMING.map((c) => (
            <span key={c} className="soon">{c}<span className="sr-only"> (not available yet)</span></span>
          ))}
        </nav>
        <main id="main" tabIndex={-1}>
          {props.children}
          <div id={ANNOUNCER_ID} className="sr-only" role="status" aria-live="polite" />
          <LegalFooter />
        </main>
      </div>
      <nav className="tabs" aria-label="Main">
        <a href="/" onClick={onLink} aria-current={at("home")}>Home</a>
        <a href="/work" onClick={onLink} aria-current={at("work")}>My work</a>
        <a href="/people" onClick={onLink} aria-current={at("people")}>People</a>
        <a href="/menu" onClick={onLink} aria-current={route.name === "menu" || route.name === "time" || route.name === "agents" || route.name === "connectAgent" || SECTIONS.some((x) => x.route === current && x.route !== "people") ? "page" : undefined}>More</a>
      </nav>
    </div>
  );
}
