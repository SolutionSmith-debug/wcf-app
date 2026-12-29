// Reads the words, speaker notes and pictures out of a PowerPoint file (.pptx), in the browser: the file itself is never
// sent anywhere. A .pptx is a zip of XML files. Colors, fonts, charts and animations don't come over: the app draws the
// slides in WCF's own look. Everything here treats the file as untrusted: sizes are capped before anything is unpacked.

import { NOTES_MAX, SLIDES_MAX, TEXT_MAX, TITLE_MAX } from "./run-class";

export const FILE_MAX = 100 * 1024 * 1024;
const XML_MAX = 8 * 1024 * 1024, MEDIA_MAX = 40 * 1024 * 1024, ENTRIES_MAX = 10_000;
export type PptxNo = "too_big" | "old_format" | "bad_file" | "no_slides" | "bad_pdf" | "locked_pdf";
export class PptxError extends Error { constructor(public readonly code: PptxNo) { super(code); } }

export interface ReadSlide { title: string; text: string; notes: string; hidden: boolean; whole: boolean; picture: { name: string; bytes: Uint8Array } | null }
/** left: what didn't come over, slide by slide, in plain words. */
export interface ReadDeck { slides: ReadSlide[]; left: { slide: number; what: string }[]; more: number }

// ── the zip ──────────────────────────────────────────────────────────────────

interface Entry { method: number; packed: number; size: number; at: number }

export class Zip {
  private entries = new Map<string, Entry>();
  private v: DataView;
  constructor(private b: Uint8Array) {
    const v = (this.v = new DataView(b.buffer, b.byteOffset, b.byteLength));
    let end = -1;
    for (let i = b.length - 22; i >= 0 && i >= b.length - 22 - 65_535; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new PptxError("bad_file");
    const count = v.getUint16(end + 10, true);
    let p = v.getUint32(end + 16, true);
    if (count > ENTRIES_MAX) throw new PptxError("bad_file");
    for (let i = 0; i < count; i++) {
      if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new PptxError("bad_file");
      const n = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), note = v.getUint16(p + 32, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + n));
      this.entries.set(name, { method: v.getUint16(p + 10, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
      p += 46 + n + extra + note;
    }
  }
  has(name: string): boolean { return this.entries.has(name); }

  /** One file, or null when it isn't there or is larger than max. */
  async read(name: string, max: number): Promise<Uint8Array | null> {
    const e = this.entries.get(name);
    if (!e || e.size > max) return null;
    if (e.at + 30 > this.b.length || this.v.getUint32(e.at, true) !== 0x04034b50) throw new PptxError("bad_file");
    const from = e.at + 30 + this.v.getUint16(e.at + 26, true) + this.v.getUint16(e.at + 28, true);
    if (from + e.packed > this.b.length) throw new PptxError("bad_file");
    const data = this.b.slice(from, from + e.packed);
    if (e.method === 0) return data;
    if (e.method !== 8) throw new PptxError("bad_file");
    // The size written in the file can lie, so stop at the cap while unpacking.
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) { await reader.cancel().catch(() => undefined); return null; }
        parts.push(value);
      }
    } catch { throw new PptxError("bad_file"); }
    const out = new Uint8Array(total);
    let o = 0;
    for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
  }
}

// ── just enough XML ──────────────────────────────────────────────────────────

interface Node { name: string; at: Record<string, string>; kids: Node[]; text: string }
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
  if (e[0] !== "#") return ENT[e] ?? all;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
});
/** Names lose their prefix (a:t is "t"); attributes keep theirs (r:embed). */
export function parseXml(s: string): Node {
  const root: Node = { name: "", at: {}, kids: [], text: "" }, open = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const top = open[open.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[6] !== undefined) top.text += plain(m[6]);
    else if (m[3]) {
      if (m[2]) { if (open.length > 1) open.pop(); continue; }
      const n: Node = { name: m[3].replace(/^.*:/, ""), at: {}, kids: [], text: "" };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.at[a[1]] = plain(a[2] ?? a[3] ?? "");
      top.kids.push(n);
      if (!m[5]) { if (open.length > 200) throw new PptxError("bad_file"); open.push(n); }
    }
  }
  return root;
}
function* walk(n: Node): Generator<Node> {
  for (const k of n.kids) {
    // The same thing drawn two ways, for new and old PowerPoint: read it once.
    if (k.name === "Fallback" && n.kids.some((x) => x.name === "Choice")) continue;
    yield k;
    yield* walk(k);
  }
}
const all = (n: Node, name: string): Node[] => [...walk(n)].filter((x) => x.name === name);
const first = (n: Node, name: string): Node | null => { for (const x of walk(n)) if (x.name === name) return x; return null; };

// ── slides ───────────────────────────────────────────────────────────────────

/** The lines of a text box: a paragraph a line, deeper levels start with two spaces. */
function linesOf(shape: Node): string[] {
  const body = first(shape, "txBody");
  if (!body) return [];
  return body.kids.filter((p) => p.name === "p").flatMap((p) => {
    let t = "";
    for (const r of walk(p)) if (r.name === "t") t += r.text; else if (r.name === "br") t += "\n";
    const under = Number(first(p, "pPr")?.at.lvl ?? 0) > 0;
    return t.split("\n").map((l) => l.replace(/[\u0000-\u001F\u007F\s]+/g, " ").trim()).filter(Boolean).map((l) => (under ? `  ${l}` : l));
  });
}
const placeholder = (shape: Node): string | null => { const ph = first(shape, "ph"); return ph ? ph.at.type ?? "body" : null; };
const PICTURES = /\.(png|jpe?g|gif|webp|bmp)$/i;

