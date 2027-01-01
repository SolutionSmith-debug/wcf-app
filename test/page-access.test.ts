// Who each Team Room page opens for when its address is typed (Seth, Jan 1 2027). What the server answers is tested in front-door.test.ts.
import { describe, expect, it } from "vitest";
import { menuFor } from "../src/components/Shell";
import { opens, sectionOf, type StaffRoute } from "../src/lib/page-access";
import { routeAt } from "../src/lib/router";
import { TODO_AREAS } from "../src/lib/todo";
import { mockMyTrack } from "../worker/my-track";
import { makeEnv } from "./helpers";
import { NO_TRACK, TRACK_KEYS, placed, type MenuRole, type MyTrack, type TrackKey } from "../src/lib/tracks";

const on = (track: TrackKey, ...roles: MenuRole[]): MyTrack => ({ ...NO_TRACK, track, roles });
const lead = (...roles: MenuRole[]): MyTrack => ({ ...NO_TRACK, roles });
const at = (m: MyTrack, href: string) => opens(m, routeAt(href) as StaffRoute);
const ID = "a0XSAMPLE0000001", WHO = "003SAMPLE0000001", C = "a0YSAMPLE000005";

/** Every kind of page, by who it opens for besides leadership: the tracks, and the roles that open it. */
const PAGES: Record<string, { hrefs: string[]; tracks: TrackKey[]; roles?: MenuRole[] }> = {
  everyone: { hrefs: ["/", "/menu", "/team-chat", "/calendar", "/time", "/feedback", "/no-such-page"], tracks: [...TRACK_KEYS] },
  onboarding: { hrefs: ["/work", "/work?filter=all", "/people", `/person/${WHO}`, `/merge/${ID}`, "/alerts", "/summary", "/approvals", "/agents", "/social"], tracks: ["resiliency", "k9", "community"] },
  running: { hrefs: ["/resiliency/run", `/resiliency/people?cohort=${C}`, `/resiliency/notes?cohort=${C}`, "/resiliency/slides?week=2", "/resiliency/present?week=2", "/resiliency/records", "/workbook?side=class"], tracks: ["resiliency", "facilitator"] },
  planning: { hrefs: ["/resiliency", "/resiliency/next", "/resiliency/setup", "/resiliency/setup/new", "/resiliency/time", "/drop-off?program=class", "/weekly-checks", "/documents?tab=resiliency"], tracks: ["resiliency"] },
  dogs: { hrefs: ["/service-dog", `/service-dog/application/${ID}`, "/service-dog/dogs", `/service-dog/dogs/${ID}`, `/service-dog/dogs/${ID}/feeding`, "/service-dog/uploads", "/service-dog/practice", "/training", "/training/one-on-one", "/dog-lessons", "/workbook?side=dogs", "/drop-off?program=dogs", "/documents?tab=dogs"], tracks: ["k9"] },
  community: { hrefs: ["/volunteers", "/volunteers?tab=outreach", "/large-events", "/event-signups", "/check-in", "/app-events", "/website-events", "/documents?tab=community", "/sponsor-share"], tracks: ["community"] },
  shop: { hrefs: ["/store", "/store/products"], tracks: ["community"], roles: ["WCF_Store_Orders", "WCF_Shop_Manager"] },
  ads: { hrefs: ["/ads"], tracks: ["community"], roles: ["WCF_Super_Admin"] },
  posts: { hrefs: ["/member-community"], tracks: [], roles: ["WCF_Community_Moderator", "WCF_Super_Admin"] },
  labs: { hrefs: ["/blood-work", `/blood-work/${WHO}`], tracks: [], roles: ["WCF_Lab_Viewer"] },
  giving: { hrefs: ["/development", "/development/grants", "/development/giving", "/development/thank-yous", "/donor-geography"], tracks: [], roles: ["WCF_Development"] },
  donorPages: { hrefs: ["/donor-pages"], tracks: [], roles: ["WCF_Donor_Pages", "WCF_Super_Admin"] },
  finance: { hrefs: ["/finance", "/finance/cards"], tracks: [], roles: ["WCF_Development", "WCF_Spending_Admin", "WCF_Donor_Pages", "WCF_Super_Admin"] },
  roadmap: { hrefs: ["/roadmap"], tracks: [], roles: ["WCF_Executive_Roadmap", "WCF_Super_Admin"] },
  states: { hrefs: ["/state-registrations"], tracks: [], roles: ["WCF_Super_Admin"] },
  board: { hrefs: ["/board", `/board/meeting/${ID}`, `/board/item/${ID}`], tracks: [], roles: ["WCF_Board_Secretary", "WCF_Board_Chair", "WCF_Board_Responder"] },
};

