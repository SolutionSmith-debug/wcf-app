// WCF's longer texts read as plain text (src/lib/plain-text.ts): only the marks it knows, and never a link or a tag.
import { describe, expect, it } from "vitest";
import { blocks, readParts, slugOf } from "../src/lib/plain-text";

describe("the workbook's reading", () => {
  it("reads headings, paragraphs, lists and steps, and leaves out a heading with nothing under it", () => {
    expect(readParts("One line\nof the same.\n\nAnother.\n\n## Nothing here\n\n## Try it\n- a\n- b\n\n1. first\n2. second")).toEqual([
      { title: null, blocks: [{ p: "One line of the same." }, { p: "Another." }] },
      { title: "Try it", blocks: [{ list: ["a", "b"] }, { steps: ["first", "second"] }] },
    ]);
    // Steps with blank lines between them are one list; a new 1 starts another.
    expect(readParts("1. a\n\n2. b\n\n1. c")[0]!.blocks).toEqual([{ steps: ["a", "b"] }, { steps: ["c"] }]);
    // A line that only begins with a number is words.
    expect(readParts("14 days of it")[0]!.blocks).toEqual([{ p: "14 days of it" }]);
  });

  it("reads a table by its headings, with or without the line of dashes, and fills a short row", () => {
    const table = { head: ["It is", "It isn’t"], rows: [["Light", "Heavy"], ["Yours", ""]] };
    expect(readParts("| It is | It isn’t |\n| Light | Heavy |\n| Yours |")[0]!.blocks).toEqual([table]);
    expect(readParts("| It is | It isn’t |\n|---|:---:|\n| Light | Heavy |\n| Yours |")[0]!.blocks).toEqual([table]);
    expect(readParts("| Only | headings |")).toEqual([]);
  });

  it("draws the list after [loop] or [flow], and nothing else", () => {
    expect(readParts("[loop]\n- a\n- b\n\n[flow]\n- c\n\n- d")[0]!.blocks).toEqual([{ figure: "loop", list: ["a", "b"] }, { figure: "flow", list: ["c"] }, { list: ["d"] }]);
    expect(readParts("[loop]\nWords, not a list.\n- a")[0]!.blocks).toEqual([{ p: "Words, not a list." }, { list: ["a"] }]);
    expect(readParts("[other]\n- a")[0]!.blocks).toEqual([{ p: "[other]" }, { list: ["a"] }]);
  });

  it("keeps a link or a tag as the words it is", () => {
    const t = "[here](https://example.org) <b>x</b>";
    expect(readParts(t)).toEqual([{ title: null, blocks: [{ p: t }] }]);
    expect(blocks([t])).toEqual([{ p: t }]);
  });

  it("names a part for its address", () => {
    expect([slugOf("What gratitude is, and isn’t"), slugOf("7–9 hours"), slugOf("???")]).toEqual(["what-gratitude-is-and-isnt", "7-9-hours", "part"]);
  });
});
