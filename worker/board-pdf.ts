// The attendee packet for a board (or committee) review, as a PDF made here in the Worker when the Secretary issues
// the cycle. It holds exactly the current revision of each item; the Worker fingerprints it (SHA-256) and Salesforce
// keeps the file and the fingerprint, so everyone reviews the same frozen text. A later change is a new packet
// version, never an edit of this one. US Letter, the PDF standard Helvetica family, nothing embedded.
//
// Brand: red (#DB0000) only as the bar across the top of the first page; all text is black or grey.

import { pdfText, textWidth, toAnsi } from "./certificate-pdf";
import type { BoardCycle, BoardItem } from "./board-types";

type Font = "F1" | "F2" | "F3";
const W = 612, H = 792, M = 54;
const TOP = H - 72, BOTTOM = 72, WIDTH = W - 2 * M;

const n = (x: number) => (Math.round(x * 100) / 100).toString();
const hex = (s: string) => "<" + toAnsi(s).map((b) => b.toString(16).padStart(2, "0")).join("") + ">";
const rgb = (h: string) => [1, 3, 5].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(" ");
const ascii = (s: string) => new TextEncoder().encode(s);

/** "Mon, Jan 11, 2027, 9:00 AM ET": every time in the packet is Eastern, WCF's working day. */
export function etTime(iso: string | null): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
}
const etDate = (ymd: string | null) => (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)
  ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : "Not set");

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

