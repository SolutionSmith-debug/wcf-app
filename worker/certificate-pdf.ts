// The Certificate of Recognition as a one-page PDF, made here in the Worker (no library, no Salesforce page).
//
// The layout follows the design Seth approved on Dec 7 2026 (WCF_Certificate_Draft_v2) and the Salesforce PDF page
// WCF_Certificate that the certificate email attaches: landscape US Letter, dark frame, red corner, the lockup,
// the person's name over a red rule, A.J. Longo's typed signature and the completion date. One change for the brand
// rule (small text is never red): the quote is dark grey. Fonts are the PDF standard Helvetica family, so nothing
// is embedded but the two logo pictures (JPEG, from public/certificate/).

import { LOCKUP_JPEG, WATERMARK_JPEG } from "./certificate-images";

export interface CertificateText {
  /** "Jordan Sample" */
  name: string;
  /** "2026-Cohort 3" */
  cohort: string;
  /** YYYY-MM-DD */
  completedOn: string | null;
}

// Glyph widths (1/1000 em) for WinAnsi codes 32-255, from the standard Helvetica font metrics.
// prettier-ignore
const HELVETICA = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
// prettier-ignore
const HELVETICA_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

type Font = "F1" | "F2" | "F3"; // Helvetica, Helvetica-Bold, Helvetica-Oblique (same widths as Helvetica)
const widths = (f: Font) => (f === "F2" ? HELVETICA_BOLD : HELVETICA);

// Windows-1252 bytes 0x80-0x9F, which differ from Unicode.
const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c,
  "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
  "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

// Letters and marks in names that have no accent to take off: a barred D or L, a dotless i, the Hawaiian okina, and the
// hyphens that aren't the keyboard's. Without these a name printed with a question mark in it.
const PLAIN: Record<string, string> = {
  "\u0110": "D", "\u0111": "d", "\u0141": "L", "\u0142": "l", "\u0131": "i", "\u0126": "H", "\u0127": "h",
  "\u02BB": "\u2018", "\u02BC": "\u2019", "\u2010": "-", "\u2011": "-",
};

/** One character as a WinAnsi byte. Letters the standard fonts can't show fall back to their plain letter. */
function ansi(ch: string): number {
  const c = ch.codePointAt(0) ?? 63;
  if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) return c;
  if (CP1252[ch] !== undefined) return CP1252[ch];
  if (/\s/.test(ch)) return 32;
  const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (base && base !== ch) return ansi(base[0]);
  if (PLAIN[ch] !== undefined) return ansi(PLAIN[ch]);
  return 63; // "?"
}
export const toAnsi = (s: string): number[] => [...s].map(ansi);

/** Width in points of text at a size, with extra space between letters (PDF Tc). */
export function textWidth(s: string, font: Font, size: number, spacing = 0): number {
  const bytes = toAnsi(s);
  const w = widths(font);
  return bytes.reduce((sum, b) => sum + (w[b - 32] ?? 556), 0) * size / 1000 + spacing * Math.max(0, bytes.length - 1);
}

const hex = (s: string) => "<" + toAnsi(s).map((b) => b.toString(16).padStart(2, "0")).join("") + ">";
const n = (x: number) => (Math.round(x * 100) / 100).toString();
const rgb = (h: string) => [1, 3, 5].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(" ");

