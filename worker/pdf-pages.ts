// Letter-size PDF pages made here in the Worker (no library): text in the PDF standard Helvetica family, rules, JPEG
// pictures and page numbers. Used by the board packet (board-pdf.ts) and the yearly giving history (giving-pdf.ts).
// Brand: red (#DB0000) only as a bar; text is black or grey.

import { jpegSize, pdfText, textWidth, toAnsi } from "./certificate-pdf";

export type Font = "F1" | "F2" | "F3"; // Helvetica, Helvetica-Bold, Helvetica-Oblique. F4 (Times-Italic) is for signatures only.
export const W = 612, H = 792, M = 54;
const TOP = H - 72, BOTTOM = 72;
export const WIDTH = W - 2 * M;

const n = (x: number) => (Math.round(x * 100) / 100).toString();
const hex = (s: string) => "<" + toAnsi(s).map((b) => b.toString(16).padStart(2, "0")).join("") + ">";
const rgb = (h: string) => [1, 3, 5].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(" ");
const ascii = (s: string) => new TextEncoder().encode(s);

/** Lines of one font no wider than max. Paragraph breaks are kept; a word longer than a line (a link) is split. */
export function wrapText(s: string, font: Font, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of s.replace(/\r\n?/g, "\n").split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let line = "";
    for (let w of words) {
      while (textWidth(w, font, size) > max) {
        let k = w.length - 1;
        while (k > 1 && textWidth(w.slice(0, k), font, size) > max) k--;
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, k));
        w = w.slice(k);
      }
      const next = line ? `${line} ${w}` : w;
      if (line && textWidth(next, font, size) > max) { out.push(line); line = w; } else line = next;
    }
    out.push(line);
  }
  return out;
}

export class Pages {
  pages: string[][] = [];
  y = TOP;
  private pictures: Uint8Array[] = [];
  /** size: something other than a letter page, in points, for a printed card. Its text is placed by hand and it has no footer. */
  constructor(private size?: { w: number; h: number }) { this.newPage(); }
  get ops() { return this.pages[this.pages.length - 1]; }
  newPage() { this.pages.push([]); this.y = TOP; }
  ensure(h: number) { if (this.y - h < BOTTOM) this.newPage(); }
  text(s: string, font: Font, size: number, color: string, x: number, y: number) {
    this.ops.push(`BT /${font} ${n(size)} Tf ${rgb(color)} rg ${n(x)} ${n(y)} Td ${hex(s)} Tj ET`);
  }
  /** Text that ends at x. */
  right(s: string, font: Font, size: number, color: string, x: number, y: number) {
    this.text(s, font, size, color, x - textWidth(s, font, size), y);
  }
  /** A name typed as a signature, no wider than max. Times isn't measured here: it is narrower than Helvetica, so it fits. */
  signature(s: string, x: number, y: number, max: number) {
    this.ops.push(`BT /F4 ${n(Math.min(24, (24 * max) / Math.max(1, textWidth(s, "F1", 24))))} Tf ${rgb("#0D0D0D")} rg ${n(x)} ${n(y)} Td ${hex(s)} Tj ET`);
  }
  /** The red bar across the top of the first page. */
  redBar() { this.ops.push(`${rgb("#DB0000")} rg 0 ${n(H - 10)} ${W} 10 re f`); }
  /** A filled box with its bottom left corner at x, y. */
  box(color: string, x: number, y: number, w: number, h: number) { this.ops.push(`${rgb(color)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`); }
  /** An RGB JPEG with its bottom left corner at x, y. */
  picture(jpeg: Uint8Array, x: number, y: number, height: number) {
    const size = jpegSize(jpeg);
    if (size.components !== 3) throw new Error("PDF pictures must be RGB JPEGs");
    if (!this.pictures.includes(jpeg)) this.pictures.push(jpeg);
    this.ops.push(`q ${n(height * size.width / size.height)} 0 0 ${n(height)} ${n(x)} ${n(y)} cm /Im${this.pictures.indexOf(jpeg) + 1} Do Q`);
  }
  /** A wrapped paragraph from the cursor down. */
  para(s: string, font: Font = "F1", size = 10.5, color = "#1A1A1A", indent = 0, after = 6) {
    const lead = size * 1.38;
    for (const line of wrapText(s, font, size, WIDTH - indent)) {
      this.ensure(lead);
      this.y -= lead;
      if (line) this.text(line, font, size, color, M + indent, this.y);
    }
    this.y -= after;
  }
  /** A label in bold and its value after it, wrapping under the value. */
  field(label: string, value: string | null) {
    if (!value) return;
    const size = 10, lead = size * 1.38, lw = 128;
    const lines = wrapText(value, "F1", size, WIDTH - lw);
    this.ensure(lead * Math.min(lines.length, 3));
    lines.forEach((line, k) => {
      this.ensure(lead);
      this.y -= lead;
      if (k === 0) this.text(label, "F2", size, "#333333", M, this.y);
      if (line) this.text(line, "F1", size, "#1A1A1A", M + lw, this.y);
    });
    this.y -= 3;
  }
  heading(s: string, size = 14, space = 14, line = true) {
    this.ensure(space + size * 1.3 + 30);
    this.y -= space + size;
    for (const words of wrapText(s, "F2", size, WIDTH)) {
      this.text(words, "F2", size, "#0D0D0D", M, this.y);
      this.y -= size * 1.3;
    }
    this.y += size * 1.3 - 6;
    if (line) this.rule();
  }
  rule(color = "#BDBEBF") {
    this.y -= 4;
    this.ops.push(`0.75 w ${rgb(color)} RG ${n(M)} ${n(this.y)} m ${n(W - M)} ${n(this.y)} l S`);
    this.y -= 6;
  }

