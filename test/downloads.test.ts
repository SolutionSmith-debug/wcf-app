import { describe, expect, it } from "vitest";

// What each side downloads first. One import in the wrong place puts every staff page, or the text of every notice, back
// into the file a member's phone has to fetch before it can show anything, and nothing on screen would say so.
const files = import.meta.glob("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Every file that comes with this one: its imports and theirs, but not what is loaded later with import(). */
function comesWith(start: string): Set<string> {
  const seen = new Set<string>(), todo = [start];
  for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
    if (seen.has(at)) continue;
    seen.add(at);
    const text = files[at];
    if (text === undefined) throw new Error(`No such file: ${at}`);
    for (const m of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?["'](\.[^"']+)["'];?$/gm)) {
      const path = new URL(m[1], `file:///${at.replace("../", "")}`).pathname.replace(/^\//, "../");
      const found = [path, `${path}.ts`, `${path}.tsx`].find((f) => f in files);
      if (found) todo.push(found);
    }
  }
  return seen;
}
const pages = (all: Set<string>) => [...all].filter((f) => f.startsWith("../src/pages/"));
const NOTICES = "../src/legal/content.tsx";

describe("what a page downloads first", () => {
  it("opens the app with the sign-in page only", () => {
    const first = comesWith("../src/main.tsx");
    expect(pages(first)).toEqual(["../src/pages/LoginPage.tsx"]);
    expect([...first].filter((f) => f.startsWith("../src/member/"))).toEqual([]);
    expect(first.has(NOTICES)).toBe(false);
  });

  it("gives a member no staff page and no notice text", () => {
    const member = comesWith("../src/member/MemberApp.tsx");
    expect(member.size).toBeGreaterThan(40); // it did follow the imports
    expect(pages(member)).toEqual([]);
    expect(member.has("../src/StaffPages.tsx")).toBe(false);
    expect(member.has(NOTICES)).toBe(false);
  });

  // The Chair and the Secretary run meetings with the same parts as the Team Room, and each side brings its own calls.
  it("gives a board member's pages none of the staff side's calls", () => {
    const board = comesWith("../src/member/BoardPages.tsx");
    expect(board.has("../src/components/board/RunMeeting.tsx")).toBe(true);
    expect(pages(board)).toEqual([]);
    expect(board.has("../src/lib/board-meetings-api.ts")).toBe(false);
    for (const f of [...board].filter((x) => x.startsWith("../src/components/board/"))) expect(files[f], f).not.toContain("/api/");
  });
});
