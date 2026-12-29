// The words of a PDF's pages, for each slide's name and for screen readers. pdf-slides.ts reads the file itself.

import { TEXT_MAX, TITLE_MAX } from "./run-class";

/** A PDF by its first bytes, whatever the file is called. */
export const looksLikePdf = (b: Uint8Array): boolean => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

/** One piece of text on a page, in the order it was drawn. y counts up from the bottom. */
export interface Piece { s: string; x: number; y: number; width: number; size: number }
/** big: the largest size its words are in, so a large mark in front of a line doesn't make it the title. */
interface Line { text: string; size: number; big: number; y: number; end: number }

/** Spaced-out capitals ("T R A I L") are one word to a screen reader. */
const closed = (s: string) => (/^[^\s\p{Ll}](?: [^\s\p{Ll}])+$/u.test(s) && letters(s) > 1 ? s.replace(/ /g, "").replace(/(\d)(?=\p{L})/gu, "$1 ") : s);
const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

/** The pieces as lines, in the order they were drawn: that keeps the words of one box together. */
function linesOf(pieces: Piece[]): Line[] {
  const out: Line[] = [];
  for (const p of pieces) {
    const s = closed(p.s.replace(/[\u0000-\u001F\u007F\s]+/g, " ")), big = letters(s) ? p.size : 0, last = out[out.length - 1];
    if (!s.trim()) { if (last && s && Math.abs(last.y - p.y) < p.size / 2) last.text += " "; continue; }
    const gap = last ? p.x - last.end : 0;
    if (last && Math.abs(last.y - p.y) < last.size / 3 && gap > -last.size && gap < last.size * 2) {
      last.text += (gap > last.size * 0.15 ? " " : "") + s;
      last.end = p.x + p.width;
      last.size = Math.max(last.size, p.size);
      last.big = Math.max(last.big, big);
    } else out.push({ text: s, size: p.size, big, y: p.y, end: p.x + p.width });
  }
  return out.map((l) => ({ ...l, text: l.text.replace(/ +/g, " ").trim() })).filter((l) => l.text);
}

/** A page number: "4", "04 / 16". */
const PAGE_NO = /^\d{1,3}(\s*(\/|of)\s*\d{1,3})?$/;

/** Each page's title (its largest words) and the rest of its words. A footer, the same on most pages, is left out. */
export function wordsOfPages(pages: Piece[][]): { title: string; text: string }[] {
  const all = pages.map(linesOf), on = new Map<string, number>();
  for (const lines of all) for (const t of new Set(lines.map((l) => l.text))) on.set(t, (on.get(t) ?? 0) + 1);
  const footer = (l: Line) => pages.length >= 4 && (on.get(l.text) ?? 0) > pages.length / 2;
  return all.map((every) => {
    const lines = every.filter((l) => !footer(l)), named = lines.filter((l) => letters(l.text) >= 3);
    const largest = Math.max(0, ...named.map((l) => l.big)), from = lines.findIndex((l) => l.big === largest && letters(l.text) >= 3);
    let to = from;
    // A title over two lines is one title.
    while (from >= 0 && to < lines.length && Math.abs(lines[to].big - largest) < 0.5) to++;
    const title = from < 0 ? "" : lines.slice(from, to).map((l) => l.text).join(" ").slice(0, TITLE_MAX);
    const rest = from < 0 ? lines : [...lines.slice(0, from), ...lines.slice(to)];
    return { title, text: rest.map((l) => l.text).filter((t) => !PAGE_NO.test(t)).join("\n").slice(0, TEXT_MAX) };
  });
}