  /**
   * The finished file. head: small print at the top of every page after the first (left and right); foot: the line at the
   * bottom of every page, beside "Page 1 of 3".
   */
  finish(o: { title: string; head: [string, string]; foot: string }): Uint8Array {
    // Header and footer on every page, now that the page count is known.
    const total = this.pages.length, { w, h } = this.size ?? { w: W, h: H };
    if (!this.size) this.pages.forEach((ops, k) => {
      if (k > 0) {
        ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(M)} ${n(H - 40)} Td ${hex(o.head[0])} Tj ET`);
        ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(W - M - textWidth(o.head[1], "F1", 8))} ${n(H - 40)} Td ${hex(o.head[1])} Tj ET`);
      }
      const page = `Page ${k + 1} of ${total}`;
      ops.push(`0.5 w ${rgb("#BDBEBF")} RG ${n(M)} 52 m ${n(W - M)} 52 l S`);
      ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(M)} 40 Td ${hex(o.foot)} Tj ET`);
      ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(W - M - textWidth(page, "F1", 8))} 40 Td ${hex(page)} Tj ET`);
    });

    // Objects: 1 catalog, 2 pages, 3-6 fonts, then a page and its content for each page, the pictures, the document details.
    const objects: (Uint8Array | string)[][] = [];
    const add = (...parts: (Uint8Array | string)[]) => objects.push(parts);
    const pageObj = (k: number) => 7 + 2 * k;
    const pictures = this.pictures.length ? ` /XObject << ${this.pictures.map((_, k) => `/Im${k + 1} ${pageObj(total) + k} 0 R`).join(" ")} >>` : "";
    add("<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /ViewerPreferences << /DisplayDocTitle true >> >>");
    add(`<< /Type /Pages /Kids [${this.pages.map((_, k) => `${pageObj(k)} 0 R`).join(" ")}] /Count ${total} >>`);
    for (const f of ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Times-Italic"]) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
    this.pages.forEach((ops, k) => {
      const content = ascii(ops.join("\n"));
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${pictures} >> /Contents ${pageObj(k) + 1} 0 R >>`);
      add(`<< /Length ${content.length} >>\nstream\n`, content, "\nendstream");
    });
    for (const img of this.pictures) {
      const size = jpegSize(img);
      add(`<< /Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`, img, "\nendstream");
    }
    add(`<< /Title ${pdfText(o.title)} /Author (Warriors Choice Foundation) /Creator (WCF web app) >>`);

    const chunks: Uint8Array[] = [new Uint8Array([...ascii("%PDF-1.4\n%"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
    let at = chunks[0].length;
    const offsets: number[] = [];
    objects.forEach((parts, k) => {
      offsets.push(at);
      for (const b of [ascii(`${k + 1} 0 obj\n`), ...parts.map((x) => (typeof x === "string" ? ascii(x) : x)), ascii("\nendobj\n")]) { chunks.push(b); at += b.length; }
    });
    const size = objects.length + 1;
    chunks.push(ascii(`xref\n0 ${size}\n0000000000 65535 f \n` + offsets.map((o2) => `${String(o2).padStart(10, "0")} 00000 n \n`).join("")
      + `trailer\n<< /Size ${size} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${at}\n%%EOF\n`));
    const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
    let q = 0;
    for (const c of chunks) { out.set(c, q); q += c.length; }
    return out;
  }
}
