import { describe, expect, it } from "vitest";
import { nextCameFrom, readCameFrom, routeAt } from "../src/lib/router";
import { memberParent, staffBackLabel, staffParent } from "../src/lib/back";

const ID = "a0YSAMPLE000004";

describe("the Back button", () => {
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
    expect(staffParent(routeAt("/work?filter=all"))?.href).toBe("/work");
    expect(staffParent(routeAt("/people"))?.href).toBe("/");
    expect(staffParent(routeAt("/"))).toBeNull();
    expect(memberParent(routeAt("/member/checks/3"), "My steps")?.href).toBe("/member/checks");
    expect(memberParent(routeAt("/member/events"), "Home")).toEqual({ href: "/member", label: "Home" });
    expect(memberParent(routeAt("/member"), "Home")).toBeNull();
  });

  it("names a record in plain words, never whose it is", () => {
    expect(staffBackLabel(routeAt("/person/003SAMPLE0000002"), {})).toBe("person");
  });
});