/** "../media/image1.png" seen from ppt/slides/slide1.xml. */
function resolve(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const p of target.split("/")) if (p === "..") parts.pop(); else if (p !== ".") parts.push(p);
  return parts.join("/");
}

export async function readPptx(bytes: Uint8Array): Promise<ReadDeck> {
  if (bytes.length > FILE_MAX) throw new PptxError("too_big");
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new PptxError("old_format"); // .ppt, or one with a password
  if (bytes.length < 100 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new PptxError("bad_file");
  const zip = new Zip(bytes);
  const xml = async (name: string): Promise<Node | null> => {
    const b = await zip.read(name, XML_MAX);
    return b && parseXml(new TextDecoder().decode(b));
  };
  const rels = async (name: string): Promise<Map<string, { type: string; to: string }>> => {
    const cut = name.lastIndexOf("/") + 1, doc = await xml(`${name.slice(0, cut)}_rels/${name.slice(cut)}.rels`);
    return new Map((doc ? all(doc, "Relationship") : []).filter((r) => r.at.TargetMode !== "External" && r.at.Target)
      .map((r) => [r.at.Id, { type: (r.at.Type ?? "").replace(/^.*\//, ""), to: resolve(name, r.at.Target) }]));
  };
  const main = "ppt/presentation.xml", show = await xml(main);
  if (!show) throw new PptxError("bad_file");
  const links = await rels(main);
  const files = all(show, "sldId").map((s) => links.get(s.at["r:id"])?.to).filter((f): f is string => !!f && zip.has(f));
  if (!files.length) throw new PptxError("no_slides");

  const out: ReadDeck = { slides: [], left: [], more: Math.max(0, files.length - SLIDES_MAX) };
  for (const [i, file] of files.slice(0, SLIDES_MAX).entries()) {
    const doc = await xml(file), n = i + 1, miss = (what: string) => out.left.push({ slide: n, what });
    if (!doc) { miss("the slide could not be read"); continue; }
    const rel = await rels(file);
    let title = "";
    const lines: string[] = [], pics: { to: string; area: number }[] = [];
    for (const x of walk(doc)) {
      if (x.name === "sp") {
        const kind = placeholder(x), words = linesOf(x);
        if (kind === "title" || kind === "ctrTitle") title ||= words.map((w) => w.trim()).join(" ");
        else if (kind === null || !["dt", "ftr", "sldNum", "hdr"].includes(kind)) lines.push(...words);
      } else if (x.name === "tbl") {
        for (const row of all(x, "tr")) lines.push(row.kids.filter((c) => c.name === "tc").map((c) => linesOf(c).map((l) => l.trim()).join(" ")).filter(Boolean).join(" | "));
      } else if (x.name === "pic") {
        // The size is the ext inside xfrm. PowerPoint writes other "ext" tags before it that are no size, so the first one found isn't it.
        const to = rel.get(first(x, "blip")?.at["r:embed"] ?? "")?.to, ext = first(x, "xfrm")?.kids.find((k) => k.name === "ext");
        if (first(x, "videoFile") || first(x, "audioFile")) miss("a video or sound");
        if (to) pics.push({ to, area: Number(ext?.at.cx ?? 0) * Number(ext?.at.cy ?? 0) });
      } else if (x.name === "graphicData" && !/\/table$/.test(x.at.uri ?? "")) miss("a chart or diagram");
    }
    let text = lines.filter(Boolean);
    if (!title && text.length && text[0].trim().length <= TITLE_MAX) { title = text[0].trim(); text = text.slice(1); }
    const good = pics.filter((p) => PICTURES.test(p.to)).sort((a, b) => b.area - a.area);
    let picture: ReadSlide["picture"] = null;
    if (good[0]) {
      const b = await zip.read(good[0].to, MEDIA_MAX);
      if (b) picture = { name: good[0].to, bytes: b };
    }
    const lost = pics.length - (picture ? 1 : 0);
    if (lost) miss(picture ? `${lost} more ${lost === 1 ? "picture" : "pictures"} (a slide here holds one)` : `${lost} ${lost === 1 ? "picture" : "pictures"} of a kind the app can't show`);
    const notesFile = [...rel.values()].find((r) => r.type === "notesSlide")?.to, notesDoc = notesFile ? await xml(notesFile) : null;
    const notes = notesDoc ? all(notesDoc, "sp").filter((s) => placeholder(s) === "body").flatMap(linesOf).map((l) => l.trim()).join("\n") : "";
    const body = text.join("\n");
    if (title.length > TITLE_MAX) miss("the end of a very long title");
    if (body.length > TEXT_MAX) miss("the end of a very long text");
    if (notes.length > NOTES_MAX) miss("the end of very long notes");
    out.slides.push({ title: title.slice(0, TITLE_MAX), text: body.slice(0, TEXT_MAX), notes: notes.slice(0, NOTES_MAX), hidden: first(doc, "sld")?.at.show === "0", whole: false, picture });
  }
  if (!out.slides.length) throw new PptxError("bad_file");
  return out;
}
