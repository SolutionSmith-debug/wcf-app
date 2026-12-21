// Reading a receipt on the handler's own device. Nothing is sent anywhere to be read:
// a PDF's own text is used when it has some, and otherwise Tesseract (free, open-source text
// recognition, served by this app from /ocr/) reads the picture. The rules in
// src/lib/receipt-read.ts then pick out the total, date, store and category.
// Loaded only when someone adds a receipt, so other pages never download it.

import type { ReceiptGuess } from "../lib/handler";
import { guessReceipt } from "../lib/receipt-read";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function recognize(image: HTMLCanvasElement, onStatus: (s: string) => void): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  onStatus("Getting the reader ready…");
  const worker = await createWorker("eng", 1, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr/",
    langPath: "/ocr/",
    workerBlobURL: false,
    gzip: true,
  });
  try {
    onStatus("Reading your receipt…");
    const r = await worker.recognize(image);
    return r.data.text ?? "";
  } finally {
    await worker.terminate();
  }
}

/** First pages' text from a PDF; when it has none (a scan), the first page drawn as a picture. */
async function pdfText(file: Blob): Promise<{ text: string; page: HTMLCanvasElement | null }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false, stopAtErrors: false });
  const doc = await task.promise;
  try {
    let text = "";
    for (let n = 1; n <= Math.min(2, doc.numPages); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if ("str" in item) text += item.str + (item.hasEOL ? "\n" : " ");
      }
      text += "\n";
    }
    if (text.replace(/\s/g, "").length >= 20) return { text, page: null };
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(3000, Math.round(vp.width));
    canvas.height = Math.min(4000, Math.round(vp.height));
    await page.render({ canvas, viewport: vp }).promise;
    return { text: "", page: canvas };
  } finally {
    await task.destroy();
  }
}

/** Gives up after this long: the handler can always type the details. */
const LIMIT_MS = 90_000;

/**
 * What the receipt seems to say. picture is the receipt already drawn on a canvas (photos);
 * pass the file for a PDF. Returns {} when nothing could be read.
 */
export async function readReceipt(src: { pdf: Blob } | { picture: HTMLCanvasElement }, onStatus: (s: string) => void): Promise<ReceiptGuess> {
  const work = (async () => {
    let text: string;
    if ("pdf" in src) {
      onStatus("Reading your receipt…");
      const p = await pdfText(src.pdf);
      text = p.page ? await recognize(p.page, onStatus) : p.text;
    } else {
      text = await recognize(src.picture, onStatus);
    }
    return guessReceipt(text, today());
  })();
  const timeout = new Promise<ReceiptGuess>((ok) => setTimeout(() => ok({}), LIMIT_MS));
  return Promise.race([work, timeout]);
}
