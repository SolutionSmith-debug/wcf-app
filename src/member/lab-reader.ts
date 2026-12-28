// Reading a lab paper on the member's own device, the way receipts are read (receipt-reader.ts): a PDF's own words when it has
// some, else Tesseract from /ocr/. Nothing is sent anywhere to be read, and no AI service sees it.
// Loaded only when someone asks for a paper to be read.

import { todayEt } from "../lib/format";
import { readLabDate, readLabRows } from "../lib/lab-read";
import type { LabLine } from "../lib/labs";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export interface LabRead { date: string | null; lines: LabLine[] }
const PAGES = 12, SCANS = 4, LIMIT_MS = 180_000;
/** Words this close up and down are on one line. */
const SAME_LINE = 4;

export async function readLab(file: Blob, onStatus: (s: string) => void): Promise<LabRead> {
  const stop = new AbortController();
  let timer = 0;
  const late = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error("too slow")), LIMIT_MS); });
  const work = (async () => {
    onStatus("Reading the paper…");
    const rows = file.type === "application/pdf" ? await pdfRows(file, onStatus, stop.signal) : await pictureRows([await drawn(file)], onStatus, stop.signal);
    return { date: readLabDate(rows, todayEt()), lines: readLabRows(rows) };
  })();
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    stop.abort();
    work.catch(() => {});
  }
}

async function pdfRows(file: Blob, onStatus: (s: string) => void, stop: AbortSignal): Promise<string[]> {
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
    if (out.join("").replace(/\s/g, "").length >= 40) return out;
    const pages: HTMLCanvasElement[] = [];
    for (let p = 1; p <= Math.min(SCANS, doc.numPages); p++) {
      const page = await doc.getPage(p), vp = page.getViewport({ scale: 2 }), canvas = document.createElement("canvas");
      canvas.width = Math.min(3000, Math.round(vp.width));
      canvas.height = Math.min(4000, Math.round(vp.height));
      await page.render({ canvas, viewport: vp }).promise;
      pages.push(canvas);
    }
    return await pictureRows(pages, onStatus, stop);
  } finally {
    await task.destroy();
  }
}

async function drawn(file: Blob): Promise<HTMLCanvasElement> {
  const pic = await createImageBitmap(file, { imageOrientation: "from-image" });
  const by = Math.min(1, 3000 / Math.max(pic.width, pic.height)), canvas = document.createElement("canvas");
  canvas.width = Math.round(pic.width * by);
  canvas.height = Math.round(pic.height * by);
  canvas.getContext("2d")!.drawImage(pic, 0, 0, canvas.width, canvas.height);
  pic.close();
  return canvas;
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
      out.push(...((await worker.recognize(page)).data.text ?? "").split("\n"));
    }
    return out;
  } finally {
    stop.removeEventListener("abort", end);
    end();
  }
}
