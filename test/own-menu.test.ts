// The menu each person lays out for themselves: what is kept, how it is read back, and that it never adds or loses a page.
import { describe, expect, it } from "vitest";
import { WCF_ORDER, cleanMenu, flipped, foldOnce, laidOut, withOrder, type MenuGroup, type OwnMenu } from "../src/lib/own-menu";
import { MEMBER_AREAS, fits, memberGroups, offered, type MenuFor } from "../src/lib/member-menu";
import router from "../src/lib/router.ts?raw";

/** The member pages as the menu lists them, read from the file: it is written for a browser. */
const FLAGS = ["programOnly", "handlerOnly", "applyOnly", "communityOnly", "fitnessOnly", "labsOnly", "shopOnly", "bookOnly", "timesOnly", "boardOnly", "outreachOnly"] as const;
const MEMBER_MENU = [...router.matchAll(/\{ page: "(\w+)", href: "([^"]+)", label: "([^"]+)"(.*?)\}/g)].map((m) => ({
  page: m[1], href: m[2], label: m[3], ...Object.fromEntries(FLAGS.map((f) => [f, new RegExp(`\\b${f}: true`).test(m[4])])) as Record<(typeof FLAGS)[number], boolean>,
}));

const link = (id: string) => ({ id, href: `/${id}`, label: id });
const MENU: MenuGroup[] = [
  { id: "top", label: null, items: [link("home"), link("time")] },
  { id: "a", label: "A", items: [link("a1"), link("a2"), link("a3")] },
  { id: "b", label: "B", items: [link("b1")] },
];
const own = (over: Partial<OwnMenu>): OwnMenu => ({ ...WCF_ORDER, ...over });
const seen = (m: ReturnType<typeof laidOut>) => m.groups.map((g) => [g.id, ...g.items.map((x) => x.id)].join(" "));

describe("a menu laid out by one person", () => {
  it("starts in WCF's order with every group folded and nothing pinned", () => {
    expect(seen(laidOut(MENU, WCF_ORDER))).toEqual(["top home time", "a a1 a2 a3", "b b1"]);
    expect(laidOut(MENU, WCF_ORDER).pins).toEqual([]);
    expect(WCF_ORDER.open).toEqual([]);
  });

  it("moves links inside their group and whole groups, never the links above them", () => {
    const m = withOrder(withOrder(WCF_ORDER, MENU, "a", ["a3", "a1", "a2"]), MENU, "groups", ["b", "a"]);
    expect(seen(laidOut(MENU, m))).toEqual(["top home time", "b b1", "a a3 a1 a2"]);
  });

  it("keeps a pinned page in its group too, and drops a pin the person is not offered", () => {
    const m = laidOut(MENU, own({ pins: ["a2", "gone", "home"] }));
    expect(m.pins.map((x) => x.id)).toEqual(["a2", "home"]);
    expect(seen(m)[1]).toBe("a a1 a2 a3");
  });

  it("puts a new page at the end of its group and leaves out one that went away", () => {
    expect(seen(laidOut(MENU, own({ order: { a: ["a2", "old", "a1"] }, groups: ["b"] })))).toEqual(["top home time", "b b1", "a a2 a1 a3"]);
  });

  it("puts a new group right after the one it follows in WCF's order, wherever that was moved to", () => {
    const split: MenuGroup[] = [MENU[0]!, MENU[1]!, { id: "a-too", label: "A too", items: [link("a4")] }, MENU[2]!];
    expect(seen(laidOut(split, own({ groups: ["b", "a"] })))).toEqual(["top home time", "b b1", "a a1 a2 a3", "a-too a4"]);
    expect(seen(laidOut(split, own({ groups: ["a", "b"] })))).toEqual(["top home time", "a a1 a2 a3", "a-too a4", "b b1"]);
    // Moving one afterwards keeps the rest as they were seen.
    expect(withOrder(own({ groups: ["a", "b"] }), split, "groups", ["b", "a", "a-too"]).groups).toEqual(["b", "a", "a-too"]);
    expect(withOrder(own({ groups: ["b", "a"] }), split, "groups", ["a", "b"]).groups).toEqual(["a", "b", "a-too"]);
  });

  it("holds the place of a page that isn't offered right now", () => {
    // a2 is still loading while a3 and a1 change places. The group B isn't offered while groups move.
    const m = withOrder(WCF_ORDER, MENU, "a", ["a3", "a1"]);
    expect(m.order.a).toEqual(["a3", "a2", "a1"]);
    expect(withOrder(own({ pins: ["a1", "b1", "a2"] }), MENU, "pins", ["a2", "a1"]).pins).toEqual(["a2", "b1", "a1"]);
    expect(withOrder(WCF_ORDER, [...MENU, { id: "c", label: "C", items: [link("c1")] }], "groups", ["c", "a"]).groups).toEqual(["c", "b", "a"]);
  });

  it("drops anything kept that isn't a menu", () => {
    for (const x of [null, 3, "x", []]) expect(cleanMenu(x)).toEqual(WCF_ORDER);
    expect(cleanMenu({ open: ["a", 4, "a", "x".repeat(99)], pins: "a1", order: { a: ["a1"], b: 7 }, groups: null, extra: 1 }))
      .toEqual({ open: ["a"], pins: [], order: { a: ["a1"] }, groups: [], folded: [] });
  });

  it("folds a group once at the finish, and leaves it as the member has it after that", () => {
    const inClass = own({ open: ["resiliency", "events"] });
    expect(foldOnce(inClass, "resiliency", false)).toBe(inClass);
    const done = foldOnce(inClass, "resiliency", true);
    expect(done.open).toEqual(["events"]);
    const reopened = { ...done, open: flipped(done.open, "resiliency") };
    expect(foldOnce(reopened, "resiliency", true)).toBe(reopened);
    // In a class again: nothing folds until that one is finished.
    const again = foldOnce(reopened, "resiliency", false);
    expect(again.open).toContain("resiliency");
    expect(foldOnce(again, "resiliency", true).open).not.toContain("resiliency");
  });
});

