// Taking the hidden details out of a phone's video before donors can play it: where it was taken, on which phone, and
// every track that isn't picture or sound: the sensor readings some cameras add, and the flight line a drone writes
// as subtitles. A video file is a row of boxes, each with a size and a four-letter
// name; the picture and sound are listed in the one called "moov". The boxes that hold details are renamed "free" (which
// players skip) and blanked, so nothing else in the file moves. The browser does this before sending (cleanVideo)
// and the Worker checks that it was done (worker/video-check.ts). The readings themselves sit among the
// picture and sound, so the browser blanks those too (readings). No browser or Worker globals.
// Not covered: a camera that writes the place inside the picture's own data, as some camcorders and dashcams do.

export interface Box { type: string; start: number; body: number; end: number }

/** The box that starts at `at`, from the first bytes of it. end: where the file ends, for a box that runs to it. */
export function readBox(b: Uint8Array, i: number, at: number, end: number): Box | null {
  if (i + 8 > b.length) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
  let size = v.getUint32(i), head = 8;
  if (size === 1) {
    if (i + 16 > b.length) return null;
    size = v.getUint32(i + 8) * 2 ** 32 + v.getUint32(i + 12);
    head = 16;
  } else if (size === 0) size = end - at;
  return size < head || at + size > end || !/^[\x20-\x7e\xa9]{4}$/.test(type) ? null : { type, start: at, body: at + head, end: at + size };
}

function inside(b: Uint8Array, from: number, to: number): Box[] | null {
  const out: Box[] = [];
  for (let at = from; at < to;) {
    // Some cameras end a list with four zero bytes.
    if (to - at < 8) return b.subarray(at, to).every((x) => x === 0) ? out : null;
    const x = readBox(b, at, at, to);
    if (!x) return null;
    out.push(x);
    at = x.end;
  }
  return out;
}

/** Boxes at the top of the file that only carry details. */
export const TELLS = new Set(["udta", "meta", "uuid"]);
/**
 * The kinds of track that stay: picture ("vide", and the depth or still pictures a phone keeps beside it), sound, and what
 * a player or a streaming server reads to show them in step (a frame count, hints). They hold no words. Every other kind
 * goes, known or not: a phone's sensor readings ("meta"), and the flight line with the take-off point that a drone or an
 * action camera writes as a subtitle or text track ("sbtl", "text"). So captions kept as a track go too; ones in the picture stay.
 */
export const PLAYED = new Set(["vide", "soun", "auxv", "pict", "tmcd", "hint"]);

/** The boxes inside a whole moov box that carry details, or null when it can't be read. */
export function details(moov: Uint8Array): Box[] | null {
  const top = readBox(moov, 0, 0, moov.length);
  if (!top || top.type !== "moov" || top.end !== moov.length) return null;
  const all = inside(moov, top.body, top.end);
  if (!all?.some((x) => x.type === "trak")) return null;
  const out: Box[] = [];
  for (const x of all) {
    if (TELLS.has(x.type)) out.push(x);
    if (x.type !== "trak") continue;
    const track = inside(moov, x.body, x.end), media = track?.find((y) => y.type === "mdia");
    const handler = media && inside(moov, media.body, media.end)?.find((y) => y.type === "hdlr");
    if (!track || !handler || handler.end - handler.body < 12) return null;
    const kind = String.fromCharCode(...moov.subarray(handler.body + 8, handler.body + 12));
    if (!PLAYED.has(kind)) out.push(x);
    else out.push(...track.filter((y) => TELLS.has(y.type)));
  }
  return out;
}

