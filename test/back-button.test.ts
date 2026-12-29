import { describe, expect, it } from "vitest";
import { nextCameFrom, readCameFrom, routeAt } from "../src/lib/router";
import { CHECKIN_TABS, checkinHref, lessonPage } from "../src/lib/checkin";
import { recordHref } from "../src/lib/class-records";
import { mapHref, onMap } from "../src/lib/donor-map";
import { memberParent, memberRecord, staffBackLabel, staffParent } from "../src/lib/back";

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
  it("returns to the page this one was opened from", () => {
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

  it("goes to the page a page belongs to when it was opened from a link", () => {
    expect(staffParent(routeAt(`/resiliency/notes?cohort=${ID}`))?.href).toBe(`/resiliency?cohort=${ID}`);
    expect(staffParent(routeAt("/people"))?.href).toBe("/");
    expect(staffParent(routeAt("/team-chat/all-staff"))).toEqual({ href: "/team-chat", label: "Team chat" });
    expect(staffParent(routeAt("/team-chat?show=me"))?.href).toBe("/");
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

  it("opens Workbook questions on the questions, and a week's workbook leads back to My class", () => {
    expect(routeAt("/workbook")).toEqual({ name: "workbook", tab: "questions", side: null, n: null });
    expect(routeAt("/workbook?tab=faq&side=dogs")).toEqual({ name: "workbook", tab: "faq", side: "dogs", n: null });
    expect(routeAt("/workbook?tab=x&side=x&n=3")).toEqual({ name: "workbook", tab: "questions", side: null, n: null });
    expect(routeAt("/workbook?tab=notes&side=class&n=3")).toEqual({ name: "workbook", tab: "notes", side: "class", n: 3 });
    expect(routeAt("/workbook?tab=said&side=dogs&n=0")).toMatchObject({ side: "dogs", n: 0 });
    for (const bad of ["side=class&n=8", "side=class&n=0", "side=dogs&n=20", "n=3", "side=class&n="]) expect(routeAt(`/workbook?${bad}`)).toMatchObject({ n: null });
    expect(memberParent(routeAt("/member/class/workbook/3"), "My steps")?.href).toBe("/member/class");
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
    expect(staffBackLabel(routeAt("/person/003SAMPLE0000002"), {})).toBe("person");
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
  it("jumps without a new step in the browser's history, so Back still knows where the page was opened from", () => {
    // A plain link to #main is a step of its own that carries nothing: after it the Back button went to the page this one
    // belongs to instead of the page it was opened from. All three frames jump with JumpTo, which adds no step.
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

describe("a class facilitator", () => {
  const K = "a0YWK0000000001AAA";
  it("sends Back somewhere a facilitator can open", () => {
    expect(staffParent({ name: "classPeople", cohort: K }, "facilitator")).toBeNull();
    expect(staffParent({ name: "runClass", cohort: K }, "facilitator")?.href).toBe("/");
    expect(staffParent({ name: "classNotes", cohort: K }, "facilitator")?.href).toBe(`/resiliency/people?cohort=${K}`);
    expect(staffParent({ name: "classPeople", cohort: K })?.href).toBe(`/resiliency/run?cohort=${K}`);
  });
});
