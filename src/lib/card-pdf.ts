// Reads a credit card statement's PDF in the person's own browser: the file is never sent anywhere, and no AI service sees it.
// card-read.ts finds the totals in its words. pdf.js is fetched only once someone picks a file.

import { readStatement, type CardRead, type Cell } from "./card-read";
import { todayEt } from "./format";
import { looksLikePdf } from "./pdf-words";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/** not_pdf, locked (it wants a password), no_words (a scan) or unread. */
export class CardPdfError extends Error {
  constructor(readonly why: "not_pdf" | "too_big" | "locked" | "no_words" | "unread") {
    super(why);
  }
}
/** The totals are on the first pages. The rest is a list of purchases, which nobody needs here. */
const PAGES = 4, MAX_BYTES = 30_000_000;

export async function readCardPdf(file: Blob): Promise<CardRead> {
  if (file.size > MAX_BYTES) throw new CardPdfError("too_big");
  const data = new Uint8Array(await file.arrayBuffer());
  if (!looksLikePdf(data)) throw new CardPdfError("not_pdf");
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = pdfjs.getDocument({ data, enableXfa: false });
  try {
    const doc = await task.promise, cells: Cell[] = [];
    for (let page = 1; page <= Math.min(PAGES, doc.numPages); page++)
      for (const i of (await (await doc.getPage(page)).getTextContent()).items)
        if ("str" in i && i.str.trim()) cells.push({ page, x: Number(i.transform[4]), end: Number(i.transform[4]) + i.width, y: Number(i.transform[5]), s: i.str });
    if (cells.length < 10) throw new CardPdfError("no_words");
    return readStatement(cells, todayEt());
  } catch (e) {
    if (e instanceof CardPdfError) throw e;
    throw new CardPdfError(e instanceof Error && e.name === "PasswordException" ? "locked" : "unread");
  } finally {
    await task.destroy();
  }
}
