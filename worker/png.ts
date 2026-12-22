// A PNG with nothing hidden in it, the PNG twin of jpeg.ts: for pictures staff add to the website from the app.
// Kept: the chunks that draw the picture (IHDR, PLTE, tRNS, IDAT, IEND) and the colour hints (gAMA, cHRM, sRGB, pHYs).
// Dropped: text and camera details (tEXt, zTXt, iTXt, eXIf), times, colour profiles, animation, anything unknown,
// and anything after the end of the picture.

const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND", "gAMA", "cHRM", "sRGB", "pHYs"]);

export interface CleanPng { bytes: Uint8Array; width: number; height: number }

/** The same picture without its hidden chunks, or null when it isn't a whole, well-formed PNG. */
export function cleanPng(src: Uint8Array): CleanPng | null {
  if (src.length < 8 + 25 + 12 || !SIG.every((b, i) => src[i] === b)) return null;
  const keep: Uint8Array[] = [src.subarray(0, 8)];
  let i = 8, width = 0, height = 0, idat = false, n = 0;
  for (;;) {
    if (i + 12 > src.length) return null;
    const len = ((src[i] << 24) >>> 0) + (src[i + 1] << 16) + (src[i + 2] << 8) + src[i + 3];
    const type = String.fromCharCode(src[i + 4], src[i + 5], src[i + 6], src[i + 7]);
    if (!/^[A-Za-z]{4}$/.test(type) || len > src.length || i + 12 + len > src.length) return null;
    if (n === 0) {
      if (type !== "IHDR" || len !== 13) return null;
      const d = i + 8;
      width = ((src[d] << 24) >>> 0) + (src[d + 1] << 16) + (src[d + 2] << 8) + src[d + 3];
      height = ((src[d + 4] << 24) >>> 0) + (src[d + 5] << 16) + (src[d + 6] << 8) + src[d + 7];
      if (!width || !height) return null;
    } else if (type === "IHDR") return null;
    if (type === "IDAT") idat = true;
    if (KEEP.has(type)) keep.push(src.subarray(i, i + 12 + len));
    i += 12 + len;
    n++;
    if (type === "IEND") break;
  }
  if (!idat) return null;
  const out = new Uint8Array(keep.reduce((t, p) => t + p.length, 0));
  let o = 0;
  for (const p of keep) {
    out.set(p, o);
    o += p.length;
  }
  return { bytes: out, width, height };
}