/** "December 6, 2026" (calendar date, no time zone shift). */
export function longDate(ymd: string | null): string {
  const d = ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? new Date(`${ymd}T12:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}

/** Breaks runs of text (each in one font) into lines no wider than max. */
function wrap(runs: { text: string; font: Font }[], size: number, max: number): { text: string; font: Font }[][] {
  const words: { text: string; font: Font; space: boolean }[] = [];
  for (const r of runs) {
    r.text.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) { if (words.length) words[words.length - 1].space = true; return; }
      words.push({ text: part, font: r.font, space: false });
    });
  }
  const lines: { text: string; font: Font }[][] = [];
  let line: { text: string; font: Font }[] = [];
  let width = 0;
  const lineWidth = (l: { text: string; font: Font }[]) => l.reduce((s, x) => s + textWidth(x.text, x.font, size), 0);
  for (const [i, w] of words.entries()) {
    const piece = w.text + (w.space && i < words.length - 1 ? " " : "");
    // A word takes along whatever follows it with no space between (the full stop after the class name), and a line never breaks
    // before such a piece: a class name that ended right at the end of a line left the next line starting with ". You showed up".
    let add = textWidth(w.text, w.font, size);
    for (let k = i; !words[k].space && k + 1 < words.length; k++) add += textWidth(words[k + 1].text, words[k + 1].font, size);
    if (line.length && words[i - 1].space && width + add > max) {
      // drop the trailing space of the full line
      const last = line[line.length - 1];
      last.text = last.text.replace(/ $/, "");
      lines.push(line);
      line = [];
      width = 0;
    }
    const prev = line[line.length - 1];
    if (prev && prev.font === w.font) prev.text += piece; else line.push({ text: piece, font: w.font });
    width = lineWidth(line);
  }
  if (line.length) {
    const last = line[line.length - 1];
    last.text = last.text.replace(/ $/, "");
    lines.push(line);
  }
  return lines;
}

/** Reads width, height and colour channels from a JPEG's frame header. */
export function jpegSize(b: Uint8Array): { width: number; height: number; components: number } {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8], components: b[i + 9] };
    }
    i += 2 + len;
  }
  throw new Error("not a JPEG");
}

const W = 792, H = 612; // 11 x 8.5 in, in points
const IN = 72;

/** The page drawing. Positions come from the approved design, measured from the top in points. */
function pageContent(t: CertificateText, lockup: { width: number; height: number }, mark: { width: number; height: number }): string {
  const ops: string[] = [];
  const fromTop = (y: number) => H - y;
  const text = (s: string, font: Font, size: number, color: string, x: number, top: number, spacing = 0) =>
    ops.push(`BT /${font} ${n(size)} Tf ${n(spacing)} Tc ${rgb(color)} rg ${n(x)} ${n(fromTop(top))} Td ${hex(s)} Tj ET`);
  const center = (s: string, font: Font, size: number, color: string, top: number, spacing = 0, cx = W / 2) =>
    text(s, font, size, color, cx - textWidth(s, font, size, spacing) / 2, top, spacing);

  // Frame, inner line and the two corners.
  ops.push(`2.25 w ${rgb("#333333")} RG ${n(0.35 * IN)} ${n(0.35 * IN)} ${n(10.3 * IN)} ${n(7.8 * IN)} re S`);
  ops.push(`0.75 w ${rgb("#BDBEBF")} RG ${n(0.5 * IN)} ${n(0.5 * IN)} ${n(10 * IN)} ${n(7.5 * IN)} re S`);
  ops.push(`${rgb("#DB0000")} rg ${n(W - 1.6 * IN)} ${H} m ${W} ${H} l ${W} ${n(H - 1.6 * IN)} l h f`);
  ops.push(`${rgb("#333333")} rg 0 0 m ${n(0.9 * IN)} 0 l 0 ${n(0.9 * IN)} l h f`);

  // Lockup, 85 pt tall, centered.
  const lh = 85, lw = lh * lockup.width / lockup.height;
  ops.push(`q ${n(lw)} 0 0 ${n(lh)} ${n((W - lw) / 2)} ${n(fromTop(60 + lh))} cm /Im1 Do Q`);

  center("CERTIFICATE OF", "F2", 40, "#0D0D0D", 207, 2.25);
  center("RECOGNITION", "F2", 40, "#0D0D0D", 256, 2.25);
  center("WCF RESILIENCY PROGRAM", "F1", 12, "#707070", 280, 4.5);
  center("This certificate is proudly presented to", "F1", 12, "#707070", 318);

  // The name: as large as fits on one line, up to 34 pt.
  const max = 9 * IN;
  const nameSize = Math.min(34, (34 * max) / Math.max(1, textWidth(t.name, "F2", 34, 0.75)));
  center(t.name, "F2", nameSize, "#0D0D0D", 358, 0.75 * nameSize / 34);
  ops.push(`${rgb("#DB0000")} rg ${n((W - 5.2 * IN) / 2)} ${n(fromTop(374 + 2.25))} ${n(5.2 * IN)} 2.25 re f`);

  // Body, centered lines, the cohort in bold.
  const runs: { text: string; font: Font }[] = [
    { text: "for completing the Warriors Choice Foundation Resiliency Program with ", font: "F1" },
    { text: t.cohort, font: "F2" },
    { text: ". You showed up, did the work, and stood with the warriors beside you. That commitment is the foundation everything else is built on.", font: "F1" },
  ];
  const lines = wrap(runs, 12.5, 7.4 * IN).slice(0, 4);
  lines.forEach((line, k) => {
    const lw2 = line.reduce((s, r) => s + textWidth(r.text, r.font, 12.5), 0);
    let x = (W - lw2) / 2;
    for (const r of line) {
      text(r.text, r.font, 12.5, "#333333", x, 403 + k * 18.75);
      x += textWidth(r.text, r.font, 12.5);
    }
  });
  const after = 403 + (lines.length - 1) * 18.75;
  center("\u201CWe walk with you, NOT for you.\u201D", "F3", 12, "#333333", after + 27.5);

  // Signature and date, each over a line, with the faded logomark at the right.
  const cols = [{ from: 126, to: 370 }, { from: 421.5, to: 665 }];
  const date = longDate(t.completedOn);
  [["A.J. Longo", "PRESIDENT | FOUNDER"], [date, "DATE OF COMPLETION"]].forEach(([value, label], k) => {
    const cx = (cols[k].from + cols[k].to) / 2;
    if (value) center(value, "F2", 13, "#0D0D0D", 518, 0, cx);
    ops.push(`1.125 w ${rgb("#333333")} RG ${n(cols[k].from)} ${n(fromTop(528))} m ${n(cols[k].to)} ${n(fromTop(528))} l S`);
    center(label, "F1", 9, "#707070", 541.5, 1.5, cx);
  });
  const mh = 56, mw = mh * mark.width / mark.height;
  ops.push(`q ${n(mw)} 0 0 ${n(mh)} 678 ${n(fromTop(558))} cm /Im2 Do Q`);

  center("WARRIORS CHOICE FOUNDATION\u00AE \u00B7 JUPITER, FLORIDA \u00B7 WARRIORSCHOICE.ORG", "F1", 8, "#707070", 565.5, 1.5);
  return ops.join("\n");
}

const ascii = (s: string) => new TextEncoder().encode(s);
/** A text string for the document's details (title, author): UTF-16 with a byte-order mark, so any name shows as typed. */
export const pdfText = (s: string) =>
  "<FEFF" + [...s.replace(/[\u0000-\u001F\u007F]/g, "")].flatMap((ch) => {
    const cp = ch.codePointAt(0)!;
    const units = cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp];
    return units.map((u) => u.toString(16).toUpperCase().padStart(4, "0"));
  }).join("") + ">";

/** The whole certificate as PDF bytes. */
export function certificatePdf(t: CertificateText, images = { lockup: LOCKUP_JPEG, mark: WATERMARK_JPEG }): Uint8Array {
  const lockup = jpegSize(images.lockup), mark = jpegSize(images.mark);
  if (lockup.components !== 3 || mark.components !== 3) throw new Error("certificate images must be RGB JPEGs");
  const content = ascii(pageContent(t, lockup, mark));

  const objects: (Uint8Array | string)[][] = [];
  const add = (...parts: (Uint8Array | string)[]) => objects.push(parts);
  add("<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /ViewerPreferences << /DisplayDocTitle true >> >>");
  add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << /Im1 7 0 R /Im2 8 0 R >> >> /Contents 9 0 R >>`);
  for (const f of ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique"]) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  for (const [img, size] of [[images.lockup, lockup], [images.mark, mark]] as const) {
    add(`<< /Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`, img, "\nendstream");
  }
  add(`<< /Length ${content.length} >>\nstream\n`, content, "\nendstream");
  add(`<< /Title ${pdfText(`Certificate of Recognition: ${t.name}`)} /Author (Warriors Choice Foundation) /Subject (WCF Resiliency Program) /Creator (WCF web app) >>`);

  // The second line's high bytes mark the file as binary for tools that guess.
  const chunks: Uint8Array[] = [new Uint8Array([...ascii("%PDF-1.4\n%"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let at = chunks[0].length;
  const offsets: number[] = [];
  objects.forEach((parts, k) => {
    offsets.push(at);
    const bytes = [ascii(`${k + 1} 0 obj\n`), ...parts.map((p) => (typeof p === "string" ? ascii(p) : p)), ascii("\nendobj\n")];
    for (const b of bytes) { chunks.push(b); at += b.length; }
  });
  const xref = at;
  const size = objects.length + 1;
  const tail = `xref\n0 ${size}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")
    + `trailer\n<< /Size ${size} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  chunks.push(ascii(tail));

  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}
