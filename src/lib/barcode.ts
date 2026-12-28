// Reads the barcode in a photo on this device. The photo isn't sent or kept. Loaded only when someone picks a photo.

import { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader } from "@zxing/library";
import { productCode } from "./dog-food";

export async function readBarcode(photo: Blob): Promise<string | null> {
  const image = await createImageBitmap(photo);
  const reader = new MultiFormatReader();
  reader.setHints(new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.UPC_A, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8]], [DecodeHintType.TRY_HARDER, true]]));
  try {
    // A big photo reads best at one size and a blurry one at another.
    for (const side of [1600, 1000, 600]) {
      for (const turned of [false, true]) {
        const k = Math.min(1, side / Math.max(image.width, image.height)), w = Math.round(image.width * k), h = Math.round(image.height * k);
        const canvas = document.createElement("canvas"), x = canvas.getContext("2d");
        if (!x) return null;
        canvas.width = turned ? h : w;
        canvas.height = turned ? w : h;
        if (turned) { x.translate(h, 0); x.rotate(Math.PI / 2); }
        x.drawImage(image, 0, 0, w, h);
        try {
          const code = productCode(reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)))).getText());
          if (code) return code;
        } catch {
          /* nothing found at this size: try the next */
        }
      }
    }
    return null;
  } finally {
    image.close();
  }
}
