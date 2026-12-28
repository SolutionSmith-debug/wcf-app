// The text reader drops decimal points: "3.5 - 5.3" on a lab paper often comes back as "35 - 53". So each number it reads is held
// against the picture: the points are counted in the print itself. A point that is plainly there is put back, and a number whose
// print and text can't be matched is marked as not clear. Nothing here is worked out from what a number ought to be.

/** Grey, one byte a dot, 0 is black. */
export interface Grey { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
export interface Box { x0: number; y0: number; x1: number; y1: number }
/** Stands in for a number that can't be trusted. */
export const UNCLEAR = "\uFFFD";

interface Blob { x0: number; x1: number; y0: number; y1: number; area: number }

/** Halfway between the paper and the ink, by Otsu's method, for this word only: a photo is lighter on one side than the other. */
function inkBelow(g: Grey, b: Box): number {
  const seen = new Array<number>(256).fill(0);
  let count = 0, sum = 0;
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) { const v = g.data[y * g.width + x]; seen[v]++; count++; sum += v; }
  let best = 0, at = 128, dark = 0, darkSum = 0;
  for (let v = 0; v < 256; v++) {
    dark += seen[v];
    darkSum += v * seen[v];
    if (!dark || dark === count) continue;
    const gap = darkSum / dark - (sum - darkSum) / (count - dark), score = dark * (count - dark) * gap * gap;
    if (score > best) { best = score; at = v; }
  }
  return at;
}

/** The separate pieces of ink in a box, left to right. */
function pieces(g: Grey, b: Box): Blob[] {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, limit = inkBelow(g, b), done = new Uint8Array(w * h), out: Blob[] = [];
  const ink = (x: number, y: number) => g.data[(y + b.y0) * g.width + x + b.x0] <= limit;
  for (let start = 0; start < w * h; start++) {
    if (done[start] || !ink(start % w, Math.floor(start / w))) continue;
    const blob: Blob = { x0: w, x1: 0, y0: h, y1: 0, area: 0 }, todo = [start];
    done[start] = 1;
    while (todo.length) {
      const i = todo.pop()!, x = i % w, y = Math.floor(i / w);
      blob.x0 = Math.min(blob.x0, x); blob.x1 = Math.max(blob.x1, x + 1); blob.y0 = Math.min(blob.y0, y); blob.y1 = Math.max(blob.y1, y + 1); blob.area++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || done[n] || !ink(nx, ny)) continue;
        done[n] = 1;
        todo.push(n);
      }
    }
    out.push(blob);
  }
  return out.sort((a, c) => a.x0 - c.x0);
}

/** One word as read, with its points checked against the picture. Words without a digit come back as they are. */
export function withPoints(word: string, box: Box, g: Grey): string {
  if (!/^[<>≤≥(]?[\d.,–-]*\d[\d.,–-]*[)]?$/.test(word)) return word;
  const b = { x0: Math.max(0, box.x0 - 1), y0: Math.max(0, box.y0 - 1), x1: Math.min(g.width, box.x1 + 1), y1: Math.min(g.height, box.y1 + 1) };
  if (b.x1 - b.x0 < 3 || b.y1 - b.y0 < 6) return UNCLEAR;
  const all = pieces(g, b), tall = Math.max(0, ...all.map((p) => p.y1 - p.y0));
  // Specks are far smaller than a point. A point is small, about as wide as it is high, and stands on the line the digits stand on.
  const kept = all.filter((p) => p.area >= Math.max(2, (tall * 0.06) ** 2));
  const foot = Math.max(0, ...kept.filter((p) => p.y1 - p.y0 > tall * 0.7).map((p) => p.y1));
  const isPoint = (p: Blob) => {
    const pw = p.x1 - p.x0, ph = p.y1 - p.y0;
    return ph <= tall * 0.3 && pw <= tall * 0.3 && pw <= ph * 2 && ph <= pw * 2 && Math.abs(p.y1 - foot) <= Math.max(1.5, tall * 0.12);
  };
  const points = kept.filter(isPoint).length, read = [...word].filter((c) => c === ".").length;
  const signs = [...word].filter((c) => c !== ".");
  if (points === read) return /(^|[^\d.])0\d/.test(word) ? UNCLEAR : word;
  // Put back only when every other piece of ink is one character, so there is no doubt where the point goes.
  if (points < read || kept.length - points !== signs.length) return UNCLEAR;
  let i = 0;
  const fixed = kept.map((p) => (isPoint(p) ? "." : signs[i++])).join("");
  return /^[<>≤≥(]?\d+(\.\d+)?([–-]\d+(\.\d+)?)?[)]?$/.test(fixed) ? fixed : UNCLEAR;
}
