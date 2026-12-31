// The mark of each page's area (src/lib/marks.ts), and the shapes buttons and choices have.
import { describe, expect, it } from "vitest";
import { MARKS, groupMark, memberMark, staffMark, titleMark } from "../src/lib/marks";
import { MEMBER_AREAS } from "../src/lib/member-menu";
import shell from "../src/components/Shell.tsx?raw";

describe("page marks", () => {
  it("gives every page and group in both menus its own area's drawing", () => {
    const nav = shell.slice(shell.indexOf("export const NAV"), shell.indexOf("/** Pages the quick search can open. */"));
    const routes = [...nav.matchAll(/(?:route|part): "(\w+)"/g)].map((m) => m[1]!), groups = [...nav.matchAll(/id: "(\w+)", label: "/g)].map((m) => m[1]!);
    expect(routes.length).toBeGreaterThan(25);
    expect(routes.filter((r) => !staffMark(r))).toEqual([]);
    expect([...groups, ...MEMBER_AREAS.filter((a) => a.label).map((a) => a.id)].filter((g) => !groupMark(g))).toEqual([]);
    expect(MEMBER_AREAS.flatMap((a) => a.pages).filter((p) => !memberMark(p))).toEqual([]);
  });

  it("puts the dumbbell on Fitness and the Malinois on the dog pages, on both sides", () => {
    expect([memberMark("fitness"), staffMark("fitness")]).toEqual(["dumbbell", "dumbbell"]);
    expect(["dog", "practice", "training", "dogLessons"].map(memberMark)).toEqual(Array(4).fill("malinois"));
    expect(["k9", "dogReview", "handlerUploads", "handlerPractice", "training", "dogLessons"].map(staffMark)).toEqual(Array(6).fill("malinois"));
  });

  it("makes a tile for the title that holds that drawing, and nothing for a page without a mark", () => {
    const m = titleMark("dumbbell");
    expect(m["data-mark"]).toBe("dumbbell");
    expect(decodeURIComponent(JSON.stringify(m.style))).toContain(MARKS.dumbbell);
    expect(titleMark(undefined)).toEqual({});
  });
});
