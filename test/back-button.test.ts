import { chatHref } from "../src/lib/team-chat";
import { describe, expect, it } from "vitest";
import { nextCameFrom, readCameFrom, routeAt } from "../src/lib/router";
import { CHECKIN_TABS, checkinHref, lessonPage } from "../src/lib/checkin";
import { recordHref } from "../src/lib/class-records";
import { mapHref, onMap } from "../src/lib/donor-map";
import { asLeft, memberParent, memberRecord, staffPageLabel, staffParent } from "../src/lib/back";
import { LEADER_EVENTS, sendHref } from "../src/lib/leaderboard";
import { NAV } from "../src/components/Shell";
import { MEMBER_MENU } from "../src/lib/router";
import { TRACK_KEYS, offered } from "../src/lib/tracks";

const ID = "a0YSAMPLE000004";

describe("the Back button", () => {
  it("opens the staff Member community on the posts to read unless a real tab is asked for, and keeps Back out of its tabs", () => {
    expect(routeAt("/member-community")).toEqual({ name: "forum", tab: "read" });
    expect(routeAt("/member-community?tab=settings")).toEqual({ name: "forum", tab: "settings" });
    expect(routeAt("/member-community?tab=nope")).toEqual({ name: "forum", tab: "read" });
    expect(nextCameFrom("/member-community", "/member-community?tab=spaces", { from: "/work", steps: 1 })).toEqual({ from: "/work", steps: 2 });
  });

  it("goes from a large event's summary to its checklist, and from there to the list", () => {
    const at = (view: string) => routeAt(`/large-events/a6PSAMPLE000001/${view}`);
    expect(at("checklist")).toMatchObject({ name: "largeEvent", view: "checklist" });
    expect(staffParent(at("summary"))?.href).toBe("/large-events/a6PSAMPLE000001/checklist");
    expect(staffParent(at("checklist"))?.href).toBe("/large-events");
  });
  it("goes from the record of one class to all of them, and from there to Run a class", () => {
    const one = routeAt(recordHref(ID, { week: 4, again: 1 }));
    expect(one).toEqual({ name: "classRecord", cohort: ID, week: 4, again: 1 });
    expect(staffParent(one)?.href).toBe(`/resiliency/records?cohort=${ID}`);
    expect(staffParent(routeAt(`/resiliency/records?cohort=${ID}&view=summary`), "facilitator")?.href).toBe(`/resiliency/run?cohort=${ID}`);
    expect(routeAt("/resiliency/record?week=4").name).toBe("notfound");
  });
  it("remembers the page this one was opened from", () => {
    expect(nextCameFrom("/work", "/person/003SAMPLE0000002", null)).toEqual({ from: "/work", steps: 1 });
  });

  it("leaves a page in one press, however many tabs or filters were opened on it", () => {
    let came = nextCameFrom("/", "/finance", null);
    came = nextCameFrom("/finance", "/finance/spending", came);
    came = nextCameFrom("/finance/spending", "/finance/spending?months=18", came);
    expect(came).toEqual({ from: "/", steps: 3 });
    expect(nextCameFrom(`/event-signups/${ID}`, `/events/${ID}/costs`, { from: "/event-signups", steps: 1 })).toEqual({ from: "/event-signups", steps: 2 });
  });

  it("keeps one record apart from the next, and one class module from the next", () => {
    expect(nextCameFrom("/person/003SAMPLE0000002", "/person/003SAMPLE0000004", null)?.from).toBe("/person/003SAMPLE0000002");
    expect(nextCameFrom("/member/training", "/member/training/2", null)?.from).toBe("/member/training");
  });

  it("never leads back to a sign-in page, or across the staff and member sides", () => {
    expect(nextCameFrom("/member/signin", "/member", null)).toBeNull();
    expect(nextCameFrom("/login", "/", null)).toBeNull();
    expect(nextCameFrom("/work", "/member", null)).toBeNull();
  });

  it("only trusts a page of this app", () => {
    for (const from of ["//example.org", "https://example.org", 5]) expect(readCameFrom({ from, steps: 1 })).toBeNull();
    expect(readCameFrom({ from: "/work", steps: 0 })).toBeNull();
    expect(readCameFrom(null)).toBeNull();
  });

  it("goes up one level, never to the page someone happened to come from", () => {
    const person = staffParent(routeAt("/person/003SAMPLE0000002"))!;
    expect(person).toEqual({ href: "/people", label: "Participants" });
    for (const from of ["/", "/work?filter=mine", "/person/003SAMPLE0000004", "/finance"]) expect(asLeft(person, { from, steps: 1 }), from).toBeNull();
    expect(asLeft(person, null)).toBeNull();
    expect(staffParent(routeAt("/work?filter=mine"))?.href).toBe("/work");
    expect(staffParent(routeAt("/work?track=k9"))?.href).toBe("/");
  });

  it("opens the page above as it was left when the page was opened from it", () => {
    const person = staffParent(routeAt("/person/003SAMPLE0000002"))!;
    expect(asLeft(person, { from: "/people?stage=waiting", steps: 2 })).toEqual({ from: "/people?stage=waiting", steps: 2 });
    const run = staffParent(routeAt(`/resiliency/run?cohort=${ID}`))!;
    expect(asLeft(run, { from: `/resiliency?cohort=${ID}`, steps: 1 })?.steps).toBe(1);
    // Another class was picked on the page since: up goes to that class, not to the one it was opened from.
    expect(asLeft(run, { from: "/resiliency?cohort=a0YSAMPLE000009", steps: 2 })).toBeNull();
    // An old address that opens Volunteers now is not the list of events.
    expect(asLeft({ href: "/event-signups", label: "all events" }, { from: "/event-signups?tab=people", steps: 1 })).toBeNull();
  });

  it("climbs from every page to a first page, through pages the person is offered", () => {
    const staff = ["/work?filter=all", "/person/" + ID, `/merge/${ID}`, `/merge/${ID}/a0YSAMPLE000009`, `/resiliency/teams?cohort=${ID}`, "/resiliency/next", "/resiliency/setup", "/resiliency/setup/new", `/resiliency/setup/${ID}`, `/resiliency/notes?cohort=${ID}`, "/resiliency/people", `/resiliency/people/${ID}`, "/resiliency/time", "/resiliency/run", `/resiliency/brief?cohort=${ID}`, "/resiliency/records", `/resiliency/record?cohort=${ID}&week=2`, "/resiliency/slides", `/service-dog/application/${ID}`, `/service-dog/dogs/${ID}`, `/training/one-on-one/${ID}`, `/blood-work/${ID}`, `/check-in/${ID}/scan`, `/event-signups/${ID}`, `/event-signups/person/${ID}`, `/events/${ID}/costs`, `/large-events/${ID}/summary`, `/board/cycle/${ID}`, "/board/roster", `/state-registrations/${ID}`, `/roadmap/${ID}`, "/roadmap/workbook", `/social/${ID}`, "/alerts/settings", `/development/giving/${ID}`, "/development/grants/results", "/development/grants/asks", "/donor-geography?state=FL", "/connect-agent"];
    const climb = (href: string, track: (typeof TRACK_KEYS)[number] | null) => {
      const seen: string[] = [];
      for (let r = routeAt(href), up = staffParent(r, track); up; r = routeAt(up.href), up = staffParent(r, track)) {
        expect(seen, href).not.toContain(up.href);
        expect(routeAt(up.href).name, up.href).not.toBe("notfound");
        seen.push(up.href);
      }
      return seen;
    };
    for (const href of staff) expect(climb(href, null).at(-1), href).toBe("/");
    for (const x of NAV.flatMap((g) => g.items)) if (x.href !== "/" && !x.only) expect(climb(x.href, null), x.href).toEqual(["/"]);
    const inside = { k9: [`/service-dog/application/${ID}`, `/service-dog/dogs/${ID}`, `/training/one-on-one/${ID}`], community: [`/check-in/${ID}/scan`, `/event-signups/${ID}`, `/event-signups/person/${ID}`, `/large-events/${ID}/summary`], resiliency: ["/resiliency/slides", `/resiliency/people/${ID}`, "/resiliency/next", `/resiliency/setup/${ID}`], facilitator: ["/resiliency/slides", `/resiliency/record?cohort=${ID}&week=2`] };
    const last = { k9: "k9", community: "eventSignups", resiliency: "resiliency", facilitator: "runClass" };
    for (const track of TRACK_KEYS) {
      const top = inside[track].map((href) => climb(href, track).at(-2)!);
      for (const href of top) expect(offered({ track, roles: [], flags: false }, routeAt(href).name), `${track} ${href}`).toBe(true);
      expect(top.map((href) => routeAt(href).name)).toContain(last[track]);
    }
    for (const x of MEMBER_MENU) if (x.page !== "home") expect(memberParent(routeAt(x.href), "My steps")?.href, x.href).toBe("/member");
  });

  it("goes to the page a page belongs to when it was opened from a link", () => {
    expect(staffParent(routeAt(`/resiliency/notes?cohort=${ID}`))?.href).toBe(`/resiliency?cohort=${ID}`);
    expect(staffParent(routeAt("/people"))?.href).toBe("/");
    for (const v of ["board", "people", "groups", "me", "asked", "done"] as const) {
      expect(routeAt(chatHref(v))).toEqual({ name: "teamChat", show: v });
      expect(staffParent(routeAt(chatHref(v)))?.href, "a tab counts as its page").toBe("/");
    }
    expect(routeAt("/team-chat/all-staff"), "its address before it was a tab").toEqual({ name: "teamChat", show: "board" });
    expect(staffParent(routeAt("/"))).toBeNull();
    expect(memberParent(routeAt("/member/checks/3"), "My steps")?.href).toBe("/member/checks");
    expect(memberParent(routeAt("/member/events"), "Home")).toEqual({ href: "/member", label: "Home" });
    expect(memberParent(routeAt("/member"), "Home")).toBeNull();
  });

  it("gives each tab of Check-in and each lesson its own address, and goes from a lesson to all of them", () => {
    for (const t of CHECKIN_TABS) expect(routeAt(checkinHref(t.key))).toEqual({ name: "member", page: "checkin", ...(t.key ? { checkin: t.key } : {}) });
    const l = routeAt(lessonPage("sample-lesson"));
    expect(l).toEqual({ name: "member", page: "checkin", checkin: "lessons", lesson: "sample-lesson" });
    expect(memberParent(l, "My steps")).toEqual({ href: "/member/checkin/lessons", label: "all lessons" });
    expect(memberParent(routeAt("/member/checkin/results"), "My steps")).toEqual({ href: "/member", label: "My steps" });
    expect(memberRecord(routeAt("/member/checkin/results"))).toBe("Past results");
    for (const bad of ["/member/checkin/other", "/member/checkin/lessons/Not-One", "/member/checkin/lessons/a/b"]) expect(routeAt(bad), bad).toEqual({ name: "member", page: "home" });
  });

  it("goes from the emergency patch to My dog, and a scanned patch leads nowhere", () => {
    expect(memberParent(routeAt("/member/dog-emergency"), "My steps")).toEqual({ href: "/member/dog", label: "My dog" });
    expect(routeAt("/tag")).toEqual({ name: "tag" });
    expect(nextCameFrom("/tag", "/member", null)).toBeNull();
  });

  it("opens Workbook questions on the questions, and a week's workbook leads back to the workbook's front page", () => {
    expect(routeAt("/drop-off")).toEqual({ name: "dropoff", since: "all", program: null });
    expect(routeAt("/drop-off?program=dogs&since=d90")).toEqual({ name: "dropoff", since: "d90", program: "dogs" });
    expect(routeAt("/drop-off?program=x")).toMatchObject({ program: null });
    expect(routeAt("/workbook")).toEqual({ name: "workbook", tab: "questions", side: null, n: null });
    expect(routeAt("/workbook?tab=faq&side=dogs")).toEqual({ name: "workbook", tab: "faq", side: "dogs", n: null });
    expect(routeAt("/workbook?tab=x&side=x&n=3")).toEqual({ name: "workbook", tab: "questions", side: null, n: null });
    expect(routeAt("/workbook?tab=notes&side=class&n=3")).toEqual({ name: "workbook", tab: "notes", side: "class", n: 3 });
    expect(routeAt("/workbook?tab=said&side=dogs&n=0")).toMatchObject({ side: "dogs", n: 0 });
    for (const bad of ["side=class&n=8", "side=class&n=0", "side=dogs&n=20", "n=3", "side=class&n="]) expect(routeAt(`/workbook?${bad}`)).toMatchObject({ n: null });
    expect(routeAt("/workbook?tab=reading")).toMatchObject({ tab: "reading" });
    // The class workbook: its front page is in the menu; a week, and all of it to print, are one level down.
    expect(routeAt("/member/class/workbook")).toEqual({ name: "member", page: "workbook" });
    expect(routeAt("/member/class/workbook/3")).toEqual({ name: "member", page: "workbook", n: 3 });
    expect(routeAt("/member/class/workbook/all")).toEqual({ name: "member", page: "workbook", all: true });
    for (const w of ["3", "all"]) expect(memberParent(routeAt(`/member/class/workbook/${w}`), "My steps")).toEqual({ href: "/member/class/workbook", label: "Workbook" });
    expect(memberParent(routeAt("/member/class/workbook"), "My steps")?.href).toBe("/member");
    for (const bad of ["0", "8", "x", "all/1"]) expect(routeAt(`/member/class/workbook/${bad}`), bad).toEqual({ name: "member", page: "home" });
  });

  it("goes up from an exercise to its day, and from a day to its program, whatever was opened beside it", () => {
    const day = "/member/fitness/programs/strong/1/1";
    let came = nextCameFrom("/member/fitness/programs/strong", day, null);
    came = nextCameFrom(day, "/member/fitness/programs/strong/1/2", came);
    expect(came).toEqual({ from: "/member/fitness/programs/strong", steps: 2 });
    expect(memberParent(routeAt(`${day}/2`), "My steps")?.href).toBe(day);
    expect(memberParent(routeAt(day), "My steps")?.href).toBe("/member/fitness/programs/strong");
    expect(memberParent(routeAt("/member/fitness/programs/strong"), "My steps")?.href).toBe("/member/fitness/programs");
    expect(memberParent(routeAt("/member/practice/sit"), "My steps")?.href).toBe("/member/practice");
    expect(memberParent(routeAt("/member/fitness"), "My steps")?.href).toBe("/member");
    expect(memberRecord(routeAt(day))).toBe("the whole day");
  });

  it("opens the page to send a leaderboard result for one event, and goes from it to the leaderboard", () => {
    const board = "/member/fitness/leaderboard", who = `${board}/0123456789abcdef`;
    for (const e of LEADER_EVENTS) {
      expect(routeAt(sendHref(e.key)), e.key).toEqual({ name: "member", page: "fitness", tab: "leaderboard", event: e.key });
      expect(memberParent(routeAt(sendHref(e.key)), "My steps"), e.key).toEqual({ href: board, label: "Leaderboard" });
    }
    expect(memberParent(routeAt(who), "My steps")).toEqual({ href: board, label: "Leaderboard" });
    expect(memberParent(routeAt(board), "My steps")?.href).toBe("/member");
    expect([sendHref("run1"), who].map((x) => memberRecord(routeAt(x)))).toEqual(["sending a result", "their results"]);
    for (const bad of ["send", "send/", "send/Murph", "send/run1/2"]) expect(routeAt(`${board}/${bad}`), bad).not.toHaveProperty("event");
  });

  it("goes up from an exercise to the workout a member built, and from a workout to the list", () => {
    const list = "/member/fitness/mine", built = `${list}/leg-day`;
    expect(memberParent(routeAt(`${built}/2`), "My steps")?.href).toBe(built);
    expect(memberParent(routeAt("/member/fitness/build/leg-day"), "My steps")?.href).toBe(built);
    expect(memberParent(routeAt(built), "My steps")?.href).toBe(list);
    expect(memberParent(routeAt("/member/fitness/build"), "My steps")?.href).toBe(list);
    expect(memberParent(routeAt(list), "My steps")?.href).toBe("/member");
    const came = nextCameFrom(built, `${built}/1`, null);
    expect(nextCameFrom(`${built}/1`, `${built}/2`, came)).toEqual({ from: built, steps: 2 });
    expect(memberParent(routeAt("/member/from-wcf"), "Home")).toEqual({ href: "/member", label: "Home" });
  });

  it("names a record in plain words, never whose it is", () => {
    expect(staffPageLabel(routeAt("/person/003SAMPLE0000002"), {})).toBe("person");
  });

  it("keeps the state and county in the address, and Back goes up to the whole map", () => {
    const fl = { show: "shop", level: "state", months: 24, state: "FL", county: "12099" } as const;
    expect(routeAt(mapHref(fl))).toEqual({ name: "geography", ...fl });
    expect(routeAt("/donor-geography?state=florida&county=12099")).toMatchObject({ state: null, county: null });
    expect(routeAt("/donor-geography?state=FL&county=33458x")).toMatchObject({ state: "FL", county: null });
    expect(["FL", "DC", "PR", "AE", "ZZ", "toString", null].map((x) => onMap(x))).toEqual([true, true, false, false, false, false, false]);
    expect(staffParent(routeAt(mapHref(fl)))?.href).toBe("/donor-geography");
    expect(nextCameFrom("/donor-geography", mapHref(fl), null)).toEqual({ from: "/donor-geography", steps: 1 });
    // The whole map is a tab of Development, so Back leaves Development instead of stepping through its tabs.
    expect(nextCameFrom("/development", "/donor-geography", { from: "/people", steps: 1 })).toEqual({ from: "/people", steps: 2 });
  });
});

