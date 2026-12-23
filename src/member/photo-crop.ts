// Making a photo ready on the member's own device. For a profile photo: open the picture, let them frame a square, and
// redraw it as a small JPEG. For a photo on a community post: the whole picture, made smaller. Redrawing keeps only the picture, so the camera's hidden details (like where it was taken) stay behind.

import { PHOTO_MAX_BYTES, PHOTO_MIN_PX, PHOTO_SIDE } from "../lib/photo";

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

/** The longest side of a photo on a post, tried in turn with a quality until it is small enough to send. */
const WHOLE: readonly (readonly [number, number])[] = [[1600, 0.85], [1600, 0.7], [1200, 0.7], [900, 0.6]];
/** Longer and thinner than this isn't taken (worker/photo-data.ts). */
const MAX_RATIO = 3;

/** The size a picture is drawn at: its longest side at most `longest`, never bigger than it was. */
export function fitted(w: number, h: number, longest: number): { w: number; h: number } {
  const by = Math.min(1, longest / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * by)), h: Math.max(1, Math.round(h * by)) };
}

/** A whole picture as a JPEG to send with a post, or why it can't be. base64 is what is sent; preview is what is shown. */
export async function wholeJpeg(f: File): Promise<{ base64: string; preview: string } | "cant_open" | "too_small" | "too_thin" | "too_big"> {
  const bmp = await openPicture(f);
  if (typeof bmp === "string") return bmp;
  try {
    if (Math.max(bmp.width, bmp.height) > MAX_RATIO * Math.min(bmp.width, bmp.height)) return "too_thin";
    const canvas = document.createElement("canvas");
    for (const [longest, quality] of WHOLE) {
      const size = fitted(bmp.width, bmp.height, longest);
      canvas.width = size.w;
      canvas.height = size.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return "cant_open";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp, 0, 0, size.w, size.h);
      const preview = canvas.toDataURL("image/jpeg", quality), base64 = preview.slice(preview.indexOf(",") + 1);
      if (base64.length <= (PHOTO_MAX_BYTES / 4) * 5) return { base64, preview };
    }
    return "too_big";
  } finally {
    bmp.close();
  }
}
