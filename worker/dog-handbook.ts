// WCF's Working Canine Nutrition & Feeding Handbook, for dog handlers (GET /api/member/handler/handbook and /handbook/<pdf|xlsx>) and
// for staff who see the dogs (the same under /api/dogs). It is three static resources in Salesforce, read through WCF_DogHandbook
// (salesforce/README.md, "Nutrition handbook"): WCF's own text, so it is never in this repository. The sample below is invented.
// Everyone who may open it gets the same text: nothing in it is about one dog or one person.

import { fileHeaders } from "./media";
import { SalesforceError } from "./salesforce";
import { shapeLesson } from "./training-lesson";
import { HANDBOOK_FILES, type DogHandbook, type HandbookFile } from "../src/lib/dog-handbook";

const FILE: Record<HandbookFile, { type: string; name: string }> = {
  pdf: { type: "application/pdf", name: "WCF-canine-nutrition-handbook.pdf" },
  xlsx: { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name: "WCF-canine-feeding-tracker.xlsx" },
};

/** Salesforce's answer, rebuilt piece by piece like a lesson. No files without the text. */
export function shapeHandbook(raw: unknown): DogHandbook {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}, book = shapeLesson(o.handbook), files = Array.isArray(o.files) ? o.files : [];
  return { book, files: book ? HANDBOOK_FILES.filter((f) => files.includes(f)) : [] };
}

/** One of its files as a download, refused unless Salesforce answered with that kind of file. */
export function handbookDownload(res: Response, f: HandbookFile): Response {
  const type = (res.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== FILE[f].type) throw new SalesforceError("upstream", "handbook file of another kind");
  const h = fileHeaders(FILE[f].type, FILE[f].name), size = res.headers.get("Content-Length");
  if (size && /^\d+$/.test(size)) h.set("Content-Length", size);
  h.set("Cache-Control", "private, no-store");
  return new Response(res.body, { status: 200, headers: h });
}

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const SAMPLE = JSON.stringify({ v: 1, steps: [
  { kicker: "Sample", title: "Before you start", notes: [
    { k: "call", t: "Sample text. This handbook is invented: it is about packing for a hike, not feeding a dog." },
    { k: "h", t: "How to use it" }, { k: "ol", items: ["Pick a trail.", "Weigh the pack.", "Write down what you carried."] }] },
  { kicker: "Sample", title: "Water by distance", notes: [
    { k: "p", t: "Sample text. A made-up table, wide on purpose." },
    { k: "table", head: ["Trail", "Cool day", "Warm day", "Hot day", "Bottles", "Stops"], rows: [["2 miles", "1", "2", "3", "1 / small", "1"], ["5 miles (8 km)", "2", "4", "6", "2 / large", "2"], ["10 miles (16 km)", "4", "8", "12", "4 / large", "5"]] },
    { k: "call", t: "**Turn back** when half the water is gone." }] },
  { kicker: "Sample", title: "Where this comes from", notes: [
    { k: "link", t: "A made-up hiking club", u: "https://example.org/hiking" }] },
] });
export const mockHandbook = () => ({ handbook: SAMPLE, files: [...HANDBOOK_FILES] });
/** The smallest PDF or an empty zip: enough to try the buttons with. */
export const mockHandbookFile = (f: HandbookFile): Response =>
  new Response(f === "pdf" ? "%PDF-1.4\n%sample\n" : new Uint8Array([80, 75, 5, 6, ...new Array<number>(18).fill(0)]), { headers: { "Content-Type": FILE[f].type } });