// Here because this is the one test that may load the router (it needs the browser's types). The Worker's half is in test/time.test.ts.
describe("Skip to content", () => {
  it("jumps without a new step in the browser's history, so Back can still open the page above as it was left", () => {
    // A plain link to #main is a step of its own that carries nothing: after it the Back button opened the page above afresh
    // instead of as it was left. All three frames jump with JumpTo, which adds no step.
    const frames = import.meta.glob(["../src/components/Shell.tsx", "../src/member/parts.tsx", "../src/pages/LegalPage.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(frames)).toHaveLength(3);
    for (const [file, text] of Object.entries(frames)) {
      expect(text, file).toContain('<JumpTo className="skip cut" id="main">Skip to content</JumpTo>');
      expect(text, file).not.toContain('href="#main"');
    }
  });
});

describe("My time's address", () => {
  it("takes only a real day for its week: one that doesn't exist shows this week instead of breaking the page", () => {
    expect(routeAt("/time?week=2026-12-23")).toEqual({ name: "time", week: "2026-12-23" });
    for (const w of ["2026-13-45", "2026-02-30", "2026-00-10", "next"]) expect(routeAt(`/time?week=${w}`), w).toEqual({ name: "time", week: null });
  });
});

describe("setting up a class", () => {
  const K = "a0YWK0000000001AAA";
  it("has an address for the list, a new one and each class", () => {
    expect([routeAt("/resiliency/setup"), routeAt("/resiliency/setup/new"), routeAt(`/resiliency/setup/${K}`)]).toEqual([{ name: "classSetup", cohort: null, fresh: false }, { name: "classSetup", cohort: null, fresh: true }, { name: "classSetup", cohort: K, fresh: false }]);
    expect(routeAt("/resiliency/setup/x").name).toBe("notfound");
    expect([staffParent(routeAt(`/resiliency/setup/${K}`))?.href, staffParent(routeAt("/resiliency/setup"))?.href]).toEqual(["/resiliency/setup", "/resiliency"]);
  });
});

describe("a class facilitator", () => {
  const K = "a0YWK0000000001AAA";
  it("sends Back somewhere a facilitator can open", () => {
    expect(staffParent({ name: "classPeople", cohort: K }, "facilitator")).toBeNull();
    expect(staffParent({ name: "runClass", cohort: K }, "facilitator")?.href).toBe("/");
    expect(staffParent({ name: "classNotes", cohort: K }, "facilitator")?.href).toBe(`/resiliency/people?cohort=${K}`);
    expect(staffParent({ name: "classPeople", cohort: K })?.href).toBe(`/resiliency/run?cohort=${K}`);
  });
});
