// The words of a PDF's pages, for the slide's name and for screen readers. The pages are made up.
import { describe, expect, it } from "vitest";
import { looksLikePdf, wordsOfPages, type Piece } from "../src/lib/pdf-words";

const at = (s: string, x: number, y: number, size = 10): Piece => ({ s, x, y, size, width: s.length * size * 0.5 });
const page = (n: number, more: Piece[]) => [...more, at("SAMPLE HIKING CLUB", 10, 5, 6), at(`0${n} / 05`, 300, 5, 6)];

describe("a PDF's pages as slides", () => {
  it("takes the largest words as the title, over two lines too, and keeps the rest in the order they were drawn", () => {
    const [p] = wordsOfPages([[at("THE PACK", 10, 200, 8), at("What to", 10, 180, 24), at("carry", 10, 150, 24), at("Water", 200, 100), at("Two bottles", 200, 88), at("Map", 10, 100)]]);
    expect(p).toEqual({ title: "What to carry", text: "THE PACK\nWater\nTwo bottles\nMap" });
  });
  it("never takes a big number for the title", () => {
    expect(wordsOfPages([[at("7–9", 10, 100, 60), at("The Trail", 10, 180, 24), at("miles", 10, 80)]])[0]).toEqual({ title: "The Trail", text: "7–9\nmiles" });
  });
  it("joins pieces of one line, with a space only where there is a gap", () => {
    expect(wordsOfPages([[at("Di", 10, 100), at("ff", 20, 100), at("erent", 33, 100)]])[0].title).toBe("Diff erent");
  });
  it("leaves out page numbers, and a footer that is on most pages", () => {
    const all = wordsOfPages([1, 2, 3, 4, 5].map((n) => page(n, [at(`Slide ${n}`, 10, 180, 24), at("Point", 10, n === 1 ? 100 : 90 + n)].slice(0, n === 1 ? 2 : 1))));
    expect(all[0]).toEqual({ title: "Slide 1", text: "Point" });
    expect(all[4]).toEqual({ title: "Slide 5", text: "" });
  });
  it("closes up spaced-out capitals, and a large mark in front of a line doesn't make it the title", () => {
    const [p] = wordsOfPages([[at("T R A I L", 10, 200, 8), at(" ", 46, 200, 8), at("D A Y", 52, 200, 8), at("6 0 M I N", 200, 200, 8), at("Before you go", 10, 180, 24), at(">", 10, 100, 40), at("Check the weather", 40, 104, 12)]]);
    expect(p).toEqual({ title: "Before you go", text: "TRAIL DAY\n60 MIN\n> Check the weather" });
  });
  it("gives a page with no words no name", () => expect(wordsOfPages([[]])).toEqual([{ title: "", text: "" }]));
  it("knows a PDF by its first bytes", () => {
    expect(looksLikePdf(new TextEncoder().encode("%PDF-1.7"))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode("PK"))).toBe(false);
  });
});