describe("a typed address", () => {
  it("opens on a track only what is that track's", () => {
    for (const [kind, p] of Object.entries(PAGES)) for (const href of p.hrefs) {
      if (kind !== "everyone") expect([href, routeAt(href).name]).not.toEqual([href, "notfound"]);
      for (const t of TRACK_KEYS) expect([href, t, at(on(t), href)]).toEqual([href, t, p.tracks.includes(t) ? "yes" : "no"]);
    }
    for (const href of ["/systems", "/staff-access", "/progress", "/fitness", "/board/reviews"]) for (const t of TRACK_KEYS) expect([href, t, at(on(t), href)]).toEqual([href, t, "no"]);
  });

  it("opens a page that needs a role only for that role, leadership too", () => {
    for (const p of Object.values(PAGES)) for (const href of p.hrefs) {
      if (!p.roles) { expect([href, at(lead(), href)]).toEqual([href, "yes"]); continue; }
      expect([href, at(lead(), href)]).toEqual([href, "no"]);
      expect([href, at(lead("WCF_Fitness_Viewer"), href)]).toEqual([href, "no"]);
      for (const r of p.roles) expect([href, r, at(lead(r), href)]).toEqual([href, r, "yes"]);
    }
  });

  it("opens one outreach volunteer for whoever looks after them", () => {
    const href = `/volunteers/outreach/${WHO}`;
    expect(routeAt(href).name).toBe("outreachVolunteer");
    expect([at(on("community"), href), at(on("k9"), href), at(lead("WCF_Super_Admin"), href), at(lead("WCF_Development"), href)]).toEqual(["yes", "no", "yes", "no"]);
  });

  it("lets a role held on top of a track open its page", () => {
    expect([at(on("k9", "WCF_Community_Moderator"), "/member-community"), at(on("community", "WCF_Development"), "/development/giving"), at(on("community", "WCF_Spending_Admin"), "/finance")]).toEqual(["yes", "yes", "yes"]);
  });

  it("waits while Salesforce hasn't said who someone is, and never takes them for leadership", () => {
    const unsaid: MyTrack = { ...NO_TRACK, unread: true };
    for (const [kind, p] of Object.entries(PAGES)) for (const href of p.hrefs) expect([href, at(unsaid, href)]).toEqual([href, kind === "everyone" ? "yes" : "unread"]);
  });
});

describe("what the app itself links to", () => {
  it("opens every page in a track's own menu", () => {
    for (const t of TRACK_KEYS) for (const roles of [[], ["WCF_Development", "WCF_Donor_Pages"], ["WCF_Board_Chair", "WCF_Super_Admin"]] as MenuRole[][])
      for (const x of menuFor(on(t, ...roles)).flatMap((g) => g.items)) expect([t, x.href, at(on(t, ...roles), x.href)]).toEqual([t, x.href, "yes"]);
  });

  it("opens what Everything waiting hands each track", () => {
    for (const [area, a] of Object.entries(TODO_AREAS)) {
      if (area === "leaderboard" || area === "posts") continue;   // any admin's, and the community moderators': never a track's own
      if (a.track === "resiliency" || a.track === "k9" || a.track === "community") expect([area, at(on(a.track), a.href)]).toEqual([area, "yes"]);
    }
  });

  it("opens everything for leadership in the sample app, so every page can be looked at there", () => {
    const sample = mockMyTrack(makeEnv({ DEV_MOCK_TRACK: undefined }));
    for (const x of menuFor(sample).flatMap((g) => g.items)) expect([x.href, at(sample, x.href)]).toEqual([x.href, "yes"]);
    for (const p of Object.values(PAGES)) for (const href of p.hrefs) expect([href, at(sample, href)]).toEqual([href, "yes"]);
  });

  it("knows each page's place in the menu", () => {
    for (const p of Object.values(PAGES)) for (const href of p.hrefs) {
      const s = sectionOf(routeAt(href) as StaffRoute, null);
      expect([href, s === "all" || placed(s)]).toEqual([href, true]);
    }
  });
});