/** Where the readings of a moov's sensor and text tracks are in the file, as [start, end], or null when that can't be worked out. */
export function readings(moov: Uint8Array): [number, number][] | null {
  const v = new DataView(moov.buffer, moov.byteOffset, moov.byteLength), out: [number, number][] = [];
  const child = (x: Box | undefined, type: string) => (x ? inside(moov, x.body, x.end)?.find((y) => y.type === type) : undefined);
  for (const t of (details(moov) ?? []).filter((x) => x.type === "trak")) {
    const table = child(child(child(t, "mdia"), "minf"), "stbl");
    const sizes = child(table, "stsz"), runs = child(table, "stsc"), short = child(table, "stco"), long = child(table, "co64"), at = short ?? long;
    if (!sizes || !runs || !at) return null;
    const same = v.getUint32(sizes.body + 4), samples = v.getUint32(sizes.body + 8), chunks = v.getUint32(at.body + 4), nRuns = v.getUint32(runs.body + 4);
    const wide = short ? 4 : 8;
    if (at.body + 8 + chunks * wide > at.end || runs.body + 8 + nRuns * 12 > runs.end || (!same && sizes.body + 12 + samples * 4 > sizes.end)) return null;
    let n = 0;
    for (let c = 0, r = 0; c < chunks; c++) {
      while (r + 1 < nRuns && v.getUint32(runs.body + 8 + (r + 1) * 12) <= c + 1) r++;
      const p = at.body + 8 + c * wide, start = short ? v.getUint32(p) : v.getUint32(p) * 2 ** 32 + v.getUint32(p + 4);
      let end = start;
      for (let k = nRuns ? v.getUint32(runs.body + 12 + r * 12) : 0; k > 0 && n < samples; k--, n++) end += same || v.getUint32(sizes.body + 12 + n * 4);
      out.push([start, end]);
    }
    if (n !== samples) return null;
  }
  return out;
}

/** Renames a box and blanks what was in it, in place. */
export function blank(b: Uint8Array, x: Box): void {
  b.set([0x66, 0x72, 0x65, 0x65], x.start + 4);
  b.fill(0, x.body, x.end);
}

/** A moov box this big belongs to a video far longer than the app takes. */
export const MOOV_MAX = 8 * 1024 * 1024;
/** Real videos have a handful of boxes at the top. */
export const TOP_MAX = 24;
/** Reads the top of the file through `read`, which gives back the bytes asked for. Null when it isn't a video it can follow. */
export async function topBoxes(size: number, read: (at: number, n: number) => Promise<Uint8Array>): Promise<Box[] | null> {
  const out: Box[] = [];
  for (let at = 0; at < size;) {
    if (out.length >= TOP_MAX) return null;
    const x = readBox(await read(at, Math.min(16, size - at)), 0, at, size);
    if (!x) return null;
    out.push(x);
    at = x.end;
  }
  const moov = out.filter((x) => x.type === "moov");
  return moov.length === 1 && moov[0].end - moov[0].start <= MOOV_MAX ? out : null;
}

/** The same video without its hidden details, or null when the file can't be followed. */
export async function cleanVideo(f: Blob): Promise<Blob | null> {
  const read = async (at: number, n: number) => new Uint8Array(await f.slice(at, at + n).arrayBuffer());
  const top = await topBoxes(f.size, read), index = top?.find((x) => x.type === "moov");
  if (!top || !index) return null;
  const moov = await read(index.start, index.end - index.start), found = details(moov), sensors = readings(moov);
  if (!found || !sensors) return null;
  // A video saved in fragments lists its readings elsewhere.
  if (top.some((x) => x.type === "moof") && found.some((x) => x.type === "trak")) return null;
  const swaps: { start: number; bytes: Uint8Array<ArrayBuffer> }[] = [];
  let total = 0;
  for (const [start, end] of sensors) {
    total += end - start;
    // Only ever inside the box that holds picture and sound, and never more than readings could be.
    if (total > 32 * 1024 * 1024 || !top.some((x) => x.type === "mdat" && start >= x.body && end <= x.end)) return null;
    if (end > start) swaps.push({ start, bytes: new Uint8Array(end - start) });
  }
  found.forEach((y) => blank(moov, y));
  swaps.push({ start: index.start, bytes: moov });
  for (const x of top.filter((y) => TELLS.has(y.type))) {
    if (x.end - x.start > 8 * 1024 * 1024) return null;
    const b = await read(x.start, x.end - x.start);
    blank(b, { type: x.type, start: 0, body: x.body - x.start, end: b.length });
    swaps.push({ start: x.start, bytes: b });
  }
  swaps.sort((x, y) => x.start - y.start);
  const pieces: (Blob | Uint8Array<ArrayBuffer>)[] = [];
  let kept = 0;
  for (const x of swaps) {
    if (x.start < kept) return null;   // two of them claim the same bytes
    pieces.push(f.slice(kept, x.start), x.bytes);
    kept = x.start + x.bytes.length;
  }
  pieces.push(f.slice(kept));
  return new Blob(pieces, { type: f.type });
}
