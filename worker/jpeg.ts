// A JPEG with nothing hidden in it. The member's browser already redraws a profile photo, which leaves the camera's
// details behind, but the Worker can't count on that: it takes the file apart and keeps only what draws the picture.
// Dropped: every APP1-APP15 block (Exif with its GPS position, XMP, ICC, maker notes), comments, a JFIF thumbnail,
// and anything after the end of the picture (a phone's "motion photo" video, say). Kept: the JFIF header, the
// tables, the frame and the picture data, in the order they came.

const SOI = 0xd8, EOI = 0xd9, SOS = 0xda, APP0 = 0xe0, COM = 0xfe;
/** Start-of-frame markers: they carry the picture's size. (C4 tables, C8 reserved and CC arithmetic tables are not frames.) */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const RST = (m: number) => m >= 0xd0 && m <= 0xd7;
const JFIF = [0x4a, 0x46, 0x49, 0x46, 0x00];

export interface CleanJpeg { bytes: Uint8Array; width: number; height: number }

/** The same picture without its hidden blocks, or null when it isn't a whole, well-formed JPEG. */
export function cleanJpeg(src: Uint8Array): CleanJpeg | null {
  if (src.length < 4 || src[0] !== 0xff || src[1] !== SOI) return null;
  const keep: Uint8Array[] = [src.subarray(0, 2)];
  let i = 2, width = 0, height = 0, scanned = false;
  for (;;) {
    if (i >= src.length || src[i] !== 0xff) return null;
    while (i < src.length && src[i] === 0xff) i++; // fill bytes before a marker
    if (i >= src.length) return null;
    const m = src[i];
    i++;
    if (m === EOI) {
      if (!scanned) return null;
      keep.push(Uint8Array.of(0xff, EOI)); // the picture ends here, whatever follows
      break;
    }
    if (m === SOI || RST(m) || m === 0x01 || m === 0x00) return null; // none belong outside the picture data
    if (i + 2 > src.length) return null;
    const len = (src[i] << 8) | src[i + 1];
    if (len < 2 || i + len > src.length) return null;
    const end = i + len;
    if (SOF.has(m)) {
      if (len < 8 || width) return null; // one frame only
      height = (src[i + 3] << 8) | src[i + 4];
      width = (src[i + 5] << 8) | src[i + 6];
      if (!width || !height) return null;
    }
    if (m === SOS) {
      if (!width) return null;
      keep.push(Uint8Array.of(0xff, SOS), src.subarray(i, end));
      // The picture data runs to the next marker that isn't a stuffed FF (FF 00) or a restart (FF D0-D7).
      let k = end;
      for (;;) {
        if (k + 1 >= src.length) return null;
        if (src[k] === 0xff) {
          const n = src[k + 1];
          if (n === 0x00 || RST(n)) {
            k += 2;
            continue;
          }
          if (n !== 0xff) break;
        }
        k++;
      }
      keep.push(src.subarray(end, k));
      scanned = true;
      i = k;
      continue;
    }
    if (m === APP0) {
      // Only a JFIF header is kept, cut to its fixed part so no thumbnail rides along.
      if (len >= 16 && JFIF.every((b, n) => src[i + 2 + n] === b)) {
        const h = Uint8Array.from(src.subarray(i - 2, i + 16));
        h[2] = 0;
        h[3] = 16;
        h[16] = 0;
        h[17] = 0;
        keep.push(h);
      }
    } else if (!((m > APP0 && m <= 0xef) || m === COM)) {
      keep.push(Uint8Array.of(0xff, m), src.subarray(i, end));
    }
    i = end;
  }
  const out = new Uint8Array(keep.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of keep) {
    out.set(p, o);
    o += p.length;
  }
  return { bytes: out, width, height };
}
