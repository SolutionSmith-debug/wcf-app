// Making a profile photo on the member's own device: open the picture, let them frame a square, and redraw it as a
// small JPEG. Redrawing keeps only the picture, so the camera's hidden details (like where it was taken) stay behind.

import { PHOTO_MIN_PX, PHOTO_SIDE } from "../lib/photo";

/** How the square sits on the picture: zoom 1 = as big as fits; x and y from 0 (left, top) to 1 (right, bottom). */
export interface Framing { zoom: number; x: number; y: number }
export const MAX_ZOOM = 3;

/** The picture, upright, or a reason it can't be used. */
export async function openPicture(f: File): Promise<ImageBitmap | "cant_open" | "too_small"> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
  } catch {
    return "cant_open";
  }
  if (Math.min(bmp.width, bmp.height) < PHOTO_MIN_PX) {
    bmp.close();
    return "too_small";
  }
  return bmp;
}

/** A face is usually in the upper part of a tall photo, so start the square there. */
export const startFraming = (bmp: ImageBitmap): Framing => ({ zoom: 1, x: 0.5, y: bmp.height > bmp.width ? 0.3 : 0.5 });

/** The square of the picture the framing picks: its left, top and side, in the picture's pixels. */
export function square(w: number, h: number, f: Framing): { sx: number; sy: number; side: number } {
  const side = Math.min(w, h) / Math.min(Math.max(f.zoom, 1), MAX_ZOOM);
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  return { sx: (w - side) * clamp(f.x), sy: (h - side) * clamp(f.y), side };
}

/** Draw the framed square onto a canvas of `size` pixels. */
export function draw(canvas: HTMLCanvasElement, bmp: ImageBitmap, f: Framing, size = PHOTO_SIDE): boolean {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const { sx, sy, side } = square(bmp.width, bmp.height, f);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  return true;
}

/** The framed square as the JPEG the app saves. */
export async function toJpeg(bmp: ImageBitmap, f: Framing, size = PHOTO_SIDE): Promise<{ blob: Blob; preview: string } | null> {
  const canvas = document.createElement("canvas");
  if (!draw(canvas, bmp, f, size)) return null;
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
  return blob ? { blob, preview: canvas.toDataURL("image/jpeg", 0.85) } : null;
}