class Pages {
  pages: string[][] = [];
  y = TOP;
  constructor() { this.newPage(); }
  get ops() { return this.pages[this.pages.length - 1]; }
  newPage() { this.pages.push([]); this.y = TOP; }
  ensure(h: number) { if (this.y - h < BOTTOM) this.newPage(); }
  text(s: string, font: Font, size: number, color: string, x: number, y: number) {
    this.ops.push(`BT /${font} ${n(size)} Tf ${rgb(color)} rg ${n(x)} ${n(y)} Td ${hex(s)} Tj ET`);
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
  heading(s: string, size = 14, space = 14) {
    this.ensure(space + size * 1.3 + 30);
    this.y -= space + size;
    for (const line of wrapText(s, "F2", size, WIDTH)) {
      this.text(line, "F2", size, "#0D0D0D", M, this.y);
      this.y -= size * 1.3;
    }
    this.y += size * 1.3 - 6;
    this.rule();
  }
  rule(color = "#BDBEBF") {
    this.y -= 4;
    this.ops.push(`0.75 w ${rgb(color)} RG ${n(M)} ${n(this.y)} m ${n(W - M)} ${n(this.y)} l S`);
    this.y -= 6;
  }
}

const RULES = [
  "Review is not authorization. Nothing in this packet is approved by reading it, commenting on it or letting the window close.",
  "Comments and read receipts are not votes. No response is not consent.",
  "A formal action happens only at a verified meeting or by a verified written action under the bylaws. Until then each item is Pending verification.",
  "A material change to an item's wording reopens that item and is sent to everyone on the roster.",
  "Any one director can pull an item from proposed consent.",
  "Conflicts of interest: say only that you have one, through the app or to the Secretary. Details go privately to the Secretary.",
  "This packet is for the people on the roster only. Please do not forward it.",
];

function item(p: Pages, i: BoardItem, kind: BoardCycle["kind"]) {
  p.heading(`${i.code ?? ""} ${i.topic}`.trim(), 13, 18);
  p.field("Section", i.section);
  p.field("Lane", i.lane + (i.pulled ? " (pulled from consent)" : ""));
  p.field("Authority", i.authority === "Committee" && i.committeeName ? `Committee: ${i.committeeName}` : i.authority);
  p.field("Sponsor", i.sponsor);
  p.field("Needed by", i.neededBy ? etDate(i.neededBy) : null);
  p.field("Continues", i.continues);
  p.field("Requested outcome", i.requestedOutcome);
  p.field("Recommendation", i.recommendation);
  p.field("Alternatives", i.alternatives);
  p.field("Impact", i.impact);
  p.field("Evidence", i.evidenceUrl);
  const current = i.revisions.find((v) => v.version === i.revision);
  if (current) {
    p.y -= 4;
    p.para(i.lane === "Decision" || i.lane === "Proposed consent"
      ? `Proposed ${kind === "Committee" ? "committee " : ""}resolution, revision ${current.version}` : `Text, revision ${current.version}`, "F2", 10.5, "#0D0D0D", 0, 2);
    p.para(current.text, "F1", 10.5, "#1A1A1A", 14, 6);
  } else if (i.lane === "Information" || i.lane === "Discussion") {
    p.para("For information and discussion. No action is proposed.", "F3", 10, "#555555", 0, 6);
  }
}

/** The packet as PDF bytes. version: 1 when first issued, then one more for each reissue. */
export function packetPdf(cy: BoardCycle, version: number): Uint8Array {
  const p = new Pages();
  // Red bar across the top of the first page.
  p.ops.push(`${rgb("#DB0000")} rg 0 ${n(H - 10)} ${W} 10 re f`);
  const title = cy.kind === "Committee" ? `${cy.committee ?? "Committee"} review packet` : "Board review packet";
  p.y = H - 64;
  p.text(title, "F2", 22, "#0D0D0D", M, p.y);
  p.y -= 20;
  p.text(`Warriors Choice Foundation  \u00B7  Packet ${cy.packetId}  \u00B7  Version ${version}`, "F1", 11, "#333333", M, p.y);
  p.y -= 12;
  p.rule("#333333");
  if (cy.kind === "Committee") {
    p.field("Committee", cy.committee);
    p.field("Acts under", cy.authorityBasis);
    p.para("A committee review never stands in for board approval. A recommendation goes to the board as its own item.", "F3", 10, "#555555", 0, 6);
  }
  p.field("Review opens", etTime(cy.opensAt));
  p.field("Questions due", etTime(cy.questionsDue));
  p.field("Answers by", etTime(cy.answersDue));
  p.field("Review closes", etTime(cy.closesAt));
  p.field("Staff contact", cy.responder);
  if (cy.chairSummary) {
    p.heading("From the Chair", 13, 12);
    p.para(cy.chairSummary);
  }
  p.heading("How this review works", 13, 12);
  for (const r of RULES) p.para(`\u2022  ${r}`, "F1", 10, "#1A1A1A", 10, 2);
  p.heading("Items", 13, 12);
  for (const i of cy.items) p.para(`${i.code ?? ""}  ${i.topic}  (${i.lane})`.trim(), "F1", 10.5, "#1A1A1A", 0, 1);
  for (const i of cy.items) item(p, i, cy.kind);

  // Header and footer on every page, now that the page count is known.
  const total = p.pages.length;
  p.pages.forEach((ops, k) => {
    const head = `${cy.packetId}  \u00B7  version ${version}`;
    if (k > 0) {
      ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(M)} ${n(H - 40)} Td ${hex(title)} Tj ET`);
      ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(W - M - textWidth(head, "F1", 8))} ${n(H - 40)} Td ${hex(head)} Tj ET`);
    }
    const foot = "Review is not authorization. Comments and read receipts are not votes. For the roster only.";
    const page = `Page ${k + 1} of ${total}`;
    ops.push(`0.5 w ${rgb("#BDBEBF")} RG ${n(M)} 52 m ${n(W - M)} 52 l S`);
    ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(M)} 40 Td ${hex(foot)} Tj ET`);
    ops.push(`BT /F1 8 Tf ${rgb("#555555")} rg ${n(W - M - textWidth(page, "F1", 8))} 40 Td ${hex(page)} Tj ET`);
  });

  // Objects: 1 catalog, 2 pages, 3-5 fonts, then a page and its content for each page, then the document details.
  const objects: (Uint8Array | string)[][] = [];
  const add = (...parts: (Uint8Array | string)[]) => objects.push(parts);
  const pageObj = (k: number) => 6 + 2 * k;
  add("<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /ViewerPreferences << /DisplayDocTitle true >> >>");
  add(`<< /Type /Pages /Kids [${p.pages.map((_, k) => `${pageObj(k)} 0 R`).join(" ")}] /Count ${total} >>`);
  for (const f of ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique"]) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  p.pages.forEach((ops, k) => {
    const content = ascii(ops.join("\n"));
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${pageObj(k) + 1} 0 R >>`);
    add(`<< /Length ${content.length} >>\nstream\n`, content, "\nendstream");
  });
  add(`<< /Title ${pdfText(`${title}: ${cy.packetId} version ${version}`)} /Author (Warriors Choice Foundation) /Creator (WCF web app) >>`);

  const chunks: Uint8Array[] = [new Uint8Array([...ascii("%PDF-1.4\n%"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let at = chunks[0].length;
  const offsets: number[] = [];
  objects.forEach((parts, k) => {
    offsets.push(at);
    for (const b of [ascii(`${k + 1} 0 obj\n`), ...parts.map((x) => (typeof x === "string" ? ascii(x) : x)), ascii("\nendobj\n")]) { chunks.push(b); at += b.length; }
  });
  const size = objects.length + 1;
  chunks.push(ascii(`xref\n0 ${size}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")
    + `trailer\n<< /Size ${size} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let q = 0;
  for (const c of chunks) { out.set(c, q); q += c.length; }
  return out;
}
