// WCF's own longer texts (a results letter, a course lesson, the reading in the workbook), read as plain text. Only the marks below
// are understood, so nothing in a text can become a link or a tag. Shared by the pages and the Worker. No browser or Worker globals here.

export type TextBlock = { p: string } | { list: string[] };
/** loop: each step leads to the next and round again. flow: one after another. */
export type Figure = "loop" | "flow";
/** What the workbook's reading can hold besides: numbered steps, a list drawn as a figure, and a table. */
export type ReadBlock = TextBlock | { steps: string[] } | { figure: Figure; list: string[] } | { head: string[]; rows: string[][] };
export interface ReadPart { title: string | null; blocks: ReadBlock[] }

/** Lines without control characters. */
export const textLines = (x: string): string[] => x.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").split("\n").map((l) => l.trim());
/** Without the ** and __ that make words bold in an email. */
export const plain = (l: string): string => l.replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();
const BULLET = /^(?:[-•]|\*(?!\*))\s+/;

/** Paragraphs and lists. A blank line ends either one. */
export function blocks(x: string[]): TextBlock[] {
  const out: TextBlock[] = [];
  let open: TextBlock | null = null;
  for (const l of x) {
    const t = plain(l.replace(BULLET, ""));
    if (!t) { open = null; continue; }
    if (BULLET.test(l)) {
      if (open && "list" in open) open.list.push(t);
      else out.push((open = { list: [t] }));
    } else if (open && "p" in open) open.p += ` ${t}`;
    else out.push((open = { p: t }));
  }
  return out;
}

/** A heading: a whole line in bold, or one that starts with #. */
export function heading(l: string): string | null {
  const m = /^#{1,4}\s+(.+)$/.exec(l) ?? /^\*\*([^*]+)\*\*:?$/.exec(l);
  const t = m ? plain(m[1]).replace(/:$/, "") : "";
  return t && t.length <= 80 ? t : null;
}
/** Text split at its headings. A heading with nothing under it stays here, with no lines. */
export function atHeadings(text: string): { title: string | null; lines: string[] }[] {
  const out: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }];
  for (const l of textLines(text)) {
    const h = heading(l);
    if (h) out.push({ title: h, lines: [] });
    else out[out.length - 1]!.lines.push(l);
  }
  return out;
}

/**
 * blocks, and the workbook's marks besides:
 *   1. a step                      numbered steps
 *   | Heading | Heading |          a table: its first line is the headings
 *   [loop] or [flow]               on a line of its own, the list after it is drawn
 */
function readBlocks(x: string[]): ReadBlock[] {
  const out: ReadBlock[] = [];
  let open = null as ReadBlock | null, figure = null as Figure | null;
  const add = (b: ReadBlock) => { out.push(b); open = b; figure = null; };
  for (const l of x) {
    const drawn = /^\[(loop|flow)\]$/i.exec(l);
    if (drawn) { figure = drawn[1]!.toLowerCase() as Figure; open = null; continue; }
    const last = open;
    if (l.startsWith("|")) {
      const cells = l.replace(/^\||\|$/g, "").split("|").map(plain);
      if (cells.every((c) => /^:?-*:?$/.test(c))) continue; // the line some people type under a table's headings
      if (last && "head" in last) last.rows.push(last.head.map((_, i) => cells[i] ?? ""));
      else add({ head: cells.slice(0, 4), rows: [] });
      continue;
    }
    const step = /^(\d{1,2})[.)]\s+(.+)$/.exec(l), t = plain(step ? step[2]! : l.replace(BULLET, ""));
    if (!t) { open = null; continue; }
    if (step) {
      const before = out.at(-1); // steps with blank lines between them are still one list
      if (before && "steps" in before && step[1] !== "1") before.steps.push(t);
      else add({ steps: [t] });
    } else if (BULLET.test(l)) {
      if (last && "list" in last) last.list.push(t);
      else add(figure ? { figure, list: [t] } : { list: [t] });
    } else if (last && "p" in last) last.p += ` ${t}`;
    else add({ p: t });
  }
  return out.filter((b) => !("head" in b) || b.rows.length > 0);
}
/** One thing to read, part by part. A heading with nothing under it is left out. */
export const readParts = (text: string): ReadPart[] => atHeadings(text).map((p) => ({ title: p.title, blocks: readBlocks(p.lines) })).filter((p) => p.blocks.length > 0);

/** "What gratitude isn't" as part of an address: "what-gratitude-isnt". */
export const slugOf = (title: string): string => title.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "part";
