// The Resiliency program and the service dog program each have their own group in the Team Room's menu, and a page both of them use
// opens one program's part (Seth, Dec 31 2026).
import { describe, expect, it } from "vitest";
import { NAV, menuFor, ownGroups, staffPageName } from "../src/components/Shell";
import { menuLine, partTitle } from "../src/lib/menu-parts";
import { TODO_AREAS } from "../src/lib/todo";
import { routeAt } from "../src/lib/router";
import { NO_TRACK, type MyTrack, type TrackKey } from "../src/lib/tracks";

const on = (track: TrackKey, over: Partial<MyTrack> = {}): MyTrack => ({ ...NO_TRACK, track, ...over });
const group = (id: string, m: MyTrack = NO_TRACK) => menuFor(m).find((g) => g.id === id)?.items.map((x) => x.label) ?? null;

describe("the two programs in the Team Room's menu", () => {
  it("gives each program its own group, and keeps the pages for both apart from them", () => {
    expect(NAV.filter((g) => g.label).map((g) => g.label)).toEqual(["Both programs", "Resiliency program", "Service dog program", "Community", "Fundraising & finance", "Organization"]);
    expect(group("programs")).toEqual(["Participants", "Member fitness", "Blood work"]);
    expect(group("resiliency")).toEqual(["Resiliency", "Where people drop off", "Participant progress", "Weekly checks", "Workbook questions", "Resiliency documents"]);
    expect(group("dogs")).toEqual(["Service Dog", "Dogs", "Handler uploads", "Handler training logs", "Handler training", "3D dog lessons", "Handler questions", "Where applicants drop off", "Dog documents"]);
    expect(group("community")).toContain("Community documents");
  });

  it("names every line once, and each lights up on the page it opens", () => {
    const lines = ownGroups(NO_TRACK).flatMap((g) => g.items);
    for (const key of ["id", "href", "label"] as const) expect(new Set(lines.map((x) => x[key])).size).toBe(lines.length);
    for (const x of lines) expect([x.label, menuLine(routeAt(x.href), null)]).toEqual([x.label, x.id]);
  });

  it("shows a track its own program's group and never the other's", () => {
    expect([group("resiliency", on("resiliency")), group("dogs", on("resiliency"))]).toEqual([["Resiliency", "Where people drop off", "Weekly checks", "Workbook questions", "Resiliency documents"], null]);
    expect(group("dogs", on("k9"))).toEqual(group("dogs"));
    expect(group("resiliency", on("k9"))).toBeNull();
    expect([group("resiliency", on("facilitator")), group("dogs", on("facilitator"))]).toEqual([["Workbook questions"], null]);
    expect([group("resiliency", on("community")), group("dogs", on("community"))]).toEqual([null, null]);
    // A community moderator reads the notes of both.
    const moderator = on("community", { roles: ["WCF_Community_Moderator"] });
    expect([group("resiliency", moderator), group("dogs", moderator)]).toEqual([["Workbook questions"], ["Handler questions"]]);
  });

  it("opens an address without a program on the one whoever opens it works in", () => {
    const at = (href: string, track: TrackKey | null) => menuLine(routeAt(href), track);
    expect([at("/workbook", null), at("/workbook", "facilitator"), at("/workbook", "k9")]).toEqual(["workbook", "workbook", "dogQuestions"]);
    expect([at("/drop-off?since=d90", null), at("/drop-off?since=d90", "k9")]).toEqual(["dropoff", "dogDropoff"]);
    expect([at("/documents", null), at("/documents", "resiliency"), at("/documents", "k9"), at("/documents", "community"), at("/documents?tab=k9", null)]).toEqual(["dogDocuments", "documents", "dogDocuments", "communityDocuments", "dogDocuments"]);
  });

  it("calls each part by its own name, in the browser's tab, in Feedback and in Everything waiting", () => {
    expect([partTitle(routeAt("/workbook?side=dogs"), null), partTitle(routeAt("/workbook"), null), partTitle(routeAt("/service-dog"), null)]).toEqual(["Handler questions", null, null]);
    expect([staffPageName(routeAt("/drop-off?program=dogs"), null), staffPageName(routeAt("/drop-off"), null), staffPageName(routeAt("/documents?tab=community"), null)]).toEqual(["Where applicants drop off", "Where people drop off", "Community documents"]);
    expect([TODO_AREAS.classQuestions, TODO_AREAS.dogQuestions].map((a) => [a.page, menuLine(routeAt(a.href), null)])).toEqual([["Workbook questions", "workbook"], ["Handler questions", "dogQuestions"]]);
  });
});
