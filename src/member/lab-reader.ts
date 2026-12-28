// Reading a lab paper on the member's own device, the way receipts are read (receipt-reader.ts): a PDF's own words when it has
// some, else Tesseract from /ocr/. Nothing is sent anywhere to be read, and no AI service sees it.
// Loaded only when someone asks for a paper to be read.

import { todayEt } from "../lib/format";
import { readLabDate, readLabRows } from "../lib/lab-read";
import type { LabLine } from "../lib/labs";
import { withPoints, type Grey } from "../lib/number-points";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/** unclear: tests whose numbers couldn't be made out in a picture, for the person to type in. small: too small a picture to trust its points. */
export interface LabRead { date: string | null; lines: LabLine[]; unclear: string[]; small: boolean }
const PAGES = 12, SCANS = 4, LIMIT_MS = 180_000;
/** The longest side of a picture when it is read. Small print loses its decimal points, so a small picture is made bigger first. */
const SIDE_MIN = 2400, SIDE_MAX = 3000, SIDE_SMALL = 1000;
/** Words this close up and down are on one line. */
const SAME_LINE = 4;

export async function readLab(file: Blob, onStatus: (s: string) => void): Promise<LabRead> {
  const stop = new AbortController();
  let timer = 0;
  const late = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error("too slow")), LIMIT_MS); });
  const work = (async () => {
    onStatus("Reading the paper…");
    let small = false;
    const { rows, picture } = file.type === "application/pdf" ? await pdfRows(file, onStatus, stop.signal)
      : { rows: await pictureRows([await drawn(file, (side) => { small = side < SIDE_SMALL; })], onStatus, stop.signal), picture: true };
    const unclear: string[] = [];
    return { date: readLabDate(rows, todayEt()), lines: readLabRows(rows, picture ? unclear : undefined), unclear, small };
  })();
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    stop.abort();
    work.catch(() => {});
  }
}

async function pdfRows(file: Blob, onStatus: (s: string) => void, stop: AbortSignal): Promise<{ rows: string[]; picture: boolean }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
  try {
    const doc = await task.promise, out: string[] = [];
    for (let p = 1; p <= Math.min(PAGES, doc.numPages); p++) {
      const lines: { y: number; cells: { x: number; end: number; s: string }[] }[] = [];
      for (const i of (await (await doc.getPage(p)).getTextContent()).items) {
        if (!("str" in i) || !i.str.trim()) continue;
        const x = Number(i.transform[4]), y = Number(i.transform[5]);
        const cell = { x, end: x + i.width, s: i.str }, on = lines.find((l) => Math.abs(l.y - y) < SAME_LINE);
        if (on) on.cells.push(cell);
        else lines.push({ y, cells: [cell] });
      }
      // A word can come in pieces that touch ("Di" + "ff"): only a gap is a space.
      for (const l of lines.sort((a, b) => b.y - a.y)) {
        l.cells.sort((a, b) => a.x - b.x);
        out.push(l.cells.reduce((s, c, i) => s + (i && c.x - l.cells[i - 1].end > 1 ? " " : "") + c.s, ""));
      }
    }
    if (out.join("").replace(/\s/g, "").length >= 40) return { rows: out, picture: false };
    const pages: HTMLCanvasElement[] = [];
    for (let p = 1; p <= Math.min(SCANS, doc.numPages); p++) {
      const page = await doc.getPage(p), size = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(4, SIDE_MIN / Math.max(size.width, size.height)) }), canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      pages.push(canvas);
    }
    return { rows: await pictureRows(pages, onStatus, stop), picture: true };
  } finally {
    await task.destroy();
  }
}

async function drawn(file: Blob, onSide: (side: number) => void): Promise<HTMLCanvasElement> {
  const pic = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.max(pic.width, pic.height), by = side < SIDE_MIN ? Math.min(3, SIDE_MIN / side) : Math.min(1, SIDE_MAX / side), canvas = document.createElement("canvas");
  onSide(side);
  canvas.width = Math.round(pic.width * by);
  canvas.height = Math.round(pic.height * by);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
  pic.close();
  return canvas;
}

function greyOf(page: HTMLCanvasElement): Grey {
  const { width, height } = page, dots = page.getContext("2d")!.getImageData(0, 0, width, height).data, data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = dots[i * 4] * 0.3 + dots[i * 4 + 1] * 0.59 + dots[i * 4 + 2] * 0.11;
  return { width, height, data };
}

async function pictureRows(pages: HTMLCanvasElement[], onStatus: (s: string) => void, stop: AbortSignal): Promise<string[]> {
  const { createWorker } = await import("tesseract.js");
  onStatus("Getting the reader ready…");
  const worker = await createWorker("eng", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr/", langPath: "/ocr/", workerBlobURL: false, gzip: true });
  const end = () => void worker.terminate();
  stop.addEventListener("abort", end);
  try {
    const out: string[] = [];
    for (const [i, page] of pages.entries()) {
      onStatus(pages.length > 1 ? `Reading page ${i + 1} of ${pages.length}…` : "Reading the paper…");
      const { blocks } = (await worker.recognize(page, {}, { text: false, blocks: true })).data, grey = greyOf(page);
      for (const b of blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) out.push(l.words.map((w) => withPoints(w.text, w.bbox, grey)).join(" "));
    }
    return out;
  } finally {
    stop.removeEventListener("abort", end);
    end();
  }
}
