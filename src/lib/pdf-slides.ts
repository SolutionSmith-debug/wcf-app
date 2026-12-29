// Slides saved as a PDF, read in the browser: the file itself is never sent anywhere. Each page becomes one picture that is
// the whole slide, so it looks the way its maker made it (Seth, Dec 28 2026: "Run a class, for the instructor"). The words
// come along for the slide's name and for screen readers. pdf.js is fetched only once someone picks a PDF.

import { PptxError, type ReadDeck } from "./pptx";
import { wordsOfPages, type Piece } from "./pdf-words";
import { PICTURE_SIDE, SLIDES_MAX } from "./run-class";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export async function readPdfSlides(bytes: Uint8Array, onPage: (n: number, of: number) => void): Promise<ReadDeck> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = pdfjs.getDocument({ data: bytes, enableXfa: false });
  try {
    const doc = await task.promise, of = Math.min(SLIDES_MAX, doc.numPages), words: Piece[][] = [], pictures: Uint8Array[] = [];
    for (let n = 1; n <= of; n++) {
      onPage(n, of);
      const page = await doc.getPage(n), size = page.getViewport({ scale: 1 }), canvas = document.createElement("canvas");
      const viewport = page.getViewport({ scale: PICTURE_SIDE / Math.max(size.width, size.height) });
      canvas.width = Math.min(PICTURE_SIDE, Math.round(viewport.width));
      canvas.height = Math.min(PICTURE_SIDE, Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      const png = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
      if (!png) throw new PptxError("bad_pdf");
      pictures.push(new Uint8Array(await png.arrayBuffer()));
      words.push((await page.getTextContent()).items.flatMap((i) => ("str" in i
        ? [{ s: i.str, x: Number(i.transform[4]), y: Number(i.transform[5]), width: i.width, size: Math.hypot(Number(i.transform[2]), Number(i.transform[3])) }] : [])));
      page.cleanup();
      canvas.width = canvas.height = 0;
    }
    return {
      slides: wordsOfPages(words).map((w, i) => ({ ...w, notes: "", hidden: false, whole: true, picture: { name: `page ${i + 1}`, bytes: pictures[i] } })),
      left: [], more: doc.numPages - of,
    };
  } catch (e) {
    if (e instanceof PptxError) throw e;
    throw new PptxError(e instanceof Error && e.name === "PasswordException" ? "locked_pdf" : "bad_pdf");
  } finally {
    await task.destroy();
  }
}
