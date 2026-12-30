// Past check-ins on the Check-in page: how a results letter and a course lesson are read, and what stays off until it is signed off.
import { describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { letterParts, shapePast } from "../worker/checkin-past";
import { blocks } from "../src/lib/plain-text";
import { mockPast } from "../worker/checkin-mock";
import { AREAS, memberProgress } from "../worker/postclass";
import dev from "../dev-site.jsonc?raw";
import live from "../live-site.jsonc?raw";
import base from "../wrangler.jsonc?raw";

describe("a results letter", () => {
  it("is split at its headings, with or without a blank line under them, and names the area of each part", () => {
    const { parts, shortened } = letterParts("Hello,\r\n\r\nThis is **made up**.\n\n**PTSD Symptoms**\nLine one\nline two.\n\n**Well-Being**\n\n- first\n- **second**\n\nAfter.\n\n## A closing word\nBye.");
    expect(shortened).toBe(false);
    expect(parts).toEqual([
      { title: null, area: null, blocks: [{ p: "Hello," }, { p: "This is made up." }] },
      { title: "PTSD Symptoms", area: "PTSD Symptoms", blocks: [{ p: "Line one line two." }] },
      { title: "Well-Being", area: "Well-Being", blocks: [{ list: ["first", "second"] }, { p: "After." }] },
      { title: "A closing word", area: null, blocks: [{ p: "Bye." }] },
    ]);
  });

  it("leaves out what was going to happen in the days after it, and says it did", () => {
    const r = letterParts("Start.\n\n**What happens next**\n\nSomeone will call within a few days.\n\n**Resilience**\nKept.");
    expect(r.shortened).toBe(true);
    expect(r.parts.map((p) => p.title)).toEqual([null, "Resilience"]);
    expect(JSON.stringify(r)).not.toContain("few days");
  });

  it("without any headings is one part, and a bold sentence inside a paragraph is not a heading", () => {
    expect(letterParts("One.\n**Two** and three.").parts).toEqual([{ title: null, area: null, blocks: [{ p: "One. Two and three." }] }]);
  });

  it("stays words: a tag or a link in it is only text", () => {
    expect(blocks(["<b>x</b> [y](https://bad.example)"])).toEqual([{ p: "<b>x</b> [y](https://bad.example)" }]);
  });
});

describe("the answer to the page", () => {
  it("has the check-in, its day and its letter; anything out of shape is dropped", () => {
    const r = shapePast({
      letters: [{ wave: "3-Month", on: "2026-13", text: "  " }, { wave: "<b>", text: "x" }, null, "x", { wave: "Baseline", on: "2026-10-01", text: 5, score: 9 }, { wave: "9-Month", on: null, text: "Hi." }],
      lessons: [
        { key: "b", title: "B", week: "4", areas: "Resilience,Anger , Well-Being", body: "## Try it\nx" }, { key: "a", title: "A", week: " 2 ", areas: "", body: "y" },
        { key: "Bad Key", title: "C", week: "1", areas: "", body: "z" }, { key: "c", title: "C", week: "8", areas: "", body: "z" }, { key: "d", title: "", week: "1", areas: "", body: "z" },
        { key: "e", title: "E", week: "1", areas: "", body: " " }, { key: "f", title: "F", week: "1", body: "z" },
      ],
    });
    expect(r.checkins).toEqual([
      { label: "3-month check-in", on: null, parts: null, shortened: false },
      { label: "Starting check-in", on: "2026-10-01", parts: null, shortened: false },
      { label: "Your check-in", on: null, parts: [{ title: null, area: null, blocks: [{ p: "Hi." }] }], shortened: false },
    ]);
    expect(r.lessons).toEqual([
      { key: "a", title: "A", week: 2, areas: [], parts: [{ title: null, area: null, blocks: [{ p: "y" }] }] },
      { key: "b", title: "B", week: 4, areas: ["Well-Being", "Resilience"], parts: [{ title: "Try it", area: null, blocks: [{ p: "x" }] }] },
    ]);
    for (const x of [{}, { letters: "x", lessons: {} }]) expect(shapePast(x)).toEqual({ checkins: [], lessons: [] });
  });

  it("the sample data shows every state: a letter, none, and areas with lessons", () => {
    const r = shapePast(mockPast("003SAMPLE0000001"));
    expect(r.checkins.map((c) => c.parts !== null)).toEqual([true, false, true]);
    const named = new Set(r.checkins.flatMap((c) => c.parts ?? []).flatMap((p) => p.area ?? []));
    for (const a of named) expect(r.lessons.some((l) => l.areas.includes(a)), a).toBe(true);
    expect(shapePast(mockPast("003SAMPLE0000002")).checkins).toEqual([]);
    for (const l of r.lessons) for (const a of l.areas) expect(AREAS).toContain(a);
  });
});

describe("\"Since you started\"", () => {
  it("is off until it is signed off, without asking Salesforce, and off in the live app", async () => {
    const out = vi.spyOn(globalThis, "fetch");
    for (const v of [undefined, "0", "true"]) expect(await memberProgress(makeEnv({ DEV_MOCK: "0", MEMBER_PROGRESS: v }), "003WK0000000000AAA", false)).toEqual({ items: [] });
    expect(out).not.toHaveBeenCalled();
    out.mockRestore();
    expect([base, dev, live].map((x) => /"MEMBER_PROGRESS": "(.)"/.exec(x)?.[1])).toEqual(["0", "1", "0"]);
  });
});