describe("the member menu by area", () => {
  it("gives every page one place, so a new one isn't silently left at the top", () => {
    expect(MEMBER_MENU.length).toBeGreaterThan(15);
    const placed = MEMBER_AREAS.flatMap((a) => a.pages);
    expect(new Set(placed).size).toBe(placed.length);
    expect(MEMBER_MENU.map((x) => x.page).filter((p) => !placed.includes(p))).toEqual([]);
    expect(memberGroups(MEMBER_MENU).flatMap((g) => g.items.map((x) => x.id)).sort()).toEqual(MEMBER_MENU.map((x) => x.page).sort());
  });

  it("shows a volunteer or donor no program area", () => {
    const g = memberGroups(MEMBER_MENU.filter((x) => !x.programOnly));
    expect(g.map((x) => x.id)).toEqual(["top", "events", "giving", "help"]);
  });

  it("has a dog dropdown for everyone in the program: the application alone, then the other pages once it is approved", () => {
    const place = { resiliency: true, finished: false, checks: false };
    const who = (over: Partial<MenuFor>): MenuFor => ({ program: true, place, handler: false, approved: false, apply: false, applying: false, community: false, fitness: false, labs: false, shop: false, book: false, times: false, board: false, outreach: false, ...over });
    const DOG = ["apply", "dog", "practice", "training"];
    const dogPages = (over: Partial<MenuFor>) => MEMBER_MENU.filter((x) => offered(x, who(over))).map((x) => x.page).filter((p) => DOG.includes(p));
    // Seth, Dec 31 2026: "people who are not confirmed should just see the application".
    expect(dogPages({ apply: true })).toEqual(["apply"]);
    expect(dogPages({ apply: true, place: { resiliency: false, finished: false, checks: false } })).toEqual(["apply"]);
    expect(dogPages({ apply: true, place: null })).toEqual(["apply"]);
    expect(dogPages({ handler: true })).toEqual(["dog", "practice", "training"]);
    // Seth, Dec 31 2026: "Until they submit the application and get it approved, then the rest of the dog dropdown unlocks."
    expect(dogPages({ apply: true, approved: true })).toEqual(["apply", "dog", "practice", "training"]);
    // Where applications are closed nobody gets the line, and a volunteer or donor doesn't, even on the page.
    expect(dogPages({})).toEqual([]);
    expect(dogPages({ apply: true, program: false })).toEqual([]);
    expect(dogPages({ apply: true, program: false, at: "apply" })).toEqual([]);
    // Except someone who started theirs, or whom WCF asked to apply: the application, and nothing else about a dog.
    expect(dogPages({ apply: true, program: false, applying: true })).toEqual(["apply"]);
    expect(dogPages({ program: false, applying: true })).toEqual([]);
    expect(dogPages({ apply: true, program: false, applying: true, handler: true, place: null })).toEqual(["apply"]);
    // The page someone is on is always in their menu.
    expect(dogPages({ at: "apply" })).toEqual(["apply"]);
    // One dropdown, also while the application is the only thing in it.
    const dogGroup = (over: Partial<MenuFor>) => memberGroups(MEMBER_MENU.filter((x) => offered(x, who(over)))).find((g) => g.id === "dog");
    expect(dogGroup({ apply: true })).toMatchObject({ label: "Service dog", items: [{ id: "apply", label: "My application" }] });
    expect(dogGroup({ apply: true, approved: true })).toMatchObject({ label: "Service dog" });
    expect(dogGroup({ handler: true })).toMatchObject({ label: "My dog" });
  });

  it("fits the Resiliency pages to where the person is, and never hides one because of trouble", () => {
    const RES = ["class", "workbook", "checkin", "checks", "graduates"];
    const seen = (place: Parameters<typeof fits>[1]) => MEMBER_MENU.map((x) => x.page).filter((p) => RES.includes(p) && fits(p, place));
    expect(seen({ resiliency: true, finished: false, checks: false })).toEqual(["class", "checkin"]);           // waiting for a class
    expect(seen({ resiliency: true, finished: false, checks: true })).toEqual(["class", "workbook", "checkin", "checks"]);  // in a class
    expect(seen({ resiliency: true, finished: true, checks: false })).toEqual(["class", "workbook", "checkin", "graduates"]); // finished: the workbook stays, to go back over
    expect(seen({ resiliency: false, finished: false, checks: false })).toEqual([]);                            // a dog application only
    expect(seen(undefined)).toEqual([]);
    expect(seen(null)).toEqual(RES);
    const others = MEMBER_MENU.map((x) => x.page).filter((p) => !RES.includes(p));
    expect(others.every((p) => fits(p, undefined))).toBe(true);
  });

  it("never loses a page nobody placed", () => {
    expect(memberGroups([{ page: "new", href: "/member/new", label: "New" }])).toEqual([{ id: "top", label: null, items: [{ id: "new", href: "/member/new", label: "New" }] }]);
  });
});
